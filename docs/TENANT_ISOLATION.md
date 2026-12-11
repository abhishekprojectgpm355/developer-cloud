# Tenant Isolation

Server-side authorization is enforced across all workspace-scoped controllers via `AuthGuard` + `WorkspaceAuthzService.requireMembership(userId, workspaceId, roles)`:
- Databases, Object Storage buckets/objects, App Auth instances, Static Sites, Container Apps, Workers, Secrets, Cache, Queues, Scheduled Jobs, Billing, and Support Tickets all verify workspace membership server-side.
- Cross-workspace access returns `404` (avoiding workspace ID enumeration) or `403`.
- Platform operational endpoints (`/admin/operations/*`, `/admin/billing/*`, `/admin/support/*`) require `PlatformAdminGuard` (and session-bound MFA when `ADMIN_MFA_ENFORCED=true` or `PLATFORM_RELEASE_MODE=production`).
