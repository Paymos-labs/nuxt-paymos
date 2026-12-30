import { createHmac } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import type { Invoice } from "@paymos/sdk";
import paymosModule, {
  createPaymosCheckout,
  parsePaymosNuxtWebhook,
  usePaymosServerClient,
  verifyPaymosNuxtWebhook,
  type NuxtLike,
} from "../src/module";

function buildSignatureHeader(secret: string, body: string, timestamp = Math.floor(Date.now() / 1000)): string {
  const sig = createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex");
  return `t=${timestamp},v1=${sig}`;
}

describe("@paymos/nuxt module", () => {
  it("exposes standard Nuxt module metadata for Nuxt 3 and 4", () => {
    expect(paymosModule.meta.name).toBe("@paymos/nuxt");
    expect(paymosModule.meta.configKey).toBe("paymos");
    expect(paymosModule.meta.compatibility.nuxt).toBe(">=3.0.0");
    expect(paymosModule.getMeta()).toEqual(paymosModule.meta);
  });

  it("wires private and public runtimeConfig without leaking secrets", () => {
    const nuxt: NuxtLike = {
      options: {
        runtimeConfig: {
          public: {},
        },
      },
    };

    paymosModule(
      {
        apiKey: "pk_test_key_123",
        apiSecret: "sk_test_secret_456",
        projectId: "prj_001",
        webhookSecret: "whsec_test_789",
        environment: "sandbox",
      },
      nuxt
    );

    expect(nuxt.options.runtimeConfig.paymos).toEqual({
      apiKey: "pk_test_key_123",
      apiSecret: "sk_test_secret_456",
      projectId: "prj_001",
      webhookSecret: "whsec_test_789",
      baseUrl: "https://api.paymos.io",
    });

    expect(nuxt.options.runtimeConfig.public.paymos).toEqual({
      baseUrl: "https://api.paymos.io",
      environment: "sandbox",
    });
    expect("apiKey" in (nuxt.options.runtimeConfig.public.paymos ?? {})).toBe(false);
    expect("apiSecret" in (nuxt.options.runtimeConfig.public.paymos ?? {})).toBe(false);
    expect("webhookSecret" in (nuxt.options.runtimeConfig.public.paymos ?? {})).toBe(false);
  });

  it("throws when creating a server client without credentials", () => {
    expect(() => usePaymosServerClient({ apiKey: "", apiSecret: "" })).toThrow(/requires apiKey and apiSecret/i);
  });

  it("creates checkout invoice using canonical invoiceId and paymentUrl fields", async () => {
    const mockInvoice = {
      invoiceId: "inv_01JTEST123",
      paymentUrl: "https://pay.paymos.io/inv_01JTEST123",
      status: "awaiting_payment",
      order: {
        externalId: "order-1001",
        amount: "49.99",
        currency: "USD",
      },
    } as Invoice;

    const create = vi.fn().mockResolvedValue(mockInvoice);

    const result = await createPaymosCheckout(
      {
        projectId: "proj_001",
        amount: "49.99",
        currency: "usd",
        externalOrderId: "order-1001",
      },
      undefined,
      { invoices: { create } }
    );

    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId: "proj_001",
        amount: "49.99",
        currency: "USD",
        externalOrderId: "order-1001",
      })
    );
    expect(result).toEqual({
      invoiceId: "inv_01JTEST123",
      paymentUrl: "https://pay.paymos.io/inv_01JTEST123",
      status: "awaiting_payment",
      amount: "49.99",
      currency: "USD",
    });
  });

  it("rejects incomplete invoice response missing invoiceId or paymentUrl", async () => {
    const create = vi.fn().mockResolvedValue({ status: "awaiting_payment" } as unknown as Invoice);
    await expect(
      createPaymosCheckout({ projectId: "proj_001", amount: "10.00" }, undefined, { invoices: { create } })
    ).rejects.toThrow(/incomplete checkout response/i);
  });

  it("verifies valid X-Webhook-Signature webhook and rejects tampered payload", () => {
    const secret = "whsec_test_nuxt_secret";
    const body = JSON.stringify({
      event_id: "evt_001",
      event_type: "invoice.paid",
      version: 1,
      occurred_at: Math.floor(Date.now() / 1000),
      data: { invoice_id: "inv_123", is_test: true },
    });
    const header = buildSignatureHeader(secret, body);

    expect(verifyPaymosNuxtWebhook(body, { "X-Webhook-Signature": header }, secret)).toBe(true);

    const parsed = parsePaymosNuxtWebhook<{ invoiceId: string }>(body, { "x-webhook-signature": header }, secret);
    expect(parsed.eventType).toBe("invoice.paid");
    expect(parsed.data.invoiceId).toBe("inv_123");

    expect(
      verifyPaymosNuxtWebhook(body.replace("inv_123", "inv_tampered"), { "X-Webhook-Signature": header }, secret)
    ).toBe(false);
  });

  it("returns false when webhook headers or secret are missing", () => {
    expect(verifyPaymosNuxtWebhook("{}", {}, "")).toBe(false);
    expect(verifyPaymosNuxtWebhook("{}", {}, "whsec_test")).toBe(false);
  });

  it("enforces whsec_live_/whsec_test_ parity and strict boolean data.is_test while preserving helper contracts (R10-A5-02)", () => {
    const now = Math.floor(Date.now() / 1000);
    const liveSecret = "whsec_live_nuxt_1";
    const testSecret = "whsec_test_nuxt_1";
    const genericSecret = "whsec_generic_nuxt_1";

    // usePaymosServerClient rejects conflicting apiKey vs webhookSecret prefix
    expect(() =>
      usePaymosServerClient({
        apiKey: "pk_live_nuxt_1",
        apiSecret: "sk_live_nuxt_1",
        webhookSecret: testSecret,
      })
    ).toThrow(/environment_mismatch/);

    const makeSigned = (secret: string, data: Record<string, unknown>) => {
      const body = JSON.stringify({
        event_id: "evt_nuxt_env_1",
        event_type: "invoice.paid",
        version: 1,
        occurred_at: now,
        data,
      });
      return { body, headers: { "x-webhook-signature": buildSignatureHeader(secret, body, now) } };
    };

    // Valid live event passes both verify (boolean true) and parse
    const validLive = makeSigned(liveSecret, { invoice_id: "inv_live", is_test: false });
    expect(
      verifyPaymosNuxtWebhook(validLive.body, validLive.headers, liveSecret, 300, {
        apiKey: "pk_live_nuxt_1",
        nowSeconds: now,
      })
    ).toBe(true);
    expect(
      parsePaymosNuxtWebhook(validLive.body, validLive.headers, liveSecret, 300, {
        apiKey: "pk_live_nuxt_1",
        nowSeconds: now,
      }).eventId
    ).toBe("evt_nuxt_env_1");

    // Generic unprefixed whsec_* works when apiKey/environment matches data.is_test
    const validGenericSandbox = makeSigned(genericSecret, { invoice_id: "inv_sbx", is_test: true });
    expect(
      verifyPaymosNuxtWebhook(validGenericSandbox.body, validGenericSandbox.headers, genericSecret, 300, {
        apiKey: "pk_test_nuxt_1",
        nowSeconds: now,
      })
    ).toBe(true);

    // Standalone unprefixed whsec_* without apiKey/environment retains compatibility
    const standaloneGeneric = makeSigned(genericSecret, { invoice_id: "inv_standalone" });
    expect(
      verifyPaymosNuxtWebhook(standaloneGeneric.body, standaloneGeneric.headers, genericSecret, 300, {
        nowSeconds: now,
      })
    ).toBe(true);

    // Secret prefix mismatch: pk_live_ + whsec_test_ -> verify returns false, parse throws 403 environment_mismatch
    const mismatchPrefix = makeSigned(testSecret, { invoice_id: "inv_1", is_test: false });
    expect(
      verifyPaymosNuxtWebhook(mismatchPrefix.body, mismatchPrefix.headers, testSecret, 300, {
        apiKey: "pk_live_nuxt_1",
        nowSeconds: now,
      })
    ).toBe(false);
    try {
      parsePaymosNuxtWebhook(mismatchPrefix.body, mismatchPrefix.headers, testSecret, 300, {
        apiKey: "pk_live_nuxt_1",
        nowSeconds: now,
      });
      expect.unreachable("expected parsePaymosNuxtWebhook to throw on prefix mismatch");
    } catch (err) {
      const e = err as Error & { code?: string; statusCode?: number };
      expect(e.code).toBe("environment_mismatch");
      expect(e.statusCode).toBe(403);
    }

    // Cross-env is_test: true, missing is_test, and non-boolean is_test on whsec_live_ -> verify=false, parse throws 403
    for (const badData of [
      { invoice_id: "inv_1", is_test: true },
      { invoice_id: "inv_1" },
      { invoice_id: "inv_1", is_test: "false" },
      { invoice_id: "inv_1", is_test: 0 },
      { invoice_id: "inv_1", is_test: null },
    ]) {
      const bad = makeSigned(liveSecret, badData);
      expect(
        verifyPaymosNuxtWebhook(bad.body, bad.headers, liveSecret, 300, { nowSeconds: now })
      ).toBe(false);
      expect(() =>
        parsePaymosNuxtWebhook(bad.body, bad.headers, liveSecret, 300, { nowSeconds: now })
      ).toThrow(/environment_mismatch/);
    }
  });
});
