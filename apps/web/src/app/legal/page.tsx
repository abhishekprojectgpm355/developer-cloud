import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { PublicFooter } from '@/components/public/public-footer';
import { PublicHeader } from '@/components/public/public-header';

const DRAFT_POLICIES: Array<[string, string]> = [
  [
    '1. Terms of Service (Draft)',
    'Developer Cloud is provided on an as-is basis for educational and development workloads without SLA guarantees. Enforceable commercial terms require owner and legal counsel approval before public launch.',
  ],
  [
    '2. Privacy Policy (Draft)',
    'Collects account email, workspace metadata, and operational audit logs solely to operate the control plane. No compliance certifications are claimed.',
  ],
  [
    '3. Acceptable Use Policy (Draft)',
    'Prohibits malware hosting, phishing, cryptocurrency mining, port scanning, unauthorized resource exhaustion, and attempts to bypass tenant isolation.',
  ],
  [
    '4. Service Limitations (Draft)',
    'Untrusted multi-tenant container execution, publicly trusted ACME TLS certificates, and offsite disaster recovery remain unavailable until Linux production qualification.',
  ],
  [
    '5. Data Retention & Deletion Policy (Draft)',
    'Deleted resources retain non-sensitive historical usage aggregates; database backups follow configured retention windows while preserving the last valid recovery point.',
  ],
  [
    '6. Support Policy (Draft)',
    'Support requests are handled on a best-effort basis via the workspace support portal. No 24/7 coverage or guaranteed response times are claimed.',
  ],
  [
    '7. Billing & Cancellation Policy (Draft)',
    'FREE plan usage is INR 0/month within published quotas. Paid plans remain unpublished drafts; scheduled cancellations preserve service until period end.',
  ],
  [
    '8. Open-Source Notices (Draft)',
    'Built with commercially usable open-source software (MIT, Apache-2.0, BSD, ISC, PostgreSQL licenses). Full license attribution is maintained prior to public release.',
  ],
];

export default function LegalDraftsPage() {
  return (
    <div className="flex min-h-screen flex-col bg-[var(--background)] text-[var(--foreground)]">
      <PublicHeader />
      <main className="mx-auto w-full max-w-4xl flex-1 space-y-6 px-4 py-10 text-sm sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-bold tracking-tight">Policies &amp; Legal Drafts</h1>
          <Badge variant="warning">DRAFT — REQUIRES OWNER &amp; LEGAL REVIEW</Badge>
        </div>
        <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-4 text-xs">
          These policy foundations are unapproved drafts. No registered business entity, GST number,
          or legal compliance certification is claimed, and mandatory legal acceptance is not active.
        </div>
        {DRAFT_POLICIES.map(([title, body]) => (
          <Card key={title}>
            <CardHeader className="pb-2"><CardTitle className="text-base">{title}</CardTitle></CardHeader>
            <CardContent className="text-xs text-[var(--muted-foreground)]">{body}</CardContent>
          </Card>
        ))}
      </main>
      <PublicFooter />
    </div>
  );
}
