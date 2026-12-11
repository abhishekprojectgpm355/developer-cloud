'use client';

import * as React from 'react';
import { Check, Copy, Link2, RefreshCw, ShieldOff } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  createBucketShareLink,
  revokeBucketShareLink,
  type StorageObjectItem,
  type StorageShareLinkItem,
} from '@/lib/storage-client';

interface SharedLinksPanelProps {
  workspaceId: string;
  bucketId: string;
  shares: StorageShareLinkItem[];
  objects: StorageObjectItem[];
  loading: boolean;
  canWrite: boolean;
  preselectedKey?: string | null;
  onRefresh: () => void;
}

export function SharedLinksPanel({
  workspaceId,
  bucketId,
  shares,
  objects,
  loading,
  canWrite,
  preselectedKey,
  onRefresh,
}: SharedLinksPanelProps) {
  const [selectedKey, setSelectedKey] = React.useState(preselectedKey ?? '');
  const [ttlSeconds, setTtlSeconds] = React.useState('3600');
  const [label, setLabel] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [createdUrl, setCreatedUrl] = React.useState<string | null>(null);
  const [copied, setCopied] = React.useState(false);

  React.useEffect(() => {
    if (preselectedKey) setSelectedKey(preselectedKey);
    else if (!selectedKey && objects.length > 0) setSelectedKey(objects[0]!.key);
  }, [preselectedKey, objects, selectedKey]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedKey.trim()) return;
    setBusy(true);
    setError(null);
    setCreatedUrl(null);
    try {
      const res = await createBucketShareLink(workspaceId, bucketId, {
        key: selectedKey.trim(),
        expiresInSeconds: Number(ttlSeconds) || 3600,
        label: label.trim() || undefined,
      });
      const fullUrl =
        typeof window !== 'undefined' ? `${window.location.origin}${res.shareUrl}` : res.shareUrl;
      setCreatedUrl(fullUrl);
      setLabel('');
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create share link');
    } finally {
      setBusy(false);
    }
  }

  async function handleRevoke(shareId: string) {
    setBusy(true);
    setError(null);
    try {
      await revokeBucketShareLink(workspaceId, bucketId, shareId);
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to revoke share link');
    } finally {
      setBusy(false);
    }
  }

  async function handleCopy() {
    if (!createdUrl) return;
    await navigator.clipboard.writeText(createdUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  return (
    <div className="space-y-6">
      {canWrite && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Link2 className="h-4 w-4 text-primary" />
              Create Managed Expiring Share Link
            </CardTitle>
            <CardDescription>
              Generates a revocable, download-only bearer link for a single object. Only the SHA-256 token hash is stored server-side.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {error && (
              <div className="rounded border border-destructive/50 bg-destructive/10 p-2.5 text-xs text-destructive">
                {error}
              </div>
            )}

            <form onSubmit={handleCreate} className="grid gap-3 sm:grid-cols-4">
              <div className="space-y-1 sm:col-span-2">
                <Label className="text-xs">Object Key</Label>
                {objects.length > 0 ? (
                  <select
                    value={selectedKey}
                    onChange={(e) => setSelectedKey(e.target.value)}
                    className="h-9 w-full rounded-md border border-border bg-background px-2 font-mono text-xs"
                  >
                    {objects.map((o) => (
                      <option key={o.key} value={o.key}>
                        {o.key}
                      </option>
                    ))}
                  </select>
                ) : (
                  <Input
                    value={selectedKey}
                    onChange={(e) => setSelectedKey(e.target.value)}
                    placeholder="folder/file.png"
                    className="font-mono text-xs"
                    required
                  />
                )}
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Expiry</Label>
                <select
                  value={ttlSeconds}
                  onChange={(e) => setTtlSeconds(e.target.value)}
                  className="h-9 w-full rounded-md border border-border bg-background px-2 text-xs"
                >
                  <option value="300">5 minutes</option>
                  <option value="3600">1 hour</option>
                  <option value="86400">24 hours</option>
                  <option value="604800">7 days (max)</option>
                </select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Label (optional)</Label>
                <Input
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  placeholder="e.g. Lab handout"
                  className="text-xs"
                />
              </div>
              <div className="sm:col-span-4">
                <Button type="submit" size="sm" disabled={busy || !selectedKey.trim()}>
                  Create Share Link
                </Button>
              </div>
            </form>

            {createdUrl && (
              <div className="space-y-2 rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs">
                <p className="font-medium text-emerald-700 dark:text-emerald-300">
                  Share link created (copy now — raw token is shown once):
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <code className="flex-1 overflow-x-auto rounded bg-background px-2 py-1 font-mono text-[11px]">
                    {createdUrl}
                  </code>
                  <Button type="button" size="sm" variant="outline" onClick={handleCopy}>
                    {copied ? (
                      <Check className="mr-1 h-3.5 w-3.5 text-emerald-500" />
                    ) : (
                      <Copy className="mr-1 h-3.5 w-3.5" />
                    )}
                    {copied ? 'Copied' : 'Copy Link'}
                  </Button>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <div>
            <CardTitle className="text-base">Managed Share Links</CardTitle>
            <CardDescription>
              Active, expired, and revoked object share links for this private bucket.
            </CardDescription>
          </div>
          <Button type="button" size="sm" variant="outline" onClick={onRefresh} disabled={loading}>
            <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
        </CardHeader>
        <CardContent>
          {shares.length === 0 ? (
            <p className="text-sm text-muted-foreground">No share links created yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-border text-muted-foreground">
                    <th className="py-2 pr-3">Object Key</th>
                    <th className="py-2 pr-3">Label</th>
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2 pr-3">Downloads</th>
                    <th className="py-2 pr-3">Expires</th>
                    <th className="py-2">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {shares.map((s) => {
                    const isRevoked = Boolean(s.revokedAt);
                    const isExpired = !isRevoked && new Date(s.expiresAt) <= new Date();
                    return (
                      <tr key={s.id} className="border-b border-border/50">
                        <td className="max-w-[220px] truncate py-2 pr-3 font-mono" title={s.objectKey}>
                          {s.objectKey}
                        </td>
                        <td className="py-2 pr-3 text-muted-foreground">{s.label ?? '—'}</td>
                        <td className="py-2 pr-3">
                          <Badge
                            variant={
                              isRevoked ? 'warning' : isExpired ? 'secondary' : 'success'
                            }
                          >
                            {isRevoked ? 'REVOKED' : isExpired ? 'EXPIRED' : 'ACTIVE'}
                          </Badge>
                        </td>
                        <td className="py-2 pr-3 font-mono">{s.downloadCount}</td>
                        <td className="py-2 pr-3 whitespace-nowrap">
                          {new Date(s.expiresAt).toLocaleString()}
                        </td>
                        <td className="py-2">
                          {canWrite && !isRevoked && !isExpired && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              className="h-7 px-2 text-xs text-destructive"
                              onClick={() => void handleRevoke(s.id)}
                              disabled={busy}
                            >
                              <ShieldOff className="mr-1 h-3 w-3" />
                              Revoke
                            </Button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
