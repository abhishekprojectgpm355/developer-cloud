# Production Resource Limits & Accounting

- **Customer Plan Entitlements vs Physical Capacity:** `FREE` plan limits remain separate from `PlatformCapacityConfig` and `WorkspaceEntitlementOverride`s. `AdminService.updateCapacityConfig` enforces `maxGlobalMemoryMb <= PHYSICAL_MEMORY_MB` when configured.
- **Application & Worker Accounting:** Both `WEB_SERVICE` and `BACKGROUND_WORKER` workloads consume `CONTAINER_APP` slots, CPU (`cpuMillicoresLimit`), and memory (`memoryMbLimit`) reservations atomically; failed provisioning releases eligible reservations.
- **Logical vs Physical Enforcement:** Container CPU/memory/PID/tmpfs limits are enforced by Docker/cgroups (`--memory`, `--cpus`, `--pids-limit`, `--tmpfs`), whereas database storage/memory and object storage bucket quotas are logical accounting controls until Linux filesystem/XFS quotas are qualified.
