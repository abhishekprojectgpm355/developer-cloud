# Payment Integration

## Provider Boundary

`apps/api/src/billing/payment-provider.boundary.ts` defines `PaymentProviderAdapter`:

- `DisabledPaymentProviderAdapter` (`NONE`): The default. Sandbox payments require `SIMULATED_PAYMENTS_ENABLED=true` or `BILLING_SANDBOX_ADAPTER_ENABLED=true` in local development and a `PAYMENT_SANDBOX_WEBHOOK_SECRET` of at least 32 characters. Setting either flag to `false` disables sandbox payments. Both `PLATFORM_RELEASE_MODE=production` and `NODE_ENV=production` disable the adapter regardless of the flags.
- `LocalSandboxPaymentProviderAdapter` (`SIMULATED_LOCAL`): Deterministic local/sandbox checkout & HMAC-SHA256 webhook verification. **Strictly rejected** when `PLATFORM_RELEASE_MODE=production`.

## Webhook Security (`POST /api/v1/billing/webhooks/:provider`)

1. Validates `x-devcloud-webhook-signature` (HMAC-SHA256 using `timingSafeEqual`) and `x-devcloud-webhook-timestamp` within a 300-second replay window.
2. Persists `(provider, eventId)` in `PaymentWebhookEvent` with a unique constraint (`P2002` duplicate events are acknowledged idempotently without double-crediting).
3. Subscriptions activate **only** upon verified webhook settlement, never from unverified browser redirect callbacks.
