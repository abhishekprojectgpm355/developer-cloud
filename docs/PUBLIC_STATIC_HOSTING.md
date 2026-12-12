# Public subdomain for a local deployment

Use a named Cloudflare Tunnel to expose a chosen static deployment over HTTPS while DevCloud stays on a local machine. The public URL has no explicit port. The connector reaches the static gateway on loopback port 8088 and routes only the hostnames you add to its config.

ModuCraft uses `moducraft.cloud` for the main platform and `moducraft.app` for hosted applications. The first hostname is `modu.moducraft.app`.

1. Add your public domain to Cloudflare DNS and create a named tunnel. Install its connector on the machine running DevCloud. Store the tunnel credentials outside the repository.
2. Use `infrastructure/static-hosting/cloudflared.yml.example` as the tunnel configuration. Replace the UUID and credential path. The origin Host header maps `modu.moducraft.app` to the already-published Modu frontend.
3. In Cloudflare, create the tunnel DNS route for that exact public hostname and start the connector. Confirm that the public hostname is covered by an edge certificate. A nested hostname such as `modu.apps.example.com` needs coverage at that depth.
4. Request `https://<public-hostname>/` from outside the local network. The hostname stays available while the machine, static gateway, and connector are running.

For each additional project, publish its frontend, add another exact hostname rule above the fallback and set the origin Host header to its own dashboard-provided local hostname. Add a DNS route and certificate coverage for each public hostname. This setup publishes selected static apps and does not expose the dashboard or API.

[Cloudflare Tunnel DNS routing](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/routing-to-tunnel/dns/)
