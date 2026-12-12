import {
  DeprovisionInput,
  DeprovisionResult,
  ProvisionInput,
  ProvisionResult,
  ProvisionableResourceType,
  ProvisioningError,
  ReconcileInput,
  ReconcileResult,
  ResourceProviderAdapter,
} from './types';

export interface KeycloakConfig {
  baseUrl: string;
  adminUser: string;
  adminPassword: string;
}

export function loadKeycloakConfigFromEnv(): KeycloakConfig {
  const baseUrl = (process.env.KEYCLOAK_BASE_URL?.trim() || '').replace(/\/+$/, '');
  const adminUser = process.env.KEYCLOAK_ADMIN_USER?.trim() || '';
  const adminPassword = process.env.KEYCLOAK_ADMIN_PASSWORD?.trim() || '';

  if (!baseUrl || !adminUser || !adminPassword) {
    throw new ProvisioningError(
      'KEYCLOAK_CONFIG_INVALID',
      'Keycloak configuration (KEYCLOAK_BASE_URL, KEYCLOAK_ADMIN_USER, KEYCLOAK_ADMIN_PASSWORD) is required',
      false,
    );
  }
  return { baseUrl, adminUser, adminPassword };
}

export function deriveKeycloakRealmName(resourceId: string): string {
  const sanitized = resourceId.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!sanitized) {
    throw new ProvisioningError('INVALID_RESOURCE_ID', 'Cannot derive realm name', false);
  }
  return `dc-realm-${sanitized}`;
}

export interface OriginValidationOptions {
  allowedDevOrigins?: ReadonlySet<string>;
}

export function validateRedirectUris(raw: unknown, options?: OriginValidationOptions): string[] {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > 20) {
    throw new ProvisioningError(
      'INVALID_REDIRECT_URIS',
      'redirectUris must be a non-empty array of up to 20 URLs',
      false,
    );
  }
  const isProd = process.env.NODE_ENV === 'production';
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') {
      throw new ProvisioningError('INVALID_REDIRECT_URIS', 'Redirect URI must be a string', false);
    }
    const trimmed = item.trim();
    if (!trimmed || trimmed.includes('*') || trimmed.includes('#')) {
      throw new ProvisioningError(
        'INVALID_REDIRECT_URIS',
        `Wildcard or fragment redirect URIs are not permitted: ${trimmed}`,
        false,
      );
    }
    let parsed: URL;
    try {
      parsed = new URL(trimmed);
    } catch {
      throw new ProvisioningError('INVALID_REDIRECT_URIS', `Invalid redirect URI: ${trimmed}`, false);
    }
    const isLocalhost = parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost';
    const isAllowedDevSite = !isProd && Boolean(options?.allowedDevOrigins?.has(parsed.origin));
    if (parsed.protocol === 'https:') {
      out.push(parsed.toString());
    } else if (!isProd && parsed.protocol === 'http:' && (isLocalhost || isAllowedDevSite)) {
      out.push(parsed.toString());
    } else {
      throw new ProvisioningError(
        'INVALID_REDIRECT_URIS',
        `Redirect URI must use https:// (or http://localhost / http://127.0.0.1 in development): ${trimmed}`,
        false,
      );
    }
  }
  return out;
}

export function validateWebOrigins(raw: unknown, options?: OriginValidationOptions): string[] {
  if (!Array.isArray(raw)) {
    throw new ProvisioningError('INVALID_WEB_ORIGINS', 'webOrigins must be an array', false);
  }
  const isProd = process.env.NODE_ENV === 'production';
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') {
      throw new ProvisioningError('INVALID_WEB_ORIGINS', 'Web origin must be a string', false);
    }
    const trimmed = item.trim();
    if (!trimmed || trimmed.includes('*')) {
      throw new ProvisioningError(
        'INVALID_WEB_ORIGINS',
        `Wildcard web origins are not permitted: ${trimmed}`,
        false,
      );
    }
    let parsed: URL;
    try {
      parsed = new URL(trimmed);
    } catch {
      throw new ProvisioningError('INVALID_WEB_ORIGINS', `Invalid web origin: ${trimmed}`, false);
    }
    const isLocalhost = parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost';
    const isAllowedDevSite = !isProd && Boolean(options?.allowedDevOrigins?.has(parsed.origin));
    if (parsed.protocol !== 'https:' && (isProd || parsed.protocol !== 'http:' || (!isLocalhost && !isAllowedDevSite))) {
      throw new ProvisioningError('INVALID_WEB_ORIGINS', `Disallowed web origin: ${trimmed}`, false);
    }
    out.push(parsed.origin);
  }
  return out;
}

export interface KeycloakClientPayload {
  id?: string;
  clientId: string;
  name?: string;
  enabled?: boolean;
  publicClient: boolean;
  standardFlowEnabled: boolean;
  implicitFlowEnabled: boolean;
  directAccessGrantsEnabled: boolean;
  serviceAccountsEnabled: boolean;
  redirectUris: string[];
  webOrigins: string[];
  attributes?: Record<string, string>;
}

export interface KeycloakUserRecord {
  id: string;
  username: string;
  email?: string;
  firstName?: string;
  lastName?: string;
  enabled: boolean;
  emailVerified?: boolean;
  createdTimestamp?: number;
}

export class KeycloakAdminClient {
  private cachedToken: { token: string; expiresAt: number } | null = null;

  constructor(private readonly cfg: KeycloakConfig = loadKeycloakConfigFromEnv()) {}

  private async getAdminToken(): Promise<string> {
    if (this.cachedToken && Date.now() < this.cachedToken.expiresAt - 10_000) {
      return this.cachedToken.token;
    }

    const body = new URLSearchParams({
      grant_type: 'password',
      client_id: 'admin-cli',
      username: this.cfg.adminUser,
      password: this.cfg.adminPassword,
    });

    let res: Response;
    try {
      res = await fetch(`${this.cfg.baseUrl}/realms/master/protocol/openid-connect/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body.toString(),
        signal: AbortSignal.timeout(15_000),
      });
    } catch (err) {
      throw new ProvisioningError(
        'KEYCLOAK_UNAVAILABLE',
        `Authentication provider token request failed: ${err instanceof Error ? err.message : 'timeout'}`,
        true,
      );
    }

    if (!res.ok) {
      throw new ProvisioningError(
        'KEYCLOAK_AUTH_FAILED',
        `Keycloak admin authentication failed (${res.status})`,
        true,
      );
    }

    const data = (await res.json()) as { access_token: string; expires_in?: number };
    this.cachedToken = {
      token: data.access_token,
      expiresAt: Date.now() + (data.expires_in ?? 60) * 1000,
    };
    return data.access_token;
  }

  async request<T>(path: string, init: RequestInit = {}): Promise<{ status: number; data: T | null }> {
    const token = await this.getAdminToken();
    let res: Response;
    try {
      res = await fetch(`${this.cfg.baseUrl}${path}`, {
        ...init,
        headers: {
          Authorization: `Bearer ${token}`,
          ...(init.body ? { 'Content-Type': 'application/json' } : {}),
          ...(init.headers ?? {}),
        },
        signal: AbortSignal.timeout(15_000),
      });
    } catch (err) {
      throw new ProvisioningError(
        'KEYCLOAK_UNAVAILABLE',
        `Authentication provider request failed: ${err instanceof Error ? err.message : 'timeout'}`,
        true,
      );
    }

    const text = await res.text();
    let data: T | null = null;
    if (text) {
      try {
        data = JSON.parse(text) as T;
      } catch {
        data = null;
      }
    }
    return { status: res.status, data };
  }
}

export class KeycloakProviderAdapter implements ResourceProviderAdapter {
  readonly providerKey = 'KEYCLOAK';
  readonly displayName = 'Keycloak 26 (OIDC Realm)';
  readonly isSimulation = false;
  readonly supportedTypes: readonly ProvisionableResourceType[] = ['APP_AUTH'];

  async provision(input: ProvisionInput): Promise<ProvisionResult> {
    if (input.type !== 'APP_AUTH') {
      throw new ProvisioningError(
        'UNSUPPORTED_RESOURCE_TYPE',
        `KeycloakProviderAdapter does not support ${input.type}`,
        false,
      );
    }

    const cfg = loadKeycloakConfigFromEnv();
    const admin = new KeycloakAdminClient(cfg);
    const realmName = deriveKeycloakRealmName(input.resourceId);

    const existing = await admin.request<{
      realm: string;
      attributes?: Record<string, string>;
    }>(`/admin/realms/${realmName}`);

    if (existing.status === 200 && existing.data) {
      if (existing.data.attributes?.dc_resource_id !== input.resourceId) {
        throw new ProvisioningError(
          'UNEXPECTED_EXISTING_REALM',
          `Realm ${realmName} already exists without matching resource ownership`,
          false,
        );
      }
    } else if (existing.status === 404) {
      const createRes = await admin.request('/admin/realms', {
        method: 'POST',
        body: JSON.stringify({
          realm: realmName,
          displayName: input.name,
          enabled: true,
          loginTheme: 'devcloud-login',
          emailTheme: 'devcloud-login',
          registrationAllowed: false,
          passwordPolicy: 'length(12)',
          accessTokenLifespan: 300,
          ssoSessionIdleTimeout: 1800,
          ssoSessionMaxLifespan: 36000,
          attributes: {
            dc_resource_id: input.resourceId,
            dc_workspace_id: input.workspaceId,
          },
        }),
      });
      if (createRes.status !== 201 && createRes.status !== 409) {
        throw new ProvisioningError(
          'KEYCLOAK_REALM_CREATE_FAILED',
          `Failed to create Keycloak realm (${createRes.status})`,
          true,
        );
      }
    } else {
      throw new ProvisioningError(
        'KEYCLOAK_REALM_INSPECT_FAILED',
        `Unexpected status inspecting realm (${existing.status})`,
        true,
      );
    }

    // Ensure initial PUBLIC_PKCE client ("app-web") exists
    const initialClientId = 'app-web';
    const defaultRedirects = [
      'http://127.0.0.1:3000/auth/callback',
      'http://localhost:3000/auth/callback',
    ];
    const defaultOrigins = ['http://127.0.0.1:3000', 'http://localhost:3000'];

    const clientsRes = await admin.request<Array<{ id: string; clientId: string }>>(
      `/admin/realms/${realmName}/clients?clientId=${encodeURIComponent(initialClientId)}`,
    );
    let initialClientUuid = clientsRes.data?.[0]?.id;

    if (!initialClientUuid) {
      const ccRes = await admin.request(`/admin/realms/${realmName}/clients`, {
        method: 'POST',
        body: JSON.stringify({
          clientId: initialClientId,
          name: `${input.name} Web Client`,
          enabled: true,
          publicClient: true,
          standardFlowEnabled: true,
          implicitFlowEnabled: false,
          directAccessGrantsEnabled: false,
          serviceAccountsEnabled: false,
          redirectUris: defaultRedirects,
          webOrigins: defaultOrigins,
          attributes: {
            'pkce.code.challenge.method': 'S256',
          },
        } satisfies KeycloakClientPayload),
      });
      if (ccRes.status !== 201 && ccRes.status !== 409) {
        throw new ProvisioningError(
          'KEYCLOAK_CLIENT_CREATE_FAILED',
          `Failed to create initial OIDC client (${ccRes.status})`,
          true,
        );
      }
      const lookup = await admin.request<Array<{ id: string; clientId: string }>>(
        `/admin/realms/${realmName}/clients?clientId=${encodeURIComponent(initialClientId)}`,
      );
      initialClientUuid = lookup.data?.[0]?.id;
    }

    if (!initialClientUuid) {
      throw new ProvisioningError(
        'KEYCLOAK_CLIENT_VERIFY_FAILED',
        'Could not verify initial OIDC client UUID',
        true,
      );
    }

    const discoveryUrl = `${cfg.baseUrl}/realms/${realmName}/.well-known/openid-configuration`;
    const discRes = await fetch(discoveryUrl, { signal: AbortSignal.timeout(10_000) });
    if (!discRes.ok) {
      throw new ProvisioningError(
        'KEYCLOAK_DISCOVERY_FAILED',
        `OIDC discovery endpoint failed (${discRes.status})`,
        true,
      );
    }
    const discJson = (await discRes.json()) as { issuer: string; jwks_uri: string };

    return {
      provider: this.providerKey,
      isSimulation: false,
      providerRef: realmName,
      metadata: {
        providerMode: 'KEYCLOAK',
        realmName,
        issuerUrl: discJson.issuer,
        discoveryUrl,
        jwksUrl: discJson.jwks_uri,
        initialClientId,
        initialClientUuid,
        defaultRedirectUris: defaultRedirects,
        defaultWebOrigins: defaultOrigins,
        isolationNote:
          'Shared Keycloak server with logical realm isolation (not a dedicated physical auth server)',
        provisionedAt: new Date().toISOString(),
      },
    };
  }

  async deprovision(input: DeprovisionInput): Promise<DeprovisionResult> {
    const cfg = loadKeycloakConfigFromEnv();
    const admin = new KeycloakAdminClient(cfg);
    const realmName = input.providerRef || deriveKeycloakRealmName(input.resourceId);

    if (realmName === 'master') {
      throw new ProvisioningError('FORBIDDEN_REALM_DELETE', 'Cannot delete master realm', false);
    }

    const existing = await admin.request<{
      realm: string;
      attributes?: Record<string, string>;
    }>(`/admin/realms/${realmName}`);

    if (existing.status === 404) {
      return {
        confirmedDeleted: true,
        metadata: {
          providerMode: 'KEYCLOAK',
          deprovisionedRef: realmName,
          confirmedAt: new Date().toISOString(),
        },
      };
    }

    if (existing.data?.attributes?.dc_resource_id !== input.resourceId) {
      throw new ProvisioningError(
        'UNEXPECTED_REALM_OWNERSHIP',
        `Refusing to delete realm ${realmName}: ownership tag mismatch`,
        false,
      );
    }

    const delRes = await admin.request(`/admin/realms/${realmName}`, { method: 'DELETE' });
    if (delRes.status !== 204 && delRes.status !== 404) {
      throw new ProvisioningError(
        'KEYCLOAK_REALM_DELETE_FAILED',
        `Failed to delete realm ${realmName} (${delRes.status})`,
        true,
      );
    }

    const verifyGone = await admin.request(`/admin/realms/${realmName}`);
    if (verifyGone.status !== 404) {
      throw new ProvisioningError(
        'KEYCLOAK_REALM_DELETE_UNCONFIRMED',
        `Realm ${realmName} still exists after DELETE`,
        true,
      );
    }

    return {
      confirmedDeleted: true,
      metadata: {
        providerMode: 'KEYCLOAK',
        deprovisionedRef: realmName,
        confirmedAt: new Date().toISOString(),
      },
    };
  }

  async reconcile(input: ReconcileInput): Promise<ReconcileResult> {
    const cfg = loadKeycloakConfigFromEnv();
    const realmName = input.providerRef || deriveKeycloakRealmName(input.resourceId);
    try {
      const res = await fetch(`${cfg.baseUrl}/realms/${realmName}/.well-known/openid-configuration`, {
        signal: AbortSignal.timeout(5_000),
      });
      return {
        observedState: res.ok ? 'READY' : res.status === 404 ? 'ABSENT' : 'UNKNOWN',
        metadata: { providerMode: 'KEYCLOAK', realmName, reconciledAt: new Date().toISOString() },
      };
    } catch {
      return { observedState: 'UNKNOWN' };
    }
  }
}
