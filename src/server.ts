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
  /** Paymos Merchant API key (e.g. pm_live_... or pm_test_...) */
  apiKey: string;
  /** Paymos Merchant API secret */
  apiSecret: string;
  /** Paymos Project ID (UUID) used as default for invoice creation */
  projectId?: string;
  /** Paymos webhook signing secret (whsec_...) for X-Paymos-Signature verification */
  webhookSecret?: string;
  /** Optional API base URL (defaults to https://api.paymos.io) */
  baseUrl?: string;
  /** Optional request timeout in milliseconds */
  timeoutMs?: number;
}

export interface PaymosWebhookHeaders {
  "x-webhook-signature"?: string | string[];
  "x-paymos-signature"?: string | string[];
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

  return {
    apiKey,
    apiSecret,
    projectId: projectId || undefined,
    webhookSecret: webhookSecret || undefined,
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
    const lower = k.toLowerCase();
    if (lower === "x-webhook-signature" || lower === "x-paymos-signature") {
      const val = firstHeader(v).trim();
      if (val) {
        return val;
      }
    }
  }
  return "";
}

/**
 * Verify an incoming Paymos webhook request from raw body and headers using `WebhookVerifier`.
 */
export function verifyPaymosNuxtWebhook(
  rawBody: string | Buffer,
  headers: PaymosWebhookHeaders,
  webhookSecret?: string,
  toleranceSeconds?: number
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
  return verifier.verify(signatureHeader, rawBody);
}

/**
 * Verify and parse a typed Paymos webhook event in Nitro handlers.
 */
export function parsePaymosNuxtWebhook<T = unknown>(
  rawBody: string | Buffer,
  headers: PaymosWebhookHeaders,
  webhookSecret?: string,
  toleranceSeconds?: number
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
  return verifier.constructEvent<T>(signatureHeader, rawBody);
}

export { Paymos, WebhookVerifier, type Invoice, type WebhookEvent, type NetworkCode };
