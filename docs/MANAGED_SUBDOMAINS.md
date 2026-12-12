# Managed subdomains

Workspace owners and admins can reserve up to ten hostnames from **Dashboard → Subdomains**. Each reservation can publish a DNS-only CNAME to a destination hostname and one TXT verification record under the reserved name. A disconnected hostname stays reserved to its workspace.

## Connect a service

1. Reserve a label in the dashboard and copy the resulting hostname.
2. Add the hostname as a custom domain in your DevCloud static site, container app, or external service.
3. In Subdomains, set the CNAME destination supplied by that service. Use only the destination hostname.
4. If the service asks for a TXT record such as `_devcloud-verify.your-hostname`, publish the first label and the TXT value in **Domain verification**. Then complete verification at the destination. That service handles certificates and HTTPS.

The destination must support custom hostnames and a CNAME target. HTTPS and DNS propagation can take time. A provider that requires an apex TXT record on the same hostname as its CNAME, IP-only DNS routing, or additional simultaneous TXT records needs a different setup.

## Operator configuration

Apply the managed subdomains database migration. In the API environment, set `SUBDOMAIN_DNS_SUFFIX` to the public tenant hostname suffix, `SUBDOMAIN_CLOUDFLARE_ZONE_ID` to its Cloudflare zone ID, and `SUBDOMAIN_CLOUDFLARE_TOKEN` to a token with DNS Edit access limited to that zone. Keep the token in server-side secrets. Use a dedicated tenant domain on a separate registrable domain from the console and authentication services. The zone must have working public DNS delegation. Missing provider credentials allow reservations when a suffix is configured, but DNS publishing stays unavailable.
