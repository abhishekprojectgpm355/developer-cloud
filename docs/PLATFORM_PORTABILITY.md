# Platform Portability

- Removed hardcoded Windows backup paths from `apps/api/src/databases/databases.service.ts` and `apps/api/src/reliability/backup-destination.boundary.ts` using `path.resolve(process.cwd(), ...)`.
- Centralized environment-driven public/private endpoint resolution in `apps/api/src/config/platform-urls.ts`.
- Windows-specific scripts remain isolated under `scripts/*.ps1`, while Linux staging scripts reside under `deploy/linux/*.sh`.
