'use client';

import * as React from 'react';
import { Archive, Download, RotateCcw, ShieldCheck, Trash2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { DatabaseBackupItem } from '@/lib/database-client';
import { formatBytes } from '@/lib/storage-client';

interface BackupsPanelProps {
  backups: DatabaseBackupItem[];
  canManageAdmin: boolean;
  busy: boolean;
  isSimulation: boolean;
  onCreateBackup: () => void;
  onCleanupBackups: () => void;
  onUpdatePolicy: (retentionDays: number, scheduleCron: string | null) => void;
  onRestoreBackup: (backupId: string, name: string) => void;
  onVerifyBackup?: (backupId: string) => void;
  onDownloadBackup?: (backupId: string) => void;
  onDeleteBackup?: (backupId: string) => void;
}

export function BackupsPanel({
  backups,
  canManageAdmin,
  busy,
  isSimulation,
  onCreateBackup,
  onCleanupBackups,
  onUpdatePolicy,
  onRestoreBackup,
  onVerifyBackup,
  onDownloadBackup,
  onDeleteBackup,
}: BackupsPanelProps) {
  const [retentionDays, setRetentionDays] = React.useState('7');
  const [scheduleCron, setScheduleCron] = React.useState('');
  const [restoreBackupId, setRestoreBackupId] = React.useState<string | null>(null);
  const [restoreName, setRestoreName] = React.useState('');

  if (isSimulation) {
    return (
      <Card>
        <CardContent className="py-8 text-sm text-muted-foreground">
          Backups are available only for live PostgreSQL instances.
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle className="text-base">Logical Backups</CardTitle>
            <CardDescription>
              On-demand pg_dump archives with SHA-256 verification and restore into a new database instance.
            </CardDescription>
          </div>
          {canManageAdmin && (
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" size="sm" variant="outline" onClick={onCleanupBackups} disabled={busy}>
                <Trash2 className="mr-1.5 h-3.5 w-3.5" />
                Cleanup Expired
              </Button>
              <Button type="button" size="sm" onClick={onCreateBackup} disabled={busy}>
                <Archive className="mr-1.5 h-3.5 w-3.5" />
                Create Backup
              </Button>
            </div>
          )}
        </CardHeader>
        <CardContent className="space-y-4">
          {backups.length === 0 ? (
            <p className="text-sm text-muted-foreground">No backups created yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-border text-muted-foreground">
                    <th className="py-2 pr-4">Backup ID</th>
                    <th className="py-2 pr-4">Status</th>
                    <th className="py-2 pr-4">Size</th>
                    <th className="py-2 pr-4">Retention</th>
                    <th className="py-2 pr-4">Created</th>
                    <th className="py-2">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {backups.map((b) => (
                    <tr key={b.id} className="border-b border-border/50">
                      <td className="py-2 pr-4 font-mono">{b.id}</td>
                      <td className="py-2 pr-4">
                        <Badge
                          variant={
                            b.status === 'READY'
                              ? 'success'
                              : b.status === 'FAILED'
                                ? 'warning'
                                : 'secondary'
                          }
                        >
                          {b.status}
                        </Badge>
                      </td>
                      <td className="py-2 pr-4">{formatBytes(b.sizeBytes)}</td>
                      <td className="py-2 pr-4">{b.retentionDays}d</td>
                      <td className="py-2 pr-4 whitespace-nowrap">
                        {new Date(b.createdAt).toLocaleString()}
                      </td>
                      <td className="py-2">
                        {b.status === 'READY' && (
                          <div className="flex flex-wrap items-center gap-1.5">
                            {onVerifyBackup ? (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                className="h-7 px-2 text-xs"
                                disabled={busy}
                                onClick={() => onVerifyBackup(b.id)}
                              >
                                <ShieldCheck className="mr-1 h-3 w-3" />
                                Verify
                              </Button>
                            ) : null}
                            {onDownloadBackup ? (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                className="h-7 px-2 text-xs"
                                disabled={busy}
                                onClick={() => onDownloadBackup(b.id)}
                              >
                                <Download className="mr-1 h-3 w-3" />
                                Download
                              </Button>
                            ) : null}
                            {canManageAdmin ? (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                className="h-7 px-2 text-xs"
                                onClick={() => {
                                  setRestoreBackupId(b.id);
                                  setRestoreName('');
                                }}
                              >
                                <RotateCcw className="mr-1 h-3 w-3" />
                                Restore New DB
                              </Button>
                            ) : null}
                            {canManageAdmin && onDeleteBackup ? (
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                className="h-7 px-2 text-xs text-destructive"
                                disabled={busy}
                                onClick={() => onDeleteBackup(b.id)}
                              >
                                <Trash2 className="h-3 w-3" />
                              </Button>
                            ) : null}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {restoreBackupId && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!restoreName.trim()) return;
                onRestoreBackup(restoreBackupId, restoreName.trim());
                setRestoreBackupId(null);
              }}
              className="space-y-3 rounded-lg border border-border bg-muted/30 p-4"
            >
              <p className="text-sm font-medium">
                Restore backup <span className="font-mono">{restoreBackupId}</span> into a new database
              </p>
              <p className="text-xs text-muted-foreground">
                Restoring creates a separate database instance and never overwrites the source database.
                If cluster RAM capacity is full, the operation will report a capacity error.
              </p>
              <div className="flex flex-wrap items-end gap-3">
                <div className="space-y-1">
                  <Label className="text-xs">New database name</Label>
                  <Input
                    value={restoreName}
                    onChange={(e) => setRestoreName(e.target.value)}
                    placeholder="e.g. app-restored"
                    required
                  />
                </div>
                <Button type="submit" size="sm" disabled={busy}>
                  Confirm Restore
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setRestoreBackupId(null)}
                >
                  Cancel
                </Button>
              </div>
            </form>
          )}
        </CardContent>
      </Card>

      {canManageAdmin && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Retention & Schedule Policy</CardTitle>
            <CardDescription>
              Configure how long logical backups are kept before cleanup.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                onUpdatePolicy(
                  Math.max(1, Number(retentionDays) || 7),
                  scheduleCron.trim() || null,
                );
              }}
              className="flex flex-wrap items-end gap-4"
            >
              <div className="space-y-1">
                <Label className="text-xs">Retention (days)</Label>
                <Input
                  type="number"
                  min={1}
                  max={90}
                  value={retentionDays}
                  onChange={(e) => setRetentionDays(e.target.value)}
                  className="w-28"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Cron Schedule (optional)</Label>
                <Input
                  value={scheduleCron}
                  onChange={(e) => setScheduleCron(e.target.value)}
                  placeholder="0 2 * * *"
                  className="w-48 font-mono text-xs"
                />
              </div>
              <Button type="submit" size="sm" variant="outline" disabled={busy}>
                Save Policy
              </Button>
            </form>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
