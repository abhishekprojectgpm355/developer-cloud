'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { AlertCircle, ArrowLeft, CheckCircle2, ShieldCheck } from 'lucide-react';
import { useDashboardUser } from '@/components/dashboard/dashboard-shell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  createApplication,
  listApplicationTemplates,
  preflightApplication,
  type ApplicationPreflightResponse,
  type ApplicationTemplateItem,
} from '@/lib/applications-client';
import {
  getProject,
  listProjects,
  type EnvironmentItem,
  type ProjectSummary,
} from '@/lib/workspace-client';

function NewApplicationWizardInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialTemplate = searchParams?.get('template') ?? 'portfolio-website';
  const { activeWorkspace } = useDashboardUser();

  const [templates, setTemplates] = React.useState<ApplicationTemplateItem[]>([]);
  const [projects, setProjects] = React.useState<ProjectSummary[]>([]);
  const [environments, setEnvironments] = React.useState<EnvironmentItem[]>([]);
  const [selectedSlug, setSelectedSlug] = React.useState(initialTemplate);
  const [projectId, setProjectId] = React.useState('');
  const [environmentId, setEnvironmentId] = React.useState('');
  const [appName, setAppName] = React.useState('');
  const [slotConfigs, setSlotConfigs] = React.useState<
    Record<
      string,
      {
        bindingMode: 'CREATE_NEW' | 'ATTACH_EXISTING';
        existingResourceId?: string;
        excluded?: boolean;
      }
    >
  >({});

  const [preflight, setPreflight] = React.useState<ApplicationPreflightResponse | null>(null);
  const [confirmProvisioning, setConfirmProvisioning] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const selectedTemplate = templates.find((t) => t.slug === selectedSlug) ?? templates[0] ?? null;

  React.useEffect(() => {
    void listApplicationTemplates().then((tpls) => {
      setTemplates(tpls);
      if (!tpls.some((t) => t.slug === selectedSlug) && tpls[0]) {
        setSelectedSlug(tpls[0].slug);
      }
    });
  }, [selectedSlug]);

  React.useEffect(() => {
    if (!activeWorkspace) return;
    void listProjects(activeWorkspace.id).then((list) => {
      setProjects(list);
      if (list[0]) {
        setProjectId(list[0].id);
      }
    });
  }, [activeWorkspace]);

  React.useEffect(() => {
    if (!activeWorkspace || !projectId) {
      setEnvironments([]);
      setEnvironmentId('');
      return;
    }
    void getProject(activeWorkspace.id, projectId).then((detail) => {
      setEnvironments(detail.environments);
      if (detail.environments[0]) {
        setEnvironmentId(detail.environments[0].id);
      } else {
        setEnvironmentId('');
      }
    });
  }, [activeWorkspace, projectId]);

  React.useEffect(() => {
    if (!selectedTemplate) return;
    const next: typeof slotConfigs = {};
    for (const s of selectedTemplate.resourceSlots) {
      next[s.slotKey] = { bindingMode: 'CREATE_NEW', excluded: false };
    }
    setSlotConfigs(next);
    setPreflight(null);
  }, [selectedTemplate?.slug]);

  async function runPreflight() {
    if (!activeWorkspace || !selectedTemplate || !projectId || !environmentId) return;
    setBusy(true);
    setError(null);
    try {
      const slots = Object.entries(slotConfigs).map(([slotKey, cfg]) => ({
        slotKey,
        bindingMode: cfg.bindingMode,
        existingResourceId: cfg.existingResourceId,
        excluded: cfg.excluded,
      }));
      const res = await preflightApplication(activeWorkspace.id, {
        templateSlug: selectedTemplate.slug,
        projectId,
        environmentId,
        slots,
      });
      setPreflight(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Preflight failed');
    } finally {
      setBusy(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!activeWorkspace || !selectedTemplate || !projectId || !environmentId) return;
    if (!confirmProvisioning) {
      setError('Check the explicit provisioning confirmation box first.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const slots = Object.entries(slotConfigs).map(([slotKey, cfg]) => ({
        slotKey,
        bindingMode: cfg.bindingMode,
        existingResourceId: cfg.existingResourceId,
        excluded: cfg.excluded,
      }));
      const created = await createApplication(
        activeWorkspace.id,
        {
          templateSlug: selectedTemplate.slug,
          projectId,
          environmentId,
          name: appName.trim(),
          slots,
          confirmProvisioning: true,
        },
        `wiz-${activeWorkspace.id}-${Date.now()}`,
      );
      router.push(`/dashboard/applications/${created.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create application');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <Link href="/dashboard/applications">
          <Button variant="outline" size="sm">
            <ArrowLeft className="mr-1.5 h-3.5 w-3.5" />
            Back to Applications
          </Button>
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">Create Application</h1>
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">1. Select Template & Target Environment</CardTitle>
            <CardDescription>
              Choose a platform-maintained template and target project/environment.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {templates.map((t) => {
                const active = t.slug === selectedSlug;
                return (
                  <button
                    key={t.slug}
                    type="button"
                    onClick={() => setSelectedSlug(t.slug)}
                    className={`rounded-lg border p-3 text-left text-xs transition-colors ${
                      active
                        ? 'border-primary bg-primary/10'
                        : 'border-border hover:border-primary/40'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-foreground">{t.name}</span>
                      <Badge variant="secondary">v{t.version}</Badge>
                    </div>
                    <div className="mt-1 text-primary">{t.stack}</div>
                    <div className="mt-1 text-muted-foreground">{t.description}</div>
                  </button>
                );
              })}
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <div className="space-y-1">
                <Label className="text-xs">Application Name</Label>
                <Input
                  value={appName}
                  onChange={(e) => setAppName(e.target.value)}
                  placeholder="e.g. My Portfolio"
                  required
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Project</Label>
                <select
                  value={projectId}
                  onChange={(e) => {
                    setProjectId(e.target.value);
                    setEnvironmentId('');
                  }}
                  className="h-9 w-full rounded-md border border-border bg-background px-2 text-xs"
                  required
                >
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Environment</Label>
                <select
                  value={environmentId}
                  onChange={(e) => setEnvironmentId(e.target.value)}
                  className="h-9 w-full rounded-md border border-border bg-background px-2 text-xs"
                  required
                >
                  {environments.map((env) => (
                    <option key={env.id} value={env.id}>
                      {env.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </CardContent>
        </Card>

        {selectedTemplate && (
          <Card>
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle className="text-base">2. Resource Configuration & Capacity Preflight</CardTitle>
                <CardDescription>
                  Create new resources or attach eligible existing READY resources in the selected environment.
                </CardDescription>
              </div>
              <Button type="button" size="sm" variant="outline" onClick={runPreflight} disabled={busy}>
                <ShieldCheck className="mr-1.5 h-3.5 w-3.5" />
                Run Capacity Preflight
              </Button>
            </CardHeader>
            <CardContent className="space-y-4 text-xs">
              {selectedTemplate.limitations.length > 0 && (
                <div className="rounded border border-amber-500/40 bg-amber-500/10 p-3 text-amber-700 dark:text-amber-300">
                  <p className="font-semibold">Template Limitations</p>
                  <ul className="mt-1 list-disc pl-4">
                    {selectedTemplate.limitations.map((lim) => (
                      <li key={lim}>{lim}</li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="space-y-3">
                {selectedTemplate.resourceSlots.map((slot) => {
                  const cfg = slotConfigs[slot.slotKey] ?? { bindingMode: 'CREATE_NEW' };
                  const eligibleList = (preflight?.eligibleExistingResources ?? []).filter(
                    (r) => r.type === slot.resourceType,
                  );
                  const check = preflight?.slotChecks.find((c) => c.slotKey === slot.slotKey);

                  return (
                    <div
                      key={slot.slotKey}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border p-3"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-foreground">{slot.label}</span>
                          <Badge variant="secondary">{slot.resourceType}</Badge>
                          <Badge variant={slot.required ? 'default' : 'secondary'}>
                            {slot.required ? 'Required' : 'Optional'}
                          </Badge>
                        </div>
                        {check && (
                          <div
                            className={`mt-1 ${
                              check.eligible
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-destructive'
                            }`}
                          >
                            {check.eligible
                              ? `Preflight passed (${check.mode})`
                              : `Blocked: ${check.reason}`}
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          value={cfg.excluded ? 'EXCLUDED' : cfg.bindingMode}
                          onChange={(e) => {
                            const val = e.target.value;
                            setSlotConfigs((prev) => ({
                              ...prev,
                              [slot.slotKey]:
                                val === 'EXCLUDED'
                                  ? { bindingMode: 'CREATE_NEW', excluded: true }
                                  : {
                                      bindingMode: val as 'CREATE_NEW' | 'ATTACH_EXISTING',
                                      existingResourceId: eligibleList[0]?.id,
                                      excluded: false,
                                    },
                            }));
                          }}
                          className="h-8 rounded border border-border bg-background px-2"
                        >
                          <option value="CREATE_NEW">Create New Resource</option>
                          <option value="ATTACH_EXISTING">Attach Existing Resource</option>
                          {!slot.required && <option value="EXCLUDED">Exclude Optional</option>}
                        </select>

                        {cfg.bindingMode === 'ATTACH_EXISTING' && !cfg.excluded && (
                          <select
                            value={cfg.existingResourceId ?? ''}
                            onChange={(e) =>
                              setSlotConfigs((prev) => ({
                                ...prev,
                                [slot.slotKey]: {
                                  ...prev[slot.slotKey]!,
                                  existingResourceId: e.target.value,
                                },
                              }))
                            }
                            className="h-8 rounded border border-border bg-background px-2 font-mono"
                          >
                            <option value="">Select existing {slot.resourceType}...</option>
                            {eligibleList.map((r) => (
                              <option key={r.id} value={r.id}>
                                {r.name} ({r.provider})
                              </option>
                            ))}
                          </select>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {preflight && (
                <div className="rounded-lg border border-border bg-muted/30 p-3 space-y-1">
                  <div className="flex items-center gap-2 font-semibold">
                    {preflight.canProceed ? (
                      <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                    ) : (
                      <AlertCircle className="h-4 w-4 text-destructive" />
                    )}
                    <span>
                      {preflight.canProceed
                        ? 'Server-side preflight passed — ready to provision.'
                        : 'Preflight blocked — resolve quota/capacity or attach existing resources.'}
                    </span>
                  </div>
                  <div className="text-muted-foreground">
                    Workspace resources: {preflight.workspaceLimits.activeResourceCount} /{' '}
                    {preflight.workspaceLimits.maxTotalResources} • Cluster Postgres reserved RAM:{' '}
                    {preflight.clusterNotes.postgresReservedRamMb} MiB
                  </div>
                </div>
              )}

              <div className="space-y-3 border-t border-border pt-4">
                <label className="flex cursor-pointer items-center gap-2 font-medium">
                  <input
                    type="checkbox"
                    checked={confirmProvisioning}
                    onChange={(e) => setConfirmProvisioning(e.target.checked)}
                  />
                  I confirm provisioning the selected cloud resources in this workspace.
                </label>
                <Button type="submit" size="sm" disabled={busy || !appName.trim()}>
                  {busy ? 'Provisioning...' : 'Create & Provision Application'}
                </Button>
              </div>
            </CardContent>
          </Card>
        )}
      </form>
    </div>
  );
}

export default function NewApplicationPage() {
  return (
    <React.Suspense fallback={<p className="text-sm text-muted-foreground">Loading wizard...</p>}>
      <NewApplicationWizardInner />
    </React.Suspense>
  );
}
