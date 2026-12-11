# Sprint 43B Executable Linux Staging Acceptance Plan

To be executed **only** after provisioning an Ubuntu 24.04 LTS staging host and explicit owner authorization:

1. **Host Prerequisite Validation:** Run `deploy/linux/sprint43-staging-handover.sh` (verify Ubuntu 24.04 LTS, >= 16 GiB RAM, >= 160 GB NVMe, `docker`, `runsc`, `restic`, `syft`, `trivy`).
2. **Secure OS & Firewall Setup:** Restrict public ingress to `80/443`; block public access to PostgreSQL, Valkey, SeaweedFS, Registry, agents, and metrics.
3. **Production Packaging & Deployment:** `pnpm install --frozen-lockfile`, `prisma migrate deploy`, immutable `@sha256:...` image builds.
4. **Runtime Image SBOM & CVE Scan:** Run `syft` (SPDX/CycloneDX) and `trivy image --severity CRITICAL,HIGH` on built runtime images.
5. **License Qualification:** Review OS packages and Linux native binaries (`@img/sharp-linux-x64`, etc.).
6. **`gVisor` (`runsc`) Qualification:** Execute untrusted container workload isolation tests (network/FS/metadata/Docker-socket denial, cgroup limits). Keep `ALLOW_UNTRUSTED_PUBLIC_WORKLOADS=false` until all checks pass.
7. **Public DNS & ACME TLS:** Verify TXT ownership challenge and publicly trusted Let's Encrypt/ACME certificates.
8. **Real SMTP & App Auth:** Verify disposable user email verification & password recovery over production SMTP.
9. **Offsite Encrypted Backups & Multi-Service DR Drill:** Execute `restic` offsite backup, isolated restore of control-plane + customer DB + object storage + auth, and measure actual RPO & RTO.
10. **Admin MFA & Controlled Beta Onboarding:** Enforce `ADMIN_MFA_ENFORCED=true`, onboard disposable beta user, confirm paid plans stay `DRAFT` and real payments disabled.
11. **Private Beta Release Decision:** Present evidence for explicit owner sign-off.
