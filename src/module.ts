import { DEFAULT_PAYMOS_BASE_URL } from "./server";

export interface PaymosNuxtModuleOptions {
  /** Paymos Merchant API key (overrideable at runtime via NUXT_PAYMOS_API_KEY) */
  apiKey?: string;
  /** Paymos Merchant API secret (overrideable at runtime via NUXT_PAYMOS_API_SECRET) */
  apiSecret?: string;
  /** Default Paymos Project ID (overrideable via NUXT_PAYMOS_PROJECT_ID) */
  projectId?: string;
  /** Paymos webhook signing secret (overrideable via NUXT_PAYMOS_WEBHOOK_SECRET) */
  webhookSecret?: string;
  /** Paymos API base URL (defaults to https://api.paymos.io) */
  baseUrl?: string;
  /** Target environment exposed to public runtimeConfig */
  environment?: "live" | "sandbox";
}

export interface NuxtLike {
  options: {
    runtimeConfig: {
      paymos?: Record<string, unknown>;
      public: {
        paymos?: Record<string, unknown>;
        [key: string]: unknown;
      };
      [key: string]: unknown;
    };
  };
}

export interface NuxtModuleMeta {
  name: string;
  configKey: string;
  compatibility: {
    nuxt: string;
  };
}

export interface PaymosNuxtModule {
  (inlineOptions: Partial<PaymosNuxtModuleOptions>, nuxt: NuxtLike): void;
  meta: NuxtModuleMeta;
  getMeta: () => NuxtModuleMeta;
  defaults: Required<Pick<PaymosNuxtModuleOptions, "baseUrl" | "environment">> & PaymosNuxtModuleOptions;
}

const MODULE_META: NuxtModuleMeta = {
  name: "@paymos/nuxt",
  configKey: "paymos",
  compatibility: {
    nuxt: ">=3.0.0",
  },
};

const MODULE_DEFAULTS: PaymosNuxtModule["defaults"] = {
  apiKey: "",
  apiSecret: "",
  projectId: "",
  webhookSecret: "",
  baseUrl: DEFAULT_PAYMOS_BASE_URL,
  environment: "live",
};

/**
 * Official Nuxt 3 / Nuxt 4 module for Paymos non-custodial stablecoin payments.
 *
 * Registers private server runtimeConfig (`runtimeConfig.paymos`) and safe public
 * runtimeConfig (`runtimeConfig.public.paymos`) without leaking secrets to the client bundle.
 */
const paymosNuxtModule: PaymosNuxtModule = Object.assign(
  function setupPaymosNuxtModule(inlineOptions: Partial<PaymosNuxtModuleOptions> = {}, nuxt: NuxtLike): void {
    const merged = {
      ...MODULE_DEFAULTS,
      ...inlineOptions,
    };

    const existingPrivate = (nuxt.options.runtimeConfig.paymos ?? {}) as Record<string, unknown>;
    const existingPublic = (nuxt.options.runtimeConfig.public.paymos ?? {}) as Record<string, unknown>;

    nuxt.options.runtimeConfig.paymos = {
      apiKey: existingPrivate.apiKey ?? merged.apiKey ?? "",
      apiSecret: existingPrivate.apiSecret ?? merged.apiSecret ?? "",
      projectId: existingPrivate.projectId ?? merged.projectId ?? "",
      webhookSecret: existingPrivate.webhookSecret ?? merged.webhookSecret ?? "",
      baseUrl: existingPrivate.baseUrl ?? merged.baseUrl ?? DEFAULT_PAYMOS_BASE_URL,
    };

    // Never expose apiKey, apiSecret, or webhookSecret in public runtimeConfig
    nuxt.options.runtimeConfig.public.paymos = {
      baseUrl: existingPublic.baseUrl ?? merged.baseUrl ?? DEFAULT_PAYMOS_BASE_URL,
      environment: existingPublic.environment ?? merged.environment ?? "live",
    };
  },
  {
    meta: MODULE_META,
    getMeta: () => MODULE_META,
    defaults: MODULE_DEFAULTS,
  }
);

export default paymosNuxtModule;
export {
  DEFAULT_PAYMOS_BASE_URL,
  Paymos,
  WebhookVerifier,
  usePaymosServerClient,
  createPaymosCheckout,
  verifyPaymosNuxtWebhook,
  parsePaymosNuxtWebhook,
  type PaymosServerConfig,
  type PaymosWebhookHeaders,
  type CreateCheckoutInput,
  type CheckoutResult,
  type Invoice,
  type WebhookEvent,
  type NetworkCode,
} from "./server";
