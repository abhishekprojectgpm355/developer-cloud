# API Architecture

Canonical versioned routes under `/api/v1`:
- `GET /api/v1/platform/endpoints` — Public-safe configured platform origins
- `GET /api/v1/workspaces/:workspaceId/projects/:projectId/environments/:environmentId`
- `GET /api/v1/workspaces/:workspaceId/projects/:projectId/environments/:environmentId/resources`
- `GET /api/v1/workspaces/:workspaceId/projects/:projectId/environments/:environmentId/resources/:resourceId`
- `GET /api/v1/workspaces/:workspaceId/projects/:projectId/environments/:environmentId/databases/:databaseId`
- `GET /api/v1/workspaces/:workspaceId/projects/:projectId/environments/:environmentId/storage/:bucketId`
- `GET /api/v1/workspaces/:workspaceId/projects/:projectId/environments/:environmentId/:collection` (`auth|static-hosting|applications|queues|schedules|cache|secrets`)
