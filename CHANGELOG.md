# Changelog

## [Unreleased]

## [1.0.3] - 2027-01-01

- fix(plugins): enable npm OIDC trusted publishing across 28 npm packages [release:patch]
- ci(plugins): add npm OIDC publish workflows for 28 live npm packages

## [1.0.2] - 2026-12-30

- fix(plugins,sdks): harden webhook env parity, retry storms, SSRF, redirects & release scripts (Waves 3-10)

## 1.0.0 (2026-12-06)

- Initial release of `@paymos/nuxt` for Nuxt 3 and Nuxt 4.
- Registers isolated private/public `runtimeConfig.paymos` without leaking API keys or secrets to the browser.
- Provides Nitro server helpers (`usePaymosServerClient`, `createPaymosCheckout`, `verifyPaymosNuxtWebhook`) powered by `@paymos/sdk`.
