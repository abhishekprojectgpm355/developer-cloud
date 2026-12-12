'use client';

import * as React from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  ExternalLink,
  KeyRound,
  LogOut,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import { useDashboardUser } from '@/components/dashboard/dashboard-shell';
import { AuthAppearanceStudio } from '@/components/dashboard/auth-appearance-studio';
import { AdvancedUsersPanel } from '@/components/dashboard/auth-studio/advanced-users-panel';
import { AuthAnalyticsPanel } from '@/components/dashboard/auth-studio/auth-analytics-panel';
import { EmailTemplatesPanel } from '@/components/dashboard/auth-studio/email-templates-panel';
import { IdentityProvidersPanel } from '@/components/dashboard/auth-studio/identity-providers-panel';
import { IntegrationGuidePanel } from '@/components/dashboard/auth-studio/integration-guide-panel';
import { SecurityPoliciesPanel } from '@/components/dashboard/auth-studio/security-policies-panel';
import { SessionsPanel } from '@/components/dashboard/auth-studio/sessions-panel';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  createAppUser,
  createAuthClient,
  deleteAppUser,
  deleteAuthClient,
  deleteAuthInstance,
  getAuthAnalytics,
  getAuthEmailTemplates,
  getAuthInstance,
  getAuthIntegrationGuide,
  getAuthSecurityPolicy,
  listAppUsers,
  listAuthRealmSessions,
  listIdentityProviders,
  logoutAppUser,
  refreshAuthUsage,
  retrieveClientSecret,
  rotateClientSecret,
  setAppUserEnabled,
  updateAuthSettings,
  type AppUserItem,
  type AuthAnalyticsResponse,
  type AuthEmailTemplatesState,
  type AuthIdentityProviderItem,
  type AuthInstanceItem,
  type AuthIntegrationGuideResponse,
  type AuthSecurityPolicyState,
  type AuthSessionItem,
} from '@/lib/app-auth-client';
import { statusBadgeVariant } from '@/lib/resource-client';

function base64Url(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export default function AuthInstanceDetailPage() {
  const params = useParams<{ instanceId: string }>();
  const router = useRouter();
  const instanceId = params?.instanceId ?? '';
  const { activeWorkspace } = useDashboardUser();

  const [instance, setInstance] = React.useState<AuthInstanceItem | null>(null);
  const [users, setUsers] = React.useState<AppUserItem[]>([]);
  const [userSearch, setUserSearch] = React.useState('');
  const [loading, setLoading] = React.useState(true);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);

  const [revealedSecret, setRevealedSecret] = React.useState<{
    clientId: string;
    clientSecret: string;
    secretVersion: number;
  } | null>(null);

  const [showNewClient, setShowNewClient] = React.useState(false);
  const [newClientId, setNewClientId] = React.useState('');
  const [newClientName, setNewClientName] = React.useState('');
  const [newClientType, setNewClientType] = React.useState<'PUBLIC_PKCE' | 'CONFIDENTIAL'>('CONFIDENTIAL');
  const [newRedirects, setNewRedirects] = React.useState('http://127.0.0.1:3000/auth/callback');
  const [pkceFlow, setPkceFlow] = React.useState<'login' | 'register'>('login');
  const [pkceScope, setPkceScope] = React.useState('openid profile email');
  const [pkcePrompt, setPkcePrompt] = React.useState('');
  const [pkceRedirectByClient, setPkceRedirectByClient] = React.useState<Record<string, string>>({});
  const [copiedAuthUrlClientId, setCopiedAuthUrlClientId] = React.useState<string | null>(null);

  const [showNewUser, setShowNewUser] = React.useState(false);
  const [newUsername, setNewUsername] = React.useState('');
  const [newEmail, setNewEmail] = React.useState('');
  const [newPassword, setNewPassword] = React.useState('');

  const [confirmDelete, setConfirmDelete] = React.useState(false);
  const [confirmName, setConfirmName] = React.useState('');
  type AuthTab =
    | 'overview'
    | 'users'
    | 'clients'
    | 'identity-providers'
    | 'appearance'
    | 'email-templates'
    | 'security-policies'
    | 'sessions'
    | 'analytics'
    | 'integration';
  const [activeTab, setActiveTab] = React.useState<AuthTab>('overview');

  const [idps, setIdps] = React.useState<AuthIdentityProviderItem[]>([]);
  const [emailState, setEmailState] = React.useState<AuthEmailTemplatesState | null>(null);
  const [securityPolicy, setSecurityPolicy] = React.useState<AuthSecurityPolicyState | null>(null);
  const [sessions, setSessions] = React.useState<AuthSessionItem[]>([]);
  const [sessionsLoading, setSessionsLoading] = React.useState(false);
  const [analytics, setAnalytics] = React.useState<AuthAnalyticsResponse | null>(null);
  const [analyticsLoading, setAnalyticsLoading] = React.useState(false);
  const [integrationGuide, setIntegrationGuide] = React.useState<AuthIntegrationGuideResponse | null>(null);

  const myRole = activeWorkspace?.role;
  const canManageAdmin = myRole === 'OWNER' || myRole === 'ADMIN';
  const canManageUsers = myRole === 'OWNER' || myRole === 'ADMIN' || myRole === 'DEVELOPER';

  const loadAll = React.useCallback(async () => {
    if (!activeWorkspace || !instanceId) return;
    try {
      const detail = await getAuthInstance(activeWorkspace.id, instanceId);
      setInstance(detail);
      if (detail.status === 'READY' && !detail.isSimulation && canManageUsers) {
        const uList = await listAppUsers(activeWorkspace.id, detail.id, userSearch);
        setUsers(uList);
      }
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load auth instance');
    } finally {
      setLoading(false);
    }
  }, [activeWorkspace, instanceId, canManageUsers, userSearch]);

  React.useEffect(() => {
    setLoading(true);
    void loadAll();
  }, [loadAll]);

  const inFlight = instance?.status === 'PROVISIONING' || instance?.status === 'DELETING';
  React.useEffect(() => {
    if (!inFlight) return;
    const timer = setInterval(() => {
      void loadAll();
    }, 1500);
    return () => clearInterval(timer);
  }, [inFlight, loadAll]);

  function buildCustomAuthorizeUrl(
    clientId: string,
    redirectUris: string[],
    codeChallenge = '<PKCE_S256_CHALLENGE>',
    state = '<RANDOM_STATE>',
  ) {
    if (!instance?.issuerUrl) return '';
    const defaultRedirect =
      typeof window !== 'undefined' && redirectUris.includes(`${window.location.origin}/auth/callback`)
        ? `${window.location.origin}/auth/callback`
        : (redirectUris[0] ?? (typeof window !== 'undefined' ? `${window.location.origin}/auth/callback` : 'http://127.0.0.1:3000/auth/callback'));
    const redirectUri = pkceRedirectByClient[clientId] || defaultRedirect;
    const endpoint = pkceFlow === 'register' ? 'registrations' : 'auth';
    const authUrl = new URL(`${instance.issuerUrl}/protocol/openid-connect/${endpoint}`);
    authUrl.searchParams.set('client_id', clientId);
    authUrl.searchParams.set('redirect_uri', redirectUri);
    authUrl.searchParams.set('response_type', 'code');
    authUrl.searchParams.set('scope', pkceScope.trim() || 'openid profile email');
    authUrl.searchParams.set('code_challenge', codeChallenge);
    authUrl.searchParams.set('code_challenge_method', 'S256');
    authUrl.searchParams.set('state', state);
    if (pkcePrompt) authUrl.searchParams.set('prompt', pkcePrompt);
    return authUrl.toString();
  }

  async function handleTestPkceLogin(clientId: string, redirectUris: string[]) {
    if (!instance?.issuerUrl || !activeWorkspace) return;
    const verifierBytes = crypto.getRandomValues(new Uint8Array(32));
    const codeVerifier = base64Url(verifierBytes.buffer);
    const challengeBuf = await crypto.subtle.digest(
      'SHA-256',
      new TextEncoder().encode(codeVerifier),
    );
    const codeChallenge = base64Url(challengeBuf);
    const state = base64Url(crypto.getRandomValues(new Uint8Array(16)).buffer);

    const defaultRedirect =
      typeof window !== 'undefined' && redirectUris.includes(`${window.location.origin}/auth/callback`)
        ? `${window.location.origin}/auth/callback`
        : (redirectUris[0] ?? (typeof window !== 'undefined' ? `${window.location.origin}/auth/callback` : 'http://127.0.0.1:3000/auth/callback'));
    const chosenRedirectUri = pkceRedirectByClient[clientId] || defaultRedirect;

    sessionStorage.setItem(
      'oidc_pkce_tx',
      JSON.stringify({
        issuerUrl: instance.issuerUrl,
        clientId,
        codeVerifier,
        state,
        redirectUri: chosenRedirectUri,
        workspaceId: activeWorkspace.id,
        instanceId: instance.id,
      }),
    );

    window.location.href = buildCustomAuthorizeUrl(clientId, redirectUris, codeChallenge, state);
  }

  async function handleToggleRegistration() {
    if (!activeWorkspace || !instance) return;
    setBusy(true);
    setError(null);
    try {
      await updateAuthSettings(activeWorkspace.id, instance.id, {
        registrationAllowed: !instance.registrationAllowed,
      });
      await loadAll();
      setNotice('Updated realm self-registration setting.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update settings');
    } finally {
      setBusy(false);
    }
  }

  const loadTabData = React.useCallback(async () => {
    if (!activeWorkspace || !instance || instance.status !== 'READY' || instance.isSimulation) return;
    try {
      if (activeTab === 'identity-providers') {
        setIdps(await listIdentityProviders(activeWorkspace.id, instance.id));
      } else if (activeTab === 'email-templates') {
        setEmailState(await getAuthEmailTemplates(activeWorkspace.id, instance.id));
      } else if (activeTab === 'security-policies') {
        setSecurityPolicy(await getAuthSecurityPolicy(activeWorkspace.id, instance.id));
      } else if (activeTab === 'sessions') {
        setSessionsLoading(true);
        setSessions(await listAuthRealmSessions(activeWorkspace.id, instance.id));
      } else if (activeTab === 'analytics') {
        setAnalyticsLoading(true);
        setAnalytics(await getAuthAnalytics(activeWorkspace.id, instance.id));
      } else if (activeTab === 'integration') {
        setIntegrationGuide(await getAuthIntegrationGuide(activeWorkspace.id, instance.id));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load tab data');
    } finally {
      setSessionsLoading(false);
      setAnalyticsLoading(false);
    }
  }, [activeWorkspace, instance, activeTab]);

  React.useEffect(() => {
    void loadTabData();
  }, [loadTabData]);

  async function handleRefreshUsage() {
    if (!activeWorkspace || !instance) return;
    setBusy(true);
    try {
      await refreshAuthUsage(activeWorkspace.id, instance.id);
      await loadAll();
      setNotice('Updated user and client directory.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to refresh usage');
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateClient(e: React.FormEvent) {
    e.preventDefault();
    if (!activeWorkspace || !instance) return;
    setBusy(true);
    setError(null);
    try {
      const redirects = newRedirects
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const origins = Array.from(new Set(redirects.map((u) => new URL(u).origin)));
      await createAuthClient(activeWorkspace.id, instance.id, {
        clientId: newClientId.trim(),
        name: newClientName.trim() || newClientId.trim(),
        clientType: newClientType,
        redirectUris: redirects,
        webOrigins: origins,
      });
      setNewClientId('');
      setNewClientName('');
      setShowNewClient(false);
      setNotice('Application client created.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create client');
    } finally {
      setBusy(false);
    }
  }

  async function handleRevealSecret(clientId: string) {
    if (!activeWorkspace || !instance) return;
    setBusy(true);
    setError(null);
    try {
      const res = await retrieveClientSecret(activeWorkspace.id, instance.id, clientId);
      setRevealedSecret(res);
      setNotice(`Retrieved one-time secret for "${clientId}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to retrieve secret');
    } finally {
      setBusy(false);
    }
  }

  async function handleRotateSecret(clientId: string) {
    if (!activeWorkspace || !instance) return;
    setBusy(true);
    setError(null);
    try {
      await rotateClientSecret(activeWorkspace.id, instance.id, clientId);
      setRevealedSecret(null);
      setNotice(`Rotated secret for "${clientId}". Click Reveal Secret to view.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to rotate secret');
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateUser(e: React.FormEvent) {
    e.preventDefault();
    if (!activeWorkspace || !instance) return;
    setBusy(true);
    setError(null);
    try {
      await createAppUser(activeWorkspace.id, instance.id, {
        username: newUsername.trim(),
        email: newEmail.trim(),
        temporaryPassword: newPassword,
      });
      setNewUsername('');
      setNewEmail('');
      setNewPassword('');
      setShowNewUser(false);
      setNotice('Application user created.');
      await refreshAuthUsage(activeWorkspace.id, instance.id);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create user');
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteInstance(e: React.FormEvent) {
    e.preventDefault();
    if (!activeWorkspace || !instance) return;
    setBusy(true);
    setError(null);
    try {
      await deleteAuthInstance(activeWorkspace.id, instance.id, confirmName);
      router.push('/dashboard/auth');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <Link href="/dashboard/auth">
            <Button variant="outline" size="sm">
              <ArrowLeft className="mr-1.5 h-3.5 w-3.5" />
              Back to Auth
            </Button>
          </Link>
          {instance ? (
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-semibold tracking-tight">{instance.name}</h1>
              <Badge variant={statusBadgeVariant(instance.status)}>{instance.status}</Badge>
              <Badge variant="secondary">OIDC / OAuth 2.0</Badge>
            </div>
          ) : null}
        </div>

        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => void loadAll()}>
            <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
            Refresh
          </Button>
          {instance && canManageAdmin && instance.status !== 'DELETED' ? (
            <Button
              variant="destructive"
              size="sm"
              onClick={() => setConfirmDelete(true)}
              disabled={busy}
            >
              <Trash2 className="mr-1.5 h-3.5 w-3.5" />
              Delete Realm
            </Button>
          ) : null}
        </div>
      </div>

      {error ? (
        <div className="flex items-center gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      ) : null}

      {notice ? (
        <div className="flex items-center gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-700 dark:text-emerald-300">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{notice}</span>
        </div>
      ) : null}

      {confirmDelete && instance ? (
        <Card className="border-destructive/50">
          <CardHeader>
            <CardTitle className="text-destructive">Confirm Realm Deletion</CardTitle>
            <CardDescription>
              Deleting <strong>{instance.name}</strong> permanently deletes this authentication instance, all application users, and all OIDC clients. Type <strong>{instance.name}</strong> to confirm.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleDeleteInstance} className="flex flex-wrap items-center gap-2">
              <Input
                placeholder={instance.name}
                value={confirmName}
                onChange={(e) => setConfirmName(e.target.value)}
                required
              />
              <Button type="button" variant="ghost" onClick={() => setConfirmDelete(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="destructive" disabled={busy}>
                Confirm Delete
              </Button>
            </form>
          </CardContent>
        </Card>
      ) : null}

      {loading || !instance ? (
        <p className="text-sm text-muted-foreground">Loading authentication instance...</p>
      ) : (
        <div className="space-y-6">
          <div className="flex flex-wrap gap-1 border-b border-[var(--border)] pb-2">
            {(
              [
                ['overview', 'Overview'],
                ['users', 'Users'],
                ['clients', 'Applications & OIDC Clients'],
                ['identity-providers', 'Identity Providers'],
                ['appearance', 'Appearance'],
                ['email-templates', 'Email Templates'],
                ['security-policies', 'Security Policies'],
                ['sessions', 'Sessions'],
                ['analytics', 'Analytics & Events'],
                ['integration', 'Integration Guide'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                  activeTab === id
                    ? 'bg-[var(--primary)] text-[var(--primary-foreground)]'
                    : 'text-[var(--muted-foreground)] hover:bg-[var(--muted)] hover:text-[var(--foreground)]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {activeTab === 'appearance' ? (
            <AuthAppearanceStudio
              workspaceId={activeWorkspace?.id ?? ''}
              instanceId={instance.id}
              canManage={canManageAdmin}
              firstClientId={instance.clients[0]?.clientId}
              firstRedirectUri={(instance.clients[0]?.redirectUris as string[] | undefined)?.[0]}
            />
          ) : activeTab === 'identity-providers' ? (
            <IdentityProvidersPanel
              workspaceId={activeWorkspace?.id ?? ''}
              instanceId={instance.id}
              realmName={instance.realmName ?? ''}
              providers={idps}
              canManageAdmin={canManageAdmin}
              onRefresh={() => void loadTabData()}
            />
          ) : activeTab === 'email-templates' ? (
            <EmailTemplatesPanel
              workspaceId={activeWorkspace?.id ?? ''}
              instanceId={instance.id}
              state={emailState}
              canWrite={canManageUsers}
              canPublish={canManageAdmin}
              onUpdated={(next) => setEmailState(next)}
            />
          ) : activeTab === 'security-policies' ? (
            <SecurityPoliciesPanel
              workspaceId={activeWorkspace?.id ?? ''}
              instanceId={instance.id}
              policy={securityPolicy}
              canManageAdmin={canManageAdmin}
              onUpdated={(next) => setSecurityPolicy(next)}
            />
          ) : activeTab === 'sessions' ? (
            <SessionsPanel
              workspaceId={activeWorkspace?.id ?? ''}
              instanceId={instance.id}
              sessions={sessions}
              loading={sessionsLoading}
              canWrite={canManageUsers}
              onRefresh={() => void loadTabData()}
            />
          ) : activeTab === 'analytics' ? (
            <AuthAnalyticsPanel
              analytics={analytics}
              loading={analyticsLoading}
              onRefresh={() => void loadTabData()}
            />
          ) : activeTab === 'integration' ? (
            <IntegrationGuidePanel guide={integrationGuide} />
          ) : activeTab === 'users' ? (
            <AdvancedUsersPanel
              workspaceId={activeWorkspace?.id ?? ''}
              instanceId={instance.id}
              canManageUsers={canManageUsers}
              canManageAdmin={canManageAdmin}
              onCreateUser={async (payload) => {
                if (!activeWorkspace) return;
                await createAppUser(activeWorkspace.id, instance.id, {
                  username: payload.email.split('@')[0] || payload.email,
                  email: payload.email,
                  temporaryPassword: payload.password,
                  firstName: payload.firstName,
                  lastName: payload.lastName,
                });
                await refreshAuthUsage(activeWorkspace.id, instance.id);
                await loadAll();
              }}
            />
          ) : (
          <div className="space-y-6">
          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0">
                <div>
                  <CardTitle className="flex items-center gap-2 text-base">
                    <ShieldCheck className="h-4 w-4" />
                    Realm Configuration & Usage
                  </CardTitle>
                  <CardDescription>
                    Realm: {instance.realmName ?? 'Pending'}
                  </CardDescription>
                </div>
                {instance.status === 'READY' ? (
                  <Button variant="outline" size="sm" onClick={() => void handleRefreshUsage()} disabled={busy}>
                    Observe Usage
                  </Button>
                ) : null}
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                <div className="grid grid-cols-3 gap-3 rounded-lg border p-3">
                  <div>
                    <div className="text-xs text-muted-foreground">Users</div>
                    <div className="font-medium">
                      {instance.observedUserCount} / {instance.maxUsers}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-muted-foreground">Enabled / Disabled</div>
                    <div className="font-medium">
                      {instance.observedEnabledUsers} / {instance.observedDisabledUsers}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-muted-foreground">Clients</div>
                    <div className="font-medium">
                      {instance.clients.length} / {instance.maxClients}
                    </div>
                  </div>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span>
                    Self-registration:{' '}
                    <strong>{instance.registrationAllowed ? 'Enabled' : 'Disabled'}</strong> • Min password:{' '}
                    <strong>{instance.passwordMinLength} chars</strong>
                  </span>
                  {canManageAdmin && instance.status === 'READY' ? (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => void handleToggleRegistration()}
                      disabled={busy}
                    >
                      {instance.registrationAllowed ? 'Disable Registration' : 'Enable Registration'}
                    </Button>
                  ) : null}
                </div>
                <p className="text-xs text-muted-foreground">{instance.isolationNotice}</p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">OIDC Endpoints & Integration</CardTitle>
                <CardDescription>Verify JWTs with JWKS (never decode without signature verification)</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2 text-xs">
                <div>
                  <span className="text-muted-foreground">Issuer URL</span>
                  <div className="font-mono break-all">{instance.issuerUrl ?? 'Pending'}</div>
                </div>
                <div>
                  <span className="text-muted-foreground">Discovery URL</span>
                  <div className="font-mono break-all">{instance.discoveryUrl ?? 'Pending'}</div>
                </div>
                <div>
                  <span className="text-muted-foreground">JWKS URL</span>
                  <div className="font-mono break-all">{instance.jwksUrl ?? 'Pending'}</div>
                </div>
                <pre className="overflow-x-auto rounded-md bg-muted p-2.5 text-xs">
{`import { createRemoteJWKSet, jwtVerify } from 'jose';
const JWKS = createRemoteJWKSet(new URL('${instance.jwksUrl ?? '...'}'));
const { payload } = await jwtVerify(token, JWKS, { issuer: '${instance.issuerUrl ?? '...'}' });`}
                </pre>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0">
              <div>
                <CardTitle className="flex items-center gap-2 text-base">
                  <KeyRound className="h-4 w-4" />
                  Application Clients ({instance.clients.length}/{instance.maxClients})
                </CardTitle>
                <CardDescription>Public PKCE (browser) and Confidential (server) OIDC clients</CardDescription>
              </div>
              {canManageAdmin && instance.status === 'READY' ? (
                <Button size="sm" onClick={() => setShowNewClient((v) => !v)}>
                  <Plus className="mr-1.5 h-3.5 w-3.5" />
                  New Client
                </Button>
              ) : null}
            </CardHeader>
            <CardContent className="space-y-4">
              {revealedSecret ? (
                <div className="rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-xs">
                  <strong>One-time Secret ({revealedSecret.clientId} v{revealedSecret.secretVersion}):</strong>{' '}
                  <code className="font-mono">{revealedSecret.clientSecret}</code>
                </div>
              ) : null}

              {showNewClient && canManageAdmin ? (
                <form onSubmit={handleCreateClient} className="grid gap-3 rounded-lg border p-3 sm:grid-cols-2">
                  <div className="space-y-1">
                    <Label>Client ID</Label>
                    <Input
                      placeholder="e.g. backend-api"
                      value={newClientId}
                      onChange={(e) => setNewClientId(e.target.value)}
                      required
                    />
                  </div>
                  <div className="space-y-1">
                    <Label>Client Type</Label>
                    <select
                      className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
                      value={newClientType}
                      onChange={(e) =>
                        setNewClientType(e.target.value as 'PUBLIC_PKCE' | 'CONFIDENTIAL')
                      }
                    >
                      <option value="CONFIDENTIAL">CONFIDENTIAL (Server-side)</option>
                      <option value="PUBLIC_PKCE">PUBLIC_PKCE (Browser PKCE S256)</option>
                    </select>
                  </div>
                  <div className="space-y-1 sm:col-span-2">
                    <Label>Approved Redirect URIs (comma-separated, no wildcards)</Label>
                    <Input
                      value={newRedirects}
                      onChange={(e) => setNewRedirects(e.target.value)}
                      required
                    />
                  </div>
                  <div className="flex justify-end gap-2 sm:col-span-2">
                    <Button type="button" variant="ghost" size="sm" onClick={() => setShowNewClient(false)}>
                      Cancel
                    </Button>
                    <Button type="submit" size="sm" disabled={busy}>
                      Create Client
                    </Button>
                  </div>
                </form>
              ) : null}

              <div className="divide-y divide-border text-sm">
                {instance.clients.map((c) => {
                  const redirectList = (c.redirectUris as string[]) ?? [];
                  const previewUrl =
                    c.clientType === 'PUBLIC_PKCE' && instance.status === 'READY'
                      ? buildCustomAuthorizeUrl(c.clientId, redirectList)
                      : '';
                  return (
                  <div key={c.id} className="space-y-3 py-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-medium">{c.clientId}</span>
                          <Badge variant="default">{c.clientType}</Badge>
                          <Badge variant="secondary">Template: devcloud-login</Badge>
                        </div>
                        <div className="text-xs text-muted-foreground">
                          Redirects: {redirectList.join(', ')}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {c.clientType === 'PUBLIC_PKCE' && instance.status === 'READY' ? (
                          <>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                if (previewUrl) {
                                  void navigator.clipboard?.writeText(previewUrl);
                                  setCopiedAuthUrlClientId(c.clientId);
                                  setTimeout(() => setCopiedAuthUrlClientId(null), 2000);
                                }
                              }}
                            >
                              {copiedAuthUrlClientId === c.clientId ? 'Copied URL' : 'Copy OIDC URL'}
                            </Button>
                            <Button
                              size="sm"
                              variant="default"
                              onClick={() => void handleTestPkceLogin(c.clientId, redirectList)}
                            >
                              <ExternalLink className="mr-1.5 h-3.5 w-3.5" />
                              {pkceFlow === 'register' ? 'Test OIDC Register' : 'Test OIDC PKCE Login'}
                            </Button>
                          </>
                        ) : null}
                      {c.clientType === 'CONFIDENTIAL' && canManageAdmin ? (
                        <>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => void handleRevealSecret(c.clientId)}
                            disabled={busy}
                          >
                            Reveal Secret
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => void handleRotateSecret(c.clientId)}
                            disabled={busy}
                          >
                            <RotateCcw className="mr-1 h-3 w-3" />
                            Rotate
                          </Button>
                        </>
                      ) : null}
                      {canManageAdmin && c.clientId !== 'app-web' ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() =>
                            void deleteAuthClient(activeWorkspace!.id, instance.id, c.clientId).then(() =>
                              loadAll(),
                            )
                          }
                        >
                          <Trash2 className="h-3.5 w-3.5 text-destructive" />
                        </Button>
                      ) : null}
                    </div>
                    </div>
                    {c.clientType === 'PUBLIC_PKCE' && instance.status === 'READY' && (
                      <div className="space-y-2 rounded-lg border border-border bg-muted/30 p-3 text-xs">
                        <div className="grid gap-2 sm:grid-cols-4">
                          <label className="space-y-1">
                            <span className="text-[11px] font-medium text-muted-foreground">Flow</span>
                            <select
                              value={pkceFlow}
                              onChange={(e) => setPkceFlow(e.target.value as 'login' | 'register')}
                              className="h-8 w-full rounded border border-input bg-background px-2 text-xs"
                            >
                              <option value="login">Sign In (Login)</option>
                              <option value="register">Create Account (Register)</option>
                            </select>
                          </label>
                          <label className="space-y-1">
                            <span className="text-[11px] font-medium text-muted-foreground">Redirect URI</span>
                            <select
                              value={pkceRedirectByClient[c.clientId] || redirectList[0] || ''}
                              onChange={(e) =>
                                setPkceRedirectByClient((prev) => ({ ...prev, [c.clientId]: e.target.value }))
                              }
                              className="h-8 w-full rounded border border-input bg-background px-2 text-xs"
                            >
                              {redirectList.map((uri) => (
                                <option key={uri} value={uri}>
                                  {uri}
                                </option>
                              ))}
                            </select>
                          </label>
                          <label className="space-y-1">
                            <span className="text-[11px] font-medium text-muted-foreground">Scopes</span>
                            <Input
                              value={pkceScope}
                              onChange={(e) => setPkceScope(e.target.value)}
                              className="h-8 text-xs"
                              placeholder="openid profile email"
                            />
                          </label>
                          <label className="space-y-1">
                            <span className="text-[11px] font-medium text-muted-foreground">Prompt</span>
                            <select
                              value={pkcePrompt}
                              onChange={(e) => setPkcePrompt(e.target.value)}
                              className="h-8 w-full rounded border border-input bg-background px-2 text-xs"
                            >
                              <option value="">Default</option>
                              <option value="login">Force Login (prompt=login)</option>
                              <option value="consent">Consent (prompt=consent)</option>
                            </select>
                          </label>
                        </div>
                        <div className="break-all rounded border border-border bg-background p-2 font-mono text-[11px] text-muted-foreground">
                          {previewUrl}
                        </div>
                      </div>
                    )}
                  </div>
                  );
                })}
              </div>
            </CardContent>
          </Card>

          {canManageUsers ? (
            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0">
                <div>
                  <CardTitle className="flex items-center gap-2 text-base">
                    <Users className="h-4 w-4" />
                    Application Users ({users.length})
                  </CardTitle>
                  <CardDescription>End users stored in this authentication instance</CardDescription>
                </div>
                {instance.status === 'READY' ? (
                  <Button size="sm" onClick={() => setShowNewUser((v) => !v)}>
                    <UserPlus className="mr-1.5 h-3.5 w-3.5" />
                    Create User
                  </Button>
                ) : null}
              </CardHeader>
              <CardContent className="space-y-4">
                {showNewUser ? (
                  <form onSubmit={handleCreateUser} className="grid gap-3 rounded-lg border p-3 sm:grid-cols-3">
                    <Input
                      placeholder="Username"
                      value={newUsername}
                      onChange={(e) => setNewUsername(e.target.value)}
                      required
                    />
                    <Input
                      type="email"
                      placeholder="user@example.com"
                      value={newEmail}
                      onChange={(e) => setNewEmail(e.target.value)}
                      required
                    />
                    <Input
                      type="password"
                      placeholder={`Password (min ${instance.passwordMinLength})`}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      required
                    />
                    <div className="flex justify-end gap-2 sm:col-span-3">
                      <Button type="button" variant="ghost" size="sm" onClick={() => setShowNewUser(false)}>
                        Cancel
                      </Button>
                      <Button type="submit" size="sm" disabled={busy}>
                        Create App User
                      </Button>
                    </div>
                  </form>
                ) : null}

                <Input
                  placeholder="Search users by username or email..."
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                />

                {users.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No application users found.</p>
                ) : (
                  <div className="divide-y divide-border text-sm">
                    {users.map((u) => (
                      <div key={u.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                        <div>
                          <div className="flex items-center gap-2 font-medium">
                            <span>{u.username}</span>
                            <Badge variant={u.enabled ? 'success' : 'secondary'}>
                              {u.enabled ? 'Enabled' : 'Disabled'}
                            </Badge>
                          </div>
                          <div className="text-xs text-muted-foreground">{u.email}</div>
                        </div>
                        <div className="flex items-center gap-2">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              void setAppUserEnabled(
                                activeWorkspace!.id,
                                instance.id,
                                u.id,
                                !u.enabled,
                              ).then(() => loadAll())
                            }
                          >
                            {u.enabled ? 'Disable' : 'Enable'}
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              void logoutAppUser(activeWorkspace!.id, instance.id, u.id).then(() =>
                                setNotice(`Revoked sessions for ${u.username}.`),
                              )
                            }
                          >
                            <LogOut className="mr-1 h-3 w-3" />
                            Revoke Sessions
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() =>
                              void deleteAppUser(activeWorkspace!.id, instance.id, u.id).then(() =>
                                loadAll(),
                              )
                            }
                          >
                            <Trash2 className="h-3.5 w-3.5 text-destructive" />
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          ) : null}
          </div>
          )}
        </div>
      )}
    </div>
  );
}
