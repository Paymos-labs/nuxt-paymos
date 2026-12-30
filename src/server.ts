import {
  Paymos,
  WebhookVerifier,
  externalOrderId as generateExternalOrderId,
  type CreateInvoiceParams,
  type Invoice,
  type NetworkCode,
  type WebhookEvent,
} from "@paymos/sdk";

export interface PaymosServerConfig {
  /** Paymos Merchant API key (e.g. pk_live_... or pk_test_...) */
  apiKey: string;
  /** Paymos Merchant API secret */
  apiSecret: string;
  /** Paymos Project ID (prj_...) used as default for invoice creation */
  projectId?: string;
  /** Paymos webhook signing secret (whsec_...) for X-Webhook-Signature verification */
  webhookSecret?: string;
  /** Optional explicit Paymos environment ("production"/"live" or "sandbox"/"test") */
  environment?: string;
  /** Optional API base URL (defaults to https://api.paymos.io) */
  baseUrl?: string;
  /** Optional request timeout in milliseconds */
  timeoutMs?: number;
}

export interface PaymosNuxtWebhookOptions {
  /** Optional Paymos API key (pk_live_... / pk_test_... / rk_live_... / rk_test_...) for environment parity verification */
  apiKey?: string;
  /** Optional explicit Paymos environment ("production"/"live" or "sandbox"/"test") */
  environment?: string;
  /** Optional reference Unix timestamp in seconds for deterministic verification */
  nowSeconds?: number;
}

export interface PaymosWebhookHeaders {
  "x-webhook-signature"?: string | string[];
  [key: string]: string | string[] | undefined;
}

export interface CreateCheckoutInput {
  projectId?: string;
  amount: string;
  currency?: string;
  externalOrderId?: string;
  network?: NetworkCode | null;
  customerFeePercent?: number | null;
  clientId?: string | null;
}

export interface CheckoutResult {
  invoiceId: string;
  paymentUrl: string;
  status: string;
  amount: string;
  currency: string;
}

export interface PaymosInvoicesLike {
  create(params: CreateInvoiceParams): Promise<Invoice>;
  get(invoiceId: string): Promise<Invoice>;
}

export const DEFAULT_PAYMOS_BASE_URL = "https://api.paymos.io";

type PaymosEnvironment = "live" | "test";

function classifyCredentialEnvironment(value: unknown): PaymosEnvironment | null {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  if (/^(?:pk|rk|sk|whsec)_live_/i.test(trimmed)) {
    return "live";
  }
  if (/^(?:pk|rk|sk|whsec)_test_/i.test(trimmed)) {
    return "test";
  }
  return null;
}

function parseExplicitEnvironment(
  rawValue: unknown,
): { present: boolean; value: PaymosEnvironment | null } {
  if (rawValue === undefined || rawValue === null) {
    return { present: false, value: null };
  }
  if (typeof rawValue !== "string") {
    return { present: true, value: null };
  }
  const normalized = rawValue.trim().toLowerCase();
  if (normalized === "") {
    return { present: false, value: null };
  }
  if (normalized === "live" || normalized === "production" || normalized === "prod") {
    return { present: true, value: "live" };
  }
  if (normalized === "test" || normalized === "sandbox") {
    return { present: true, value: "test" };
  }
  return { present: true, value: null };
}

function createEnvironmentMismatchError(detail: string): Error & { code: string; statusCode: number; status: number } {
  const err = new Error(`environment_mismatch: ${detail}`) as Error & {
    code: string;
    statusCode: number;
    status: number;
  };
  err.code = "environment_mismatch";
  err.statusCode = 403;
  err.status = 403;
  return err;
}

function resolveWebhookEnvironmentParity(sources: {
  environment?: unknown;
  apiKey?: unknown;
  apiSecret?: unknown;
  webhookSecret?: unknown;
}): { ok: true; expectedEnvironment: PaymosEnvironment | null } | { ok: false; detail: string } {
  const parsedEnv = parseExplicitEnvironment(sources.environment);
  if (parsedEnv.present && parsedEnv.value === null) {
    return {
      ok: false,
      detail: 'Configured Paymos environment must be "production"/"live" or "sandbox"/"test".',
    };
  }

  const detected = new Set<PaymosEnvironment>();
  if (parsedEnv.value !== null) {
    detected.add(parsedEnv.value);
  }
  const apiKeyEnv = classifyCredentialEnvironment(sources.apiKey);
  if (apiKeyEnv !== null) {
    detected.add(apiKeyEnv);
  }
  const apiSecretEnv = classifyCredentialEnvironment(sources.apiSecret);
  if (apiSecretEnv !== null) {
    detected.add(apiSecretEnv);
  }
  const secretEnv = classifyCredentialEnvironment(sources.webhookSecret);
  if (secretEnv !== null) {
    detected.add(secretEnv);
  }

  if (detected.has("live") && detected.has("test")) {
    return {
      ok: false,
      detail: "Paymos webhook signing secret prefix conflicts with the configured API key or environment.",
    };
  }

  return {
    ok: true,
    expectedEnvironment: parsedEnv.value ?? apiKeyEnv ?? apiSecretEnv ?? secretEnv ?? null,
  };
}

function checkRawBodyIsTestParity(
  rawBody: string | Buffer,
  expectedEnvironment: PaymosEnvironment,
): boolean {
  let parsed: unknown;
  try {
    const text = Buffer.isBuffer(rawBody) ? rawBody.toString("utf8") : rawBody;
    parsed = JSON.parse(text);
  } catch {
    return false;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return false;
  }
  const rawData = (parsed as Record<string, unknown>).data;
  if (!rawData || typeof rawData !== "object" || Array.isArray(rawData)) {
    return false;
  }
  const dataRecord = rawData as Record<string, unknown>;
  const expectedIsTest = expectedEnvironment === "test";
  return (
    Object.prototype.hasOwnProperty.call(dataRecord, "is_test") &&
    typeof dataRecord.is_test === "boolean" &&
    dataRecord.is_test === expectedIsTest
  );
}

function firstHeader(value: string | string[] | undefined): string {
  if (Array.isArray(value)) {
    return value[0] ?? "";
  }
  return value ?? "";
}

function resolveEnvConfig(overrides?: Partial<PaymosServerConfig>): PaymosServerConfig {
  const apiKey = (overrides?.apiKey ?? process.env.NUXT_PAYMOS_API_KEY ?? process.env.PAYMOS_API_KEY ?? "").trim();
  const apiSecret = (overrides?.apiSecret ?? process.env.NUXT_PAYMOS_API_SECRET ?? process.env.PAYMOS_API_SECRET ?? "").trim();
  const projectId = (overrides?.projectId ?? process.env.NUXT_PAYMOS_PROJECT_ID ?? process.env.PAYMOS_PROJECT_ID ?? "").trim();
  const webhookSecret = (
    overrides?.webhookSecret ??
    process.env.NUXT_PAYMOS_WEBHOOK_SECRET ??
    process.env.PAYMOS_WEBHOOK_SECRET ??
    ""
  ).trim();
  const environment = (
    overrides?.environment ??
    process.env.NUXT_PAYMOS_ENVIRONMENT ??
    process.env.PAYMOS_ENVIRONMENT ??
    ""
  ).trim();
  const baseUrl = (
    overrides?.baseUrl ??
    process.env.NUXT_PAYMOS_BASE_URL ??
    process.env.PAYMOS_BASE_URL ??
    DEFAULT_PAYMOS_BASE_URL
  )
    .trim()
    .replace(/\/+$/, "");

  if (!apiKey || !apiSecret) {
    throw new Error(
      "Paymos Nuxt module requires apiKey and apiSecret (via runtimeConfig.paymos or NUXT_PAYMOS_API_KEY / NUXT_PAYMOS_API_SECRET)."
    );
  }

  const parity = resolveWebhookEnvironmentParity({
    environment: environment || undefined,
    apiKey,
    apiSecret,
    webhookSecret: webhookSecret || undefined,
  });
  if (!parity.ok) {
    throw createEnvironmentMismatchError(parity.detail);
  }

  return {
    apiKey,
    apiSecret,
    projectId: projectId || undefined,
    webhookSecret: webhookSecret || undefined,
    environment: environment || undefined,
    baseUrl: baseUrl || DEFAULT_PAYMOS_BASE_URL,
    timeoutMs: overrides?.timeoutMs,
  };
}

/**
 * Create a typed Paymos SDK client for use inside Nuxt / Nitro server routes.
 */
export function usePaymosServerClient(config?: Partial<PaymosServerConfig>): Paymos {
  const resolved = resolveEnvConfig(config);
  return new Paymos({
    apiKey: resolved.apiKey,
    apiSecret: resolved.apiSecret,
    baseUrl: resolved.baseUrl,
    timeoutMs: resolved.timeoutMs,
  });
}

/**
 * Create a hosted Paymos stablecoin checkout invoice and return canonical wire fields.
 */
export async function createPaymosCheckout(
  input: CreateCheckoutInput,
  config?: Partial<PaymosServerConfig>,
  clientOverride?: { invoices: Pick<PaymosInvoicesLike, "create"> }
): Promise<CheckoutResult> {
  const projectId = (
    input.projectId ??
    config?.projectId ??
    process.env.NUXT_PAYMOS_PROJECT_ID ??
    process.env.PAYMOS_PROJECT_ID ??
    ""
  ).trim();

  if (!projectId) {
    throw new Error("Paymos createPaymosCheckout requires projectId (via input, runtimeConfig.paymos.projectId, or NUXT_PAYMOS_PROJECT_ID).");
  }

  const client = clientOverride ?? usePaymosServerClient(config);
  const currency = (input.currency ?? "USD").trim().toUpperCase();
  const extId = input.externalOrderId?.trim() || generateExternalOrderId("nuxt");

  const invoice = await client.invoices.create({
    projectId,
    amount: input.amount,
    currency,
    externalOrderId: extId,
    network: input.network ?? undefined,
    customerFeePercent: input.customerFeePercent ?? undefined,
    clientId: input.clientId ?? undefined,
  });

  if (!invoice.invoiceId || !invoice.paymentUrl) {
    throw new Error("Paymos invoices.create returned incomplete checkout response (missing invoiceId or paymentUrl).");
  }

  return {
    invoiceId: invoice.invoiceId,
    paymentUrl: invoice.paymentUrl,
    status: invoice.status,
    amount: invoice.order?.amount ?? input.amount,
    currency: invoice.order?.currency ?? currency,
  };
}

function extractWebhookSignatureHeader(headers: PaymosWebhookHeaders): string {
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === "x-webhook-signature") {
      const val = firstHeader(v).trim();
      if (val) {
        return val;
      }
    }
  }
  return "";
}

/**
 * Verify an incoming Paymos webhook request from raw body and headers using `WebhookVerifier`,
 * enforcing `whsec_live_`/`whsec_test_` prefix parity and strict boolean `data.is_test` parity.
 */
export function verifyPaymosNuxtWebhook(
  rawBody: string | Buffer,
  headers: PaymosWebhookHeaders,
  webhookSecret?: string,
  toleranceSeconds?: number,
  options?: PaymosNuxtWebhookOptions
): boolean {
  const secret = (
    webhookSecret ??
    process.env.NUXT_PAYMOS_WEBHOOK_SECRET ??
    process.env.PAYMOS_WEBHOOK_SECRET ??
    ""
  ).trim();

  if (!secret) {
    return false;
  }

  const signatureHeader = extractWebhookSignatureHeader(headers);
  if (!signatureHeader) {
    return false;
  }

  const verifier = new WebhookVerifier(secret, toleranceSeconds);
  if (!verifier.verify(signatureHeader, rawBody, options?.nowSeconds)) {
    return false;
  }

  const parity = resolveWebhookEnvironmentParity({
    environment:
      options?.environment ??
      process.env.NUXT_PAYMOS_ENVIRONMENT ??
      process.env.PAYMOS_ENVIRONMENT,
    apiKey:
      options?.apiKey ??
      process.env.NUXT_PAYMOS_API_KEY ??
      process.env.PAYMOS_API_KEY,
    webhookSecret: secret,
  });
  if (!parity.ok) {
    return false;
  }
  if (parity.expectedEnvironment !== null && !checkRawBodyIsTestParity(rawBody, parity.expectedEnvironment)) {
    return false;
  }

  return true;
}

/**
 * Verify and parse a typed Paymos webhook event in Nitro handlers,
 * throwing a 403 `environment_mismatch` error on secret-prefix or `data.is_test` mismatch.
 */
export function parsePaymosNuxtWebhook<T = unknown>(
  rawBody: string | Buffer,
  headers: PaymosWebhookHeaders,
  webhookSecret?: string,
  toleranceSeconds?: number,
  options?: PaymosNuxtWebhookOptions
): WebhookEvent<T> {
  const secret = (
    webhookSecret ??
    process.env.NUXT_PAYMOS_WEBHOOK_SECRET ??
    process.env.PAYMOS_WEBHOOK_SECRET ??
    ""
  ).trim();
  if (!secret) {
    throw new Error("Paymos webhook secret is not configured.");
  }

  const signatureHeader = extractWebhookSignatureHeader(headers);
  const verifier = new WebhookVerifier(secret, toleranceSeconds);
  const event = verifier.constructEvent<T>(signatureHeader, rawBody, options?.nowSeconds);

  const parity = resolveWebhookEnvironmentParity({
    environment:
      options?.environment ??
      process.env.NUXT_PAYMOS_ENVIRONMENT ??
      process.env.PAYMOS_ENVIRONMENT,
    apiKey:
      options?.apiKey ??
      process.env.NUXT_PAYMOS_API_KEY ??
      process.env.PAYMOS_API_KEY,
    webhookSecret: secret,
  });
  if (!parity.ok) {
    throw createEnvironmentMismatchError(parity.detail);
  }
  if (parity.expectedEnvironment !== null && !checkRawBodyIsTestParity(rawBody, parity.expectedEnvironment)) {
    throw createEnvironmentMismatchError(
      "Webhook event environment (data.is_test) does not match the configured Paymos environment."
    );
  }

  return event;
}

export { Paymos, WebhookVerifier, type Invoice, type WebhookEvent, type NetworkCode };
