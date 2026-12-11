'use client';

import * as React from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { Archive, ArrowLeft, Layers, Plus } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useDashboardUser } from '@/components/dashboard/dashboard-shell';
import {
  archiveEnvironment,
  archiveProject,
  createEnvironment,
  getProject,
  updateEnvironment,
  updateProject,
  type EnvironmentItem,
  type ProjectDetail,
} from '@/lib/workspace-client';

export default function ProjectDetailPage() {
  const params = useParams<{ projectId: string }>();
  const projectId = params?.projectId;
  const { activeWorkspace } = useDashboardUser();

  const [project, setProject] = React.useState<ProjectDetail | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);

  const [projName, setProjName] = React.useState('');
  const [projDesc, setProjDesc] = React.useState('');
  const [savingProj, setSavingProj] = React.useState(false);

  const [envName, setEnvName] = React.useState('');
  const [envSlug, setEnvSlug] = React.useState('');
  const [envDesc, setEnvDesc] = React.useState('');
  const [creatingEnv, setCreatingEnv] = React.useState(false);

  const [editingEnv, setEditingEnv] = React.useState<EnvironmentItem | null>(null);
  const [editEnvName, setEditEnvName] = React.useState('');
  const [editEnvDesc, setEditEnvDesc] = React.useState('');
  const [confirmArchiveProj, setConfirmArchiveProj] = React.useState(false);
  const [confirmArchiveEnv, setConfirmArchiveEnv] = React.useState<EnvironmentItem | null>(null);

  const role = activeWorkspace?.role;
  const canManageProject = role === 'OWNER' || role === 'ADMIN';
  const canEditProjectAndEnv = role === 'OWNER' || role === 'ADMIN' || role === 'DEVELOPER';

  const loadDetail = React.useCallback(async () => {
    if (!activeWorkspace || !projectId) return;
    setLoading(true);
    setError(null);
    try {
      const data = await getProject(activeWorkspace.id, projectId);
      setProject(data);
      setProjName(data.name);
      setProjDesc(data.description ?? '');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load project.');
      setProject(null);
    } finally {
      setLoading(false);
    }
  }, [activeWorkspace, projectId]);

  React.useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  async function handleSaveProject(e: React.FormEvent) {
    e.preventDefault();
    if (!activeWorkspace || !project) return;
    setError(null);
    setNotice(null);
    setSavingProj(true);
    try {
      await updateProject(activeWorkspace.id, project.id, {
        name: projName.trim(),
        description: projDesc.trim() || null,
      });
      await loadDetail();
      setNotice('Project updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update project.');
    } finally {
      setSavingProj(false);
    }
  }

  async function handleArchiveProject() {
    if (!activeWorkspace || !project) return;
    setError(null);
    try {
      await archiveProject(activeWorkspace.id, project.id);
      setConfirmArchiveProj(false);
      await loadDetail();
      setNotice('Project archived.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to archive project.');
    }
  }

  async function handleCreateEnv(e: React.FormEvent) {
    e.preventDefault();
    if (!activeWorkspace || !project) return;
    setError(null);
    setNotice(null);
    setCreatingEnv(true);
    try {
      await createEnvironment(activeWorkspace.id, project.id, {
        name: envName.trim(),
        ...(envSlug.trim() ? { slug: envSlug.trim().toLowerCase() } : {}),
        ...(envDesc.trim() ? { description: envDesc.trim() } : {}),
      });
      setEnvName('');
      setEnvSlug('');
      setEnvDesc('');
      await loadDetail();
      setNotice('Environment created.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create environment.');
    } finally {
      setCreatingEnv(false);
    }
  }

  async function handleSaveEnv(e: React.FormEvent) {
    e.preventDefault();
    if (!activeWorkspace || !project || !editingEnv) return;
    setError(null);
    try {
      await updateEnvironment(activeWorkspace.id, project.id, editingEnv.id, {
        name: editEnvName.trim(),
        description: editEnvDesc.trim() || null,
      });
      setEditingEnv(null);
      await loadDetail();
      setNotice('Environment updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update environment.');
    }
  }

  async function handleArchiveEnv() {
    if (!activeWorkspace || !project || !confirmArchiveEnv) return;
    setError(null);
    try {
      await archiveEnvironment(activeWorkspace.id, project.id, confirmArchiveEnv.id);
      setConfirmArchiveEnv(null);
      await loadDetail();
      setNotice('Environment archived.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to archive environment.');
    }
  }

  if (loading) {
    return <div className="text-sm text-[var(--muted-foreground)]">Loading project details...</div>;
  }

  if (!project) {
    return (
      <div className="space-y-4">
        <Link href="/dashboard/projects" className="inline-flex items-center gap-1.5 text-sm text-[var(--primary)] hover:underline">
          <ArrowLeft className="h-4 w-4" /> Back to Projects
        </Link>
        <div role="alert" className="rounded-lg border border-[var(--destructive)]/40 bg-[var(--destructive)]/10 px-4 py-3 text-sm text-[var(--destructive)]">
          {error ?? 'Project not found.'}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <Link href="/dashboard/projects" className="inline-flex items-center gap-1.5 text-xs text-[var(--muted-foreground)] hover:text-[var(--foreground)] mb-2">
            <ArrowLeft className="h-3.5 w-3.5" /> Back to Projects
          </Link>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-bold tracking-tight">{project.name}</h1>
            <Badge variant={project.status === 'ACTIVE' ? 'success' : 'secondary'}>{project.status}</Badge>
          </div>
          <p className="text-xs font-mono text-[var(--muted-foreground)] mt-1">
            Slug: {project.slug} &bull; ID: {project.id}
          </p>
        </div>
        <Link href={`/dashboard/projects/${encodeURIComponent(project.id)}/credentials`} className="product-action">Credentials</Link>
        {canManageProject && project.status === 'ACTIVE' && (
          <Button variant="outline" size="sm" onClick={() => setConfirmArchiveProj(true)}>
            <Archive className="h-4 w-4" /> Archive Project
          </Button>
        )}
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

      {confirmArchiveProj && (
        <Card className="border-[var(--destructive)]/50">
          <CardHeader>
            <CardTitle>Archive &ldquo;{project.name}&rdquo;?</CardTitle>
            <CardDescription>Existing environments remain readable, but new environments cannot be added.</CardDescription>
          </CardHeader>
          <CardContent className="flex gap-3">
            <Button variant="destructive" onClick={handleArchiveProject}>Confirm Archive</Button>
            <Button variant="outline" onClick={() => setConfirmArchiveProj(false)}>Cancel</Button>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Project Settings</CardTitle>
          <CardDescription>Update project metadata in PostgreSQL.</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSaveProject} className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="detail-proj-name">Name</Label>
              <Input
                id="detail-proj-name"
                value={projName}
                onChange={(e) => setProjName(e.target.value)}
                disabled={!canEditProjectAndEnv}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="detail-proj-desc">Description</Label>
              <Input
                id="detail-proj-desc"
                value={projDesc}
                onChange={(e) => setProjDesc(e.target.value)}
                disabled={!canEditProjectAndEnv}
              />
            </div>
            {canEditProjectAndEnv && (
              <div className="sm:col-span-2">
                <Button type="submit" disabled={savingProj}>
                  {savingProj ? 'Saving...' : 'Save project'}
                </Button>
              </div>
            )}
          </form>
        </CardContent>
      </Card>

      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold flex items-center gap-2">
            <Layers className="h-4 w-4" /> Environments ({project.environments.length})
          </h2>
        </div>

        {canEditProjectAndEnv && project.status === 'ACTIVE' && (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Add Environment</CardTitle>
              <CardDescription>Add staging, production, or custom environments (no infrastructure provisioned yet).</CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleCreateEnv} className="grid gap-4 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <Label htmlFor="env-name">Name</Label>
                  <Input
                    id="env-name"
                    placeholder="Staging"
                    value={envName}
                    onChange={(e) => setEnvName(e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="env-slug">Slug (optional)</Label>
                  <Input
                    id="env-slug"
                    placeholder="staging"
                    value={envSlug}
                    onChange={(e) => setEnvSlug(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="env-desc">Description (optional)</Label>
                  <Input
                    id="env-desc"
                    placeholder="Pre-production verification"
                    value={envDesc}
                    onChange={(e) => setEnvDesc(e.target.value)}
                  />
                </div>
                <div className="sm:col-span-3">
                  <Button type="submit" size="sm" disabled={creatingEnv}>
                    <Plus className="h-4 w-4" /> {creatingEnv ? 'Creating...' : 'Create environment'}
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>
        )}

        {confirmArchiveEnv && (
          <Card className="border-[var(--destructive)]/50">
            <CardHeader>
              <CardTitle>Archive environment &ldquo;{confirmArchiveEnv.name}&rdquo;?</CardTitle>
              <CardDescription>The environment record will be preserved with status ARCHIVED.</CardDescription>
            </CardHeader>
            <CardContent className="flex gap-3">
              <Button variant="destructive" size="sm" onClick={handleArchiveEnv}>Confirm Archive</Button>
              <Button variant="outline" size="sm" onClick={() => setConfirmArchiveEnv(null)}>Cancel</Button>
            </CardContent>
          </Card>
        )}

        {editingEnv && (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Edit Environment: {editingEnv.slug}</CardTitle>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleSaveEnv} className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="edit-env-name">Name</Label>
                  <Input id="edit-env-name" value={editEnvName} onChange={(e) => setEditEnvName(e.target.value)} required />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="edit-env-desc">Description</Label>
                  <Input id="edit-env-desc" value={editEnvDesc} onChange={(e) => setEditEnvDesc(e.target.value)} />
                </div>
                <div className="sm:col-span-2 flex gap-2">
                  <Button type="submit" size="sm">Save environment</Button>
                  <Button type="button" variant="outline" size="sm" onClick={() => setEditingEnv(null)}>Cancel</Button>
                </div>
              </form>
            </CardContent>
          </Card>
        )}

        <div className="grid gap-3 md:grid-cols-2">
          {project.environments.map((env) => (
            <Card key={env.id}>
              <CardHeader className="pb-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <CardTitle className="text-base">{env.name}</CardTitle>
                    <CardDescription className="font-mono text-xs">{env.slug}</CardDescription>
                  </div>
                  <Badge variant={env.status === 'ACTIVE' ? 'success' : 'secondary'}>{env.status}</Badge>
                </div>
              </CardHeader>
              <CardContent className="space-y-3">
                <p className="text-sm text-[var(--muted-foreground)]">
                  {env.description || 'No description.'}
                </p>
                {canEditProjectAndEnv && env.status === 'ACTIVE' && (
                  <div className="flex gap-2 pt-2 border-t border-[var(--border)]">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setEditingEnv(env);
                        setEditEnvName(env.name);
                        setEditEnvDesc(env.description ?? '');
                      }}
                    >
                      Edit
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => setConfirmArchiveEnv(env)}>
                      <Archive className="h-3.5 w-3.5" /> Archive
                    </Button>
                  </div>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      </div>
    </div>
  );
}
