import Link from 'next/link';
import { ArrowRight, Layers } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { PublicFooter } from '@/components/public/public-footer';
import { PublicHeader } from '@/components/public/public-header';

const TEMPLATES = [
  {
    name: 'Full-Stack Web App (Frontend + API + PostgreSQL)',
    description:
      'Static frontend hosting paired with a managed backend service, PostgreSQL database, and Secrets Manager bindings.',
    requiredServices: ['Static Website Hosting', 'Managed Web Application', 'PostgreSQL Database', 'Secrets Manager'],
    deploymentMethod: 'ZIP bundle (frontend) + Git / trusted Dockerfile build (backend)',
    setupNotes: 'Provision database first, bind connection secret to backend, then deploy static frontend.',
    href: '/dashboard/applications/new',
  },
  {
    name: 'Authenticated SaaS Portal',
    description:
      'User-facing portal with isolated OIDC authentication, private object storage for uploads, and database persistence.',
    requiredServices: ['Application Authentication', 'Object Storage', 'PostgreSQL Database', 'Managed Web Application'],
    deploymentMethod: 'Trusted Dockerfile or Git deployment',
    setupNotes: 'Configure OIDC client redirect URI matching your hosted static or app domain.',
    href: '/dashboard/applications/new',
  },
  {
    name: 'Scheduled Digest & Background Worker',
    description:
      'Recurring cron schedule dispatching jobs into a durable Message Queue processed by a managed background worker.',
    requiredServices: ['Scheduled Jobs', 'Background Message Queues', 'Background Workers', 'PostgreSQL Database'],
    deploymentMethod: 'Managed worker deployment with queue & database bindings',
    setupNotes: 'Uses at-least-once delivery semantics; keep job handlers idempotent.',
    href: '/dashboard/schedules',
  },
];

export default function TemplatesGalleryPage() {
  return (
    <div className="flex min-h-screen flex-col bg-[var(--background)] text-[var(--foreground)]">
      <PublicHeader />
      <main className="mx-auto w-full max-w-5xl flex-1 space-y-8 px-4 py-12 sm:px-6">
        <div className="space-y-3">
          <Badge variant="secondary">Application Templates</Badge>
          <h1 className="text-3xl font-bold tracking-tight">Supported Architecture Templates</h1>
          <p className="max-w-3xl text-sm text-[var(--muted-foreground)]">
            Explore real multi-service application patterns supported by Developer Cloud. Resources
            are provisioned only after explicit workspace and capacity confirmation inside the dashboard.
          </p>
        </div>

        <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
          {TEMPLATES.map((tpl) => (
            <Card key={tpl.name} className="flex flex-col">
              <CardHeader>
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[var(--primary)]/10 text-[var(--primary)] mb-2">
                  <Layers className="h-4 w-4" />
                </div>
                <CardTitle className="text-base">{tpl.name}</CardTitle>
                <CardDescription className="text-xs leading-relaxed">{tpl.description}</CardDescription>
              </CardHeader>
              <CardContent className="flex flex-1 flex-col justify-between gap-4 text-xs">
                <div className="space-y-3">
                  <div>
                    <div className="font-medium mb-1">Required Services</div>
                    <div className="flex flex-wrap gap-1.5">
                      {tpl.requiredServices.map((s) => (
                        <Badge key={s} variant="secondary">{s}</Badge>
                      ))}
                    </div>
                  </div>
                  <div className="text-[var(--muted-foreground)]">
                    <strong>Deployment:</strong> {tpl.deploymentMethod}
                  </div>
                  <div className="rounded bg-[var(--muted)]/50 p-2 text-[11px] text-[var(--muted-foreground)]">
                    {tpl.setupNotes}
                  </div>
                </div>
                <Link href={tpl.href}>
                  <Button size="sm" className="w-full">
                    Configure in Dashboard <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
                  </Button>
                </Link>
              </CardContent>
            </Card>
          ))}
        </div>
      </main>
      <PublicFooter />
    </div>
  );
}
