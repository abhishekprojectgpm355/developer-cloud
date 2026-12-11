'use client';

import * as React from 'react';
import {
  AlertCircle,
  CheckCircle2,
  FileUp,
  RefreshCw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { formatBytes, uploadObjectWithProgress } from '@/lib/storage-client';

interface UploadQueueItem {
  id: string;
  file: File;
  key: string;
  progress: number;
  status: 'queued' | 'conflict' | 'uploading' | 'completed' | 'failed' | 'cancelled';
  error?: string;
  overwriteApproved: boolean;
}

interface UploadManagerProps {
  workspaceId: string;
  bucketId: string;
  currentPrefix: string;
  existingKeys: Set<string>;
  maxObjectSizeBytes: number;
  availableBytes: number;
  canWrite: boolean;
  onUploadComplete: () => void;
}

const MAX_CONCURRENT_UPLOADS = 2;

export function UploadManager({
  workspaceId,
  bucketId,
  currentPrefix,
  existingKeys,
  maxObjectSizeBytes,
  availableBytes,
  canWrite,
  onUploadComplete,
}: UploadManagerProps) {
  const [items, setItems] = React.useState<UploadQueueItem[]>([]);
  const [dragOver, setDragOver] = React.useState(false);
  const inputRef = React.useRef<HTMLInputElement | null>(null);
  const controllersRef = React.useRef<Map<string, AbortController>>(new Map());

  const addFiles = (fileList: FileList | File[]) => {
    const arr = Array.from(fileList);
    if (arr.length === 0) return;

    const newItems: UploadQueueItem[] = arr.map((file) => {
      const key = `${currentPrefix}${file.name}`;
      const isConflict = existingKeys.has(key);
      const exceedsSingle = file.size > maxObjectSizeBytes;
      return {
        id: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        file,
        key,
        progress: 0,
        status: exceedsSingle ? 'failed' : isConflict ? 'conflict' : 'queued',
        error: exceedsSingle
          ? `File size (${formatBytes(file.size)}) exceeds max object size (${formatBytes(maxObjectSizeBytes)})`
          : undefined,
        overwriteApproved: !isConflict,
      };
    });

    setItems((prev) => [...prev, ...newItems]);
  };

  React.useEffect(() => {
    const uploadingCount = items.filter((i) => i.status === 'uploading').length;
    if (uploadingCount >= MAX_CONCURRENT_UPLOADS) return;

    const slots = MAX_CONCURRENT_UPLOADS - uploadingCount;
    const candidates = items.filter((i) => i.status === 'queued').slice(0, slots);
    if (candidates.length === 0) return;

    for (const item of candidates) {
      const controller = new AbortController();
      controllersRef.current.set(item.id, controller);

      setItems((prev) =>
        prev.map((p) => (p.id === item.id ? { ...p, status: 'uploading', error: undefined } : p)),
      );

      void uploadObjectWithProgress(
        workspaceId,
        bucketId,
        item.key,
        item.file,
        (pct) => {
          setItems((prev) => prev.map((p) => (p.id === item.id ? { ...p, progress: pct } : p)));
        },
        controller.signal,
      )
        .then(() => {
          controllersRef.current.delete(item.id);
          setItems((prev) =>
            prev.map((p) =>
              p.id === item.id ? { ...p, status: 'completed', progress: 100 } : p,
            ),
          );
          onUploadComplete();
        })
        .catch((err) => {
          controllersRef.current.delete(item.id);
          const msg = err instanceof Error ? err.message : 'Upload failed';
          const isCancel = msg.toLowerCase().includes('cancelled');
          setItems((prev) =>
            prev.map((p) =>
              p.id === item.id
                ? { ...p, status: isCancel ? 'cancelled' : 'failed', error: msg }
                : p,
            ),
          );
        });
    }
  }, [items, workspaceId, bucketId, onUploadComplete]);

  if (!canWrite) {
    return (
      <Card>
        <CardContent className="py-8 text-sm text-muted-foreground">
          Uploading objects requires OWNER, ADMIN, or DEVELOPER workspace role.
        </CardContent>
      </Card>
    );
  }

  const totalCount = items.length;
  const overallProgress =
    totalCount > 0
      ? Math.round(items.reduce((acc, i) => acc + i.progress, 0) / totalCount)
      : 0;
  const hasFailed = items.some((i) => i.status === 'failed' || i.status === 'cancelled');

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Upload className="h-4 w-4 text-primary" />
            Upload Manager
          </CardTitle>
          <CardDescription>
            Target prefix:{' '}
            <code className="font-mono text-foreground">{currentPrefix || '/ (bucket root)'}</code>{' '}
            • Max object: {formatBytes(maxObjectSizeBytes)} • Remaining quota:{' '}
            {formatBytes(availableBytes)}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              if (e.dataTransfer.files) addFiles(e.dataTransfer.files);
            }}
            className={`flex flex-col items-center justify-center rounded-lg border-2 border-dashed p-8 text-center transition-colors ${
              dragOver
                ? 'border-primary bg-primary/5'
                : 'border-border bg-muted/20 hover:border-primary/50'
            }`}
          >
            <FileUp className="mb-2 h-8 w-8 text-muted-foreground" />
            <p className="text-sm font-medium text-foreground">
              Drag and drop multiple files here
            </p>
            <p className="mb-3 text-xs text-muted-foreground">
              Uploads stream through the API with server-side quota reservations (max {MAX_CONCURRENT_UPLOADS} concurrent).
            </p>
            <input
              ref={inputRef}
              type="file"
              multiple
              className="hidden"
              onChange={(e) => {
                if (e.target.files) addFiles(e.target.files);
                e.target.value = '';
              }}
            />
            <Button type="button" size="sm" onClick={() => inputRef.current?.click()}>
              Select Files
            </Button>
          </div>

          {items.length > 0 && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2">
                  <span className="font-medium">
                    Overall Progress: {overallProgress}% ({items.filter((i) => i.status === 'completed').length}/{items.length} completed)
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  {hasFailed && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        setItems((prev) =>
                          prev.map((p) =>
                            p.status === 'failed' || p.status === 'cancelled'
                              ? { ...p, status: 'queued', progress: 0, error: undefined }
                              : p,
                          ),
                        )
                      }
                    >
                      <RefreshCw className="mr-1 h-3.5 w-3.5" />
                      Retry Failed
                    </Button>
                  )}
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      setItems((prev) => prev.filter((p) => p.status === 'uploading'))
                    }
                  >
                    <Trash2 className="mr-1 h-3.5 w-3.5" />
                    Clear Finished
                  </Button>
                </div>
              </div>

              <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full bg-primary transition-all"
                  style={{ width: `${overallProgress}%` }}
                />
              </div>

              <div className="divide-y divide-border rounded-lg border border-border">
                {items.map((item) => (
                  <div key={item.id} className="space-y-1.5 p-3 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-mono font-medium text-foreground">
                          {item.key}
                        </div>
                        <div className="text-muted-foreground">{formatBytes(item.file.size)}</div>
                      </div>
                      <div className="flex items-center gap-2">
                        <Badge
                          variant={
                            item.status === 'completed'
                              ? 'success'
                              : item.status === 'failed' || item.status === 'conflict'
                                ? 'warning'
                                : 'secondary'
                          }
                        >
                          {item.status.toUpperCase()}
                        </Badge>
                        {item.status === 'uploading' && (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            className="h-7 px-2 text-destructive"
                            onClick={() => controllersRef.current.get(item.id)?.abort()}
                          >
                            <X className="mr-1 h-3.5 w-3.5" />
                            Cancel
                          </Button>
                        )}
                        {item.status === 'conflict' && (
                          <div className="flex items-center gap-1">
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              className="h-7 px-2 text-xs"
                              onClick={() =>
                                setItems((prev) =>
                                  prev.map((p) =>
                                    p.id === item.id
                                      ? { ...p, status: 'queued', overwriteApproved: true }
                                      : p,
                                  ),
                                )
                              }
                            >
                              Overwrite
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              className="h-7 px-2 text-xs"
                              onClick={() =>
                                setItems((prev) => prev.filter((p) => p.id !== item.id))
                              }
                            >
                              Skip
                            </Button>
                          </div>
                        )}
                        {item.status === 'failed' && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-7 px-2 text-xs"
                            onClick={() =>
                              setItems((prev) =>
                                prev.map((p) =>
                                  p.id === item.id
                                    ? { ...p, status: 'queued', progress: 0, error: undefined }
                                    : p,
                                ),
                              )
                            }
                          >
                            Retry
                          </Button>
                        )}
                      </div>
                    </div>

                    {item.status === 'uploading' && (
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                        <div
                          className="h-full bg-primary transition-all"
                          style={{ width: `${item.progress}%` }}
                        />
                      </div>
                    )}

                    {item.status === 'conflict' && (
                      <p className="text-amber-600 dark:text-amber-400">
                        An object with this key already exists. Confirm overwrite or skip.
                      </p>
                    )}

                    {item.error && (
                      <div className="flex items-center gap-1.5 text-destructive">
                        <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                        <span>{item.error}</span>
                      </div>
                    )}

                    {item.status === 'completed' && (
                      <div className="flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400">
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                        <span>Uploaded and quota committed</span>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
