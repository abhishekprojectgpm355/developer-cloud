# Credential Architecture

- **API Keys (`DeveloperApiKey`):** Cryptographically random tokens stored as SHA-256 hashes at rest, with masked prefixes, workspace/project/environment scopes, expiration, revocation, and audit logging.
- **Secrets Manager (`Secret` / `SecretVersion`):** AES-256-GCM encrypted with unique nonces, versioned rotation, revocation, and access audit (`SecretAccessLog`).
- **Database & Auth Credentials:** Encrypted at rest (`CUSTOMER_CREDENTIAL_ENCRYPTION_KEY`) and excluded from ordinary list DTOs.
