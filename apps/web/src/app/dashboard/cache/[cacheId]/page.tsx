'use client';

import * as React from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import {
  Activity,
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Code2,
  KeyRound,
  RefreshCw,
  Settings,
  ShieldAlert,
  Trash2,
  Zap,
} from 'lucide-react';
import { useDashboardUser } from '@/components/dashboard/dashboard-shell';
import { formatStatusLabel } from '@/lib/format-labels';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  deleteCache,
  deleteCacheEntry,
  getCache,
  getCacheEntry,
  listCacheKeys,
  setCacheEntry,
  updateCacheConfig,
  type CacheInstanceItem,
  type CacheKeySummary,
} from '@/lib/async-services-client';

type CacheTab = 'overview' | 'explorer' | 'metrics' | 'integration' | 'settings';

function formatBytes(b: number) {
  if (!b) return '0 B';
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  return `${(b / (1024 * 1024)).toFixed(2)} MB`;
}

export default function CacheDetailPage() {
  const params = useParams<{ cacheId: string }>();
  const router = useRouter();
  const cacheId = params?.cacheId ?? '';
  const { activeWorkspace } = useDashboardUser();

  const [cache, setCache] = React.useState<CacheInstanceItem | null>(null);
  const [keys, setKeys] = React.useState<CacheKeySummary[]>([]);
  const [prefix, setPrefix] = React.useState('');
  const [page, setPage] = React.useState(1);
  const [totalPages, setTotalPages] = React.useState(1);
  const [activeTab, setActiveTab] = React.useState<CacheTab>('overview');
  const [loading, setLoading] = React.useState(true);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);

  const [entryKey, setEntryKey] = React.useState('');
  const [entryVal, setEntryVal] = React.useState('');
  const [entryTtl, setEntryTtl] = React.useState('300');
  const [inspected, setInspected] = React.useState<{ key: string; value: unknown; ttlSeconds: number | null } | null>(null);

  const [defaultTtl, setDefaultTtl] = React.useState(3600);
  const [evictionPolicy, setEvictionPolicy] = React.useState('VOLATILE_LRU');
  const [confirmDelete, setConfirmDelete] = React.useState('');

  const canManage =
    activeWorkspace?.role === 'OWNER' ||
    activeWorkspace?.role === 'ADMIN' ||
    activeWorkspace?.role === 'DEVELOPER';
  const canDelete = activeWorkspace?.role === 'OWNER' || activeWorkspace?.role === 'ADMIN';

  const loadAll = React.useCallback(async () => {
    if (!activeWorkspace || !cacheId) return;
    setLoading(true);
    try {
      const [detail, keyRes] = await Promise.all([
        getCache(activeWorkspace.id, cacheId),
        listCacheKeys(activeWorkspace.id, cacheId, prefix, page).catch(() => ({
          items: [],
          pagination: { page: 1, total: 0, totalPages: 1 },
        })),
      ]);
      setCache(detail);
      setKeys(keyRes.items);
      setTotalPages(keyRes.pagination.totalPages);
      setDefaultTtl(detail.defaultTtlSeconds);
      setEvictionPolicy(detail.evictionPolicy);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load cache');
    } finally {
      setLoading(false);
    }
  }, [activeWorkspace, cacheId, prefix, page]);

  React.useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function handleSetEntry(e: React.FormEvent) {
    e.preventDefault();
    if (!activeWorkspace || !cache || !entryKey.trim()) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      let parsedVal: unknown = entryVal;
      if (entryVal.trim().startsWith('{') || entryVal.trim().startsWith('[')) {
        try { parsedVal = JSON.parse(entryVal); } catch {}
      }
      await setCacheEntry(activeWorkspace.id, cache.id, {
        key: entryKey.trim(),
        value: parsedVal,
        ttlSeconds: entryTtl.trim() ? Number(entryTtl) : null,
      });
      setEntryKey('');
      setEntryVal('');
      setNotice('Cache entry stored.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to set cache entry');
    } finally {
      setBusy(false);
    }
  }

  const tabs: Array<{ id: CacheTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'overview', label: 'Overview', icon: Zap },
    { id: 'explorer', label: `Key Explorer (${cache?.keyCount ?? 0})`, icon: KeyRound },
    { id: 'metrics', label: 'Metrics', icon: Activity },
    { id: 'integration', label: 'SDK & API', icon: Code2 },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <Link href="/dashboard/cache" className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground">
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Cache
          </Link>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-semibold tracking-tight">{cache?.name ?? 'Cache Studio'}</h1>
            {cache ? <Badge variant={cache.status === 'READY' ? 'success' : 'secondary'}>{formatStatusLabel(cache.status)}</Badge> : null}
          </div>
          {cache ? <p className="text-xs text-muted-foreground">Store and retrieve frequently accessed application data.</p> : null}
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

      {cache ? (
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
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Card>
                <CardHeader className="pb-2"><CardDescription>Stored Keys</CardDescription><CardTitle className="text-2xl">{cache.keyCount} / {cache.maxKeys}</CardTitle></CardHeader>
                <CardContent className="text-xs text-muted-foreground">Bounded per-tenant keyspace</CardContent>
              </Card>
              <Card>
                <CardHeader className="pb-2"><CardDescription>Logical Payload Size</CardDescription><CardTitle className="text-2xl">{formatBytes(cache.usedBytes)}</CardTitle></CardHeader>
                <CardContent className="text-xs text-muted-foreground">Logical capacity limit: {formatBytes(cache.maxMemoryBytes)}</CardContent>
              </Card>
              <Card>
                <CardHeader className="pb-2"><CardDescription>Cache Hits / Misses</CardDescription><CardTitle className="text-2xl">{cache.hitCount} / {cache.missCount}</CardTitle></CardHeader>
                <CardContent className="text-xs text-muted-foreground">Operations: {cache.opCount}</CardContent>
              </Card>
              <Card>
                <CardHeader className="pb-2"><CardDescription>Eviction &amp; TTL</CardDescription><CardTitle className="text-base">{formatStatusLabel(cache.evictionPolicy)}</CardTitle></CardHeader>
                <CardContent className="text-xs text-muted-foreground">Default TTL: {cache.defaultTtlSeconds}s</CardContent>
              </Card>
            </div>
          )}

          {activeTab === 'explorer' && (
            <div className="space-y-4">
              {canManage ? (
                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">Set Cache Entry</CardTitle>
                    <CardDescription>Supports strings and JSON objects (max 64 KiB/key). Values are never written to audit logs.</CardDescription>
                  </CardHeader>
                  <CardContent>
                    <form onSubmit={handleSetEntry} className="grid gap-3 sm:grid-cols-4">
                      <Input value={entryKey} onChange={(e) => setEntryKey(e.target.value)} placeholder="project:summary:1" required />
                      <Input value={entryVal} onChange={(e) => setEntryVal(e.target.value)} placeholder='{"count":3}' required />
                      <Input type="number" value={entryTtl} onChange={(e) => setEntryTtl(e.target.value)} placeholder="TTL (sec)" />
                      <Button type="submit" disabled={busy}>Set Key</Button>
                    </form>
                  </CardContent>
                </Card>
              ) : null}

              <Card>
                <CardHeader className="flex flex-row items-center justify-between gap-4">
                  <div>
                    <CardTitle className="text-base">Key Explorer</CardTitle>
                    <CardDescription>Prefix-filtered bounded pagination (max 20 per page).</CardDescription>
                  </div>
                  <Input value={prefix} onChange={(e) => { setPrefix(e.target.value); setPage(1); }} placeholder="Filter by key prefix..." className="max-w-xs" />
                </CardHeader>
                <CardContent className="space-y-3">
                  {keys.length === 0 ? (
                    <p className="text-sm text-muted-foreground">No keys stored.</p>
                  ) : (
                    keys.map((k) => (
                      <div key={k.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3 text-xs">
                        <div>
                          <span className="font-mono font-semibold">{k.key}</span>
                          <span className="ml-2 text-muted-foreground">
                            {k.valueType} • {formatBytes(k.sizeBytes)} • TTL: {k.ttlSeconds !== null ? `${k.ttlSeconds}s` : 'None'}
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={async () => {
                              const res = await getCacheEntry(activeWorkspace!.id, cache.id, k.key);
                              setInspected({ key: res.key, value: res.value, ttlSeconds: res.ttlSeconds });
                            }}
                          >
                            Inspect
                          </Button>
                          {canManage ? (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={async () => {
                                await deleteCacheEntry(activeWorkspace!.id, cache.id, k.key);
                                setNotice(`Deleted key "${k.key}".`);
                                await loadAll();
                              }}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          ) : null}
                        </div>
                      </div>
                    ))
                  )}
                  {totalPages > 1 ? (
                    <div className="flex justify-end gap-2 pt-2">
                      <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Prev</Button>
                      <Button variant="outline" size="sm" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>Next</Button>
                    </div>
                  ) : null}
                </CardContent>
              </Card>

              {inspected ? (
                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">Value: {inspected.key}</CardTitle>
                    <CardDescription>Remaining TTL: {inspected.ttlSeconds !== null ? `${inspected.ttlSeconds}s` : 'Persistent'}</CardDescription>
                  </CardHeader>
                  <CardContent>
                    <pre className="overflow-x-auto rounded bg-muted p-3 font-mono text-xs">
                      {typeof inspected.value === 'string' ? inspected.value : JSON.stringify(inspected.value, null, 2)}
                    </pre>
                  </CardContent>
                </Card>
              ) : null}
            </div>
          )}

          {activeTab === 'metrics' && (
            <div className="grid gap-4 sm:grid-cols-3">
              <Card><CardHeader className="pb-2"><CardDescription>Hits</CardDescription><CardTitle className="text-2xl">{cache.hitCount}</CardTitle></CardHeader></Card>
              <Card><CardHeader className="pb-2"><CardDescription>Misses</CardDescription><CardTitle className="text-2xl">{cache.missCount}</CardTitle></CardHeader></Card>
              <Card><CardHeader className="pb-2"><CardDescription>Total Operations</CardDescription><CardTitle className="text-2xl">{cache.opCount}</CardTitle></CardHeader></Card>
              <Card><CardHeader className="pb-2"><CardDescription>Expired Keys</CardDescription><CardTitle className="text-2xl">{cache.expiredCount}</CardTitle></CardHeader></Card>
              <Card><CardHeader className="pb-2"><CardDescription>Evicted Keys (LRU)</CardDescription><CardTitle className="text-2xl">{cache.evictedCount}</CardTitle></CardHeader></Card>
              <Card><CardHeader className="pb-2"><CardDescription>Logical Payload Bytes</CardDescription><CardTitle className="text-2xl">{formatBytes(cache.usedBytes)}</CardTitle></CardHeader></Card>
            </div>
          )}

          {activeTab === 'integration' && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">SDK & HTTP API Integration</CardTitle>
                <CardDescription>Requires API key scopes <span className="font-mono">cache:read</span> / <span className="font-mono">cache:write</span>.</CardDescription>
              </CardHeader>
              <CardContent>
                <pre className="overflow-x-auto rounded bg-muted p-4 text-xs font-mono">
{`import { DeveloperCloudClient } from '@cloud/sdk';
const client = new DeveloperCloudClient({ baseUrl: 'http://127.0.0.1:3000/api/v1', apiKey: process.env.DEVCLOUD_API_KEY!, workspaceId: '${cache.workspaceId}' });

await client.cache.set('${cache.id}', 'project:summary:1', { notes: 12 }, 300);
const item = await client.cache.get('${cache.id}', 'project:summary:1');`}
                </pre>
              </CardContent>
            </Card>
          )}

          {activeTab === 'settings' && (
            <div className="space-y-4">
              {canManage ? (
                <Card>
                  <CardHeader><CardTitle className="text-base">Cache Policy</CardTitle></CardHeader>
                  <CardContent className="grid gap-3 sm:grid-cols-3">
                    <div className="space-y-1">
                      <Label className="text-xs">Default TTL (seconds)</Label>
                      <Input type="number" value={defaultTtl} onChange={(e) => setDefaultTtl(Number(e.target.value))} />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs">Eviction Policy</Label>
                      <select value={evictionPolicy} onChange={(e) => setEvictionPolicy(e.target.value)} className="h-9 w-full rounded-md border border-border bg-background px-2 text-xs">
                        <option value="VOLATILE_LRU">VOLATILE_LRU</option>
                        <option value="NO_EVICTION">NO_EVICTION</option>
                      </select>
                    </div>
                    <div className="flex items-end">
                      <Button
                        disabled={busy}
                        onClick={async () => {
                          setBusy(true);
                          try {
                            await updateCacheConfig(activeWorkspace!.id, cache.id, { defaultTtlSeconds: defaultTtl, evictionPolicy });
                            setNotice('Cache policy updated.');
                            await loadAll();
                          } catch (err) {
                            setError(err instanceof Error ? err.message : 'Update failed');
                          } finally {
                            setBusy(false);
                          }
                        }}
                      >
                        Save Policy
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              ) : null}

              {canDelete ? (
                <Card className="border-destructive/40">
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2 text-base text-destructive"><ShieldAlert className="h-4 w-4" />Danger Zone</CardTitle>
                    <CardDescription>Deleting this cache permanently removes all cached entries.</CardDescription>
                  </CardHeader>
                  <CardContent className="flex flex-wrap items-center gap-2">
                    <Input value={confirmDelete} onChange={(e) => setConfirmDelete(e.target.value)} placeholder={cache.name} className="max-w-xs" />
                    <Button
                      variant="destructive"
                      disabled={busy || confirmDelete.trim() !== cache.name}
                      onClick={async () => {
                        await deleteCache(activeWorkspace!.id, cache.id, confirmDelete.trim());
                        router.push('/dashboard/cache');
                      }}
                    >
                      Delete Cache
                    </Button>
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
