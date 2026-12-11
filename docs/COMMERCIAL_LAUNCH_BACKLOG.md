# Commercial Launch Backlog

The items below are explicitly **out of scope for local core completion** and must be completed before public commercial launch:

> **Sprint 44 Update:** Standardized canonical hierarchical API (`/api/v1/workspaces/:ws/projects/:proj/environments/:env/...`), canonical nested Next.js routes (`/workspaces/[workspace]/projects/[project]/environments/[environment]/databases/[database]/*` & `storage/[bucket]`), centralized URL/endpoint config (`/api/v1/platform/endpoints`), and removed hardcoded Windows backup paths from portable API services. Linux staging deployment (`Sprint 43B`), `runsc`, `syft`/`trivy` image scans, offsite `restic` DR drill, and external SMTP/ACME/payment setup remain pending.

1. **Production Linux Infrastructure:** Provision dedicated Linux compute, storage, and managed PostgreSQL clusters (replacing local Windows + Docker Desktop).
2. **Qualified Hostile Workload Isolation:** Enable and qualify `gVisor` (`runsc`) or `Kata Containers` (`REQUIRE_GVISOR=true`) for untrusted multi-tenant code execution; workspace-level Docker bridge networking is not hostile multi-tenant sandboxing.
3. **Public DNS & TLS:** Configure real public DNS, wildcard/ACME TLS termination, and external ingress routing.
4. **Production Secret Management:** Migrate local `SECRETS_MANAGER_ENCRYPTION_KEY` / `.env` key material to cloud KMS/HSM or OpenBao with rotation procedures.
5. **Production Account Recovery & Email Delivery:** Configure production SMTP/transactional email for user email verification, password reset, and alert notifications.
6. **Enforced Administrator MFA:** Enable mandatory MFA enforcement for all administrative accounts in production configuration.
7. **Backup & Disaster Recovery:** Configure off-host encrypted backups, retention policies, and tested restore drills (including secret encryption key escrow).
8. **Physical Resource Enforcement:** Enforce physical cgroup/disk quotas across object storage, databases, caches, and queues.
9. **Production Observability & Incident Response:** Deploy external metrics, log aggregation, paging/alerting, and on-call runbooks.
10. **Abuse Prevention & Rate Limiting:** Add edge WAF, signup/API abuse protection, and egress controls.
11. **Dependency & Image Security Review:** Run automated vulnerability scanning (SBOM/CVE) on all base images and dependencies.
12. **Commercial Open-Source License Verification:** Audit full transitive dependency tree to verify permissive/compatible licensing (MIT, Apache-2.0, BSD, ISC, PostgreSQL; zero SSPL/BUSL/unknown).
13. **Billing & Payment Integration:** Enable payment provider integration, plan upgrades, invoicing, and tax compliance.
14. **Public Release Acceptance:** Execute full production qualification checklist and penetration/load testing.
