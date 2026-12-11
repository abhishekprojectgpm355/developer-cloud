# URL Configuration

Centralized in `apps/api/src/config/platform-urls.ts` (`getPublicPlatformEndpoints`, `getPrivateServiceEndpoints`) and `apps/web/src/lib/platform-urls.ts`.
- Public origins (`websiteOrigin`, `consoleOrigin`, `apiOrigin`, `docsOrigin`, `authIssuerBase`, `storagePublicOrigin`, `registryOrigin`, domain suffixes, `statusOrigin`) are strictly separated from private internal hosts (`postgresHost`, `valkeyHost`, `s3InternalEndpoint`, `buildAgentUrl`, `runtimeAgentUrl`).
- `validateProductionReleaseConfig` rejects non-HTTPS or loopback public origins when `PLATFORM_RELEASE_MODE=production`.
