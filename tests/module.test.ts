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
        apiKey: "pm_test_key_123",
        apiSecret: "pm_test_secret_456",
        projectId: "proj_001",
        webhookSecret: "whsec_test_789",
        environment: "sandbox",
      },
      nuxt
    );

    expect(nuxt.options.runtimeConfig.paymos).toEqual({
      apiKey: "pm_test_key_123",
      apiSecret: "pm_test_secret_456",
      projectId: "proj_001",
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
      data: { invoice_id: "inv_123" },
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
});
