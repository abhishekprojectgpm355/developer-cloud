'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { createWorkspace } from '@/lib/workspace-client';
import { useDashboardUser } from './dashboard-shell';

export function CreateWorkspaceForm({
  title = 'Create a workspace',
  description = 'Workspaces isolate your projects, environments, and team permissions.',
}: {
  title?: string;
  description?: string;
}) {
  const router = useRouter();
  const { refreshWorkspaces, setActiveWorkspaceId } = useDashboardUser();
  const [name, setName] = React.useState('');
  const [slug, setSlug] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const ws = await createWorkspace({
        name: name.trim(),
        ...(slug.trim() ? { slug: slug.trim().toLowerCase() } : {}),
      });
      await refreshWorkspaces(ws.id);
      setActiveWorkspaceId(ws.id);
      router.push('/dashboard');
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create workspace.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Card className="max-w-lg">
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="space-y-4">
          {error && (
            <div role="alert" className="rounded-lg border border-[var(--destructive)]/40 bg-[var(--destructive)]/10 px-3 py-2 text-sm text-[var(--destructive)]">
              {error}
            </div>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="ws-name">Workspace name</Label>
            <Input
              id="ws-name"
              placeholder="Acme Engineering"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              minLength={2}
              maxLength={80}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ws-slug">Slug (optional)</Label>
            <Input
              id="ws-slug"
              placeholder="acme-engineering"
              value={slug}
              onChange={(e) => setSlug(e.target.value)}
              maxLength={48}
            />
            <p className="text-xs text-[var(--muted-foreground)]">
              Lowercase letters, numbers, and hyphens only. Leave blank to auto-generate.
            </p>
          </div>
          <Button type="submit" disabled={submitting}>
            {submitting ? 'Creating workspace...' : 'Create workspace'}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
