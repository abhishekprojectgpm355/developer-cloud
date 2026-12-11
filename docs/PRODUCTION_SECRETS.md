# Production Secrets Manager

- **Encryption & Storage:** AES-256-GCM encryption (`SECRETS_MANAGER_ENCRYPTION_KEY`) with versioned `SecretVersion` records (`keyVersion`, `checksumSha256`) and immutable `SecretAccessLog` entries.
- **Lifecycle & Rotation:** Create secrets, create versions, rotate (`POST /secrets/:secretId/rotate` generating a 32-byte URL-safe secret or accepting a provided value, marking unpinned `SecretBinding`s `redeployRequired: true`), retrieve authorized versions, bind to containers, and revoke.
- **Runtime Consistency:** Revoked secrets fail closed on deployment, start, restart, and rollback (`resolveAppEnvWithRefs`); plaintext values are never stored in `envSnapshotJson`, logs, or diagnostics.
- **Pending Production Qualification:** External OpenBao/KMS backend integration and customer-key rotation drills remain in the commercial launch backlog.
