'use client';

import * as React from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ArrowLeft, FileCode2, GitBranch, GitCommit, RefreshCw } from 'lucide-react';
import { useDashboardUser } from '@/components/dashboard/dashboard-shell';
import { formatStatusLabel } from '@/lib/format-labels';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  gitCicdClient,
  type GitBranchSummary,
  type GitCommitSummary,
  type GitRepoTreeEntry,
  type RepositoryItem,
} from '@/lib/git-cicd-client';

export default function RepositoryDetailPage() {
  const params = useParams<{ repoId: string }>();
  const { activeWorkspace } = useDashboardUser();
  const [repo, setRepo] = React.useState<RepositoryItem | null>(null);
  const [branches, setBranches] = React.useState<GitBranchSummary[]>([]);
  const [commits, setCommits] = React.useState<GitCommitSummary[]>([]);
  const [files, setFiles] = React.useState<GitRepoTreeEntry[]>([]);
  const [selectedFile, setSelectedFile] = React.useState<string>('index.html');
  const [fileContent, setFileContent] = React.useState<string>('');
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const loadDetail = React.useCallback(async () => {
    if (!activeWorkspace || !params?.repoId) return;
    setLoading(true);
    setError(null);
    try {
      const detail = await gitCicdClient.getRepositoryDetail(activeWorkspace.id, params.repoId);
      setRepo(detail.repository);
      setBranches(detail.branches);
      setCommits(detail.commits);
      setFiles(detail.files);
      const initialPath = detail.files.find((f) => f.path === 'index.html')?.path ?? detail.files[0]?.path;
      if (initialPath) {
        setSelectedFile(initialPath);
        const f = await gitCicdClient.readRepositoryFile(
          activeWorkspace.id,
          params.repoId,
          initialPath,
          detail.activeBranch,
        );
        setFileContent(f.content);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load repository');
    } finally {
      setLoading(false);
    }
  }, [activeWorkspace, params?.repoId]);

  React.useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  const handleOpenFile = async (filePath: string) => {
    if (!activeWorkspace || !repo) return;
    setSelectedFile(filePath);
    try {
      const res = await gitCicdClient.readRepositoryFile(
        activeWorkspace.id,
        repo.id,
        filePath,
        repo.defaultBranch,
      );
      setFileContent(res.content);
    } catch (err) {
      setFileContent(`Error reading file: ${err instanceof Error ? err.message : 'unknown'}`);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Link
            href="/dashboard/repositories"
            className="inline-flex h-8 items-center justify-center rounded-md border border-input bg-background px-3 text-xs font-medium hover:bg-accent"
          >
            <ArrowLeft className="mr-1 h-4 w-4" />
            Back
          </Link>
          <div>
            <h1 className="text-2xl font-bold tracking-tight">{repo?.name ?? 'Repository'}</h1>
            <p className="text-xs text-muted-foreground font-mono">
              {repo ? formatStatusLabel(repo.provider) : ''} • {repo?.slug}
            </p>
          </div>
        </div>
        <Button variant="outline" size="sm" onClick={() => void loadDetail()} disabled={loading}>
          <RefreshCw className={`mr-2 h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </Button>
      </div>

      {error && <p className="text-sm text-destructive">{error}</p>}

      <div className="grid gap-6 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <GitBranch className="h-4 w-4" />
              Branches ({branches.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {branches.map((b) => (
              <div key={b.name} className="flex items-center justify-between text-sm">
                <span className="font-mono">{b.name}</span>
                <Badge variant={b.isDefault ? 'default' : 'secondary'}>
                  {b.commitSha.slice(0, 8)}
                </Badge>
              </div>
            ))}
          </CardContent>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <GitCommit className="h-4 w-4" />
              Recent Commits ({commits.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {commits.map((c) => (
              <div key={c.sha} className="flex flex-wrap items-center justify-between gap-2 border-b pb-2 last:border-b-0 text-sm">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    title="Copy full commit SHA"
                    onClick={() => void navigator.clipboard?.writeText(c.sha)}
                    className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-primary hover:bg-muted/80"
                  >
                    {c.shortSha}
                  </button>
                  <span>{c.message}</span>
                </div>
                <span className="text-xs text-muted-foreground">{c.author}</span>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Files ({files.length})</CardTitle>
            <CardDescription>Click a file to inspect its committed contents.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-1">
            {files.map((f) => (
              <button
                key={f.path}
                type="button"
                onClick={() => void handleOpenFile(f.path)}
                className={`flex w-full items-center justify-between rounded px-2 py-1.5 text-left text-sm hover:bg-muted ${
                  selectedFile === f.path ? 'bg-muted font-medium' : ''
                }`}
              >
                <span className="flex items-center gap-2 font-mono text-xs">
                  <FileCode2 className="h-3.5 w-3.5" />
                  {f.path}
                </span>
                {f.sizeBytes !== undefined && (
                  <span className="text-xs text-muted-foreground">{f.sizeBytes} B</span>
                )}
              </button>
            ))}
          </CardContent>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="text-base font-mono">{selectedFile}</CardTitle>
          </CardHeader>
          <CardContent>
            <pre className="max-h-96 overflow-auto rounded-md bg-muted p-4 text-xs font-mono">
              {fileContent}
            </pre>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
