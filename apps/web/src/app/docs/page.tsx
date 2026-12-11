import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import Link from 'next/link';
import { ArrowUpRight, BookOpen, ChevronDown, KeyRound, ShieldCheck, Terminal } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { CodeBlock } from '@/components/ui/code-block';
import { QuickstartCards } from '@/components/public/quickstart-cards';
import { ServiceGuideContent } from '@/components/public/service-guide-content';
import { serviceGuides } from '@/lib/service-guides';

export const metadata: Metadata = { title: 'Documentation | Developer Cloud' };

function QuickstartCard({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <details id={id} className="group scroll-mt-24 rounded-lg border border-border bg-[var(--card)] open:border-[var(--primary)]/40">
      <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 rounded-lg px-4 py-3 text-sm font-semibold hover:bg-muted [&::-webkit-details-marker]:hidden">
        {title}
        <ChevronDown size={16} aria-hidden="true" className="shrink-0 text-muted-foreground group-open:rotate-180" />
      </summary>
      <div className="border-t border-border px-4 py-3 text-sm leading-relaxed text-muted-foreground">
        {children}
      </div>
    </details>
  );
}

export default function DeveloperDocsPage() {
  return (
    <div className="min-w-0 space-y-7 [&_[id]]:scroll-mt-24 [&_code]:break-words">
      <header className="border-b border-border pb-7">
        <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">Developer Cloud documentation</h1>
        <p className="mt-4 max-w-2xl text-base leading-relaxed text-muted-foreground">
          Set up services, deploy your first application, and integrate with Developer Cloud using the API, SDK, or CLI.
        </p>
        <div className="mt-6 flex flex-wrap gap-2">
          <a className="product-action product-action-primary" href="#quickstarts"><BookOpen size={16} aria-hidden="true" /> Service quickstarts</a>
          <a className="product-action" href="/api/v1/openapi.json">OpenAPI JSON <ArrowUpRight size={15} aria-hidden="true" /></a>
        </div>
      </header>

      <section className="landing-card" aria-labelledby="getting-started">
        <h2 id="getting-started" className="text-xl font-semibold">Before you deploy</h2>
        <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm leading-relaxed text-muted-foreground">
          <li><Link href="/dashboard/workspaces" className="product-inline-link">Select or create a workspace</Link> in the console.</li>
          <li>Open <Link href="/dashboard/projects" className="product-inline-link">Projects</Link> and choose a project and environment for your resources.</li>
          <li>Follow the quickstart for the service you need, then verify the deployment or connection before integrating it into your application.</li>
        </ol>
      </section>

      <Card id="quickstarts">
        <CardHeader>
          <CardTitle className="text-xl">Service Quickstarts &amp; Troubleshooting</CardTitle>
          <CardDescription>Expand a guide for setup steps, verification, and fixes for common problems.</CardDescription>
        </CardHeader>
        <CardContent>
          <QuickstartCards>
            {serviceGuides.map((guide) => (
              <QuickstartCard id={guide.id} key={guide.id} title={guide.title}>
                <p className="mb-4">{guide.description}</p>
                <Link href={`/docs/guides/${guide.id}`} className="product-inline-link mb-6">
                  Open full guide <ArrowUpRight size={14} aria-hidden="true" />
                </Link>
                <ServiceGuideContent guide={guide} />
              </QuickstartCard>
            ))}
          </QuickstartCards>
        </CardContent>
      </Card>

      <div className="grid gap-4 md:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-[var(--primary)]" />
              API Keys & RBAC
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-[var(--muted-foreground)] space-y-1">
            <p>Prefix: <code className="font-mono text-[var(--foreground)]">dcloud_live_&lt;id&gt;_&lt;secret&gt;</code></p>
            <p>SHA-256 hashed at rest, 120 req/min rate limit, workspace/project/env scoped.</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base flex items-center gap-2">
              <Terminal className="h-4 w-4 text-[var(--primary)]" />
              SDK & CLI
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-[var(--muted-foreground)] space-y-1">
            <p>Zero external runtime dependencies on Node.js 24+.</p>
            <p>Windows DPAPI / <code className="font-mono">0600</code> credential store or <code className="font-mono">DEVCLOUD_API_KEY</code>.</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-[var(--primary)]" />
              Security Boundaries
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-[var(--muted-foreground)] space-y-1">
            <p>API keys cannot access <code className="font-mono">/api/v1/admin/*</code>, reveal DB/OIDC secrets, or create/revoke keys.</p>
            <p>All workspace RBAC ceilings still apply.</p>
          </CardContent>
        </Card>
      </div>

      <Card id="api-auth">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <BookOpen className="h-5 w-5 text-[var(--primary)]" />
            API authentication and scopes
          </CardTitle>
          <CardDescription>
            Pass your API key as a Bearer token against <code className="font-mono">http://127.0.0.1:4000</code> (API) or via Next.js proxy <code className="font-mono">http://127.0.0.1:3000</code>.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4 text-sm min-w-0">
          <Link href="/dashboard/api-keys" className="product-inline-link">Manage API keys</Link>
          <CodeBlock
            language="bash"
            title="cURL"
            code={`curl -H "Authorization: Bearer dcloud_live_..." http://127.0.0.1:4000/api/v1/whoami`}
          />
          <div className="grid gap-2 sm:grid-cols-2 text-xs">
            <div className="rounded-md border border-[var(--border)] p-3">
              <div className="font-semibold mb-1">Supported Scopes</div>
              <ul className="space-y-0.5 font-mono text-[var(--muted-foreground)]">
                <li>workspace:read, projects:read</li>
                <li>resources:read, resources:create, resources:manage</li>
                <li>storage:read, storage:write</li>
                <li>databases:read, databases:manage</li>
                <li>app-auth:read, app-auth:manage</li>
                <li>static-hosting:read, static-hosting:deploy</li>
                <li>containers:read, containers:deploy, containers:operate, containers:logs</li>
                <li>billing:read</li>
              </ul>
            </div>
            <div className="rounded-md border border-[var(--border)] p-3">
              <div className="font-semibold mb-1">Session-Only Operations (403 for API Keys)</div>
              <ul className="space-y-0.5 text-[var(--muted-foreground)]">
                <li>Platform admin endpoints (<code className="font-mono">/api/v1/admin/*</code>)</li>
                <li>Creating or revoking API keys</li>
                <li>Revealing raw DB passwords or OIDC client secrets</li>
                <li>Destructive top-level resource deletions</li>
              </ul>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card id="sdk">
        <CardHeader>
          <CardTitle>TypeScript SDK (<code className="font-mono">@cloud/sdk</code>)</CardTitle>
          <CardDescription>
            Typed client with automatic safe-GET retry on <code className="font-mono">503</code>, <code className="font-mono">redirect: &apos;error&apos;</code>, and structured <code className="font-mono">DeveloperCloudError</code>.
          </CardDescription>
        </CardHeader>
        <CardContent className="min-w-0">
          <CodeBlock
            language="typescript"
            title="TypeScript SDK (@cloud/sdk)"
            code={`import { DeveloperCloudClient } from '@cloud/sdk';

const client = new DeveloperCloudClient({
  baseUrl: process.env.DEVCLOUD_API_URL ?? 'http://127.0.0.1:4000',
  apiKey: process.env.DEVCLOUD_API_KEY!,
  workspaceId: '<workspace-id>',
});

const whoami = await client.whoami();
const workspaces = await client.workspaces.list();
const usage = await client.workspaces.getUsage();

// Object storage upload & download
const { resource } = await client.storage.createBucket({
  projectId: '<project-id>',
  environmentId: '<env-id>',
  name: 'app-assets',
});
await client.storage.uploadObject(
  resource.id,
  'hello.txt',
  Buffer.from('Hello from @cloud/sdk!'),
  'text/plain',
);
await client.storage.copyObject(resource.id, {
  sourceKey: 'hello.txt',
  destinationKey: 'archive/hello.txt',
});
const share = await client.storage.createShareLink(resource.id, {
  key: 'archive/hello.txt',
  expiresInSeconds: 3600,
});`}
          />
        </CardContent>
      </Card>

      <Card id="cli">
        <CardHeader>
          <CardTitle>CLI (<code className="font-mono">devcloud</code>)</CardTitle>
          <CardDescription>
            Run workspace, usage, storage, database, auth, static site, and container commands from your terminal.
          </CardDescription>
        </CardHeader>
        <CardContent className="min-w-0">
          <CodeBlock
            language="bash"
            title="Developer Cloud CLI (devcloud)"
            code={`devcloud login --api-url http://127.0.0.1:4000 --api-key dcloud_live_...
devcloud whoami
devcloud workspace list
devcloud project list --workspace <workspaceId>
devcloud usage --workspace <workspaceId>

# Services
devcloud storage buckets list --workspace <workspaceId>
devcloud storage upload --workspace <workspaceId> --bucket <bucketId> --key logo.png --file ./logo.png
devcloud db list --workspace <workspaceId>
devcloud auth instances list --workspace <workspaceId>
devcloud site list --workspace <workspaceId>
devcloud container list --workspace <workspaceId>
devcloud container logs --workspace <workspaceId> --app <appId>`}
          />
        </CardContent>
      </Card>

      <Card id="integration">
        <CardHeader>
          <CardTitle>Service Integration Guides & Error Codes</CardTitle>
          <CardDescription>
            Runnable examples are located in <code className="font-mono">examples/</code> in the repository root.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 text-xs text-[var(--muted-foreground)]">
          <ul className="list-disc pl-5 space-y-1">
            <li><strong>Object Storage:</strong> <code className="font-mono">examples/storage-upload-download.mjs</code> — create bucket, upload, list, download, verify bytes.</li>
            <li><strong>PostgreSQL DBaaS:</strong> <code className="font-mono">examples/postgres-query.mjs</code> — inspect provisioned DB, execute SQL via control-plane query endpoint.</li>
            <li><strong>Authentication (OIDC / OAuth 2.0):</strong> <code className="font-mono">examples/oidc-pkce-snippet.html</code> — Authorization Code + PKCE browser flow using your issuer URL &amp; client ID. Customize login, registration, reset, and MFA branding in <strong>Dashboard &rarr; Authentication &rarr; Appearance</strong> (supports presets, HEX tokens, PNG/JPEG/WebP logos up to 512 KiB, draft/publish, and rollback).</li>
            <li><strong>Static Hosting:</strong> <code className="font-mono">examples/static-site-deploy.mjs</code> — create site, upload <code className="font-mono">index.html</code>, publish deployment, inspect history.</li>
            <li><strong>Container Hosting:</strong> <code className="font-mono">examples/container-lifecycle.mjs</code> — list apps, inspect status & logs, trigger restart.</li>
          </ul>
          <div className="rounded-md border border-[var(--border)] p-3 space-y-1.5">
            <div className="font-semibold text-[var(--foreground)]">5. Usage Metering, Plans &amp; Billing Foundation</div>
            <p>
              <strong>Reserved vs. Measured:</strong> Quotas enforce reserved capacity (MiB, millicores, resource counts),
              while the metering worker collects observed consumption every 300 seconds in UTC windows using binary
              units (<code className="font-mono">bytes</code>, <code className="font-mono">MiB</code>,{' '}
              <code className="font-mono">seconds</code>, <code className="font-mono">mib_seconds</code>,{' '}
              <code className="font-mono">millicore_seconds</code>). Missing provider observations are recorded as{' '}
              <code className="font-mono">UNAVAILABLE</code> and never fabricated as zero or silently billed.
            </p>
            <p>
              <strong>Plans &amp; Payment Limitations:</strong> <code className="font-mono">FREE</code> v1 is the
              active default plan (total payable <code className="font-mono">INR 0.00</code>).{' '}
              <code className="font-mono">DEVELOPER_PLUS</code> remains in <code className="font-mono">DRAFT</code>.
              Real payment collection and tax invoicing are disabled; CLI <code className="font-mono">devcloud billing status</code>{' '}
              and <code className="font-mono">devcloud billing statements</code> require the{' '}
              <code className="font-mono">billing:read</code> scope.
            </p>
          </div>
          <div className="rounded-md border border-[var(--border)] p-3">
            <div className="font-semibold text-[var(--foreground)] mb-1">Unified Deployment Center, Previews &amp; Runtime Controls</div>
            <pre className="overflow-x-auto text-xs font-mono text-[var(--muted-foreground)]">
    {`devcloud deployments list --type STATIC_SITE --status READY
    devcloud sites preview enable <siteId> <deploymentId>
    devcloud sites rollback <siteId> <deploymentId>
    devcloud containers logs <appId> --tail 100
    devcloud containers stats <appId>`}
            </pre>
          </div>
          <div className="rounded-md border border-[var(--border)] p-3">
            <div className="font-semibold text-[var(--foreground)] mb-1">Cache, Message Queues &amp; Scheduled Jobs</div>
            <pre className="overflow-x-auto text-xs font-mono text-[var(--muted-foreground)]">
    {`devcloud cache set <cacheId> project:summary '{"notes":5}'
    devcloud cache get <cacheId> project:summary
    devcloud queues enqueue <queueId> generate-report '{"project":"studenthub"}'
    devcloud schedules run-now <scheduleId>`}
            </pre>
          </div>
          <div className="rounded-md border border-[var(--border)] p-3">
            <div className="font-semibold text-[var(--foreground)] mb-1">Secrets Manager &amp; Key Recovery</div>
            <pre className="overflow-x-auto text-xs font-mono text-[var(--muted-foreground)]">
    {`devcloud secrets list
    devcloud secrets get <secretId>          # masked metadata only
    devcloud secrets retrieve <secretId> --confirm-plaintext`}
            </pre>
            <p className="mt-2 text-xs text-[var(--muted-foreground)]">
              Database backups alone cannot decrypt stored secrets without the workspace encryption key.
            </p>
          </div>
          <div className="rounded-md border border-[var(--border)] p-3">
            <div className="font-semibold text-[var(--foreground)] mb-1">Managed Git &amp; CI/CD Pipelines</div>
            <pre className="overflow-x-auto text-xs font-mono text-[var(--muted-foreground)]">
    {`devcloud repos list
    devcloud pipelines list
    devcloud pipelines trigger <pipelineId>
    devcloud pipelines status <runId>`}
            </pre>
            <p className="mt-2 text-xs text-[var(--muted-foreground)]">
              Uses managed Git repositories and automated build pipelines with SHA-256 artifact binding and session-only production approvals.
            </p>
          </div>
          <div className="rounded-md border border-[var(--border)] p-3">
            <div className="font-semibold text-[var(--foreground)] mb-1">Observability, Logs &amp; Alerts</div>
            <pre className="overflow-x-auto text-xs font-mono text-[var(--muted-foreground)]">
    {`devcloud observability health
    devcloud observability metrics <resourceId>
    devcloud observability logs
    devcloud observability rules
    devcloud observability incidents
    devcloud observability ack <incidentId>`}
            </pre>
            <p className="mt-2 text-xs text-[var(--muted-foreground)]">
              Powered by centralized platform telemetry with secret-redacted logs and durable incident deduplication.
            </p>
          </div>
          <div className="rounded-md border border-[var(--border)] p-3">
            <div className="font-semibold text-[var(--foreground)] mb-1">Standard Error Codes &amp; Quotas</div>
            <p>
              <code className="font-mono">401</code> invalid/expired/revoked key ·{' '}
              <code className="font-mono">403</code> missing scope, project/env restriction, or session-only route ·{' '}
              <code className="font-mono">409</code> resource conflict or quota/capacity exceeded ·{' '}
              <code className="font-mono">429</code> rate limit (120 req/min/key) ·{' '}
              <code className="font-mono">503</code> transient backend unavailability (auto-retried on safe GET by SDK).
            </p>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
