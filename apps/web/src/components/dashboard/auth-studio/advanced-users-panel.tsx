'use client';

import * as React from 'react';
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  LogOut,
  Plus,
  RefreshCw,
  Search,
  Shield,
  UserCheck,
  UserX,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  createAuthRealmRole,
  getAuthUserRoles,
  listAuthRealmRoles,
  listAuthUsersAdvanced,
  revokeAllAuthUserSessions,
  setAuthUserRole,
  updateAuthUserAdvanced,
  type AuthAdvancedUserItem,
} from '@/lib/app-auth-client';

interface AdvancedUsersPanelProps {
  workspaceId: string;
  instanceId: string;
  canManageUsers: boolean;
  canManageAdmin: boolean;
  onCreateUser: (payload: {
    email: string;
    password: string;
    firstName?: string;
    lastName?: string;
  }) => Promise<void>;
}

export function AdvancedUsersPanel({
  workspaceId,
  instanceId,
  canManageUsers,
  canManageAdmin,
  onCreateUser,
}: AdvancedUsersPanelProps) {
  const [users, setUsers] = React.useState<AuthAdvancedUserItem[]>([]);
  const [roles, setRoles] = React.useState<Array<{ id: string; name: string }>>([]);
  const [search, setSearch] = React.useState('');
  const [page, setPage] = React.useState(0);
  const pageSize = 15;

  const [selectedUser, setSelectedUser] = React.useState<AuthAdvancedUserItem | null>(null);
  const [selectedUserRoles, setSelectedUserRoles] = React.useState<Array<{ id: string; name: string }>>([]);
  const [newRoleName, setNewRoleName] = React.useState('');
  const [attrKey, setAttrKey] = React.useState('');
  const [attrVal, setAttrVal] = React.useState('');

  const [showCreate, setShowCreate] = React.useState(false);
  const [createEmail, setCreateEmail] = React.useState('');
  const [createPass, setCreatePass] = React.useState('');
  const [createFirst, setCreateFirst] = React.useState('');
  const [createLast, setCreateLast] = React.useState('');

  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);

  const loadData = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [uList, rList] = await Promise.all([
        listAuthUsersAdvanced(workspaceId, instanceId, {
          search: search.trim() || undefined,
          first: page * pageSize,
          max: pageSize,
        }),
        listAuthRealmRoles(workspaceId, instanceId),
      ]);
      setUsers(uList);
      setRoles(rList);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load users');
    } finally {
      setLoading(false);
    }
  }, [workspaceId, instanceId, search, page]);

  React.useEffect(() => {
    void loadData();
  }, [loadData]);

  async function selectUser(u: AuthAdvancedUserItem) {
    setSelectedUser(u);
    try {
      const ur = await getAuthUserRoles(workspaceId, instanceId, u.id);
      setSelectedUserRoles(ur);
    } catch {
      setSelectedUserRoles([]);
    }
  }

  async function handleToggleEnabled(u: AuthAdvancedUserItem) {
    setError(null);
    try {
      await updateAuthUserAdvanced(workspaceId, instanceId, u.id, { enabled: !u.enabled });
      setNotice(`${u.username} ${u.enabled ? 'disabled' : 'enabled'}.`);
      void loadData();
      if (selectedUser?.id === u.id) {
        setSelectedUser({ ...u, enabled: !u.enabled });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update user');
    }
  }

  async function handleAddAttribute(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedUser || !attrKey.trim()) return;
    setError(null);
    try {
      const nextAttrs = {
        ...selectedUser.attributes,
        [attrKey.trim()]: [attrVal.trim()],
      };
      await updateAuthUserAdvanced(workspaceId, instanceId, selectedUser.id, {
        attributes: nextAttrs,
      });
      setSelectedUser({ ...selectedUser, attributes: nextAttrs });
      setAttrKey('');
      setAttrVal('');
      setNotice('User attribute updated.');
      void loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update attribute');
    }
  }

  async function handleCreateRole(e: React.FormEvent) {
    e.preventDefault();
    if (!newRoleName.trim()) return;
    setError(null);
    try {
      await createAuthRealmRole(workspaceId, instanceId, { name: newRoleName.trim() });
      setNewRoleName('');
      setNotice(`Role "${newRoleName.trim()}" created.`);
      void loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create role');
    }
  }

  async function handleToggleRole(roleName: string, assigned: boolean) {
    if (!selectedUser) return;
    setError(null);
    try {
      await setAuthUserRole(workspaceId, instanceId, selectedUser.id, {
        roleName,
        action: assigned ? 'remove' : 'assign',
      });
      const ur = await getAuthUserRoles(workspaceId, instanceId, selectedUser.id);
      setSelectedUserRoles(ur);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update user role');
    }
  }

  async function handleCreateUserSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await onCreateUser({
        email: createEmail.trim(),
        password: createPass,
        firstName: createFirst.trim() || undefined,
        lastName: createLast.trim() || undefined,
      });
      setCreateEmail('');
      setCreatePass('');
      setCreateFirst('');
      setCreateLast('');
      setShowCreate(false);
      void loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create user');
    }
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
      <Card className="min-w-0">
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 pb-3">
          <div>
            <CardTitle className="text-base">Application Users</CardTitle>
            <CardDescription>
              Search, manage status, attributes, required actions, and application realm roles.
            </CardDescription>
          </div>
          <div className="flex items-center gap-2">
            {canManageUsers && (
              <Button type="button" size="sm" onClick={() => setShowCreate((v) => !v)}>
                <Plus className="mr-1 h-3.5 w-3.5" />
                Create User
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void loadData()}
              disabled={loading}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-3 text-xs">
          {error && (
            <div className="flex items-center gap-2 rounded border border-destructive/50 bg-destructive/10 p-2.5 text-destructive">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}
          {notice && (
            <div className="rounded border border-emerald-500/40 bg-emerald-500/10 p-2.5 text-emerald-700 dark:text-emerald-300">
              {notice}
            </div>
          )}

          {showCreate && (
            <form
              onSubmit={handleCreateUserSubmit}
              className="grid gap-2 rounded-lg border border-border bg-muted/20 p-3 sm:grid-cols-2"
            >
              <Input
                type="email"
                placeholder="user@example.com"
                value={createEmail}
                onChange={(e) => setCreateEmail(e.target.value)}
                required
              />
              <Input
                type="password"
                placeholder="Initial password"
                value={createPass}
                onChange={(e) => setCreatePass(e.target.value)}
                required
              />
              <Input
                placeholder="First name (optional)"
                value={createFirst}
                onChange={(e) => setCreateFirst(e.target.value)}
              />
              <Input
                placeholder="Last name (optional)"
                value={createLast}
                onChange={(e) => setCreateLast(e.target.value)}
              />
              <div className="flex gap-2 sm:col-span-2">
                <Button type="submit" size="sm">
                  Create User
                </Button>
                <Button type="button" size="sm" variant="ghost" onClick={() => setShowCreate(false)}>
                  Cancel
                </Button>
              </div>
            </form>
          )}

          <div className="relative">
            <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(0);
              }}
              placeholder="Search users by email or username..."
              className="h-8 pl-8 text-xs"
            />
          </div>

          <div className="overflow-x-auto rounded border border-border">
            <table className="w-full text-left text-xs">
              <thead className="bg-muted">
                <tr className="border-b border-border text-muted-foreground">
                  <th className="px-3 py-2">User</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2">Email Verified</th>
                  <th className="px-3 py-2 text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {users.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-3 py-6 text-center text-muted-foreground">
                      {loading ? 'Loading users...' : 'No users found.'}
                    </td>
                  </tr>
                ) : (
                  users.map((u) => (
                    <tr
                      key={u.id}
                      onClick={() => void selectUser(u)}
                      className={`cursor-pointer border-b border-border/50 hover:bg-muted/30 ${
                        selectedUser?.id === u.id ? 'bg-primary/5' : ''
                      }`}
                    >
                      <td className="px-3 py-2">
                        <div className="font-mono font-medium">{u.email ?? u.username}</div>
                        {(u.firstName || u.lastName) && (
                          <div className="text-[11px] text-muted-foreground">
                            {[u.firstName, u.lastName].filter(Boolean).join(' ')}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2">
                        <Badge variant={u.enabled ? 'success' : 'warning'}>
                          {u.enabled ? 'ENABLED' : 'DISABLED'}
                        </Badge>
                      </td>
                      <td className="px-3 py-2">
                        <Badge variant={u.emailVerified ? 'secondary' : 'warning'}>
                          {u.emailVerified ? 'Verified' : 'Unverified'}
                        </Badge>
                      </td>
                      <td className="px-3 py-2 text-right">
                        {canManageUsers && (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            className="h-7 px-2 text-xs"
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleToggleEnabled(u);
                            }}
                          >
                            {u.enabled ? (
                              <>
                                <UserX className="mr-1 h-3 w-3 text-destructive" />
                                Disable
                              </>
                            ) : (
                              <>
                                <UserCheck className="mr-1 h-3 w-3 text-emerald-500" />
                                Enable
                              </>
                            )}
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Page {page + 1}</span>
            <div className="flex gap-1">
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7 px-2"
                disabled={page === 0}
                onClick={() => setPage((p) => Math.max(0, p - 1))}
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7 px-2"
                disabled={users.length < pageSize}
                onClick={() => setPage((p) => p + 1)}
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card className="h-fit">
        <CardHeader className="pb-3">
          <CardTitle className="text-base">User Details & Roles</CardTitle>
          <CardDescription>
            {selectedUser ? selectedUser.email ?? selectedUser.username : 'Select a user from the list.'}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4 text-xs">
          {!selectedUser ? (
            <p className="text-muted-foreground">No user selected.</p>
          ) : (
            <>
              <div className="space-y-2 rounded border border-border p-3">
                <div>
                  <span className="text-muted-foreground">User ID</span>
                  <div className="break-all font-mono text-[11px]">{selectedUser.id}</div>
                </div>
                <div>
                  <span className="text-muted-foreground">Required Actions</span>
                  <div className="mt-1 flex flex-wrap gap-1">
                    {selectedUser.requiredActions.length === 0 ? (
                      <span className="text-muted-foreground">None</span>
                    ) : (
                      selectedUser.requiredActions.map((a) => (
                        <Badge key={a} variant="warning" className="text-[10px]">
                          {a}
                        </Badge>
                      ))
                    )}
                  </div>
                </div>
                {canManageUsers && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="w-full"
                    onClick={async () => {
                      await revokeAllAuthUserSessions(workspaceId, instanceId, selectedUser.id);
                      setNotice(`Revoked all sessions for ${selectedUser.username}.`);
                    }}
                  >
                    <LogOut className="mr-1.5 h-3.5 w-3.5" />
                    Revoke All User Sessions
                  </Button>
                )}
              </div>

              <div className="space-y-2">
                <Label className="flex items-center gap-1 text-xs font-semibold">
                  <Shield className="h-3.5 w-3.5 text-primary" />
                  Application Realm Roles
                </Label>
                {roles.length === 0 ? (
                  <p className="text-muted-foreground">No custom realm roles created yet.</p>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {roles.map((r) => {
                      const assigned = selectedUserRoles.some((ur) => ur.name === r.name);
                      return (
                        <button
                          key={r.id}
                          type="button"
                          disabled={!canManageAdmin}
                          onClick={() => void handleToggleRole(r.name, assigned)}
                          className={`rounded border px-2 py-1 font-mono text-[11px] ${
                            assigned
                              ? 'border-primary bg-primary text-primary-foreground'
                              : 'border-border bg-muted/40 text-muted-foreground hover:text-foreground'
                          }`}
                        >
                          {assigned ? '✓ ' : '+ '}
                          {r.name}
                        </button>
                      );
                    })}
                  </div>
                )}

                {canManageAdmin && (
                  <form onSubmit={handleCreateRole} className="flex gap-1.5 pt-1">
                    <Input
                      value={newRoleName}
                      onChange={(e) => setNewRoleName(e.target.value)}
                      placeholder="New role (e.g. moderator)"
                      className="h-7 font-mono text-xs"
                    />
                    <Button type="submit" size="sm" variant="outline" className="h-7 px-2 text-xs">
                      Add
                    </Button>
                  </form>
                )}
              </div>

              <div className="space-y-2 border-t border-border pt-3">
                <Label className="text-xs font-semibold">Custom Attributes (non-claim)</Label>
                {Object.keys(selectedUser.attributes).length === 0 ? (
                  <p className="text-muted-foreground">No custom attributes.</p>
                ) : (
                  <div className="space-y-1">
                    {Object.entries(selectedUser.attributes).map(([k, v]) => (
                      <div
                        key={k}
                        className="flex items-center justify-between rounded bg-muted/40 px-2 py-1 font-mono"
                      >
                        <span className="font-semibold">{k}</span>
                        <span className="truncate text-muted-foreground">{v.join(', ')}</span>
                      </div>
                    ))}
                  </div>
                )}
                {canManageUsers && (
                  <form onSubmit={handleAddAttribute} className="space-y-1.5">
                    <div className="grid grid-cols-2 gap-1.5">
                      <Input
                        value={attrKey}
                        onChange={(e) => setAttrKey(e.target.value)}
                        placeholder="department"
                        className="h-7 font-mono text-xs"
                      />
                      <Input
                        value={attrVal}
                        onChange={(e) => setAttrVal(e.target.value)}
                        placeholder="engineering"
                        className="h-7 font-mono text-xs"
                      />
                    </div>
                    <Button type="submit" size="sm" variant="outline" className="h-7 w-full text-xs">
                      Save Attribute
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
