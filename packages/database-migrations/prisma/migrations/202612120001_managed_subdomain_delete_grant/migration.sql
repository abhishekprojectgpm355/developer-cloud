-- Allow workspace owners/admins to release reserved subdomains via runtime role cloud_app
GRANT DELETE ON TABLE "managed_subdomain" TO cloud_app;
