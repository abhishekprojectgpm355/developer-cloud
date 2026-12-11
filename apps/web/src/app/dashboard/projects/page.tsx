'use client';

import * as React from 'react';
import Link from 'next/link';
import { Archive, ArrowRight, FolderKanban, Plus } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useDashboardUser } from '@/components/dashboard/dashboard-shell';
import { archiveProject, createProject, listProjects, type ProjectSummary } from '@/lib/workspace-client';

export default function ProjectsPage() {
  const { activeWorkspace, refreshWorkspaces } = useDashboardUser();
  const [projects, setProjects] = React.useState<ProjectSummary[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const [showCreate, setShowCreate] = React.useState(false);
  const [name, setName] = React.useState('');
  const [slug, setSlug] = React.useState('');
  const [description, setDescription] = React.useState('');
  const [submitting, setSubmitting] = React.useState(false);

  const [confirmArchive, setConfirmArchive] = React.useState<ProjectSummary | null>(null);
  const [archiving, setArchiving] = React.useState(false);

  const canManageProjects = activeWorkspace?.role === 'OWNER' || activeWorkspace?.role === 'ADMIN';

  const loadProjects = React.useCallback(async () => {
    if (!activeWorkspace) return;
    setLoading(true);
    setError(null);
    try {
      const list = await listProjects(activeWorkspace.id);
      setProjects(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load projects.');
    } finally {
      setLoading(false);
    }
  }, [activeWorkspace]);

  React.useEffect(() => {
    void loadProjects();
  }, [loadProjects]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!activeWorkspace) return;
    setError(null);
    setSubmitting(true);
    try {
      await createProject(activeWorkspace.id, {
        name: name.trim(),
        ...(slug.trim() ? { slug: slug.trim().toLowerCase() } : {}),
        ...(description.trim() ? { description: description.trim() } : {}),
      });
      setName('');
      setSlug('');
      setDescription('');
      setShowCreate(false);
      await loadProjects();
      await refreshWorkspaces(activeWorkspace.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create project.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleArchiveConfirm() {
    if (!activeWorkspace || !confirmArchive) return;
    setArchiving(true);
    setError(null);
    try {
      await archiveProject(activeWorkspace.id, confirmArchive.id);
      setConfirmArchive(null);
      await loadProjects();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to archive project.');
    } finally {
      setArchiving(false);
    }
  }

  if (!activeWorkspace) {
    return null;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Projects</h1>
          <p className="text-sm text-[var(--muted-foreground)] mt-1">
            Workspace: <span className="font-medium text-[var(--foreground)]">{activeWorkspace.name}</span> ({activeWorkspace.role})
          </p>
        </div>
        {canManageProjects && (
          <Button onClick={() => setShowCreate((v) => !v)}>
            <Plus className="h-4 w-4" /> {showCreate ? 'Cancel' : 'New Project'}
          </Button>
        )}
      </div>

      {error && (
        <div role="alert" className="rounded-lg border border-[var(--destructive)]/40 bg-[var(--destructive)]/10 px-4 py-3 text-sm text-[var(--destructive)]">
          {error}
        </div>
      )}

      {showCreate && canManageProjects && (
        <Card>
          <CardHeader>
            <CardTitle>Create Project</CardTitle>
            <CardDescription>Creates a project and a default Development environment transactionally.</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreate} className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="proj-name">Project name</Label>
                <Input
                  id="proj-name"
                  placeholder="Billing API"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                  minLength={2}
                  maxLength={80}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="proj-slug">Slug (optional)</Label>
                <Input
                  id="proj-slug"
                  placeholder="billing-api"
                  value={slug}
                  onChange={(e) => setSlug(e.target.value)}
                  maxLength={48}
                />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="proj-desc">Description (optional)</Label>
                <Input
                  id="proj-desc"
                  placeholder="Core billing service"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  maxLength={500}
                />
              </div>
              <div className="sm:col-span-2">
                <Button type="submit" disabled={submitting}>
                  {submitting ? 'Creating...' : 'Create project'}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {confirmArchive && (
        <Card className="border-[var(--destructive)]/50">
          <CardHeader>
            <CardTitle>Archive project &ldquo;{confirmArchive.name}&rdquo;?</CardTitle>
            <CardDescription>
              Archived projects remain preserved in PostgreSQL but cannot receive new environments.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex gap-3">
            <Button variant="destructive" onClick={handleArchiveConfirm} disabled={archiving}>
              {archiving ? 'Archiving...' : 'Confirm Archive'}
            </Button>
            <Button variant="outline" onClick={() => setConfirmArchive(null)} disabled={archiving}>
              Cancel
            </Button>
          </CardContent>
        </Card>
      )}

      {loading ? (
        <div className="text-sm text-[var(--muted-foreground)]">Loading projects...</div>
      ) : projects.length === 0 ? (
        <Card>
          <CardHeader>
            <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-lg bg-[var(--muted)] text-[var(--muted-foreground)]">
              <FolderKanban className="h-5 w-5" />
            </div>
            <CardTitle>No projects yet</CardTitle>
            <CardDescription>
              Create your first project in {activeWorkspace.name} to manage environments.
            </CardDescription>
          </CardHeader>
          {canManageProjects && !showCreate && (
            <CardContent>
              <Button onClick={() => setShowCreate(true)}>
                <Plus className="h-4 w-4" /> Create first project
              </Button>
            </CardContent>
          )}
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {projects.map((p) => (
            <Card key={p.id} className="flex flex-col justify-between">
              <CardHeader>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <CardTitle className="text-base">{p.name}</CardTitle>
                    <CardDescription className="font-mono text-xs mt-1">{p.slug}</CardDescription>
                  </div>
                  <Badge variant={p.status === 'ACTIVE' ? 'success' : 'secondary'}>{p.status}</Badge>
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                <p className="text-sm text-[var(--muted-foreground)]">
                  {p.description || 'No description provided.'}
                </p>
                <div className="flex items-center justify-between pt-2 border-t border-[var(--border)]">
                  <span className="text-xs text-[var(--muted-foreground)]">
                    {p.environmentCount} {p.environmentCount === 1 ? 'environment' : 'environments'}
                  </span>
                  <div className="flex items-center gap-2">
                    {canManageProjects && p.status === 'ACTIVE' && (
                      <Button variant="ghost" size="sm" onClick={() => setConfirmArchive(p)}>
                        <Archive className="h-3.5 w-3.5" /> Archive
                      </Button>
                    )}
                    <Link href={`/dashboard/projects/${p.id}`}>
                      <Button variant="outline" size="sm">
                        Details <ArrowRight className="h-3.5 w-3.5" />
                      </Button>
                    </Link>
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
