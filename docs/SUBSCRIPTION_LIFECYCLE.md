# Subscription Lifecycle

Workspace subscriptions are stored in `WorkspacePlanAssignment` with history tracked in `WorkspacePlanHistory`.

## States

- `FREE`: Default non-billable plan.
- `PENDING_ACTIVATION`: Paid upgrade requested; awaiting verified payment webhook settlement.
- `PENDING_CHANGE`: Plan transition in progress.
- `ACTIVE`: Paid subscription active for current `billingCycleStart` → `billingCycleEnd`.
- `PAST_DUE`: Payment failure recorded via verified webhook; 7-day `gracePeriodEndsAt` without deleting resources.
- `CANCEL_AT_PERIOD_END`: Service preserved until `billingCycleEnd`; reverts to `FREE` at period boundary via `SubscriptionRenewalWorker`.
- `EXPIRED`, `CANCELED`, `SUSPENDED`: Terminal/suspended states.

## Safety Rules

- **Non-Destructive Downgrade Check:** `checkDowngradeEligibility` blocks downgrades if active resources exceed target plan limits, returning structured blockers without deleting or suspending resources.
- **Period-Boundary Renewal:** `SubscriptionRenewalWorker` uses an injectable clock (`now: Date`), a Valkey distributed lock (`worker:subscription-renewal:lock`), and invoice `idempotencyKey` (`inv:<workspaceId>:<periodStart>:<periodEnd>`) to prevent duplicate renewal invoices.
