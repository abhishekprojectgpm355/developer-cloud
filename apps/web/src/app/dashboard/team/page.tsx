'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { Check, Copy, LogOut, MailPlus, Trash2, UserPlus, Users, XCircle } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useDashboardUser } from '@/components/dashboard/dashboard-shell';
import {
  createInvitation,
  leaveWorkspace,
  listInvitations,
  listMembers,
  removeMember,
  revokeInvitation,
  updateMemberRole,
  type WorkspaceInvitationItem,
  type WorkspaceMemberItem,
  type WorkspaceRole,
} from '@/lib/workspace-client';

export default function TeamPage() {
  const router = useRouter();
  const { me, activeWorkspace, refreshWorkspaces } = useDashboardUser();
  const [members, setMembers] = React.useState<WorkspaceMemberItem[]>([]);
  const [invitations, setInvitations] = React.useState<WorkspaceInvitationItem[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);

  const [showInvite, setShowInvite] = React.useState(false);
  const [inviteEmail, setInviteEmail] = React.useState('');
  const [inviteRole, setInviteRole] = React.useState<WorkspaceRole>('DEVELOPER');
  const [inviting, setInviting] = React.useState(false);
  const [createdInviteUrl, setCreatedInviteUrl] = React.useState<string | null>(null);
  const [copied, setCopied] = React.useState(false);

  const [confirmRemove, setConfirmRemove] = React.useState<WorkspaceMemberItem | null>(null);
  const [confirmLeave, setConfirmLeave] = React.useState(false);

  const myRole = activeWorkspace?.role;
  const canInvite = myRole === 'OWNER' || myRole === 'ADMIN';

  const loadData = React.useCallback(async () => {
    if (!activeWorkspace) return;
    setLoading(true);
    setError(null);
    try {
      const memRes = await listMembers(activeWorkspace.id);
      setMembers(memRes.items);
      if (canInvite) {
        const invRes = await listInvitations(activeWorkspace.id);
        setInvitations(invRes.items);
      } else {
        setInvitations([]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load team data.');
    } finally {
      setLoading(false);
    }
  }, [activeWorkspace, canInvite]);

  React.useEffect(() => {
    void loadData();
  }, [loadData]);

  function canManageTarget(target: WorkspaceMemberItem): boolean {
    if (!myRole || target.userId === me.user.id || target.role === 'OWNER') return false;
    if (myRole === 'OWNER') return true;
    if (myRole === 'ADMIN') return target.role === 'DEVELOPER' || target.role === 'VIEWER';
    return false;
  }

  async function handleInvite(e: React.FormEvent) {
    e.preventDefault();
    if (!activeWorkspace) return;
    setError(null);
    setNotice(null);
    setInviting(true);
    try {
      const inv = await createInvitation(activeWorkspace.id, {
        email: inviteEmail.trim(),
        role: inviteRole,
      });
      setCreatedInviteUrl(inv.invitationUrl ?? null);
      setInviteEmail('');
      setShowInvite(false);
      setNotice(`Invitation created for ${inv.recipientEmail}. Copy the link below to share locally.`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create invitation.');
    } finally {
      setInviting(false);
    }
  }

  async function handleCopy() {
    if (!createdInviteUrl) return;
    await navigator.clipboard.writeText(createdInviteUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  async function handleRoleChange(member: WorkspaceMemberItem, nextRole: WorkspaceRole) {
    if (!activeWorkspace) return;
    setError(null);
    setNotice(null);
    try {
      await updateMemberRole(activeWorkspace.id, member.id, nextRole);
      setNotice(`Updated ${member.name} to ${nextRole}.`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update role.');
    }
  }

  async function handleRemoveConfirm() {
    if (!activeWorkspace || !confirmRemove) return;
    setError(null);
    try {
      await removeMember(activeWorkspace.id, confirmRemove.id);
      setNotice(`Removed ${confirmRemove.name} from workspace.`);
      setConfirmRemove(null);
      await loadData();
      await refreshWorkspaces(activeWorkspace.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to remove member.');
    }
  }

  async function handleRevoke(invId: string) {
    if (!activeWorkspace) return;
    setError(null);
    try {
      await revokeInvitation(activeWorkspace.id, invId);
      setNotice('Invitation revoked.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to revoke invitation.');
    }
  }

  async function handleLeaveConfirm() {
    if (!activeWorkspace) return;
    setError(null);
    try {
      await leaveWorkspace(activeWorkspace.id);
      setConfirmLeave(false);
      await refreshWorkspaces();
      router.push('/dashboard');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to leave workspace.');
    }
  }

  if (!activeWorkspace) return null;

  const assignableRoles: WorkspaceRole[] = myRole === 'OWNER' ? ['ADMIN', 'DEVELOPER', 'VIEWER'] : ['DEVELOPER', 'VIEWER'];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Team</h1>
          <p className="text-sm text-[var(--muted-foreground)] mt-1">
            Members and invitations for <span className="font-medium text-[var(--foreground)]">{activeWorkspace.name}</span> ({myRole})
          </p>
        </div>
        <div className="flex items-center gap-2">
          {canInvite && (
            <Button onClick={() => setShowInvite((v) => !v)}>
              <UserPlus className="h-4 w-4" /> {showInvite ? 'Cancel' : 'Invite Member'}
            </Button>
          )}
          <Button variant="outline" onClick={() => setConfirmLeave(true)}>
            <LogOut className="h-4 w-4" /> Leave Workspace
          </Button>
        </div>
      </div>

      {error && (
        <div role="alert" className="rounded-lg border border-[var(--destructive)]/40 bg-[var(--destructive)]/10 px-4 py-3 text-sm text-[var(--destructive)]">
          {error}
        </div>
      )}
      {notice && (
        <div role="status" className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-600 dark:text-emerald-400">
          {notice}
        </div>
      )}

      {createdInviteUrl && (
        <Card className="border-[var(--primary)]/40">
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Copyable Local Invitation Link</CardTitle>
            <CardDescription>Share this link directly with the recipient. No external email was sent.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap items-center gap-2">
            <Input value={createdInviteUrl} readOnly className="flex-1 font-mono text-xs" />
            <Button size="sm" variant="outline" onClick={handleCopy}>
              {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
              {copied ? 'Copied' : 'Copy Link'}
            </Button>
          </CardContent>
        </Card>
      )}

      {showInvite && canInvite && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <MailPlus className="h-4 w-4" /> Invite Member
            </CardTitle>
            <CardDescription>Invitations expire in 72 hours and require verified email ownership to accept.</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleInvite} className="grid gap-4 sm:grid-cols-3 items-end">
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="invite-email">Recipient email</Label>
                <Input
                  id="invite-email"
                  type="email"
                  required
                  placeholder="teammate@example.com"
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="invite-role">Role</Label>
                <select
                  id="invite-role"
                  value={inviteRole}
                  onChange={(e) => setInviteRole(e.target.value as WorkspaceRole)}
                  className="h-10 w-full rounded-lg border border-[var(--border)] bg-[var(--card)] px-3 text-sm"
                >
                  {assignableRoles.map((r) => (
                    <option key={r} value={r}>{r}</option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-3">
                <Button type="submit" disabled={inviting}>
                  {inviting ? 'Generating link...' : 'Create Invitation'}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {confirmRemove && (
        <Card className="border-[var(--destructive)]/50">
          <CardHeader>
            <CardTitle>Remove {confirmRemove.name}?</CardTitle>
            <CardDescription>They will immediately lose access to {activeWorkspace.name} and its projects.</CardDescription>
          </CardHeader>
          <CardContent className="flex gap-3">
            <Button variant="destructive" size="sm" onClick={handleRemoveConfirm}>Confirm Remove</Button>
            <Button variant="outline" size="sm" onClick={() => setConfirmRemove(null)}>Cancel</Button>
          </CardContent>
        </Card>
      )}

      {confirmLeave && (
        <Card className="border-[var(--destructive)]/50">
          <CardHeader>
            <CardTitle>Leave {activeWorkspace.name}?</CardTitle>
            <CardDescription>You will lose access to this workspace unless re-invited.</CardDescription>
          </CardHeader>
          <CardContent className="flex gap-3">
            <Button variant="destructive" size="sm" onClick={handleLeaveConfirm}>Confirm Leave</Button>
            <Button variant="outline" size="sm" onClick={() => setConfirmLeave(false)}>Cancel</Button>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Users className="h-4 w-4" /> Workspace Members ({members.length})
          </CardTitle>
        </CardHeader>
        <CardContent>
          {loading ? (
            <p className="text-sm text-[var(--muted-foreground)]">Loading members...</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-[var(--border)] text-left text-xs text-[var(--muted-foreground)]">
                    <th className="py-2 pr-4">Name</th>
                    <th className="py-2 pr-4">Email</th>
                    <th className="py-2 pr-4">Role</th>
                    <th className="py-2 pr-4">Joined</th>
                    <th className="py-2 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {members.map((m) => (
                    <tr key={m.id} className="border-b border-[var(--border)] last:border-0">
                      <td className="py-3 pr-4 font-medium">
                        {m.name} {m.userId === me.user.id && <span className="text-xs text-[var(--muted-foreground)]">(you)</span>}
                      </td>
                      <td className="py-3 pr-4 text-[var(--muted-foreground)]">{m.email}</td>
                      <td className="py-3 pr-4">
                        {canManageTarget(m) ? (
                          <select
                            aria-label={`Role for ${m.name}`}
                            value={m.role}
                            onChange={(e) => handleRoleChange(m, e.target.value as WorkspaceRole)}
                            className="rounded-md border border-[var(--border)] bg-[var(--background)] px-2 py-1 text-xs font-medium"
                          >
                            {assignableRoles.map((r) => (
                              <option key={r} value={r}>{r}</option>
                            ))}
                          </select>
                        ) : (
                          <Badge variant={m.role === 'OWNER' ? 'default' : 'secondary'}>{m.role}</Badge>
                        )}
                      </td>
                      <td className="py-3 pr-4 text-xs text-[var(--muted-foreground)]">
                        {new Date(m.joinedAt).toLocaleDateString()}
                      </td>
                      <td className="py-3 text-right">
                        {canManageTarget(m) && (
                          <Button variant="ghost" size="sm" onClick={() => setConfirmRemove(m)}>
                            <Trash2 className="h-3.5 w-3.5 text-[var(--destructive)]" />
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {canInvite && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Invitations ({invitations.length})</CardTitle>
            <CardDescription>Pending and historical workspace invitations.</CardDescription>
          </CardHeader>
          <CardContent>
            {invitations.length === 0 ? (
              <p className="text-sm text-[var(--muted-foreground)]">No invitations yet.</p>
            ) : (
              <div className="space-y-2">
                {invitations.map((inv) => (
                  <div key={inv.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border)] px-3 py-2 text-sm">
                    <div>
                      <span className="font-medium">{inv.recipientEmail}</span>
                      <span className="mx-2 text-[var(--muted-foreground)]">&bull;</span>
                      <Badge variant="secondary">{inv.role}</Badge>
                      <span className="ml-2 text-xs text-[var(--muted-foreground)]">
                        Expires {new Date(inv.expiresAt).toLocaleString()}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge variant={inv.status === 'PENDING' ? 'warning' : inv.status === 'ACCEPTED' ? 'success' : 'secondary'}>
                        {inv.status}
                      </Badge>
                      {inv.status === 'PENDING' && (
                        <Button variant="ghost" size="sm" onClick={() => handleRevoke(inv.id)}>
                          <XCircle className="h-3.5 w-3.5" /> Revoke
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
