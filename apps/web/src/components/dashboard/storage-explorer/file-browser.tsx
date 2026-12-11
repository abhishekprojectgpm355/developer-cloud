'use client';

import * as React from 'react';
import {
  AlertCircle,
  Check,
  ChevronRight,
  Copy,
  Download,
  Eye,
  File as FileIcon,
  FileCode,
  FileImage,
  FileText,
  Folder,
  FolderInput,
  FolderPlus,
  LayoutGrid,
  List,
  Pencil,
  RefreshCw,
  Search,
  Share2,
  Trash2,
  X,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  copyExplorerObject,
  createFolder,
  deleteExplorerBatch,
  deleteObject,
  formatBytes,
  getObjectDownloadUrl,
  getObjectPreviewUrl,
  listExplorerObjects,
  moveExplorerObject,
  updateObjectMetadata,
  type ListObjectsResponse,
  type StorageObjectItem,
} from '@/lib/storage-client';

interface FileBrowserProps {
  workspaceId: string;
  bucketId: string;
  bucketName: string;
  prefix: string;
  canWrite: boolean;
  refreshSignal: number;
  onPrefixChange: (prefix: string) => void;
  onShareObject: (key: string) => void;
  onDataChanged: () => void;
}

function getFileIcon(contentType: string) {
  const mime = (contentType || '').toLowerCase();
  if (mime.startsWith('image/')) return FileImage;
  if (mime === 'application/json' || mime.includes('xml') || mime === 'text/csv') return FileCode;
  if (mime.startsWith('text/') || mime === 'application/pdf') return FileText;
  return FileIcon;
}

function isPreviewable(contentType: string): 'image' | 'text' | null {
  const mime = (contentType || '').split(';')[0]!.trim().toLowerCase();
  if (['image/png', 'image/jpeg', 'image/webp'].includes(mime)) return 'image';
  if (['text/plain', 'application/json', 'text/csv', 'text/markdown', 'application/xml', 'text/xml'].includes(mime)) {
    return 'text';
  }
  return null;
}

export function FileBrowser({
  workspaceId,
  bucketId,
  bucketName,
  prefix,
  canWrite,
  refreshSignal,
  onPrefixChange,
  onShareObject,
  onDataChanged,
}: FileBrowserProps) {
  const [data, setData] = React.useState<ListObjectsResponse | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);

  const [viewMode, setViewMode] = React.useState<'list' | 'grid'>('list');
  const [search, setSearch] = React.useState('');
  const [sortBy, setSortBy] = React.useState<'name' | 'size' | 'updatedAt'>('name');
  const [sortDir, setSortDir] = React.useState<'asc' | 'desc'>('asc');
  const [cursor, setCursor] = React.useState<string | undefined>(undefined);

  const [selectedKeys, setSelectedKeys] = React.useState<Set<string>>(new Set());
  const [activeObject, setActiveObject] = React.useState<StorageObjectItem | null>(null);

  const [showFolderForm, setShowFolderForm] = React.useState(false);
  const [newFolderName, setNewFolderName] = React.useState('');
  const [copiedKey, setCopiedKey] = React.useState<string | null>(null);

  // Action modals: rename / move / copy / batch delete
  const [keyAction, setKeyAction] = React.useState<{
    mode: 'rename' | 'move' | 'copy';
    sourceKey: string;
    destKey: string;
    overwrite: boolean;
  } | null>(null);
  const [confirmBatchDelete, setConfirmBatchDelete] = React.useState(false);

  // Preview state
  const [previewState, setPreviewState] = React.useState<{
    object: StorageObjectItem;
    kind: 'image' | 'text';
    textContent?: string;
    truncated?: boolean;
    error?: string;
  } | null>(null);

  // Custom metadata editor
  const [metaKeyInput, setMetaKeyInput] = React.useState('');
  const [metaValInput, setMetaValInput] = React.useState('');

  const loadObjects = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await listExplorerObjects(workspaceId, bucketId, {
        prefix: prefix || undefined,
        search: search.trim() || undefined,
        sortBy,
        sortDir,
        cursor,
        limit: 50,
      });
      setData(res);
      setSelectedKeys(new Set());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to list objects');
    } finally {
      setLoading(false);
    }
  }, [workspaceId, bucketId, prefix, search, sortBy, sortDir, cursor, refreshSignal]);

  React.useEffect(() => {
    void loadObjects();
  }, [loadObjects]);

  React.useEffect(() => {
    setCursor(undefined);
  }, [prefix, search, sortBy, sortDir]);

  const breadcrumbs = React.useMemo(() => {
    const parts = prefix ? prefix.split('/').filter(Boolean) : [];
    const items: Array<{ label: string; prefix: string }> = [{ label: bucketName, prefix: '' }];
    let acc = '';
    for (const p of parts) {
      acc += `${p}/`;
      items.push({ label: p, prefix: acc });
    }
    return items;
  }, [bucketName, prefix]);

  async function handleCreateFolder(e: React.FormEvent) {
    e.preventDefault();
    const clean = newFolderName.trim().replace(/^\/+|\/+$/g, '');
    if (!clean) return;
    setError(null);
    try {
      await createFolder(workspaceId, bucketId, `${prefix}${clean}/`);
      setNewFolderName('');
      setShowFolderForm(false);
      setNotice(`Created folder "${clean}/".`);
      void loadObjects();
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create folder');
    }
  }

  async function handleOpenPreview(obj: StorageObjectItem) {
    const kind = isPreviewable(obj.contentType);
    if (!kind) {
      setPreviewState({
        object: obj,
        kind: 'text',
        error: `Inline preview is not supported for "${obj.contentType}". Use Download instead.`,
      });
      return;
    }
    if (kind === 'image') {
      setPreviewState({ object: obj, kind: 'image' });
      return;
    }
    setPreviewState({ object: obj, kind: 'text', textContent: 'Loading preview...' });
    try {
      const resp = await fetch(getObjectPreviewUrl(workspaceId, bucketId, obj.key), {
        credentials: 'include',
        cache: 'no-store',
      });
      if (!resp.ok) {
        const errText = await resp.text();
        throw new Error(errText || `Preview failed (${resp.status})`);
      }
      const text = await resp.text();
      const truncated = resp.headers.get('X-Preview-Truncated') === 'true';
      setPreviewState({ object: obj, kind: 'text', textContent: text, truncated });
    } catch (err) {
      setPreviewState({
        object: obj,
        kind: 'text',
        error: err instanceof Error ? err.message : 'Preview failed',
      });
    }
  }

  async function handleKeyActionSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!keyAction) return;
    setError(null);
    try {
      if (keyAction.mode === 'copy') {
        await copyExplorerObject(workspaceId, bucketId, {
          sourceKey: keyAction.sourceKey,
          destinationKey: keyAction.destKey.trim(),
          overwrite: keyAction.overwrite,
        });
        setNotice(`Copied to "${keyAction.destKey.trim()}".`);
      } else {
        await moveExplorerObject(workspaceId, bucketId, {
          sourceKey: keyAction.sourceKey,
          destinationKey: keyAction.destKey.trim(),
          overwrite: keyAction.overwrite,
        });
        setNotice(
          `${keyAction.mode === 'rename' ? 'Renamed' : 'Moved'} to "${keyAction.destKey.trim()}".`,
        );
        if (activeObject?.key === keyAction.sourceKey) setActiveObject(null);
      }
      setKeyAction(null);
      void loadObjects();
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Operation failed');
    }
  }

  async function handleBatchDelete() {
    if (selectedKeys.size === 0) return;
    setError(null);
    try {
      const res = await deleteExplorerBatch(workspaceId, bucketId, Array.from(selectedKeys));
      setConfirmBatchDelete(false);
      setNotice(
        `Deleted ${res.deleted.length} object(s)${res.failed.length > 0 ? `, ${res.failed.length} failed` : ''}.`,
      );
      if (activeObject && res.deleted.includes(activeObject.key)) setActiveObject(null);
      void loadObjects();
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Batch delete failed');
    }
  }

  async function handleDeleteSingle(key: string) {
    setError(null);
    try {
      await deleteObject(workspaceId, bucketId, key);
      if (activeObject?.key === key) setActiveObject(null);
      setNotice(`Deleted "${key}".`);
      void loadObjects();
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed');
    }
  }

  async function handleAddMetadata(e: React.FormEvent) {
    e.preventDefault();
    if (!activeObject || !metaKeyInput.trim()) return;
    setError(null);
    try {
      const next = {
        ...(activeObject.customMetadata ?? {}),
        [metaKeyInput.trim()]: metaValInput,
      };
      const res = await updateObjectMetadata(workspaceId, bucketId, activeObject.key, next);
      setActiveObject({ ...activeObject, customMetadata: res.customMetadata });
      setMetaKeyInput('');
      setMetaValInput('');
      setNotice('Custom metadata updated.');
      void loadObjects();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update metadata');
    }
  }

  const folders = data?.folders ?? [];
  const objects = data?.objects ?? [];

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
      <div className="min-w-0 space-y-4">
        <Card>
          <CardHeader className="pb-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1 text-xs">
                {breadcrumbs.map((bc, idx) => (
                  <React.Fragment key={bc.prefix}>
                    {idx > 0 && <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" />}
                    <button
                      type="button"
                      onClick={() => onPrefixChange(bc.prefix)}
                      className={`rounded px-1.5 py-0.5 font-mono hover:bg-muted ${
                        idx === breadcrumbs.length - 1
                          ? 'font-semibold text-foreground'
                          : 'text-muted-foreground'
                      }`}
                    >
                      {bc.label}
                    </button>
                  </React.Fragment>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {canWrite && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setShowFolderForm((v) => !v)}
                  >
                    <FolderPlus className="mr-1 h-3.5 w-3.5" />
                    New Folder
                  </Button>
                )}
                <div className="flex rounded-md border border-border p-0.5">
                  <button
                    type="button"
                    onClick={() => setViewMode('list')}
                    className={`rounded p-1 ${
                      viewMode === 'list' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground'
                    }`}
                    title="List view"
                  >
                    <List className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode('grid')}
                    className={`rounded p-1 ${
                      viewMode === 'grid' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground'
                    }`}
                    title="Grid view"
                  >
                    <LayoutGrid className="h-3.5 w-3.5" />
                  </button>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => void loadObjects()}
                  disabled={loading}
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
                </Button>
              </div>
            </div>
          </CardHeader>

          <CardContent className="space-y-3">
            {error && (
              <div className="flex items-center gap-2 rounded border border-destructive/50 bg-destructive/10 p-2.5 text-xs text-destructive">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}
            {notice && (
              <div className="rounded border border-emerald-500/40 bg-emerald-500/10 p-2.5 text-xs text-emerald-700 dark:text-emerald-300">
                {notice}
              </div>
            )}

            {showFolderForm && (
              <form
                onSubmit={handleCreateFolder}
                className="flex flex-wrap items-center gap-2 rounded-md border border-border bg-muted/20 p-2.5"
              >
                <Input
                  value={newFolderName}
                  onChange={(e) => setNewFolderName(e.target.value)}
                  placeholder="folder-name"
                  className="h-8 max-w-xs font-mono text-xs"
                  required
                />
                <Button type="submit" size="sm">
                  Create
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => setShowFolderForm(false)}
                >
                  Cancel
                </Button>
              </form>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative min-w-[180px] flex-1">
                <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-muted-foreground" />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search objects in prefix..."
                  className="h-8 pl-8 text-xs"
                />
              </div>
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as 'name' | 'size' | 'updatedAt')}
                className="h-8 rounded border border-border bg-background px-2 text-xs"
              >
                <option value="name">Sort: Name</option>
                <option value="size">Sort: Size</option>
                <option value="updatedAt">Sort: Modified</option>
              </select>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-8 px-2 text-xs"
                onClick={() => setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))}
              >
                {sortDir.toUpperCase()}
              </Button>
              {canWrite && selectedKeys.size > 0 && (
                <Button
                  type="button"
                  size="sm"
                  variant="destructive"
                  className="h-8 text-xs"
                  onClick={() => setConfirmBatchDelete(true)}
                >
                  <Trash2 className="mr-1 h-3.5 w-3.5" />
                  Delete Selected ({selectedKeys.size})
                </Button>
              )}
            </div>

            {confirmBatchDelete && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-destructive/50 bg-destructive/10 p-2.5 text-xs">
                <span>
                  Permanently delete <strong>{selectedKeys.size}</strong> selected object(s)?
                </span>
                <div className="flex gap-2">
                  <Button type="button" size="sm" variant="destructive" onClick={handleBatchDelete}>
                    Confirm Delete
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setConfirmBatchDelete(false)}
                  >
                    Cancel
                  </Button>
                </div>
              </div>
            )}

            {keyAction && (
              <form
                onSubmit={handleKeyActionSubmit}
                className="space-y-2.5 rounded-lg border border-border bg-muted/30 p-3 text-xs"
              >
                <p className="font-semibold capitalize">
                  {keyAction.mode} Object:{' '}
                  <span className="font-mono font-normal">{keyAction.sourceKey}</span>
                </p>
                <p className="text-muted-foreground">
                  {keyAction.mode === 'copy'
                    ? 'Copies object to destination key and reserves temporary quota.'
                    : 'Copies to destination key, verifies integrity, then removes source (copy-and-delete, non-atomic).'}
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <Input
                    value={keyAction.destKey}
                    onChange={(e) =>
                      setKeyAction((prev) => (prev ? { ...prev, destKey: e.target.value } : null))
                    }
                    className="h-8 flex-1 font-mono text-xs"
                    required
                  />
                  <label className="flex items-center gap-1">
                    <input
                      type="checkbox"
                      checked={keyAction.overwrite}
                      onChange={(e) =>
                        setKeyAction((prev) =>
                          prev ? { ...prev, overwrite: e.target.checked } : null,
                        )
                      }
                    />
                    Overwrite if exists
                  </label>
                  <Button type="submit" size="sm">
                    Confirm
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setKeyAction(null)}
                  >
                    Cancel
                  </Button>
                </div>
              </form>
            )}

            {viewMode === 'list' ? (
              <div className="overflow-x-auto rounded border border-border">
                <table className="w-full text-left text-xs">
                  <thead className="bg-muted">
                    <tr className="border-b border-border text-muted-foreground">
                      {canWrite && (
                        <th className="w-8 px-2 py-2">
                          <input
                            type="checkbox"
                            checked={
                              objects.length > 0 &&
                              objects.every((o) => selectedKeys.has(o.key))
                            }
                            onChange={(e) => {
                              if (e.target.checked) {
                                setSelectedKeys(new Set(objects.map((o) => o.key)));
                              } else {
                                setSelectedKeys(new Set());
                              }
                            }}
                          />
                        </th>
                      )}
                      <th className="px-3 py-2">Name</th>
                      <th className="px-3 py-2">Size</th>
                      <th className="px-3 py-2">Type</th>
                      <th className="px-3 py-2">Modified</th>
                      <th className="px-3 py-2 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {folders.map((f) => (
                      <tr key={f.prefix} className="border-b border-border/50 hover:bg-muted/30">
                        {canWrite && <td className="px-2 py-2" />}
                        <td className="px-3 py-2" colSpan={5}>
                          <button
                            type="button"
                            onClick={() => onPrefixChange(f.prefix)}
                            className="flex items-center gap-2 font-mono font-medium text-primary hover:underline"
                          >
                            <Folder className="h-4 w-4 text-amber-500" />
                            <span>{f.name}/</span>
                          </button>
                        </td>
                      </tr>
                    ))}

                    {objects.length === 0 && folders.length === 0 && (
                      <tr>
                        <td
                          colSpan={canWrite ? 6 : 5}
                          className="px-3 py-8 text-center text-muted-foreground"
                        >
                          {loading ? 'Loading objects...' : 'No objects in this prefix.'}
                        </td>
                      </tr>
                    )}

                    {objects.map((obj) => {
                      const Icon = getFileIcon(obj.contentType);
                      const isActive = activeObject?.key === obj.key;
                      return (
                        <tr
                          key={obj.id}
                          className={`border-b border-border/50 hover:bg-muted/30 ${
                            isActive ? 'bg-primary/5' : ''
                          }`}
                        >
                          {canWrite && (
                            <td className="px-2 py-2">
                              <input
                                type="checkbox"
                                checked={selectedKeys.has(obj.key)}
                                onChange={(e) => {
                                  setSelectedKeys((prev) => {
                                    const next = new Set(prev);
                                    if (e.target.checked) next.add(obj.key);
                                    else next.delete(obj.key);
                                    return next;
                                  });
                                }}
                              />
                            </td>
                          )}
                          <td className="px-3 py-2">
                            <button
                              type="button"
                              onClick={() => setActiveObject(obj)}
                              className="flex items-center gap-2 text-left font-mono font-medium text-foreground hover:underline"
                            >
                              <Icon className="h-4 w-4 shrink-0 text-muted-foreground" />
                              <span className="max-w-[240px] truncate">{obj.name}</span>
                            </button>
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap">
                            {formatBytes(obj.sizeBytes)}
                          </td>
                          <td className="px-3 py-2 text-muted-foreground">{obj.contentType}</td>
                          <td className="px-3 py-2 whitespace-nowrap text-muted-foreground">
                            {new Date(obj.updatedAt).toLocaleString()}
                          </td>
                          <td className="px-3 py-2 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                className="h-7 px-1.5"
                                title="Preview"
                                onClick={() => void handleOpenPreview(obj)}
                              >
                                <Eye className="h-3.5 w-3.5" />
                              </Button>
                              <a
                                href={getObjectDownloadUrl(workspaceId, bucketId, obj.key)}
                                className="inline-flex h-7 items-center rounded px-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                                title="Download"
                              >
                                <Download className="h-3.5 w-3.5" />
                              </a>
                              {canWrite && (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="ghost"
                                  className="h-7 px-1.5"
                                  title="Share link"
                                  onClick={() => onShareObject(obj.key)}
                                >
                                  <Share2 className="h-3.5 w-3.5" />
                                </Button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-3">
                {folders.map((f) => (
                  <button
                    key={f.prefix}
                    type="button"
                    onClick={() => onPrefixChange(f.prefix)}
                    className="flex items-center gap-2 rounded-lg border border-border p-3 text-left hover:border-primary/50 hover:bg-muted/30"
                  >
                    <Folder className="h-5 w-5 shrink-0 text-amber-500" />
                    <span className="truncate font-mono text-xs font-medium">{f.name}/</span>
                  </button>
                ))}
                {objects.map((obj) => {
                  const Icon = getFileIcon(obj.contentType);
                  const isActive = activeObject?.key === obj.key;
                  return (
                    <div
                      key={obj.id}
                      onClick={() => setActiveObject(obj)}
                      className={`cursor-pointer space-y-2 rounded-lg border p-3 text-xs transition-colors ${
                        isActive
                          ? 'border-primary bg-primary/5'
                          : 'border-border hover:border-primary/40'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <Icon className="h-5 w-5 shrink-0 text-primary" />
                        <Badge variant="secondary" className="text-[10px]">
                          {formatBytes(obj.sizeBytes)}
                        </Badge>
                      </div>
                      <div className="truncate font-mono font-medium" title={obj.key}>
                        {obj.name}
                      </div>
                      <div className="truncate text-[11px] text-muted-foreground">
                        {obj.contentType}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {data?.nextCursor && (
              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setCursor(data.nextCursor ?? undefined)}
                >
                  Next Page
                </Button>
              </div>
            )}
          </CardContent>
        </Card>

        {previewState && (
          <Card>
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <div>
                <CardTitle className="font-mono text-sm">
                  Preview: {previewState.object.name}
                </CardTitle>
                <CardDescription>
                  {previewState.object.contentType} • {formatBytes(previewState.object.sizeBytes)}
                  {previewState.truncated ? ' (truncated to 256 KiB)' : ''}
                </CardDescription>
              </div>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => setPreviewState(null)}
              >
                <X className="h-4 w-4" />
              </Button>
            </CardHeader>
            <CardContent>
              {previewState.error ? (
                <div className="space-y-2 text-xs text-muted-foreground">
                  <p>{previewState.error}</p>
                  <a href={getObjectDownloadUrl(workspaceId, bucketId, previewState.object.key)}>
                    <Button type="button" size="sm" variant="outline">
                      <Download className="mr-1.5 h-3.5 w-3.5" />
                      Download File
                    </Button>
                  </a>
                </div>
              ) : previewState.kind === 'image' ? (
                <div className="flex justify-center rounded border border-border bg-muted/20 p-4">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={getObjectPreviewUrl(workspaceId, bucketId, previewState.object.key, 'preview')}
                    alt={previewState.object.name}
                    className="max-h-[420px] rounded object-contain"
                  />
                </div>
              ) : (
                <pre className="max-h-[360px] overflow-auto rounded border border-border bg-muted/30 p-3 font-mono text-xs whitespace-pre-wrap">
                  {previewState.textContent}
                </pre>
              )}
            </CardContent>
          </Card>
        )}
      </div>

      {/* File Details & Metadata Inspector */}
      <Card className="h-fit">
        <CardHeader className="pb-3">
          <CardTitle className="text-base">File Details</CardTitle>
          <CardDescription>
            {activeObject ? activeObject.name : 'Select an object to inspect metadata and actions.'}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4 text-xs">
          {!activeObject ? (
            <p className="text-muted-foreground">No object selected.</p>
          ) : (
            <>
              <div className="space-y-2 rounded-lg border border-border p-3">
                <div>
                  <span className="text-muted-foreground">Object Key</span>
                  <div className="break-all font-mono font-medium">{activeObject.key}</div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <span className="text-muted-foreground">Size</span>
                    <div className="font-medium">{formatBytes(activeObject.sizeBytes)}</div>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Content-Type</span>
                    <div className="truncate font-mono">{activeObject.contentType}</div>
                  </div>
                </div>
                <div>
                  <span className="text-muted-foreground">Last Modified</span>
                  <div>{new Date(activeObject.updatedAt).toLocaleString()}</div>
                </div>
                <div>
                  <span className="text-muted-foreground">
                    ETag (provider tag, not guaranteed content checksum)
                  </span>
                  <div className="break-all font-mono text-[11px]">
                    {activeObject.etag ?? '—'}
                  </div>
                </div>
                {activeObject.sha256 && (
                  <div>
                    <span className="text-muted-foreground">SHA-256</span>
                    <div className="break-all font-mono text-[11px]">{activeObject.sha256}</div>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => void handleOpenPreview(activeObject)}
                >
                  <Eye className="mr-1 h-3.5 w-3.5" />
                  Preview
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    void navigator.clipboard.writeText(activeObject.key);
                    setCopiedKey(activeObject.key);
                    setTimeout(() => setCopiedKey(null), 1500);
                  }}
                >
                  {copiedKey === activeObject.key ? (
                    <Check className="mr-1 h-3.5 w-3.5 text-emerald-500" />
                  ) : (
                    <Copy className="mr-1 h-3.5 w-3.5" />
                  )}
                  Copy Path
                </Button>
                <a href={getObjectDownloadUrl(workspaceId, bucketId, activeObject.key)}>
                  <Button type="button" size="sm" variant="outline">
                    <Download className="mr-1 h-3.5 w-3.5" />
                    Download
                  </Button>
                </a>
                {canWrite && (
                  <>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        setKeyAction({
                          mode: 'rename',
                          sourceKey: activeObject.key,
                          destKey: activeObject.key,
                          overwrite: false,
                        })
                      }
                    >
                      <Pencil className="mr-1 h-3.5 w-3.5" />
                      Rename
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        setKeyAction({
                          mode: 'move',
                          sourceKey: activeObject.key,
                          destKey: activeObject.key,
                          overwrite: false,
                        })
                      }
                    >
                      <FolderInput className="mr-1 h-3.5 w-3.5" />
                      Move
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        setKeyAction({
                          mode: 'copy',
                          sourceKey: activeObject.key,
                          destKey: `${activeObject.key}.copy`,
                          overwrite: false,
                        })
                      }
                    >
                      <Copy className="mr-1 h-3.5 w-3.5" />
                      Copy
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => onShareObject(activeObject.key)}
                    >
                      <Share2 className="mr-1 h-3.5 w-3.5" />
                      Share
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="destructive"
                      onClick={() => void handleDeleteSingle(activeObject.key)}
                    >
                      <Trash2 className="mr-1 h-3.5 w-3.5" />
                      Delete
                    </Button>
                  </>
                )}
              </div>

              <div className="space-y-2 border-t border-border pt-3">
                <Label className="text-xs font-semibold">Custom Metadata</Label>
                {activeObject.customMetadata &&
                Object.keys(activeObject.customMetadata).length > 0 ? (
                  <div className="space-y-1">
                    {Object.entries(activeObject.customMetadata).map(([k, v]) => (
                      <div
                        key={k}
                        className="flex items-center justify-between rounded bg-muted/40 px-2 py-1 font-mono"
                      >
                        <span className="font-semibold">{k}</span>
                        <span className="truncate text-muted-foreground">{v}</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-muted-foreground">No custom metadata tags.</p>
                )}

                {canWrite && (
                  <form onSubmit={handleAddMetadata} className="space-y-1.5">
                    <div className="grid grid-cols-2 gap-1.5">
                      <Input
                        value={metaKeyInput}
                        onChange={(e) => setMetaKeyInput(e.target.value)}
                        placeholder="key"
                        className="h-7 font-mono text-xs"
                      />
                      <Input
                        value={metaValInput}
                        onChange={(e) => setMetaValInput(e.target.value)}
                        placeholder="value"
                        className="h-7 font-mono text-xs"
                      />
                    </div>
                    <Button type="submit" size="sm" variant="outline" className="h-7 w-full text-xs">
                      Save Metadata Tag
                    </Button>
                  </form>
                )}
              </div>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
