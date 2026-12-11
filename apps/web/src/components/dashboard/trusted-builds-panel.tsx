'use client';

import * as React from 'react';
import { Hammer, Package, RefreshCw } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

interface BuildItem {
  id: string;
  fixtureKey: string;
  status: string;
  imageTag: string | null;
  imageDigest: string | null;
  durationMs: number | null;
  logsText: string | null;
  errorMessage: string | null;
  repo: { name: string; repositoryPath: string };
}

interface RepoItem {
  id: string;
  name: string;
  repositoryPath: string;
  totalBytes: number;
  artifacts: Array<{ id: string; tag: string; digest: string; sizeBytes: number; isPinnedByDeployment: boolean }>;
}

export function TrustedBuildsPanel({
  workspaceId,
  projectId,
  environmentId,
  apps,
}: {
  workspaceId: string;
  projectId: string;
  environmentId: string;
  apps: Array<{ id: string; name: string }>;
}) {
  const [builds, setBuilds] = React.useState<BuildItem[]>([]);
  const [repos, setRepos] = React.useState<RepoItem[]>([]);
  const [notice, setNotice] = React.useState('');
  const [repoName, setRepoName] = React.useState('web-bundle');
  const [sourceType, setSourceType] = React.useState<'TRUSTED_FIXTURE' | 'OWNER_DOCKERFILE_PACKAGE'>('OWNER_DOCKERFILE_PACKAGE');
  const [dockerfilePath, setDockerfilePath] = React.useState('Dockerfile');
  const [file, setFile] = React.useState<File | null>(null);
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [deployMsg, setDeployMsg] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    if (!workspaceId) return;
    try {
      const res = await fetch(`/api/v1/workspaces/${workspaceId}/builds`, {
        credentials: 'include',
        cache: 'no-store',
      });
      if (!res.ok) return;
      const json = (await res.json()) as {
        policy?: { notice?: string };
        builds?: BuildItem[];
        repositories?: RepoItem[];
      };
      setNotice(json.policy?.notice ?? '');
      setBuilds(json.builds ?? []);
      setRepos(json.repositories ?? []);
    } catch {
      // ignore
    }
  }, [workspaceId]);

  React.useEffect(() => {
    void load();
  }, [load]);

  async function handleSubmitBuild(e: React.FormEvent) {
    e.preventDefault();
    if (!file || !projectId || !environmentId) {
      setError('Select a project, environment, and source ZIP archive.');
      return;
    }
    setSubmitting(true);
    setError(null);
    setDeployMsg(null);
    try {
      const buf = await file.arrayBuffer();
      const q = new URLSearchParams({
        projectId,
        environmentId,
        repoName: repoName.trim() || 'web-bundle',
        sourceType,
        fixtureKey: sourceType === 'OWNER_DOCKERFILE_PACKAGE' ? 'owner-trusted-dockerfile' : 'static-nginx-alpine',
        ...(sourceType === 'OWNER_DOCKERFILE_PACKAGE' ? { dockerfilePath: dockerfilePath.trim() || 'Dockerfile' } : {}),
      });
      const res = await fetch(`/api/v1/workspaces/${workspaceId}/builds/upload?${q.toString()}`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/octet-stream' },
        body: buf,
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { message?: string };
        throw new Error(err.message ?? `Build upload failed (${res.status})`);
      }
      setFile(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Build submission failed.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDeployBuild(buildId: string, appId: string) {
    setError(null);
    setDeployMsg(null);
    try {
      const res = await fetch(`/api/v1/workspaces/${workspaceId}/container-apps/${appId}/deployments`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ buildId }),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { message?: string };
        throw new Error(err.message ?? `Deploy failed (${res.status})`);
      }
      setDeployMsg(`Deployed verified build ${buildId} to container app.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Deploy failed.');
    }
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <Hammer className="h-4 w-4 text-[var(--primary)]" />
              Trusted Application Builds &amp; Image Registry
            </CardTitle>
            <CardDescription>
              {notice || 'Trusted-fixture builds only. Arbitrary Dockerfiles remain disabled.'}
            </CardDescription>
          </div>
          <Button variant="outline" size="sm" onClick={() => void load()}>
            <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
            Refresh
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-4 text-xs">
        {error && <div className="rounded border border-red-500/40 bg-red-500/10 p-2 text-red-500">{error}</div>}
        {deployMsg && (
          <div className="rounded border border-emerald-500/40 bg-emerald-500/10 p-2 text-emerald-600 dark:text-emerald-400">
            {deployMsg}
          </div>
        )}

        <form onSubmit={handleSubmitBuild} className="grid gap-3 sm:grid-cols-4 items-end">
          <div className="space-y-1">
            <Label htmlFor="build-source-type">Build Source Mode</Label>
            <select
              id="build-source-type"
              value={sourceType}
              onChange={(e) => setSourceType(e.target.value as 'TRUSTED_FIXTURE' | 'OWNER_DOCKERFILE_PACKAGE')}
              className="w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-2.5 py-2 text-xs"
            >
              <option value="OWNER_DOCKERFILE_PACKAGE">Owner-Authorized Dockerfile Package (.zip)</option>
              <option value="TRUSTED_FIXTURE">Static Web Fixture (Nginx)</option>
            </select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="build-repo">Repository Name</Label>
            <Input
              id="build-repo"
              value={repoName}
              onChange={(e) => setRepoName(e.target.value)}
              required
            />
          </div>
          {sourceType === 'OWNER_DOCKERFILE_PACKAGE' ? (
            <div className="space-y-1">
              <Label htmlFor="build-dockerfile">Dockerfile Path</Label>
              <Input
                id="build-dockerfile"
                value={dockerfilePath}
                onChange={(e) => setDockerfilePath(e.target.value)}
                placeholder="Dockerfile"
              />
            </div>
          ) : null}
          <div className="space-y-1">
            <Label htmlFor="build-zip">Source Package (.zip, max 10 MiB)</Label>
            <Input
              id="build-zip"
              type="file"
              accept=".zip"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            />
          </div>
          <Button type="submit" disabled={submitting}>
            {submitting ? 'Building...' : 'Build Trusted Image'}
          </Button>
        </form>

        {repos.length > 0 && (
          <div className="space-y-1.5">
            <div className="font-semibold flex items-center gap-1.5">
              <Package className="h-3.5 w-3.5" /> Workspace Image Repositories
            </div>
            {repos.map((r) => (
              <div key={r.id} className="rounded border border-[var(--border)] p-2 flex items-center justify-between">
                <span className="font-mono">{r.repositoryPath}</span>
                <span>{r.artifacts.length} artifact(s) · {r.totalBytes} bytes</span>
              </div>
            ))}
          </div>
        )}

        {builds.length > 0 && (
          <div className="space-y-2">
            <div className="font-semibold">Recent Builds</div>
            {builds.slice(0, 5).map((b) => (
              <div key={b.id} className="rounded border border-[var(--border)] p-2.5 space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono font-medium">
                    {b.repo.repositoryPath}:{b.imageTag ?? 'latest'}
                  </span>
                  <div className="flex items-center gap-2">
                    <Badge variant={b.status === 'SUCCEEDED' ? 'success' : 'secondary'}>{b.status}</Badge>
                    {b.status === 'SUCCEEDED' && apps.length > 0 && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => void handleDeployBuild(b.id, apps[0]!.id)}
                      >
                        Deploy to {apps[0]!.name}
                      </Button>
                    )}
                  </div>
                </div>
                {b.imageDigest && (
                  <div className="font-mono text-[10px] text-[var(--muted-foreground)]">
                    Digest: {b.imageDigest}
                  </div>
                )}
                {b.errorMessage && <div className="text-red-500">{b.errorMessage}</div>}
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
