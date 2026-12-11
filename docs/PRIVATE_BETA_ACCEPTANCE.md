# Private Beta Acceptance Criteria

Private beta requires closing all Linux infrastructure and external service blockers carried forward from Sprint 42:
1. Physical Ubuntu 24.04 LTS staging deployment & firewall verification.
2. `gVisor` (`runsc`) live runtime qualification on Linux.
3. Offsite `restic` backup + full isolated multi-service DR restore drill.
4. Runtime container image SBOM (`syft`) and CVE scan (`trivy`).
5. Real SMTP transactional email delivery & public ACME TLS certificates.
6. Legal counsel review of `/legal` draft policies and owner approval before publishing paid plans.
