# Changelog

## 1.0.0 (2026-12-06)

- Initial release of `@paymos/nuxt` for Nuxt 3 and Nuxt 4.
- Registers isolated private/public `runtimeConfig.paymos` without leaking API keys or secrets to the browser.
- Provides Nitro server helpers (`usePaymosServerClient`, `createPaymosCheckout`, `verifyPaymosNuxtWebhook`) powered by `@paymos/sdk`.
