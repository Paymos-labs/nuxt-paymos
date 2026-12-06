# @paymos/nuxt

Official [Paymos](https://paymos.io) non-custodial stablecoin payment module for **Nuxt 3** and **Nuxt 4**.

Accept **USDT, USDC, USD1, DAI, and gold-backed XAUT** across **13 blockchain networks** (TRON, Ethereum, Polygon, Arbitrum, Optimism, Base, BNB Smart Chain, Avalanche, Solana, TON, and more) with 0% chargeback risk and HMAC-SHA256 verified webhooks.

- Website: [paymos.io](https://paymos.io)
- Documentation: [paymos.io/docs/overview](https://paymos.io/docs/overview)
- Server SDK Docs: [paymos.io/docs/server-sdks](https://paymos.io/docs/server-sdks)

## Features

- Typed private `runtimeConfig.paymos` (server-only) and safe `runtimeConfig.public.paymos` — API keys and secrets are never leaked to the client bundle.
- Nitro server helpers: `usePaymosServerClient()`, `createPaymosCheckout()`, `verifyPaymosNuxtWebhook()`, and `parsePaymosNuxtWebhook()`.
- Built on the official [`@paymos/sdk`](https://www.npmjs.com/package/@paymos/sdk) with `WebhookVerifier`.

## Installation

```bash
npm install @paymos/nuxt @paymos/sdk
```

## Configuration

Add `@paymos/nuxt` to your `nuxt.config.ts`:

```ts
export default defineNuxtConfig({
  modules: ['@paymos/nuxt'],
  paymos: {
    environment: 'live',
  },
})
```

Configure server credentials via environment variables:

```env
NUXT_PAYMOS_API_KEY=pm_live_...
NUXT_PAYMOS_API_SECRET=...
NUXT_PAYMOS_PROJECT_ID=...
NUXT_PAYMOS_WEBHOOK_SECRET=whsec_...
```

## Usage

### Create a Hosted Stablecoin Checkout (`server/api/checkout.post.ts`)

```ts
import { createPaymosCheckout } from '@paymos/nuxt/server'

export default defineEventHandler(async (event) => {
  const config = useRuntimeConfig(event)
  const body = await readBody<{ amount: string; orderId: string }>(event)

  return await createPaymosCheckout(
    {
      amount: body.amount,
      currency: 'USD',
      externalOrderId: body.orderId,
    },
    config.paymos
  )
})
```

### Verify Incoming Webhooks (`server/api/paymos/webhook.post.ts`)

```ts
import { parsePaymosNuxtWebhook } from '@paymos/nuxt/server'

export default defineEventHandler(async (event) => {
  const config = useRuntimeConfig(event)
  const rawBody = (await readRawBody(event, 'utf8')) ?? ''
  const headers = getHeaders(event)

  const webhookEvent = parsePaymosNuxtWebhook(rawBody, headers, config.paymos.webhookSecret)
  return { ok: true, eventType: webhookEvent.eventType }
})
```

## License

MIT — © 2026 Paymos Labs
