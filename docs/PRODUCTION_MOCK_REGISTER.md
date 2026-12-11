# Production Mock Register

| Finding | Classification | Resolution |
| --- | --- | --- |
| `databases.service.ts:23` hardcoded `d:\developer-cloud\.data\db-backups` | Production-path defect | **FIXED:** Replaced with portable `resolve(process.cwd(), '.data', 'db-backups')`. |
| `backup-destination.boundary.ts:66` hardcoded `D:/developer-cloud/.backups` | Production-path defect | **FIXED:** Replaced with portable `path.resolve(process.cwd(), '.backups')`. |
| `payment-provider.boundary.ts` `SIMULATED_LOCAL` | Local development configuration / test fixture | Strictly rejected when `PLATFORM_RELEASE_MODE=production`. |
| `email-delivery.service.ts` `LOCAL_CAPTURE` | Isolated test fixture | Strictly rejected when `PLATFORM_RELEASE_MODE=production`. |
| `sql-editor.tsx` & `upload-manager.tsx` `Math.random()` | Client UI row ID only | Not used for security, credentials, or fake metrics. |
