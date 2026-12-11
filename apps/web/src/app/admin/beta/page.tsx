'use client';

import * as React from 'react';
import { AdminPageHeader } from '@/components/admin/admin-page-header';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

interface AdminBetaOverview {
  controls: {
    inviteOnlyRegistration: boolean;
    maxBetaUsers: number;
    maxWorkspacesPerUser: number;
    emergencyAdmissionFrozen: boolean;
    featureGates: Record<string, boolean>;
  };
  participantsCount: number;
  lastBackupAt: string | null;
  invitations: Array<{
    id: string;
    email: string;
    tokenPrefix: string;
    expiresAt: string;
    usedAt: string | null;
    revokedAt: string | null;
  }>;
  abuseReports: Array<{
    id: string;
    targetType: string;
    targetValue: string;
    reason: string;
    status: string;
  }>;
}

export default function AdminBetaPage() {
  const [data, setData] = React.useState<AdminBetaOverview | null>(null);
  const [inviteEmail, setInviteEmail] = React.useState('');
  const [reason, setReason] = React.useState('Beta operations update');
  const [revealedToken, setRevealedToken] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    try {
      const res = await fetch('/api/v1/admin/beta/overview', { credentials: 'include', cache: 'no-store' });
      if (!res.ok) throw new Error(`Failed (${res.status})`);
      setData((await res.json()) as AdminBetaOverview);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load admin beta overview.');
    }
  }, []);

  React.useEffect(() => { void load(); }, [load]);

  async function toggleControl(patch: Record<string, unknown>) {
    const res = await fetch('/api/v1/admin/beta/controls', {
      method: 'PUT',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...patch, reason }),
    });
    if (!res.ok) setError('Control update failed');
    else await load();
  }

  async function handleCreateInvite(e: React.FormEvent) {
    e.preventDefault();
    setRevealedToken(null);
    const res = await fetch('/api/v1/admin/beta/invitations', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: inviteEmail, expiresInDays: 7, reason }),
    });
    if (res.ok) {
      const json = (await res.json()) as { rawToken: string };
      setRevealedToken(json.rawToken);
      setInviteEmail('');
      await load();
    }
  }

  async function handleRevoke(id: string) {
    await fetch(`/api/v1/admin/beta/invitations/${id}/revoke`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason }),
    });
    await load();
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Beta Operations &amp; Feature Gates"
        description={<>Manage invite-only beta registration, admission freeze, and abuse reports.</>}
        onRefresh={() => void load()}
      />
      {error && <div className="rounded border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-500">{error}</div>}
      {data && (
        <>
          <div className="grid gap-4 md:grid-cols-3 text-xs">
            <Card>
              <CardHeader className="pb-2"><CardDescription>Beta Participants</CardDescription><CardTitle>{data.participantsCount} / {data.controls.maxBetaUsers}</CardTitle></CardHeader>
              <CardContent className="flex gap-2">
                <Button size="sm" variant="outline" onClick={() => void toggleControl({ inviteOnlyRegistration: !data.controls.inviteOnlyRegistration })}>
                  {data.controls.inviteOnlyRegistration ? 'Invite-Only: ON' : 'Invite-Only: OFF'}
                </Button>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2"><CardDescription>Emergency Admission</CardDescription><CardTitle>{data.controls.emergencyAdmissionFrozen ? 'FROZEN' : 'ACTIVE'}</CardTitle></CardHeader>
              <CardContent>
                <Button size="sm" variant={data.controls.emergencyAdmissionFrozen ? 'default' : 'destructive'} onClick={() => void toggleControl({ emergencyAdmissionFrozen: !data.controls.emergencyAdmissionFrozen })}>
                  {data.controls.emergencyAdmissionFrozen ? 'Unfreeze Provisioning' : 'Freeze Provisioning'}
                </Button>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2"><CardDescription>Last Ready DB Backup</CardDescription><CardTitle className="text-sm font-mono">{data.lastBackupAt ? new Date(data.lastBackupAt).toLocaleString() : 'None recorded'}</CardTitle></CardHeader>
              <CardContent><Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Audit reason" /></CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader><CardTitle>Beta Invitations</CardTitle></CardHeader>
            <CardContent className="space-y-4 text-xs">
              {revealedToken && (
                <div className="rounded border border-amber-500/40 bg-amber-500/10 p-3 font-mono break-all">
                  One-time Beta Token: {revealedToken}
                </div>
              )}
              <form onSubmit={handleCreateInvite} className="flex flex-wrap gap-2 items-end">
                <div className="flex-1 min-w-[200px] space-y-1">
                  <Label htmlFor="adm-inv-email">Invitee Email</Label>
                  <Input id="adm-inv-email" type="email" value={inviteEmail} onChange={(e) => setInviteEmail(e.target.value)} required />
                </div>
                <Button type="submit" size="sm">Create Beta Invite</Button>
              </form>
              <div className="space-y-2">
                {data.invitations.map((inv) => (
                  <div key={inv.id} className="flex items-center justify-between rounded border border-[var(--border)] p-2">
                    <div>
                      <span className="font-medium">{inv.email}</span> · <span className="font-mono">{inv.tokenPrefix}…</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge variant="secondary">{inv.revokedAt ? 'REVOKED' : inv.usedAt ? 'USED' : 'ACTIVE'}</Badge>
                      {!inv.revokedAt && !inv.usedAt && (
                        <Button size="sm" variant="outline" onClick={() => void handleRevoke(inv.id)}>Revoke</Button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
