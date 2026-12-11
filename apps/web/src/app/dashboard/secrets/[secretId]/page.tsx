'use client';

import * as React from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import {
  Activity,
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  History,
  Link2,
  Lock,
  RefreshCw,
  RotateCcw,
  Settings,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { useDashboardUser } from '@/components/dashboard/dashboard-shell';
import { formatStatusLabel } from '@/lib/format-labels';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { listApplications, type ApplicationItem } from '@/lib/applications-client';
import { listContainerApps, type ContainerAppItem } from '@/lib/container-hosting-client';
import {
  bindSecretToTarget,
  deleteSecret,
  getSecretDetail,
  restoreSecretVersion,
  retrieveSecretValue,
  revokeSecret,
  updateSecret,
  type SecretDetailItem,
} from '@/lib/secrets-client';

type SecretTab = 'overview' | 'versions' | 'bindings' | 'access' | 'settings';

export default function SecretDetailPage() {
  const params = useParams<{ secretId: string }>();
  const router = useRouter();
  const secretId = params?.secretId ?? '';
  const { activeWorkspace } = useDashboardUser();

  const [secret, setSecret] = React.useState<SecretDetailItem | null>(null);
  const [containers, setContainers] = React.useState<ContainerAppItem[]>([]);
  const [apps, setApps] = React.useState<ApplicationItem[]>([]);
  const [activeTab, setActiveTab] = React.useState<SecretTab>('overview');
  const [revealedValue, setRevealedValue] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);

  const [newValue, setNewValue] = React.useState('');
  const [rotationDays, setRotationDays] = React.useState('');
  const [targetType, setTargetType] = React.useState<'CONTAINER_APP' | 'APPLICATION'>('CONTAINER_APP');
  const [targetId, setTargetId] = React.useState('');
  const [envVarName, setEnvVarName] = React.useState('');
  const [confirmDelete, setConfirmDelete] = React.useState('');

  const canWrite =
    activeWorkspace?.role === 'OWNER' ||
    activeWorkspace?.role === 'ADMIN' ||
    activeWorkspace?.role === 'DEVELOPER';
  const canAdmin = activeWorkspace?.role === 'OWNER' || activeWorkspace?.role === 'ADMIN';

  const loadAll = React.useCallback(async () => {
    if (!activeWorkspace || !secretId) return;
    setLoading(true);
    try {
      const [det, cList, aList] = await Promise.all([
        getSecretDetail(activeWorkspace.id, secretId),
        listContainerApps(activeWorkspace.id).catch(() => []),
        listApplications(activeWorkspace.id).catch(() => []),
      ]);
      setSecret(det);
      setContainers(cList.filter((c) => c.environmentId === det.environmentId));
      setApps(aList.filter((a) => a.environmentId === det.environmentId));
      setRotationDays(det.rotationIntervalDays ? String(det.rotationIntervalDays) : '');
      setEnvVarName((prev) => prev || det.name);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load secret');
    } finally {
      setLoading(false);
    }
  }, [activeWorkspace, secretId]);

  React.useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function handleReveal() {
    if (!activeWorkspace || !secret) return;
    if (revealedValue !== null) {
      setRevealedValue(null);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await retrieveSecretValue(activeWorkspace.id, secret.id);
      setRevealedValue(res.value);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Retrieval denied');
    } finally {
      setBusy(false);
    }
  }

  async function handleUpdateValue(e: React.FormEvent) {
    e.preventDefault();
    if (!activeWorkspace || !secret || !newValue) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await updateSecret(activeWorkspace.id, secret.id, { value: newValue });
      setNewValue('');
      setRevealedValue(null);
      setNotice('New encrypted secret version created.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Update failed');
    } finally {
      setBusy(false);
    }
  }

  async function handleBind(e: React.FormEvent) {
    e.preventDefault();
    if (!activeWorkspace || !secret || !targetId || !envVarName.trim()) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await bindSecretToTarget(activeWorkspace.id, secret.id, {
        targetType,
        targetId,
        envVarName: envVarName.trim(),
      });
      setNotice('Secret bound to target. Redeploy target container to apply runtime env.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Binding failed');
    } finally {
      setBusy(false);
    }
  }

  const tabs: Array<{ id: SecretTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'overview', label: 'Overview', icon: Lock },
    { id: 'versions', label: `Versions (${secret?.versions.length ?? 0})`, icon: History },
    { id: 'bindings', label: `Bindings (${secret?.bindings.length ?? 0})`, icon: Link2 },
    { id: 'access', label: 'Access History', icon: Activity },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <Link href="/dashboard/secrets" className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground">
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Secrets Manager
          </Link>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="font-mono text-2xl font-semibold tracking-tight">{secret?.name ?? 'Secret'}</h1>
            {secret ? <Badge variant={secret.status === 'ACTIVE' ? 'success' : 'warning'}>{secret.status}</Badge> : null}
            {secret ? <Badge variant="secondary">v{secret.currentVersion}</Badge> : null}
            {secret?.rotationDue ? <Badge variant="warning">Rotation Due</Badge> : null}
          </div>
          {secret ? (
            <p className="text-xs text-muted-foreground">
              {secret.environment?.project?.name ?? 'Project'} / {secret.environment?.name ?? 'Env'} • Encryption: {formatStatusLabel(secret.backend)}
            </p>
          ) : null}
        </div>
        <Button variant="outline" size="sm" onClick={() => void loadAll()} disabled={loading || busy}>
          <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
          Refresh
        </Button>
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

      {secret ? (
        <div className="space-y-6">
          <div className="flex flex-wrap gap-2 border-b border-border pb-3">
            {tabs.map((t) => {
              const Icon = t.icon;
              return (
                <Button key={t.id} variant={activeTab === t.id ? 'default' : 'ghost'} size="sm" onClick={() => setActiveTab(t.id)}>
                  <Icon className="mr-1.5 h-3.5 w-3.5" />
                  {t.label}
                </Button>
              );
            })}
          </div>

          {activeTab === 'overview' && (
            <div className="space-y-4">
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Masked Secret Value</CardTitle>
                  <CardDescription>
                    Authorized retrieval is audited and returned with Cache-Control: no-store. Never persisted in browser storage.
                  </CardDescription>
                </CardHeader>
                <CardContent className="flex flex-wrap items-center justify-between gap-3">
                  <div className="rounded bg-muted px-3 py-2 font-mono text-xs">
                    {revealedValue !== null ? revealedValue : secret.maskedPreview}
                  </div>
                  {canWrite ? (
                    <Button variant="outline" size="sm" disabled={busy || secret.status !== 'ACTIVE'} onClick={() => void handleReveal()}>
                      {revealedValue !== null ? <EyeOff className="mr-1.5 h-3.5 w-3.5" /> : <Eye className="mr-1.5 h-3.5 w-3.5" />}
                      {revealedValue !== null ? 'Hide Value' : 'Reveal Value'}
                    </Button>
                  ) : null}
                </CardContent>
              </Card>

              {canWrite && secret.status === 'ACTIVE' ? (
                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">Manual Secret Replacement (New Version)</CardTitle>
                    <CardDescription>
                      Replacing a secret creates v{secret.currentVersion + 1} and marks unpinned bindings for redeployment. It does not automatically rotate external database/provider passwords.
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    <form onSubmit={handleUpdateValue} className="flex flex-wrap items-center gap-2">
                      <Input type="password" value={newValue} onChange={(e) => setNewValue(e.target.value)} placeholder="New secret value" className="max-w-sm" required />
                      <Button type="submit" disabled={busy || !newValue}>Update Value</Button>
                    </form>
                  </CardContent>
                </Card>
              ) : null}
            </div>
          )}

          {activeTab === 'versions' && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Version History</CardTitle>
                <CardDescription>Metadata and ciphertext checksums only. Plaintext values are never listed.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                {secret.versions.map((v) => (
                  <div key={v.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3 text-xs">
                    <div>
                      <span className="font-mono font-semibold">v{v.version}</span>
                      <span className="ml-2 text-muted-foreground">
                        key:{v.keyVersion} • sha256:{v.checksumSha256.slice(0, 14)} • {new Date(v.createdAt).toLocaleString()}
                      </span>
                    </div>
                    {canWrite && v.version !== secret.currentVersion && secret.status === 'ACTIVE' ? (
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={busy}
                        onClick={async () => {
                          await restoreSecretVersion(activeWorkspace!.id, secret.id, v.version);
                          setNotice(`Restored v${v.version} as a new version.`);
                          await loadAll();
                        }}
                      >
                        <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
                        Restore as New
                      </Button>
                    ) : null}
                  </div>
                ))}
              </CardContent>
            </Card>
          )}

          {activeTab === 'bindings' && (
            <div className="space-y-4">
              {canWrite && secret.status === 'ACTIVE' ? (
                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">Bind Secret to Container or Application</CardTitle>
                    <CardDescription>
                      Only same-environment resources can be bound. Runtime env vars are visible to the container process.
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    <form onSubmit={handleBind} className="grid gap-3 sm:grid-cols-4">
                      <select
                        value={targetType}
                        onChange={(e) => {
                          setTargetType(e.target.value as 'CONTAINER_APP' | 'APPLICATION');
                          setTargetId('');
                        }}
                        className="h-9 rounded-md border border-border bg-background px-2 text-xs"
                      >
                        <option value="CONTAINER_APP">Container App</option>
                        <option value="APPLICATION">Application</option>
                      </select>
                      <select
                        value={targetId}
                        onChange={(e) => setTargetId(e.target.value)}
                        className="h-9 rounded-md border border-border bg-background px-2 text-xs"
                        required
                      >
                        <option value="">Select target...</option>
                        {targetType === 'CONTAINER_APP'
                          ? containers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)
                          : apps.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                      </select>
                      <Input value={envVarName} onChange={(e) => setEnvVarName(e.target.value)} placeholder="ENV_VAR_NAME" className="font-mono" required />
                      <Button type="submit" disabled={busy || !targetId}>Bind Secret</Button>
                    </form>
                  </CardContent>
                </Card>
              ) : null}

              <Card>
                <CardHeader><CardTitle className="text-base">Active Resource Bindings</CardTitle></CardHeader>
                <CardContent className="space-y-2">
                  {secret.bindings.length === 0 ? (
                    <p className="text-sm text-muted-foreground">No bindings configured.</p>
                  ) : (
                    secret.bindings.map((b) => (
                      <div key={b.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3 text-xs">
                        <div>
                          <span className="font-mono font-semibold">{b.envVarName}</span> → {b.targetType} ({b.targetId})
                        </div>
                        <div className="flex items-center gap-2">
                          <Badge variant="secondary">{b.pinnedVersion ? `Pinned v${b.pinnedVersion}` : 'Tracks Current'}</Badge>
                          {b.redeployRequired ? <Badge variant="warning">Redeploy Required</Badge> : null}
                        </div>
                      </div>
                    ))
                  )}
                </CardContent>
              </Card>
            </div>
          )}

          {activeTab === 'access' && (
            <Card>
              <CardHeader><CardTitle className="text-base">Secret Access History</CardTitle></CardHeader>
              <CardContent className="space-y-2">
                {secret.accessLogs.map((log) => (
                  <div key={log.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3 text-xs">
                    <span className="font-mono">{log.action} (v{log.version ?? '—'}) by {log.actorType}:{log.actorId}</span>
                    <span className="text-muted-foreground">{new Date(log.createdAt).toLocaleString()}</span>
                  </div>
                ))}
              </CardContent>
            </Card>
          )}

          {activeTab === 'settings' && (
            <div className="space-y-4">
              {canWrite ? (
                <Card>
                  <CardHeader><CardTitle className="text-base">Rotation Reminder</CardTitle></CardHeader>
                  <CardContent className="flex flex-wrap items-center gap-2">
                    <Input type="number" value={rotationDays} onChange={(e) => setRotationDays(e.target.value)} placeholder="Days (e.g. 90)" className="max-w-xs" />
                    <Button
                      disabled={busy}
                      onClick={async () => {
                        await updateSecret(activeWorkspace!.id, secret.id, {
                          rotationIntervalDays: rotationDays ? Number(rotationDays) : null,
                        });
                        setNotice('Rotation reminder updated.');
                        await loadAll();
                      }}
                    >
                      Save Reminder
                    </Button>
                  </CardContent>
                </Card>
              ) : null}

              {canAdmin ? (
                <Card className="border-destructive/40">
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2 text-base text-destructive"><ShieldAlert className="h-4 w-4" />Danger Zone</CardTitle>
                    <CardDescription>Revoking disables retrieval immediately. Deleting permanently removes all versions and bindings.</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    {secret.status === 'ACTIVE' ? (
                      <Button
                        variant="outline"
                        disabled={busy}
                        onClick={async () => {
                          await revokeSecret(activeWorkspace!.id, secret.id);
                          setNotice('Secret revoked.');
                          await loadAll();
                        }}
                      >
                        Revoke Secret
                      </Button>
                    ) : null}
                    <div className="flex flex-wrap items-center gap-2">
                      <Input value={confirmDelete} onChange={(e) => setConfirmDelete(e.target.value)} placeholder={secret.name} className="max-w-xs" />
                      <Button
                        variant="destructive"
                        disabled={busy || confirmDelete.trim() !== secret.name}
                        onClick={async () => {
                          await deleteSecret(activeWorkspace!.id, secret.id, confirmDelete.trim());
                          router.push('/dashboard/secrets');
                        }}
                      >
                        <Trash2 className="mr-1.5 h-4 w-4" />
                        Delete Secret
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              ) : null}
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}
