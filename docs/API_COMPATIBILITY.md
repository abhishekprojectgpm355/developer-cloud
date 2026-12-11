# API Compatibility

All legacy workspace-scoped endpoints (`/api/v1/workspaces/:workspaceId/databases`, `/storage`, `/resources`, `/billing/*`, `/support/*`) remain active and invoke the exact same authorized backend services as the canonical hierarchical routes. `@cloud/sdk` and `@cloud/cli` remain 100% compatible without breaking changes.
