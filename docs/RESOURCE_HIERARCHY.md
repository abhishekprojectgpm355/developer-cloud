# Resource Hierarchy

Canonical ownership model:
- `User` (Account) -> `WorkspaceMember` -> `Workspace`
- `Workspace` -> `Project` -> `Environment` -> `Resource`
- `Resource` -> `DatabaseInstance`, `StorageBucket`, `AuthInstance`, `StaticSite`, `ContainerApplication`, `CacheInstance`, `MessageQueue`, `ScheduledJob`, `Secret`

Every canonical hierarchical query (`CanonicalHierarchyController`) resolves `workspace -> project -> environment -> resource` and rejects cross-workspace or cross-environment child references with HTTP `404`.
