'use client';

import * as React from 'react';
import Link from 'next/link';
import { AppWindow, ArrowRight, Plus, RefreshCw } from 'lucide-react';
import { useDashboardUser } from '@/components/dashboard/dashboard-shell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  listApplications,
  listApplicationTemplates,
  type ApplicationItem,
  type ApplicationTemplateItem,
} from '@/lib/applications-client';

export default function ApplicationsPage() {
  const { activeWorkspace } = useDashboardUser();
  const [apps, setApps] = React.useState<ApplicationItem[]>([]);
  const [templates, setTemplates] = React.useState<ApplicationTemplateItem[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const canCreate =
    activeWorkspace?.role === 'OWNER' ||
    activeWorkspace?.role === 'ADMIN' ||
    activeWorkspace?.role === 'DEVELOPER';

  const loadAll = React.useCallback(async () => {
    if (!activeWorkspace) return;
    setLoading(true);
    try {
      const [tpls, list] = await Promise.all([
        listApplicationTemplates(),
        listApplications(activeWorkspace.id),
      ]);
      setTemplates(tpls);
      setApps(list);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load applications');
    } finally {
      setLoading(false);
    }
  }, [activeWorkspace]);

  React.useEffect(() => {
    void loadAll();
  }, [loadAll]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Applications</h1>
          <p className="text-sm text-muted-foreground">
            Create orchestrated full-stack applications from platform-maintained templates and bind existing or new cloud resources.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => void loadAll()} disabled={loading}>
            <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
          {canCreate && (
            <Link href="/dashboard/applications/new">
              <Button size="sm">
                <Plus className="mr-1.5 h-3.5 w-3.5" />
                New Application
              </Button>
            </Link>
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-destructive/50 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {error}
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <AppWindow className="h-4 w-4 text-primary" />
            Workspace Applications ({apps.length})
          </CardTitle>
          <CardDescription>
            Orchestration entities grouping your provisioned or attached resources.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {loading ? (
            <p className="text-sm text-muted-foreground">Loading applications...</p>
          ) : apps.length === 0 ? (
            <div className="rounded-lg border border-dashed p-8 text-center">
              <p className="text-sm font-medium">No applications created yet</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Pick a template below to provision resources and download a pre-wired starter project.
              </p>
            </div>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {apps.map((app) => (
                <Link
                  key={app.id}
                  href={`/dashboard/applications/${app.id}`}
                  className="flex flex-col justify-between rounded-lg border border-border p-4 transition-colors hover:border-primary/50 hover:bg-muted/20"
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-foreground">{app.name}</span>
                      <Badge
                        variant={
                          app.status === 'READY'
                            ? 'success'
                            : app.status === 'PARTIAL_FAILURE' || app.status === 'FAILED'
                              ? 'warning'
                              : 'secondary'
                        }
                      >
                        {app.status}
                      </Badge>
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {app.templateVersion.name} v{app.templateVersion.version} •{' '}
                      {app.bindings.length} resource binding(s)
                    </div>
                  </div>
                  <div className="mt-3 flex items-center justify-between text-xs text-primary">
                    <span className="font-mono text-muted-foreground">{app.slug}</span>
                    <span className="inline-flex items-center gap-1 font-medium">
                      Open <ArrowRight className="h-3 w-3" />
                    </span>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Built-in Template Catalog ({templates.length})</CardTitle>
          <CardDescription>
            Platform-maintained, versioned starters with pinned dependencies and explicit capability boundaries.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {templates.map((tpl) => (
              <div
                key={tpl.id}
                className="flex flex-col justify-between rounded-lg border border-border p-4"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-semibold text-foreground">{tpl.name}</h3>
                    <Badge variant="secondary">v{tpl.version}</Badge>
                  </div>
                  <p className="text-xs font-medium text-primary">{tpl.stack}</p>
                  <p className="text-xs text-muted-foreground">{tpl.description}</p>
                  <div className="flex flex-wrap gap-1 pt-1">
                    {tpl.resourceSlots.map((s) => (
                      <Badge key={s.slotKey} variant="secondary" className="text-[10px]">
                        {s.resourceType}
                      </Badge>
                    ))}
                    {tpl.backendHostingMode === 'LOCAL_ONLY' && (
                      <Badge variant="warning" className="text-[10px]">
                        Backend: LOCAL_ONLY
                      </Badge>
                    )}
                  </div>
                </div>
                {canCreate && (
                  <div className="mt-4 pt-2">
                    <Link href={`/dashboard/applications/new?template=${tpl.slug}`}>
                      <Button type="button" size="sm" variant="outline" className="w-full">
                        Use Template
                      </Button>
                    </Link>
                  </div>
                )}
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
