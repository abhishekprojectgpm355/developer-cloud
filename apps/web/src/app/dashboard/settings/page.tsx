'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowRight, Building2, KeyRound, Monitor, UserRound } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useDashboardUser } from '@/components/dashboard/dashboard-shell';
import { useTheme } from '@/components/ui/theme-provider';
import { signOutSession, updateProfileName } from '@/lib/auth-client';
import { updateWorkspace, type WorkspaceSummary } from '@/lib/workspace-client';

type Feedback = { error?: boolean; message: string } | null;

const sections = [
  { id: 'account', label: 'Account & session', icon: UserRound },
  { id: 'workspace', label: 'Workspace', icon: Building2 },
  { id: 'appearance', label: 'Appearance', icon: Monitor },
  { id: 'developer', label: 'Developer tools', icon: KeyRound },
];

function SaveNotice({ feedback }: { feedback: Feedback }) {
  if (!feedback) return null;
  return <p role={feedback.error ? 'alert' : 'status'} className={feedback.error ? 'text-sm text-destructive' : 'text-sm text-muted-foreground'}>
    {feedback.message}
  </p>;
}

function SettingsLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} className="flex items-center justify-between gap-3 rounded-md border border-border px-3 py-2.5 text-sm hover:bg-muted">
      {children}<ArrowRight size={15} aria-hidden="true" className="text-muted-foreground" />
    </Link>
  );
}

function WorkspaceSettings({ workspace }: { workspace: WorkspaceSummary }) {
  const { refreshWorkspaces } = useDashboardUser();
  const [name, setName] = React.useState(workspace.name);
  const [savedName, setSavedName] = React.useState(workspace.name);
  const [busy, setBusy] = React.useState(false);
  const [feedback, setFeedback] = React.useState<Feedback>(null);
  const canEdit = (workspace.role === 'OWNER' || workspace.role === 'ADMIN') && workspace.status === 'ACTIVE';

  async function save(event: React.FormEvent) {
    event.preventDefault();
    const trimmed = name.trim();
    if (!canEdit || busy || trimmed.length < 2 || trimmed === savedName) return;
    setBusy(true);
    setFeedback(null);
    try {
      const saved = await updateWorkspace(workspace.id, { name: trimmed });
      setName(saved.name);
      setSavedName(saved.name);
      await refreshWorkspaces().catch(() => undefined);
      setFeedback({ message: 'Workspace name saved.' });
    } catch (error) {
      setFeedback({ error: true, message: error instanceof Error ? error.message : 'Could not save workspace name.' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5 p-5">
      <form onSubmit={save} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="settings-workspace-name">Workspace name</Label>
            <Input id="settings-workspace-name" value={name} onChange={(event) => setName(event.target.value)} readOnly={!canEdit || busy} required minLength={2} maxLength={80} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="settings-workspace-slug">Workspace slug</Label>
            <Input id="settings-workspace-slug" value={workspace.slug} readOnly />
          </div>
        </div>
        {canEdit && <Button type="submit" disabled={busy || name.trim().length < 2 || name.trim() === savedName}>
          {busy ? 'Saving…' : 'Save workspace'}
        </Button>}
        <SaveNotice feedback={feedback} />
      </form>
      <div className="grid gap-2 border-t border-border pt-4 sm:grid-cols-2">
        <SettingsLink href="/dashboard/workspaces">Manage workspaces</SettingsLink>
        <SettingsLink href="/dashboard/team">Members & invitations</SettingsLink>
        <SettingsLink href="/dashboard/usage">Usage & limits</SettingsLink>
        <SettingsLink href="/dashboard/billing">Billing & plan</SettingsLink>
        <SettingsLink href="/dashboard/activity">Audit activity</SettingsLink>
      </div>
    </div>
  );
}

interface AccountSession {
  id: string;
  isCurrent: boolean;
  updatedAt: string;
  expiresAt: string;
}

function ActiveSessions() {
  const [sessions, setSessions] = React.useState<AccountSession[] | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [revoking, setRevoking] = React.useState<string | null>(null);
  const [feedback, setFeedback] = React.useState<Feedback>(null);

  async function load() {
    setLoading(true);
    setFeedback(null);
    try {
      const response = await fetch('/api/v1/users/me/sessions', { credentials: 'include', cache: 'no-store' });
      if (!response.ok) throw new Error('Could not load sessions.');
      const data = await response.json() as { sessions: AccountSession[] };
      setSessions(data.sessions);
    } catch {
      setFeedback({ error: true, message: 'Could not load sessions. Reopen this section to retry.' });
    } finally {
      setLoading(false);
    }
  }

  async function revoke(id: string) {
    setRevoking(id);
    setFeedback(null);
    try {
      const response = await fetch(`/api/v1/users/me/sessions/${encodeURIComponent(id)}`, {
        method: 'DELETE', credentials: 'include',
      });
      if (!response.ok && response.status !== 404) throw new Error('Could not revoke session.');
      setSessions((current) => current?.filter((session) => session.id !== id) ?? null);
      setFeedback({ message: 'Session ended.' });
    } catch {
      setFeedback({ error: true, message: 'Could not revoke session. Try again.' });
    } finally {
      setRevoking(null);
    }
  }

  return (
    <details className="border-t border-border px-5 py-4" onToggle={(event) => {
      if (event.currentTarget.open && !loading && !revoking) void load();
    }}>
      <summary className="cursor-pointer text-sm font-semibold">Active sessions</summary>
      {loading && <p role="status" className="mt-3 text-sm text-muted-foreground">Loading sessions…</p>}
      {sessions && (
        <ul className="mt-2 divide-y divide-border">
          {sessions.map((session) => (
            <li key={session.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
              <div>
                <p>{session.isCurrent ? 'Current session' : 'Other session'}</p>
                <p className="text-xs text-muted-foreground">
                  Last active <time dateTime={session.updatedAt}>{new Date(session.updatedAt).toLocaleString()}</time>
                  {' · Expires '}<time dateTime={session.expiresAt}>{new Date(session.expiresAt).toLocaleString()}</time>
                </p>
              </div>
              {!session.isCurrent && <Button size="sm" variant="outline" disabled={loading || Boolean(revoking)} onClick={() => void revoke(session.id)}>
                {revoking === session.id ? 'Ending…' : 'End session'}
              </Button>}
            </li>
          ))}
        </ul>
      )}
      <SaveNotice feedback={feedback} />
    </details>
  );
}

export default function SettingsPage() {
  const router = useRouter();
  const { me, activeWorkspace, refreshMe } = useDashboardUser();
  const { theme, setTheme } = useTheme();
  const [name, setName] = React.useState(me.user.name);
  const [savedName, setSavedName] = React.useState(me.user.name);
  const [busy, setBusy] = React.useState(false);
  const [feedback, setFeedback] = React.useState<Feedback>(null);
  const [endingSession, setEndingSession] = React.useState(false);
  const [sessionFeedback, setSessionFeedback] = React.useState<Feedback>(null);

  async function saveProfile(event: React.FormEvent) {
    event.preventDefault();
    const trimmed = name.trim();
    if (busy || !trimmed || trimmed === savedName) return;
    setBusy(true);
    setFeedback(null);
    try {
      const result = await updateProfileName(trimmed);
      if (!result.ok) throw new Error(result.error ?? 'Could not save profile.');
      const updated = result.user?.name ?? trimmed;
      setName(updated);
      setSavedName(updated);
      await refreshMe().catch(() => undefined);
      setFeedback({ message: 'Display name saved.' });
    } catch (error) {
      setFeedback({ error: true, message: error instanceof Error ? error.message : 'Could not save profile.' });
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    setEndingSession(true);
    setSessionFeedback(null);
    try {
      await signOutSession();
      router.replace('/login');
      router.refresh();
    } catch {
      setSessionFeedback({ error: true, message: 'Could not sign out. Try again.' });
      setEndingSession(false);
    }
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <h1 className="text-3xl font-semibold tracking-tight">Settings</h1>
      <div className="grid items-start gap-5 lg:grid-cols-[11rem_minmax(0,1fr)]">
        <nav aria-label="Settings sections" className="flex flex-wrap gap-1 lg:sticky lg:top-5 lg:flex-col">
          {sections.map(({ id, label, icon: Icon }) => (
            <a key={id} href={`#${id}`} className="flex items-center gap-2 rounded-md px-3 py-2 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground">
              <Icon size={16} aria-hidden="true" />{label}
            </a>
          ))}
        </nav>

        <div className="min-w-0 space-y-5">
          <section id="account" className="console-panel scroll-mt-5">
            <div className="console-panel-header">
              <h2>Account & session</h2>
              <Badge variant={me.user.emailVerified ? 'success' : 'secondary'}>
                {me.user.emailVerified ? 'Email verified' : 'Email unverified'}
              </Badge>
            </div>
            <form onSubmit={saveProfile} className="space-y-4 p-5">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="settings-name">Display name</Label>
                  <Input id="settings-name" value={name} onChange={(event) => setName(event.target.value)} readOnly={busy} required maxLength={80} autoComplete="name" />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="settings-email">Email</Label>
                  <Input id="settings-email" type="email" value={me.user.email} readOnly />
                </div>
              </div>
              <Button type="submit" disabled={busy || !name.trim() || name.trim() === savedName}>
                {busy ? 'Saving…' : 'Save profile'}
              </Button>
              <SaveNotice feedback={feedback} />
            </form>
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-5 py-4">
              <p className="text-sm text-muted-foreground">
                Session expires <time dateTime={me.session.expiresAt}>{new Date(me.session.expiresAt).toLocaleString()}</time>
              </p>
              <Button variant="outline" onClick={() => void logout()} disabled={endingSession}>{endingSession ? 'Signing out…' : 'Sign out'}</Button>
              <SaveNotice feedback={sessionFeedback} />
            </div>
            <ActiveSessions />
          </section>

          <section id="workspace" className="console-panel scroll-mt-5">
            <div className="console-panel-header">
              <h2>Workspace</h2>
              {activeWorkspace && <Badge variant="secondary">{activeWorkspace.role.toLowerCase()}</Badge>}
            </div>
            {activeWorkspace ? <WorkspaceSettings key={activeWorkspace.id} workspace={activeWorkspace} /> : (
              <div className="p-5"><SettingsLink href="/dashboard/workspaces">Select a workspace</SettingsLink></div>
            )}
          </section>

          <section id="appearance" className="console-panel scroll-mt-5">
            <div className="console-panel-header"><h2>Appearance</h2></div>
            <fieldset className="flex flex-wrap gap-2 p-5">
              <legend className="sr-only">Console theme</legend>
              {(['dark', 'light'] as const).map((option) => (
                <Button key={option} variant={theme === option ? 'default' : 'outline'} aria-pressed={theme === option}
                  className="capitalize" onClick={() => setTheme(option)}>{option}</Button>
              ))}
            </fieldset>
          </section>

          <section id="developer" className="console-panel scroll-mt-5">
            <div className="console-panel-header"><h2>Developer tools</h2></div>
            <div className="grid gap-2 p-5 sm:grid-cols-2">
              <SettingsLink href="/dashboard/api-keys">API keys</SettingsLink>
              <SettingsLink href="/dashboard/secrets">Secrets</SettingsLink>
              <SettingsLink href="/dashboard/repositories">Repositories</SettingsLink>
              <SettingsLink href="/dashboard/pipelines">CI/CD pipelines</SettingsLink>
              <SettingsLink href="/docs">Documentation</SettingsLink>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
