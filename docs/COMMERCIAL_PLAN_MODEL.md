# Commercial Plan Model

Developer Cloud uses a versioned commercial plan catalog (`PlatformPlan` + `PlatformPlanVersion` + `PricingVersion` + `PricingRate`) backed by PostgreSQL.

## Current Plan Catalog

| Plan Code | Status | Monthly Base Price | Purchasable | Notes |
| --- | --- | --- | --- | --- |
| `FREE` | `ACTIVE` | `0` paise (INR 0.00) | Yes (Default) | Existing local limits preserved unchanged. |
| `DEVELOPER` | `DRAFT` | `29900` paise (INR 299.00) | No | Unpublished draft tier; requires owner release approval. |
| `PRO` | `DRAFT` | `79900` paise (INR 799.00) | No | Unpublished draft tier; requires owner release approval. |

## Governance & Immutability

- Plan versions (`PlatformPlanVersion`) and pricing versions (`PricingVersion`) are versioned and immutable once finalized/assigned.
- Publishing any paid plan (`DEVELOPER`, `PRO`) requires `PLATFORM_OWNER` role, `PLATFORM_PAID_PLANS_APPROVED=true`, and an audited reason (`PlatformAdminAuditEvent`).
- Physical platform capacity checks (`PlatformCapacityConfig`) remain strictly independent of workspace plan entitlements.
