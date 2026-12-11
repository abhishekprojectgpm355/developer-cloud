# Routing Architecture

## Canonical Nested Console Routes
- `/workspaces/[workspace]` — Workspace Overview (projects, members, billing, audit)
- `/workspaces/[workspace]/projects/[project]` — Project Overview (environments, API keys)
- `/workspaces/[workspace]/projects/[project]/environments/[environment]` — Environment Overview (scoped resources)
- `/workspaces/[workspace]/projects/[project]/environments/[environment]/databases/[database]/{overview,connection,tables,sql-editor,backups,metrics,settings}`
- `/workspaces/[workspace]/projects/[project]/environments/[environment]/storage/[bucket]`

All existing `/dashboard/*` routes remain preserved for backward compatibility and deep links.
