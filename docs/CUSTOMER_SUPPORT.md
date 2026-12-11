# Customer Support

Implemented via `SupportTicket` and `SupportTicketMessage` (`apps/api/src/support/`):
- **Workspace Scoping:** `GET/POST /api/v1/workspaces/:workspaceId/support/tickets` and `/messages` enforce `WorkspaceAuthzService.requireMembership`, rejecting cross-workspace access.
- **Rate Limiting & Bounds:** Valkey rate limit (`10` tickets/hour/user), bounded subject (`5–140` chars) and body (`10–4000` chars), and explicit secret-omission warning.
- **Admin Management:** `GET /api/v1/admin/support/tickets` and `POST /api/v1/admin/support/tickets/:ticketId/reply` protected by `PlatformAdminGuard` with audit logging.
