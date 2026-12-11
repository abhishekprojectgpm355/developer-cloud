'use client';

import * as React from 'react';
import Link from 'next/link';
import { ArrowRight, BookOpen, CheckCircle2 } from 'lucide-react';
import { useDashboardUser } from '@/components/dashboard/dashboard-shell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { CreateWorkspaceForm } from '@/components/dashboard/create-workspace-form';
import { CLOUD_SERVICES_CATALOG } from '@/lib/services-catalog';
import { serviceGuides } from '@/lib/service-guides';
import { getServiceIcon } from '@/components/public/service-icons';
import { ServiceGuideContent } from '@/components/public/service-guide-content';

export default function WorkspaceOnboardingPage() {
  const { me, activeWorkspace } = useDashboardUser();
  const [selectedService, setSelectedService] = React.useState('databases');
  const [step, setStep] = React.useState(1);
  const storageScope = `${me.user.id}:${activeWorkspace?.id ?? 'none'}`;

  React.useEffect(() => {
    try {
      const saved = window.localStorage.getItem(`devcloud:onboarding:${storageScope}:step`);
      const savedSvc = window.localStorage.getItem(`devcloud:onboarding:${storageScope}:service`);
      setStep(saved ? Math.min(8, Math.max(1, Number(saved))) : 1);
      setSelectedService(savedSvc || 'databases');
    } catch {
      // ignore storage unavailability
    }
  }, [storageScope]);

  function advanceStep(next: number) {
    setStep(next);
    try {
      window.localStorage.setItem(`devcloud:onboarding:${storageScope}:step`, String(next));
      window.localStorage.setItem(`devcloud:onboarding:${storageScope}:service`, selectedService);
    } catch {
      // ignore
    }
  }

  const chosen = CLOUD_SERVICES_CATALOG.find((service) => service.slug === selectedService) ?? CLOUD_SERVICES_CATALOG[0]!;
  const guide = serviceGuides.find(({ id }) => chosen.docAnchor === `/docs#${id}`);
  const ServiceIcon = getServiceIcon(chosen.slug);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Developer Onboarding &amp; Quick Start</h1>
        <p className="mt-1 text-sm text-[var(--muted-foreground)]">
          Follow these steps to organize your workspace, provision your first cloud service, and connect locally.
        </p>
      </div>

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="text-base">Guided Setup Progress (Stage {step} of 8)</CardTitle>
              <CardDescription>
                Progress is saved locally so you can resume without duplicating workspaces or projects.
              </CardDescription>
            </div>
            <Badge variant="secondary">{chosen.name}</Badge>
          </div>
        </CardHeader>
        <CardContent className="space-y-3 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="onb-svc" className="font-medium">Choose service:</label>
            <select
              id="onb-svc"
              value={chosen.slug}
              onChange={(e) => setSelectedService(e.target.value)}
              className="h-8 rounded border border-[var(--input)] bg-[var(--background)] px-2 text-xs"
            >
              {CLOUD_SERVICES_CATALOG.map((s) => (
                <option key={s.slug} value={s.slug}>{s.name}</option>
              ))}
            </select>
            <a href="#integration-guides" className="product-action">View integration guide <ArrowRight size={15} aria-hidden="true" /></a>
            <Button size="sm" variant="outline" onClick={() => advanceStep(step >= 8 ? 1 : step + 1)}>
              {step >= 8 ? 'Restart Checklist' : 'Mark Stage Complete'}
            </Button>
          </div>
          <p className="text-[var(--muted-foreground)]">{chosen.purpose} ({chosen.limitsNote})</p>
        </CardContent>
      </Card>

      <div className="grid gap-4 md:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <CheckCircle2 className="h-4 w-4 text-emerald-500" />
              Step 1: Workspace
            </CardTitle>
            <CardDescription>
              {activeWorkspace ? `Active: ${activeWorkspace.name}` : 'Create your first workspace below.'}
            </CardDescription>
          </CardHeader>
          <CardContent className="text-xs text-[var(--muted-foreground)]">
            Workspaces isolate teams, quotas, and audit logs.
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Step 2: Project & Environment</CardTitle>
            <CardDescription>Group services into Development or Staging.</CardDescription>
          </CardHeader>
          <CardContent>
            <Link href="/dashboard/projects">
              <Button size="sm" variant="outline">
                Open Projects <ArrowRight className="ml-1 h-3 w-3" />
              </Button>
            </Link>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Step 3: Provision a Service</CardTitle>
            <CardDescription>Free tier allows up to 10 total resources locally.</CardDescription>
          </CardHeader>
          <CardContent>
            <Link href="/dashboard/resources/new" className="product-action product-action-primary">
              Browse services <ArrowRight size={15} aria-hidden="true" />
            </Link>
          </CardContent>
        </Card>
      </div>

      {!activeWorkspace ? (
        <CreateWorkspaceForm
          title="Create your first workspace"
          description="You will be assigned as the workspace OWNER."
        />
      ) : null}

      <section id="integration-guides" aria-labelledby="integration-guides-title" className="scroll-mt-6 space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 id="integration-guides-title" className="text-xl font-semibold tracking-tight">Service Integration Guides</h2>
            <p className="mt-1 text-sm text-muted-foreground">Choose a service for setup, verification, and troubleshooting.</p>
          </div>
          <label className="min-w-0 max-w-full space-y-1.5 text-sm font-medium" htmlFor="integration-service">
            <span className="block">Service</span>
            <select id="integration-service" value={chosen.slug} onChange={(event) => setSelectedService(event.target.value)}
              className="w-full max-w-full rounded-lg border border-input bg-[var(--card)] px-3 py-2 text-sm">
              {CLOUD_SERVICES_CATALOG.map(({ slug, name }) => <option value={slug} key={slug}>{name}</option>)}
            </select>
          </label>
        </div>

        <div className="console-panel">
          <header className="space-y-4 border-b border-border p-5 sm:p-6">
            <div className="flex items-start gap-3">
              <span className="landing-icon"><ServiceIcon size={20} aria-hidden="true" /></span>
              <div className="min-w-0">
                <h3 className="text-lg font-semibold">{chosen.name}</h3>
                <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{chosen.purpose}</p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Link href={chosen.createHref} className="product-action product-action-primary">
                Open in console <ArrowRight size={15} aria-hidden="true" />
              </Link>
              <Link href={guide ? `/docs/guides/${guide.id}` : chosen.docAnchor} className="product-action">
                <BookOpen size={15} aria-hidden="true" /> Read full guide
              </Link>
              <Badge>{chosen.availabilityLabel}</Badge>
            </div>
          </header>
          <div className="grid min-w-0 items-start gap-5 p-5 sm:p-6 xl:grid-cols-[minmax(0,1fr)_16rem]">
            {guide && <div className="min-w-0"><ServiceGuideContent guide={guide} /></div>}
            <aside className="min-w-0 space-y-2 rounded-xl border border-border bg-[var(--background)] p-4">
              <h3 className="text-sm font-semibold">Limits &amp; requirements</h3>
              <p className="text-sm leading-relaxed text-muted-foreground">{chosen.limitsNote}</p>
            </aside>
          </div>
        </div>
      </section>
    </div>
  );
}
