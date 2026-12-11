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
  Folder,
  LayoutGrid,
  Link2,
  Lock,
  RefreshCw,
  Settings,
  Trash2,
  Upload,
} from 'lucide-react';
import { useDashboardUser } from '@/components/dashboard/dashboard-shell';
import { StorageAnalyticsPanel } from '@/components/dashboard/storage-explorer/analytics-panel';
import { FileBrowser } from '@/components/dashboard/storage-explorer/file-browser';
import { SharedLinksPanel } from '@/components/dashboard/storage-explorer/shared-links-panel';
import { UploadManager } from '@/components/dashboard/storage-explorer/upload-manager';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { statusBadgeVariant } from '@/lib/resource-client';
import {
  deleteBucket,
  formatBytes,
  getBucketAnalytics,
  getBucketDetail,
  listBucketShareLinks,
  listObjects,
  reconcileBucket,
  type ListObjectsResponse,
  type StorageAnalyticsResponse,
  type StorageBucketDetail,
  type StorageShareLinkItem,
} from '@/lib/storage-client';

export default function BucketDetailPage() {
  const params = useParams<{ bucketId: string }>();
  const router = useRouter();
  const bucketId = params?.bucketId ?? '';
  const { activeWorkspace } = useDashboardUser();

  const [bucket, setBucket] = React.useState<StorageBucketDetail | null>(null);
  const [objectsData, setObjectsData] = React.useState<ListObjectsResponse | null>(null);
  const [prefix, setPrefix] = React.useState('');
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);

  const [confirmDeleteBucket, setConfirmDeleteBucket] = React.useState(false);
  const [busy, setBusy] = React.useState(false);

  type ExplorerTab =
    | 'overview'
    | 'explorer'
    | 'uploads'
    | 'shares'
    | 'analytics'
    | 'settings';
  const [activeTab, setActiveTab] = React.useState<ExplorerTab>('overview');
  const [refreshSignal, setRefreshSignal] = React.useState(0);
  const [shares, setShares] = React.useState<StorageShareLinkItem[]>([]);
  const [sharesLoading, setSharesLoading] = React.useState(false);
  const [preselectedShareKey, setPreselectedShareKey] = React.useState<string | null>(null);
  const [analytics, setAnalytics] = React.useState<StorageAnalyticsResponse | null>(null);
  const [analyticsLoading, setAnalyticsLoading] = React.useState(false);

  const myRole = activeWorkspace?.role;
  const canWriteObjects = myRole === 'OWNER' || myRole === 'ADMIN' || myRole === 'DEVELOPER';
  const canDeleteBucket = myRole === 'OWNER' || myRole === 'ADMIN';

  const loadAll = React.useCallback(async () => {
    if (!activeWorkspace || !bucketId) return;
    try {
      const detail = await getBucketDetail(activeWorkspace.id, bucketId);
      setBucket(detail);
      if (detail.status === 'READY' && !detail.isSimulation) {
        const objs = await listObjects(activeWorkspace.id, detail.id, prefix);
        setObjectsData(objs);
      } else {
        setObjectsData(null);
      }
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load bucket');
    } finally {
      setLoading(false);
    }
  }, [activeWorkspace, bucketId, prefix]);

  React.useEffect(() => {
    setLoading(true);
    void loadAll();
  }, [loadAll]);

  const inFlight = bucket?.status === 'PROVISIONING' || bucket?.status === 'DELETING';
  React.useEffect(() => {
    if (!inFlight) return;
    const timer = setInterval(() => {
      void loadAll();
    }, 1500);
    return () => clearInterval(timer);
  }, [inFlight, loadAll]);

  const loadShares = React.useCallback(async () => {
    if (!activeWorkspace || !bucket || bucket.status !== 'READY' || bucket.isSimulation) return;
    setSharesLoading(true);
    try {
      const list = await listBucketShareLinks(activeWorkspace.id, bucket.id);
      setShares(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load share links');
    } finally {
      setSharesLoading(false);
    }
  }, [activeWorkspace, bucket]);

  const loadAnalytics = React.useCallback(async () => {
    if (!activeWorkspace || !bucket || bucket.status !== 'READY' || bucket.isSimulation) return;
    setAnalyticsLoading(true);
    try {
      const res = await getBucketAnalytics(activeWorkspace.id, bucket.id);
      setAnalytics(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load storage analytics');
    } finally {
      setAnalyticsLoading(false);
    }
  }, [activeWorkspace, bucket]);

  React.useEffect(() => {
    if (!bucket || bucket.status !== 'READY' || bucket.isSimulation) return;
    if (activeTab === 'shares') void loadShares();
    if (activeTab === 'analytics') void loadAnalytics();
  }, [activeTab, bucket, loadShares, loadAnalytics]);

  async function handleReconcile() {
    if (!activeWorkspace || !bucket) return;
    setBusy(true);
    setError(null);
    try {
      const res = await reconcileBucket(activeWorkspace.id, bucket.id);
      setNotice(`Reconciled bucket: ${res.objectCount} objects (${formatBytes(res.usedBytes)}).`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Reconciliation failed');
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteBucket() {
    if (!activeWorkspace || !bucket) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await deleteBucket(activeWorkspace.id, bucket.id);
      setConfirmDeleteBucket(false);
      setNotice('Bucket deletion queued.');
      await loadAll();
      router.push('/dashboard/storage');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Bucket deletion failed');
      setConfirmDeleteBucket(false);
    } finally {
      setBusy(false);
    }
  }

  const usedPct =
    bucket && bucket.allocatedBytes > 0
      ? Math.min(100, Math.round((bucket.usedBytes / bucket.allocatedBytes) * 100))
      : 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <Link href="/dashboard/storage">
            <Button variant="outline" size="sm">
              <ArrowLeft className="mr-1.5 h-3.5 w-3.5" />
              Back to Storage
            </Button>
          </Link>
          {bucket ? (
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-semibold tracking-tight">{bucket.name}</h1>
              <Badge variant={statusBadgeVariant(bucket.status)}>{bucket.status}</Badge>
              <Badge variant="default">
                {bucket.isSimulation ? 'Simulation' : 'Object Storage'}
              </Badge>
              <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                <Lock className="h-3 w-3" />
                {bucket.accessMode}
              </span>
            </div>
          ) : null}
        </div>

        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => void loadAll()}>
            <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
            Refresh
          </Button>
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

      {confirmDeleteBucket && bucket ? (
        <Card className="border-destructive/50">
          <CardHeader>
            <CardTitle className="text-destructive">Confirm Bucket Deletion</CardTitle>
            <CardDescription>
              Bucket <strong>{bucket.name}</strong> must be empty before deletion. Reserved workspace quota will be released once deletion completes.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex items-center justify-end gap-2">
            <Button variant="ghost" onClick={() => setConfirmDeleteBucket(false)} disabled={busy}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={() => void handleDeleteBucket()} disabled={busy}>
              {busy ? 'Deleting...' : 'Confirm Delete'}
            </Button>
          </CardContent>
        </Card>
      ) : null}

      {loading || !bucket ? (
        <p className="text-sm text-muted-foreground">Loading bucket...</p>
      ) : (
        <div className="space-y-6">
          {/* Storage Explorer Tabs */}
          <div className="flex flex-wrap gap-1.5 border-b border-border pb-2">
            {(
              [
                { id: 'overview', label: 'Overview', icon: LayoutGrid },
                { id: 'explorer', label: 'File Explorer', icon: Folder },
                { id: 'uploads', label: 'Upload Manager', icon: Upload },
                { id: 'shares', label: 'Shared Links', icon: Link2 },
                { id: 'analytics', label: 'Usage and Analytics', icon: Activity },
                { id: 'settings', label: 'Settings', icon: Settings },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                    active
                      ? 'bg-primary text-primary-foreground'
                      : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {tab.label}
                </button>
              );
            })}
          </div>

          {activeTab === 'overview' && (
            <div className="space-y-6">
              <Card>
                <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
                  <div>
                    <CardTitle className="text-base">Storage Usage & Capacity</CardTitle>
                    <CardDescription>
                      {bucket.environment?.project?.name} / {bucket.environment?.name}
                    </CardDescription>
                  </div>
                  {bucket.status === 'READY' && !bucket.isSimulation ? (
                    <Button variant="outline" size="sm" onClick={() => void handleReconcile()} disabled={busy}>
                      Reconcile
                    </Button>
                  ) : null}
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                    <div className="h-full bg-primary transition-all" style={{ width: `${usedPct}%` }} />
                  </div>
                  <div className="grid grid-cols-2 gap-4 text-sm sm:grid-cols-4">
                    <div>
                      <div className="text-xs text-muted-foreground">Actual Stored</div>
                      <div className="font-medium">{formatBytes(bucket.usedBytes)}</div>
                    </div>
                    <div>
                      <div className="text-xs text-muted-foreground">Reserved Capacity</div>
                      <div className="font-medium">{formatBytes(bucket.allocatedBytes)}</div>
                    </div>
                    <div>
                      <div className="text-xs text-muted-foreground">Pending Uploads</div>
                      <div className="font-medium">{formatBytes(bucket.reservedBytes)}</div>
                    </div>
                    <div>
                      <div className="text-xs text-muted-foreground">Objects</div>
                      <div className="font-medium">{bucket.objectCount}</div>
                    </div>
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Storage Explorer Quick Actions</CardTitle>
                  <CardDescription>
                    Browse prefixes, upload files, manage expiring share links, and inspect usage analytics.
                  </CardDescription>
                </CardHeader>
                <CardContent className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                  <Button variant="outline" size="sm" onClick={() => setActiveTab('explorer')}>
                    <Folder className="mr-1.5 h-3.5 w-3.5" />
                    Open File Explorer
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => setActiveTab('uploads')}>
                    <Upload className="mr-1.5 h-3.5 w-3.5" />
                    Open Upload Manager
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => setActiveTab('shares')}>
                    <Link2 className="mr-1.5 h-3.5 w-3.5" />
                    Manage Share Links
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => setActiveTab('analytics')}>
                    <Activity className="mr-1.5 h-3.5 w-3.5" />
                    View Analytics
                  </Button>
                </CardContent>
              </Card>
            </div>
          )}

          {activeTab === 'explorer' && (
            bucket.status !== 'READY' || bucket.isSimulation ? (
              <Card>
                <CardContent className="py-8 text-sm text-muted-foreground">
                  {bucket.isSimulation
                    ? 'This is a simulated bucket. Create a standard Object Storage bucket to store files.'
                    : `Bucket is currently ${bucket.status}. File Explorer is available once READY.`}
                </CardContent>
              </Card>
            ) : (
              <FileBrowser
                workspaceId={activeWorkspace!.id}
                bucketId={bucket.id}
                bucketName={bucket.name}
                prefix={prefix}
                canWrite={canWriteObjects}
                refreshSignal={refreshSignal}
                onPrefixChange={setPrefix}
                onShareObject={(key) => {
                  setPreselectedShareKey(key);
                  setActiveTab('shares');
                }}
                onDataChanged={() => {
                  setRefreshSignal((s) => s + 1);
                  void loadAll();
                }}
              />
            )
          )}

          {activeTab === 'uploads' && (
            bucket.status !== 'READY' || bucket.isSimulation ? (
              <Card>
                <CardContent className="py-8 text-sm text-muted-foreground">
                  Upload Manager is available only for Ready Object Storage buckets.
                </CardContent>
              </Card>
            ) : (
              <UploadManager
                workspaceId={activeWorkspace!.id}
                bucketId={bucket.id}
                currentPrefix={prefix}
                existingKeys={new Set((objectsData?.objects ?? []).map((o) => o.key))}
                maxObjectSizeBytes={bucket.integration.maxObjectSizeBytes}
                availableBytes={bucket.availableBytes}
                canWrite={canWriteObjects}
                onUploadComplete={() => {
                  setRefreshSignal((s) => s + 1);
                  void loadAll();
                }}
              />
            )
          )}

          {activeTab === 'shares' && (
            <SharedLinksPanel
              workspaceId={activeWorkspace!.id}
              bucketId={bucket.id}
              shares={shares}
              objects={objectsData?.objects ?? []}
              loading={sharesLoading}
              canWrite={canWriteObjects}
              preselectedKey={preselectedShareKey}
              onRefresh={() => void loadShares()}
            />
          )}

          {activeTab === 'analytics' && (
            <StorageAnalyticsPanel
              analytics={analytics}
              loading={analyticsLoading}
              onRefresh={() => void loadAnalytics()}
            />
          )}

          {activeTab === 'settings' && (
            <div className="space-y-4">
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-base">
                    <Code2 className="h-4 w-4" />
                    Developer Integration & Bucket Settings
                  </CardTitle>
                  <CardDescription>
                    Control-plane API integration details for {bucket.name}
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3 text-sm">
                  <div className="grid gap-2 sm:grid-cols-2">
                    <div>
                      <span className="text-xs text-muted-foreground">Bucket Slug</span>
                      <div className="font-mono text-xs">{bucket.integration.bucketName}</div>
                    </div>
                    <div>
                      <span className="text-xs text-muted-foreground">Physical Bucket ID</span>
                      <div className="font-mono text-xs">{bucket.integration.physicalBucket ?? 'Pending'}</div>
                    </div>
                    <div>
                      <span className="text-xs text-muted-foreground">Access Mode</span>
                      <div className="text-xs font-medium">{bucket.integration.accessMode}</div>
                    </div>
                    <div>
                      <span className="text-xs text-muted-foreground">Direct S3 Writes</span>
                      <div className="text-xs font-medium">{bucket.integration.directS3Status}</div>
                    </div>
                  </div>
                  <p className="text-xs text-muted-foreground">{bucket.integration.directS3Reason}</p>
                  <pre className="overflow-x-auto rounded-md bg-muted p-3 text-xs">
{`# Upload via authenticated control-plane API (streamed, max ${formatBytes(bucket.integration.maxObjectSizeBytes)})
curl -X POST "http://127.0.0.1:3000${bucket.integration.apiBasePath}/objects/upload?key=hello.txt" \\
  -H "Content-Type: application/octet-stream" \\
  --data-binary @hello.txt`}
                  </pre>
                </CardContent>
              </Card>

              {canDeleteBucket && bucket.status !== 'DELETED' && bucket.status !== 'DELETING' ? (
                <Card className="border-destructive/40">
                  <CardHeader>
                    <CardTitle className="text-base text-destructive">Danger Zone</CardTitle>
                    <CardDescription>
                      Deleting a bucket permanently removes its empty storage container and releases its reserved workspace quota.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="flex flex-wrap items-center justify-between gap-4">
                    <div className="text-xs text-muted-foreground">
                      Bucket <span className="font-mono font-medium">{bucket.name}</span> must be empty before deletion.
                    </div>
                    <Button
                      variant="destructive"
                      size="sm"
                      onClick={() => setConfirmDeleteBucket(true)}
                      disabled={busy}
                    >
                      <Trash2 className="mr-1.5 h-3.5 w-3.5" />
                      Delete Bucket
                    </Button>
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
