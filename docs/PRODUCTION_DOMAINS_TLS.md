# Production Domains & TLS Lifecycle

- **Domain Ownership Verification:** Both static sites and container apps assign platform subdomains and support custom domains (`SiteDomain`, `ContainerDomain`). Custom domain verification (`verifyCustomDomain`) uses live DNS TXT lookups with a bounded 4s timeout (local `LOCAL_DNS_TXT_FIXTURES` is strictly gated to `PLATFORM_RELEASE_MODE !== 'production'`).
- **Security Controls:** Domain normalization, global uniqueness, reserved platform domain rejection, wildcard rejection, and stale route cleanup on domain removal.
- **TLS & ACME:** Production Compose (`infrastructure/production/compose.yaml`) terminates public HTTPS (`443`) and ACME challenges on **Traefik** (`traefik_acme` volume), while **Caddy** serves static sites on internal port `8088` (`auto_https off`) to avoid overlapping certificate ownership. Public ACME issuance remains **NOT EXECUTED** until public DNS/IPv4 is provisioned.
