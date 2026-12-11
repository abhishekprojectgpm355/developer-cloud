'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  CheckCircle2,
  GitBranch,
  GitCommit,
  Link2,
  Plus,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';
import { useDashboardUser } from '@/components/dashboard/dashboard-shell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { listApplications, type ApplicationItem } from '@/lib/applications-client';
import {
  gitCicdClient,
  type GitProviderStatus,
  type RepositoryItem,
} from '@/lib/git-cicd-client';

export default function RepositoriesPage() {
  const { activeWorkspace } = useDashboardUser();
  const [repositories, setRepositories] = React.useState<RepositoryItem[]>([]);
  const [providerStatus, setProviderStatus] = React.useState<GitProviderStatus | null>(null);
  const [applications, setApplications] = React.useState<ApplicationItem[]>([]);
  const [name, setName] = React.useState('');
  const [defaultBranch, setDefaultBranch] = React.useState('main');
  const [bindRepoId, setBindRepoId] = React.useState('');
  const [bindAppId, setBindAppId] = React.useState('');
  const [loading, setLoading] = React.useState(true);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);

  const canWrite =
    activeWorkspace?.role === 'OWNER' ||
    activeWorkspace?.role === 'ADMIN' ||
    activeWorkspace?.role === 'DEVELOPER';

  const loadData = React.useCallback(async () => {
    if (!activeWorkspace) return;
    setLoading(true);
    setError(null);
    try {
      const [repoData, appsData] = await Promise.all([
        gitCicdClient.listRepositories(activeWorkspace.id),
        listApplications(activeWorkspace.id),
      ]);
      setRepositories(repoData.repositories);
      setProviderStatus(repoData.providerStatus);
      const appList = Array.isArray(appsData) ? appsData : [];
      setApplications(appList);
      if (repoData.repositories.length > 0 && !bindRepoId) {
        setBindRepoId(repoData.repositories[0]!.id);
      }
      if (appList.length > 0 && !bindAppId) {
        setBindAppId(appList[0]!.id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load repositories');
    } finally {
      setLoading(false);
    }
  }, [activeWorkspace, bindRepoId, bindAppId]);

  React.useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeWorkspace || !name.trim()) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const created = await gitCicdClient.createRepository(activeWorkspace.id, {
        name: name.trim(),
        defaultBranch: defaultBranch.trim() || 'main',
        templateKey: 'portfolio-website',
      });
      setName('');
      setBindRepoId(created.id);
      setNotice(`Initialized managed Git repository "${created.slug}" (${created.headCommitSha?.slice(0, 8)}).`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create repository');
    } finally {
      setBusy(false);
    }
  };

  const handleBind = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeWorkspace || !bindRepoId || !bindAppId) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await gitCicdClient.bindApplication(activeWorkspace.id, bindRepoId, {
        applicationId: bindAppId,
        branch: 'main',
      });
      setNotice('Bound repository to application.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to bind application');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Git Repositories</h1>
          <p className="text-sm text-muted-foreground">
            Managed local Git repositories isolated per workspace and bound to Developer Cloud applications.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => void loadData()} disabled={loading}>
          <RefreshCw className={`mr-2 h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </Button>
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div className="flex items-center gap-2 rounded-md border border-emerald-500/40 bg-emerald-500/10 p-3 text-sm text-emerald-700 dark:text-emerald-300">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {providerStatus && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base flex items-center gap-2">
              <GitBranch className="h-4 w-4 text-primary" />
              Git Repositories
            </CardTitle>
            <CardDescription>
              Workspace-isolated repositories initialized from approved templates.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            <Badge variant="default">Managed Repository: Active</Badge>
            <Badge variant="secondary">
              <ShieldAlert className="mr-1 h-3 w-3" />
              External repository connections unavailable
            </Badge>
          </CardContent>
        </Card>
      )}

      {canWrite && (
        <div className="grid gap-6 md:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Initialize Managed Repository</CardTitle>
              <CardDescription>
                Creates an isolated Git repository seeded with the approved Portfolio Website fixture.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleCreate} className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="repo-name">Repository Name</Label>
                  <Input
                    id="repo-name"
                    placeholder="portfolio-cicd-demo"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="repo-branch">Default Branch</Label>
                  <Input
                    id="repo-branch"
                    value={defaultBranch}
                    onChange={(e) => setDefaultBranch(e.target.value)}
                  />
                </div>
                <Button type="submit" disabled={busy || !name.trim()}>
                  <Plus className="mr-2 h-4 w-4" />
                  Create Managed Repository
                </Button>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Bind Repository to Application</CardTitle>
              <CardDescription>
                Connect a managed repository so CI/CD pipelines can build and deploy its commits.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleBind} className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="bind-repo">Repository</Label>
                  <select
                    id="bind-repo"
                    className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
                    value={bindRepoId}
                    onChange={(e) => setBindRepoId(e.target.value)}
                  >
                    <option value="">Select repository...</option>
                    {repositories.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name} ({r.slug})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="bind-app">Application</Label>
                  <select
                    id="bind-app"
                    className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
                    value={bindAppId}
                    onChange={(e) => setBindAppId(e.target.value)}
                  >
                    <option value="">Select application...</option>
                    {applications.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name} ({a.slug})
                      </option>
                    ))}
                  </select>
                </div>
                <Button type="submit" variant="secondary" disabled={busy || !bindRepoId || !bindAppId}>
                  <Link2 className="mr-2 h-4 w-4" />
                  Bind Application
                </Button>
              </form>
            </CardContent>
          </Card>
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Workspace Repositories ({repositories.length})</CardTitle>
        </CardHeader>
        <CardContent>
          {loading ? (
            <p className="text-sm text-muted-foreground">Loading repositories...</p>
          ) : repositories.length === 0 ? (
            <p className="text-sm text-muted-foreground">No managed repositories yet. Create one above.</p>
          ) : (
            <div className="divide-y">
              {repositories.map((repo) => (
                <div key={repo.id} className="flex flex-wrap items-center justify-between gap-4 py-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <Link
                        href={`/dashboard/repositories/${repo.id}`}
                        className="font-medium text-primary hover:underline"
                      >
                        {repo.name}
                      </Link>
                      <Badge variant="secondary">Managed Repository</Badge>
                      <Badge variant="secondary">{repo.defaultBranch}</Badge>
                    </div>
                    <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                      <span className="flex items-center gap-1 font-mono">
                        <GitCommit className="h-3.5 w-3.5" />
                        {repo.headCommitSha ? repo.headCommitSha.slice(0, 12) : 'uninitialized'}
                      </span>
                      {repo.headCommitMessage && <span>{repo.headCommitMessage}</span>}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {repo.bindings.map((b) => (
                      <Badge key={b.id} variant="default">
                        App: {b.application?.name ?? b.applicationId}
                      </Badge>
                    ))}
                    <Link
                      href={`/dashboard/repositories/${repo.id}`}
                      className="inline-flex h-8 items-center justify-center rounded-md border border-input bg-background px-3 text-xs font-medium hover:bg-accent"
                    >
                      Browse Source
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
