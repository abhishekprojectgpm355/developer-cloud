export interface AuthClientItem {
  id: string;
  clientId: string;
  name: string;
  clientType: 'PUBLIC_PKCE' | 'CONFIDENTIAL';
  redirectUris: string[];
  webOrigins: string[];
  secretVersion: number;
  lastRotatedAt: string | null;
  createdAt: string;
}

export interface AuthInstanceItem {
  id: string;
  resourceId: string;
  workspaceId: string;
  projectId: string;
  environmentId: string;
  name: string;
  slug: string;
  provider: string;
  isSimulation: boolean;
  status: 'PROVISIONING' | 'READY' | 'FAILED' | 'DELETING' | 'DELETED' | 'DELETION_FAILED';
  realmName: string | null;
  displayName: string;
  issuerUrl: string | null;
  discoveryUrl: string | null;
  jwksUrl: string | null;
  registrationAllowed: boolean;
  passwordMinLength: number;
  accessTokenLifespanSec: number;
  ssoSessionIdleSec: number;
  ssoSessionMaxSec: number;
  maxUsers: number;
  maxClients: number;
  observedUserCount: number;
  observedEnabledUsers: number;
  observedDisabledUsers: number;
  lastObservedAt: string | null;
  clients: AuthClientItem[];
  environment?: {
    id: string;
    name: string;
    slug: string;
    project?: { id: string; name: string; slug: string };
  } | null;
  operations?: Array<{
    id: string;
    type: string;
    status: string;
    errorMessage: string | null;
    createdAt: string;
  }>;
  isolationNotice?: string;
  quotaNotice?: string;
  errorMessage: string | null;
  createdAt: string;
}

export interface AppUserItem {
  id: string;
  username: string;
  email: string | null;
  firstName: string | null;
  lastName: string | null;
  enabled: boolean;
  emailVerified: boolean;
  createdTimestamp: number | null;
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    credentials: 'include',
    cache: 'no-store',
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });
  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const data = (await res.json()) as { message?: string | string[] };
      if (Array.isArray(data.message)) message = data.message.join(', ');
      else if (data.message) message = data.message;
    } catch {
      // ignore
    }
    throw new Error(message);
  }
  return (await res.json()) as T;
}

export function listAuthInstances(workspaceId: string): Promise<AuthInstanceItem[]> {
  return requestJson<AuthInstanceItem[]>(`/api/v1/workspaces/${workspaceId}/app-auth`);
}

export function createAuthInstance(
  workspaceId: string,
  payload: { projectId: string; environmentId: string; name: string; slug?: string },
  idempotencyKey?: string,
) {
  return requestJson<{ resource: { id: string }; operation: { id: string } }>(
    `/api/v1/workspaces/${workspaceId}/app-auth`,
    {
      method: 'POST',
      headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
      body: JSON.stringify({ ...payload, provider: 'KEYCLOAK' }),
    },
  );
}

export function getAuthInstance(
  workspaceId: string,
  instanceId: string,
): Promise<AuthInstanceItem> {
  return requestJson<AuthInstanceItem>(
    `/api/v1/workspaces/${workspaceId}/app-auth/${instanceId}`,
  );
}

export function updateAuthSettings(
  workspaceId: string,
  instanceId: string,
  payload: {
    displayName?: string;
    registrationAllowed?: boolean;
    passwordMinLength?: number;
    accessTokenLifespanSec?: number;
  },
) {
  return requestJson(`/api/v1/workspaces/${workspaceId}/app-auth/${instanceId}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export function refreshAuthUsage(workspaceId: string, instanceId: string) {
  return requestJson<{
    userCount: number;
    enabledUsers: number;
    disabledUsers: number;
    clientCount: number;
  }>(`/api/v1/workspaces/${workspaceId}/app-auth/${instanceId}/usage`);
}

export function createAuthClient(
  workspaceId: string,
  instanceId: string,
  payload: {
    clientId: string;
    name: string;
    clientType: 'PUBLIC_PKCE' | 'CONFIDENTIAL';
    redirectUris: string[];
    webOrigins: string[];
  },
) {
  return requestJson<AuthClientItem>(
    `/api/v1/workspaces/${workspaceId}/app-auth/${instanceId}/clients`,
    { method: 'POST', body: JSON.stringify(payload) },
  );
}

export function retrieveClientSecret(
  workspaceId: string,
  instanceId: string,
  clientId: string,
) {
  return requestJson<{ clientId: string; clientSecret: string; secretVersion: number }>(
    `/api/v1/workspaces/${workspaceId}/app-auth/${instanceId}/clients/${clientId}/secret`,
    { method: 'POST' },
  );
}

export function rotateClientSecret(
  workspaceId: string,
  instanceId: string,
  clientId: string,
) {
  return requestJson<{ clientId: string; secretVersion: number }>(
    `/api/v1/workspaces/${workspaceId}/app-auth/${instanceId}/clients/${clientId}/rotate-secret`,
    { method: 'POST' },
  );
}

export function deleteAuthClient(workspaceId: string, instanceId: string, clientId: string) {
  return requestJson(`/api/v1/workspaces/${workspaceId}/app-auth/${instanceId}/clients/${clientId}`, {
    method: 'DELETE',
  });
}

export function listAppUsers(
  workspaceId: string,
  instanceId: string,
  search = '',
): Promise<AppUserItem[]> {
  const qs = search.trim() ? `?search=${encodeURIComponent(search.trim())}` : '';
  return requestJson<AppUserItem[]>(
    `/api/v1/workspaces/${workspaceId}/app-auth/${instanceId}/users${qs}`,
  );
}

export function createAppUser(
  workspaceId: string,
  instanceId: string,
  payload: {
    username: string;
    email: string;
    firstName?: string;
    lastName?: string;
    temporaryPassword: string;
  },
) {
  return requestJson<AppUserItem>(
    `/api/v1/workspaces/${workspaceId}/app-auth/${instanceId}/users`,
    { method: 'POST', body: JSON.stringify(payload) },
  );
}

export function setAppUserEnabled(
  workspaceId: string,
  instanceId: string,
  kcUserId: string,
  enabled: boolean,
) {
  return requestJson(
    `/api/v1/workspaces/${workspaceId}/app-auth/${instanceId}/users/${kcUserId}/status`,
    { method: 'PATCH', body: JSON.stringify({ enabled }) },
  );
}

export function logoutAppUser(workspaceId: string, instanceId: string, kcUserId: string) {
  return requestJson(
    `/api/v1/workspaces/${workspaceId}/app-auth/${instanceId}/users/${kcUserId}/logout`,
    { method: 'POST' },
  );
}

export function deleteAppUser(workspaceId: string, instanceId: string, kcUserId: string) {
  return requestJson(
    `/api/v1/workspaces/${workspaceId}/app-auth/${instanceId}/users/${kcUserId}`,
    { method: 'DELETE' },
  );
}

export function deleteAuthInstance(
  workspaceId: string,
  instanceId: string,
  confirmName: string,
) {
  return requestJson(`/api/v1/workspaces/${workspaceId}/app-auth/${instanceId}`, {
    method: 'DELETE',
    body: JSON.stringify({ confirmName }),
  });
}

export type AppearancePresetId =
  | 'devcloud-blue'
  | 'modern-minimal'
  | 'midnight-dark'
  | 'clean-light'
  | 'student-teal'
  | 'violet'
  | 'custom';

export interface AuthAppearanceConfig {
  presetId: AppearancePresetId;
  appName: string;
  logoAssetId: string | null;
  faviconAssetId: string | null;
  primaryColor: string;
  backgroundColor: string;
  cardBackgroundColor: string;
  textColor: string;
  buttonRadius: 'sharp' | 'md' | 'lg' | 'full';
  appearanceMode: 'light' | 'dark' | 'system';
  layout: 'centered' | 'split';
  loginTitle: string;
  loginDescription: string;
  registerTitle: string;
  registerDescription: string;
  footerText: string;
  privacyPolicyUrl: string;
  termsOfServiceUrl: string;
}

export interface AppearancePresetItem {
  id: Exclude<AppearancePresetId, 'custom'>;
  name: string;
  description: string;
  config: Omit<AuthAppearanceConfig, 'appName' | 'logoAssetId' | 'faviconAssetId'>;
}

export interface AuthAppearanceResponse {
  instanceId: string;
  realmName: string;
  issuerUrl: string;
  defaultConfig: AuthAppearanceConfig;
  draftConfig: AuthAppearanceConfig;
  publishedConfig: AuthAppearanceConfig | null;
  previousConfig: AuthAppearanceConfig | null;
  version: number;
  updatedAt: string | null;
  presets: AppearancePresetItem[];
}

export function getAuthAppearance(workspaceId: string, instanceId: string) {
  return requestJson<AuthAppearanceResponse>(
    `/api/v1/workspaces/${workspaceId}/app-auth/${instanceId}/appearance`,
  );
}

export function saveAuthAppearanceDraft(
  workspaceId: string,
  instanceId: string,
  config: AuthAppearanceConfig,
) {
  return requestJson<{ draftConfig: AuthAppearanceConfig; version: number; updatedAt: string }>(
    `/api/v1/workspaces/${workspaceId}/app-auth/${instanceId}/appearance/draft`,
    { method: 'PUT', body: JSON.stringify(config) },
  );
}

export function publishAuthAppearance(
  workspaceId: string,
  instanceId: string,
  config: AuthAppearanceConfig,
) {
  return requestJson<{
    publishedConfig: AuthAppearanceConfig;
    draftConfig: AuthAppearanceConfig;
    version: number;
    updatedAt: string;
  }>(`/api/v1/workspaces/${workspaceId}/app-auth/${instanceId}/appearance/publish`, {
    method: 'POST',
    body: JSON.stringify(config),
  });
}

export function rollbackAuthAppearance(workspaceId: string, instanceId: string) {
  return requestJson<{
    publishedConfig: AuthAppearanceConfig;
    draftConfig: AuthAppearanceConfig;
    version: number;
    updatedAt: string;
  }>(`/api/v1/workspaces/${workspaceId}/app-auth/${instanceId}/appearance/rollback`, {
    method: 'POST',
    body: '{}',
  });
}

export function restoreAuthAppearanceDefaults(workspaceId: string, instanceId: string) {
  return requestJson<{ draftConfig: AuthAppearanceConfig; version: number; updatedAt: string }>(
    `/api/v1/workspaces/${workspaceId}/app-auth/${instanceId}/appearance/restore-defaults`,
    { method: 'POST', body: '{}' },
  );
}

export async function uploadAuthBrandingAsset(
  workspaceId: string,
  instanceId: string,
  kind: 'LOGO' | 'FAVICON',
  file: File,
): Promise<{ id: string; kind: string; mimeType: string; sizeBytes: number; width: number; height: number }> {
  const fd = new FormData();
  fd.append('file', file);
  const res = await fetch(
    `/api/v1/workspaces/${workspaceId}/app-auth/${instanceId}/appearance/assets?kind=${kind}`,
    { method: 'POST', credentials: 'include', body: fd },
  );
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((json as { message?: string }).message ?? `Upload failed (${res.status})`);
  }
  return json as { id: string; kind: string; mimeType: string; sizeBytes: number; width: number; height: number };
}

// ==================== Advanced Authentication ====================

export interface AuthIdentityProviderItem {
  id: string;
  providerType: 'GOOGLE' | 'GITHUB' | 'OIDC';
  alias: string;
  displayName: string;
  enabled: boolean;
  clientId: string;
  hasSecret: boolean;
  issuerUrl: string | null;
  authorizationUrl: string | null;
  tokenUrl: string | null;
  jwksUrl: string | null;
  userInfoUrl: string | null;
  scopes: string;
  callbackUrl: string;
  updatedAt: string;
}

export interface AuthEmailTemplateItem {
  subject: string;
  heading: string;
  body: string;
  buttonLabel: string;
}

export interface AuthEmailTemplatesConfig {
  appName: string;
  primaryColor: string;
  backgroundColor: string;
  cardColor: string;
  textColor: string;
  footerText: string;
  verifyEmail: AuthEmailTemplateItem;
  passwordReset: AuthEmailTemplateItem;
  executeActions: AuthEmailTemplateItem;
}

export interface AuthEmailTemplatesState {
  instanceId: string;
  displayName: string;
  draft: AuthEmailTemplatesConfig;
  published: AuthEmailTemplatesConfig | null;
  hasPreviousVersion: boolean;
  version: number;
  updatedAt: string | null;
  defaults: AuthEmailTemplatesConfig;
  smtpConfigured: boolean;
  smtpStatusNote: string;
}

export interface AuthSecurityPolicyState {
  instanceId: string;
  realmName: string;
  passwordMinLength: number;
  passwordRequireUpper: boolean;
  passwordRequireLower: boolean;
  passwordRequireDigit: boolean;
  passwordRequireSpecial: boolean;
  passwordHistoryCount: number;
  verifyEmail: boolean;
  registrationAllowed: boolean;
  bruteForceProtected: boolean;
  failureFactor: number;
  maxDeltaTimeSeconds: number;
  waitIncrementSeconds: number;
  totpEnabled: boolean;
  ssoSessionIdleTimeoutSec: number;
  ssoSessionMaxLifespanSec: number;
  accessTokenLifespanSec: number;
}

export interface AuthAdvancedUserItem {
  id: string;
  username: string;
  email: string | null;
  firstName: string | null;
  lastName: string | null;
  enabled: boolean;
  emailVerified: boolean;
  createdTimestamp: number | null;
  requiredActions: string[];
  attributes: Record<string, string[]>;
}

export interface AuthSessionItem {
  id: string;
  username: string;
  userId: string;
  ipAddress: string | null;
  start: number | null;
  lastAccess: number | null;
  clients: string[];
}

export interface AuthAnalyticsResponse {
  instanceId: string;
  realmName: string;
  users: {
    total: number;
    enabled: number;
    disabled: number;
    verifiedEmail: number;
  };
  activeSessionsCount: number;
  eventsEnabled: boolean;
  eventsAvailable: boolean;
  eventCounts: {
    logins: number;
    loginErrors: number;
    registrations: number;
    passwordResets: number;
    mfaEvents: number;
  } | null;
  eventsNote: string | null;
  recentEvents: Array<{
    time: number | null;
    type: string;
    clientId: string | null;
    userId: string | null;
    error: string | null;
  }>;
}

export interface AuthIntegrationGuideResponse {
  instanceId: string;
  displayName: string;
  realmName: string;
  issuerUrl: string;
  discoveryUrl: string;
  authorizationEndpoint: string;
  tokenEndpoint: string;
  jwksEndpoint: string;
  logoutEndpoint: string;
  userInfoEndpoint: string;
  clients: Array<{
    id: string;
    name: string;
    clientId: string;
    clientType: 'PUBLIC_PKCE' | 'CONFIDENTIAL';
    redirectUris: string[];
    webOrigins: string[];
  }>;
}

export function listIdentityProviders(workspaceId: string, instanceId: string) {
  return requestJson<AuthIdentityProviderItem[]>(
    `/api/v1/workspaces/${workspaceId}/auth/instances/${instanceId}/advanced/identity-providers`,
  );
}

export function upsertIdentityProvider(
  workspaceId: string,
  instanceId: string,
  payload: Record<string, unknown>,
) {
  return requestJson<AuthIdentityProviderItem>(
    `/api/v1/workspaces/${workspaceId}/auth/instances/${instanceId}/advanced/identity-providers`,
    { method: 'PUT', body: JSON.stringify(payload) },
  );
}

export function deleteIdentityProvider(workspaceId: string, instanceId: string, idpId: string) {
  return requestJson<{ deleted: boolean }>(
    `/api/v1/workspaces/${workspaceId}/auth/instances/${instanceId}/advanced/identity-providers/${encodeURIComponent(idpId)}`,
    { method: 'DELETE' },
  );
}

export function getAuthEmailTemplates(workspaceId: string, instanceId: string) {
  return requestJson<AuthEmailTemplatesState>(
    `/api/v1/workspaces/${workspaceId}/auth/instances/${instanceId}/advanced/email-templates`,
  );
}

export function saveAuthEmailTemplatesDraft(
  workspaceId: string,
  instanceId: string,
  config: AuthEmailTemplatesConfig,
) {
  return requestJson<AuthEmailTemplatesState>(
    `/api/v1/workspaces/${workspaceId}/auth/instances/${instanceId}/advanced/email-templates/draft`,
    { method: 'PUT', body: JSON.stringify(config) },
  );
}

export function publishAuthEmailTemplates(
  workspaceId: string,
  instanceId: string,
  config?: AuthEmailTemplatesConfig,
) {
  return requestJson<AuthEmailTemplatesState>(
    `/api/v1/workspaces/${workspaceId}/auth/instances/${instanceId}/advanced/email-templates/publish`,
    { method: 'POST', body: JSON.stringify(config ?? {}) },
  );
}

export function rollbackAuthEmailTemplates(workspaceId: string, instanceId: string) {
  return requestJson<AuthEmailTemplatesState>(
    `/api/v1/workspaces/${workspaceId}/auth/instances/${instanceId}/advanced/email-templates/rollback`,
    { method: 'POST', body: '{}' },
  );
}

export function restoreDefaultAuthEmailTemplates(workspaceId: string, instanceId: string) {
  return requestJson<AuthEmailTemplatesState>(
    `/api/v1/workspaces/${workspaceId}/auth/instances/${instanceId}/advanced/email-templates/restore-defaults`,
    { method: 'POST', body: '{}' },
  );
}

export function getAuthSecurityPolicy(workspaceId: string, instanceId: string) {
  return requestJson<AuthSecurityPolicyState>(
    `/api/v1/workspaces/${workspaceId}/auth/instances/${instanceId}/advanced/security-policy`,
  );
}

export function updateAuthSecurityPolicy(
  workspaceId: string,
  instanceId: string,
  payload: Partial<AuthSecurityPolicyState> & { confirmLockoutRisk?: boolean },
) {
  return requestJson<AuthSecurityPolicyState>(
    `/api/v1/workspaces/${workspaceId}/auth/instances/${instanceId}/advanced/security-policy`,
    { method: 'PUT', body: JSON.stringify(payload) },
  );
}

export function listAuthUsersAdvanced(
  workspaceId: string,
  instanceId: string,
  params: { search?: string; first?: number; max?: number } = {},
) {
  const qs = new URLSearchParams();
  if (params.search) qs.set('search', params.search);
  if (params.first !== undefined) qs.set('first', String(params.first));
  if (params.max !== undefined) qs.set('max', String(params.max));
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return requestJson<AuthAdvancedUserItem[]>(
    `/api/v1/workspaces/${workspaceId}/auth/instances/${instanceId}/advanced/users${suffix}`,
  );
}

export function updateAuthUserAdvanced(
  workspaceId: string,
  instanceId: string,
  kcUserId: string,
  payload: {
    enabled?: boolean;
    emailVerified?: boolean;
    firstName?: string;
    lastName?: string;
    requiredActions?: string[];
    attributes?: Record<string, string[]>;
  },
) {
  return requestJson<{ updated: boolean }>(
    `/api/v1/workspaces/${workspaceId}/auth/instances/${instanceId}/advanced/users/${encodeURIComponent(kcUserId)}`,
    { method: 'PATCH', body: JSON.stringify(payload) },
  );
}

export function listAuthRealmRoles(workspaceId: string, instanceId: string) {
  return requestJson<Array<{ id: string; name: string; description?: string }>>(
    `/api/v1/workspaces/${workspaceId}/auth/instances/${instanceId}/advanced/roles`,
  );
}

export function createAuthRealmRole(
  workspaceId: string,
  instanceId: string,
  payload: { name: string; description?: string },
) {
  return requestJson<{ name: string }>(
    `/api/v1/workspaces/${workspaceId}/auth/instances/${instanceId}/advanced/roles`,
    { method: 'POST', body: JSON.stringify(payload) },
  );
}

export function getAuthUserRoles(workspaceId: string, instanceId: string, kcUserId: string) {
  return requestJson<Array<{ id: string; name: string }>>(
    `/api/v1/workspaces/${workspaceId}/auth/instances/${instanceId}/advanced/users/${encodeURIComponent(kcUserId)}/roles`,
  );
}

export function setAuthUserRole(
  workspaceId: string,
  instanceId: string,
  kcUserId: string,
  payload: { roleName: string; action: 'assign' | 'remove' },
) {
  return requestJson<{ ok: boolean }>(
    `/api/v1/workspaces/${workspaceId}/auth/instances/${instanceId}/advanced/users/${encodeURIComponent(kcUserId)}/roles`,
    { method: 'POST', body: JSON.stringify(payload) },
  );
}

export function listAuthRealmSessions(workspaceId: string, instanceId: string) {
  return requestJson<AuthSessionItem[]>(
    `/api/v1/workspaces/${workspaceId}/auth/instances/${instanceId}/advanced/sessions`,
  );
}

export function revokeAuthSession(workspaceId: string, instanceId: string, sessionId: string) {
  return requestJson<{ revoked: boolean }>(
    `/api/v1/workspaces/${workspaceId}/auth/instances/${instanceId}/advanced/sessions/${encodeURIComponent(sessionId)}`,
    { method: 'DELETE' },
  );
}

export function revokeAllAuthUserSessions(
  workspaceId: string,
  instanceId: string,
  kcUserId: string,
) {
  return requestJson<{ revokedAll: boolean }>(
    `/api/v1/workspaces/${workspaceId}/auth/instances/${instanceId}/advanced/users/${encodeURIComponent(kcUserId)}/sessions/revoke-all`,
    { method: 'POST', body: '{}' },
  );
}

export function getAuthAnalytics(workspaceId: string, instanceId: string) {
  return requestJson<AuthAnalyticsResponse>(
    `/api/v1/workspaces/${workspaceId}/auth/instances/${instanceId}/advanced/analytics`,
  );
}

export function getAuthIntegrationGuide(workspaceId: string, instanceId: string) {
  return requestJson<AuthIntegrationGuideResponse>(
    `/api/v1/workspaces/${workspaceId}/auth/instances/${instanceId}/advanced/integration`,
  );
}
