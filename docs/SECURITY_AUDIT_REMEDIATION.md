# Developer Cloud security review

## Scope and verification

The Cloudflare security-audit planner identified 59 units across 476 files. This review covered the platform session and admin MFA lifecycle, API-key and workspace authorization, auth ingress, beta admission, sandbox billing, build-agent intake, archive extraction, and production web-to-API configuration. Three independent source reviewers checked those boundaries. Coverage did not include every planner unit or all deployment-specific controls.

The production dependency advisory check returned zero advisories for 379 reported dependencies. Advisory results describe known issues reported by the registry at scan time. TypeScript checks covered the API, web, build agent, and provisioning packages. Runtime regression tests and deployment validation require an isolated environment. The Docker Linux engine was unavailable on this host during the review.

## Remediations

| Surface | Change |
| --- | --- |
| Platform sessions | Store sessions in PostgreSQL, the same store used for administrative revocation. Revoke sessions on password reset. Suspended users cannot create new sessions, and account status lookup failures block requests. |
| Platform admins | Bind MFA proof to the current session. Apply exemptions only to specific handlers. Keep enrolled factors from being overwritten through initial setup. Reserve attempts before verification and consume TOTP windows and recovery codes atomically. Protect owner session revocation and restoration from lower roles. |
| Tenant APIs | Deny workspace-wide routes to project- or environment-scoped keys unless the route establishes the required scope. Limit workspace discovery to the key's bound workspace and require a browser session for workspace creation. Match policy to route casing. Check browser request origins on session-authenticated writes and enforce workspace suspension for those writes. |
| Auth details | Return only named identity-provider metadata fields in the environment Auth endpoint. |
| Edge and authentication ingress | Cap auth request bodies at 64 KiB and keep the JSON API limit. Restrict the runtime gateway source check to parsed private, loopback, or link-local ranges. Supply the API origin in the production web runtime. |
| Beta admission | Enforce registration controls during signup and bind invite redemption to the authenticated, verified email. Consume each invitation once. |
| Sandbox payments | Use the configured provider and require a strong explicit signing secret. Match successful events to their checkout and prevent duplicate invoice credit or a late failure from undoing a completed checkout. |
| Build inputs | Reserve the build slot before reading the upload and hold it through cleanup. Require a strong token for production or non-loopback binding. Limit ZIP entry count, path depth, and naming collisions. |

## Rollout notes

- Existing Valkey-only sessions will require a fresh sign-in after the API upgrade. Deploy the API and web MFA changes together.
- Scoped API keys must use routes that carry the relevant project and environment in the URL. Review any automation using the older workspace-wide service endpoints with scoped keys.
- Invite-only mode blocks self-service signup. Invite redemption currently requires an existing verified account. Public invite-backed account creation needs a separate enrollment flow.
- Sandbox webhooks require a unique PAYMENT_SANDBOX_WEBHOOK_SECRET of at least 32 characters.
- Validate production proxy forwarding headers, session cookie behavior, and gateway network exposure in the actual deployment. Keep previously shared local administrator credentials out of production.

## Follow-up source review

Three reviewers traced runtime isolation, data services, and delivery automation using Cloudflare security-audit skill revision b76cf16. This pass added the following source remediations to the earlier findings.

| Surface | Change |
| --- | --- |
| Runtime agent | Validate Docker mount paths before constructing arguments. Run health probes without passing tenant paths through a shell. Reject container command overrides at the API and runtime boundaries and keep raw Docker creation errors out of API responses. |
| SQL Studio | Use PostgreSQL's extended protocol for user-supplied statements. Limit CSV query rows with a server cursor and discard connections used for arbitrary SQL. Release per-database concurrency slots when connection setup fails. |
| Object storage | Verify upload ownership and state before removing staged data. Claim part writes and finalization atomically. Route finalization through the regular quota-checked upload path. Cap concurrent staged uploads per workspace, remove expired idle uploads on new upload initialization, and remove the default signing secret. |
| CI/CD and static hosting | Require production approval, enforce project and environment consistency, and publish only to a bound site. Use transactional approval decisions and conditional cancellation, preserving a distinction between waiting and executing runs. Require a workspace owner or administrator for direct production site mutations. |
| Managed Git | Keep repository writes out of Git metadata and linked paths. Pass file names as literal pathspecs and reject option-like refs. |
| Provisioning worker | Renew an in-flight operation lease and verify attempt ownership before committing results, so stale attempts cannot overwrite the current database state. |
| External identity providers | Require exact operator-approved origins for new or edited custom OIDC endpoints and reject non-public address ranges during endpoint validation. |

### Still to validate

- After the Docker engine became available, three network-disabled tests passed for the mount path and OIDC validators. Full runtime-probe, SQL Studio, multipart quota, CI approval, and worker recovery integration tests remain pending.
- The allowlist covers saving custom OIDC providers. Review existing Keycloak configurations and restrict Keycloak egress at connection time. DNS validation at save time alone cannot control later DNS changes or redirects.
- Review stale multipart sessions left in a write or finalization state after a process interruption. Expired idle sessions are reclaimed on the next initialization in that workspace.
- The worker fence protects persisted state. Verify provider-side idempotency when a worker loses its database lease during an external operation.
- Production pipelines require a bound static site in the application's environment. Managed container workloads use the approved image's default command. The full set of 59 workflow units remains open.

## Identity delivery and proxy follow-up

- Authentication rate-limit identities now start with the socket peer. Forwarded addresses are accepted only through operator-configured AUTH_TRUSTED_PROXY_CIDRS, evaluated from the trusted side of the chain. The API overwrites the internal identity header before invoking Better Auth.
- Tenant SMTP now requires operator-approved APP_AUTH_SMTP_ALLOWED_ENDPOINTS and verified TLS. Connections use a validated public address while retaining hostname verification. SMTP handling validates envelope addresses, handles multiline server replies, and dot-stuffs message content. Generic resource reads omit SMTP configuration.
- Email request counters and recovery token consumption are atomic. Keycloak admin user paths validate each public identifier as one segment. Password resets now request revocation of existing Keycloak sessions and report partial completion if that operation fails. Already-issued JWTs still follow the realm's token expiry policy.
- API type checking and three network-isolated client-address tests passed. Production ingress forwarding and real SMTP/Keycloak delivery and session revocation still need an isolated integration run. Configure the exact proxy networks before deployment; otherwise requests behind the same proxy share its rate-limit bucket. The full Cloudflare plan remains incomplete.

## Public endpoints and download follow-up

| Surface | Change |
| --- | --- |
| Abuse reports | Validate input types, limit submissions to 5 per network identity and 100 platform-wide in each 10-minute counter window, and return only the acceptance indicator and ticket ID. Submission requires the Valkey limiter to be available. |
| Public status | Exclude internal actor identifiers from scheduled maintenance. Reuse successful snapshots for up to 10 seconds and share concurrent refreshes. Check the Valkey ping result, and disable redirects on HTTP health probes. |
| Container webhooks | Enforce workspace and owner controls before builds, atomically claim webhook delivery IDs, ignore unrelated signed events, and record the outcome. |
| Object downloads | Use the Node stream pipeline for authenticated, shared, and presigned downloads so interrupted transfers are closed and raw provider stream errors stay out of HTTP responses. |

Integration coverage for this pass remains pending for Valkey rate limiting, concurrent webhook dispatch, and download interruption through the reverse proxy.

## Object share credential lifecycle

Public managed shares and presigned downloads previously carried authority for a storage key. Uploading replacement content under that key could make the new object available through the original link. Newly issued links bind access to the object row ID and provider ETag. Downloads require the same identity in the database and condition the SeaweedFS read on the expected ETag. The API also checks the returned ETag before streaming data.

Previously issued managed and presigned links must be reissued after deployment. Objects without a provider ETag must be synchronized or uploaded again before sharing. The regression fixtures cover replaced object identities and ETags. SeaweedFS and reverse proxy integration verification remains pending.

Public links can be issued or redeemed only for ready buckets in active, unsuspended workspaces. Managed link redemption rechecks revocation and expiry in the same database operation that records access. A rejected redemption makes no provider read. Requests already authorized before a status change may finish. Unexpired links can work again after the workspace is restored if the object version remains available.

## Public authentication branding

Published logos and favicons require a ready, undeleted authentication resource in an active, unsuspended workspace. Asset lookup also requires the authentication instance's workspace ID. Public responses use `Cache-Control: no-store` so later requests check the current publication state. Previously cached responses may remain available until the old five-minute cache lifetime expires.

## Public dependency health probes

Public database readiness and Valkey requests share one in-flight check per dependency and reuse its result for one second per API instance. This prevents request volume from directly driving the number of backend checks. Probe errors report an unavailable dependency. Liveness continues to respond without contacting either dependency.

Two network-disabled container tests passed for concurrent callers, snapshot expiry, and error handling. The existing HTTP readiness test was updated for the one-second interval and remains pending in the full integration environment.

## Public endpoint discovery

Public URL discovery omits private connection settings and rejects URLs carrying credentials, query strings, or fragments. Production discovery uses HTTPS endpoints and the validated production routing domains. Local discovery uses explicit public settings or loopback defaults. Production startup errors for invalid issuer and routing domains omit the original configuration value.

The production startup guard also rejects credentials, query strings, fragments, and internal hosts in application and allowed origins and in the authentication issuer. Application and allowed origins must have no path beyond `/`. Validation reports the configuration field without printing the rejected URL.

## Runtime service gateway cleanup

The gateway cancels its upstream request on client disconnect and uses a stream pipeline for responses. Upstream failures after response headers close the downstream connection. Before headers, gateway errors retain their 502, 504, or 413 status and close the connection. Over-limit request bodies are unpiped before destroying the upstream request.

The gateway strips hop-by-hop headers and fields nominated by `Connection` from requests and responses. Client cookies and proxy identity headers are excluded from upstream requests. Ordinary HTTP headers such as `Authorization` and `Content-Type` still pass through.

Gateway rate limiting retains unexpired client counters when the 10,000-source table fills. New sources receive HTTP 429 until an entry expires. Expired entries are removed in order, so a request at capacity stops at the first live entry instead of scanning all entries. Rate windows use a monotonic clock.

Gateway routing now checks the same origin-form path it sends to the upstream service. It rejects ambiguous path segments and preserves query parameters and valid encoded segment bytes. The service and OIDC route allowlists still apply.

The runtime OIDC gateway forwards only provisioned tenant realm names (`dc-realm-…`). Discovery and signing keys accept GET or HEAD, and token exchange accepts POST. The Keycloak management realm and custom realm names are outside this gateway's allowlist.

The production runtime gateway binds to IPv4 loopback. Previously it listened on every interface of the API container, including its edge and data networks. The local Docker bridge route through `host.docker.internal` remains supported in development. Production deployments with a custom cross-container consumer must account for the loopback-only listener.

## API request body limits

The API rejects declared bodies above the existing 64 KiB authentication or 1 MiB JSON limits before buffering them. Streamed requests remain subject to byte counting. JSON media types are matched case-insensitively and include `application/*+json`. The parser releases buffered chunks when a client abandons the request.

Payment webhook signature verification requires the original nonempty request body. Invalid UTF-8 is rejected, and the controller no longer reconstructs signed content from parsed JSON.

Payment webhook retries can resume `RECEIVED` events when the signed payload matches the original. The settlement transaction claims the event conditionally and rolls the claim back on failure. Concurrent deliveries cannot both settle the same event. Completed events remain deduplicated. Existing events previously marked `FAILED` for a missing checkout require operational reconciliation. PostgreSQL-backed retry and concurrency tests remain pending.

If the linked invoice cannot be settled, the webhook now returns HTTP 409 and the transaction rolls back the checkout success and webhook claim. No ledger entry or plan update is made. Repeated deliveries of an already settled checkout still follow duplicate handling.

Subscription activation now requires the settled invoice to carry the plan version being activated. The assignment update checks that the pending version and subscription state have not changed during settlement. Manually issued plan-change invoices use the pending version's price and a plan-specific default invoice key. Renewal invoices continue to bill the active version. Plan-change invoices exclude ordinary period adjustments so those adjustments are applied only to the regular invoice.

A failed checkout can mark a subscription past due only when its invoice is still open and matches the active plan and current billing cycle. Failed upgrade attempts and stale invoices no longer move unrelated subscriptions into grace. The webhook transaction uses serializable isolation, and the renewal worker checks the recorded grace deadline and status before downgrading, so a stale worker snapshot cannot overwrite a recovered subscription.

Period-end cancellation checks that the assignment still matches the recorded subscription status and update timestamp before downgrading. The renewal worker claims the unchanged active assignment before issuing an invoice, then commits the billing period, invoice, and ledger entry together. It can reuse an open or paid invoice only if the workspace, plan version, and billing period match.

Custom checkout and subscription-change idempotency keys are bounded and stored with a workspace-specific derived value. Legacy request keys are looked up only within the caller's workspace. A checkout replay also requires the original invoice ID. PostgreSQL replay and concurrent-request tests remain pending.

New invoices always use the server-generated billing period key, including a pending plan version when applicable. Changing the client request key no longer creates another invoice for the same workspace, plan version, and period. The API and renewal worker recognize invoices issued under legacy custom keys, and the API returns the winning invoice when concurrent issuance hits the canonical unique key. Previously issued duplicate invoices still require reconciliation.

Sandbox checkout locks the owning invoice row while checking and creating a session. Concurrent requests reuse a matching, unexpired pending checkout even when they omit a request key. A different key supplied when reusing a pending checkout is not registered as an alias. Concurrent reuse of one registered key for different invoices returns a conflict. PostgreSQL row-lock and concurrency tests remain pending.

Sandbox payment events must carry a signed timestamp within the checkout lifetime and pass the webhook's existing replay window. Events outside the checkout lifetime cannot change payment, invoice, or subscription state. The signature parser also rejects fractional timestamps and non-object JSON payloads. Historical checkout records missing an expiry are ineligible for settlement.

Sandbox payments default to disabled. The adapter and its direct entry points require explicit local opt-in, and checkout creation requires the webhook signing secret. Either production environment marker keeps the adapter disabled. Production startup rejects attempts to enable either sandbox flag.

The commercial administrator overview returns only the fields declared by its dashboard client. Raw webhook bodies, invoice contact and tax snapshots, checkout URLs, and internal metadata are excluded. Newly received webhooks retain verification and replay metadata without storing the raw JSON. Historical raw bodies remain in the database and are excluded from the overview.

Invoice voiding checks the payment state in the same conditional update that performs the void. A settlement that wins the race cannot be overwritten, and repeated voids cannot add another reversal. Ledger adjustments accept only credit or debit adjustment types and positive integer minor units, and a linked invoice must belong to the selected workspace.
