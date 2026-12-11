# Disaster Recovery

`PlatformBackupService` (`apps/api/src/reliability/platform-backup.service.ts`) implements a resumable, auditable 15-stage `DisasterRecoveryRun` workflow:

1. Validate recovery host prerequisites
2. Validate required software and configuration versions
3. Validate backup manifests and integrity
4. Validate required recovery keys
5. Restore control-plane database to an isolated target
6. Restore required customer service data
7. Restore object storage and authentication state
8. Restore required registry and deployment artifacts
9. Reconstruct runtime and routing configuration
10. Reconcile resources
11. Validate service readiness
12. Validate authorization and tenant boundaries
13. Validate application data integrity
14. Resume background processing safely
15. Record recovery results

`PRODUCTION_RECOVERY` is blocked on non-production hosts and requires explicit `confirmProductionRecovery: true`.
