'use client';

import * as React from 'react';
import { RefreshCw } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { PublicFooter } from '@/components/public/public-footer';
import { PublicHeader } from '@/components/public/public-header';
import { FEATURE_GATE_LABELS } from '@/lib/free-plan';

interface BetaStatus {
  mode: string;
  inviteOnlyRegistration: boolean;
  betaCapacityReached: boolean;
  emergencyAdmissionFrozen: boolean;
  featureGates: Record<string, boolean>;
}

interface StatusSummary {
  overallStatus: string;
  checkedAt: string;
  services: Array<{ service: string; category: string; status: string }>;
  incidents: Array<{
    id: string;
    incidentNumber: string;
    severity: string;
    status: string;
    title: string;
    customerSafeSummary: string;
    detectedAt: string;
  }>;
  maintenance: Array<{
    id: string;
    title: string;
    status: string;
    customerSafeMessage: string;
    scheduledStart: string;
    scheduledEnd: string;
  }>;
}

interface StatusSnapshot {
  summary: StatusSummary | null;
  beta: BetaStatus | null;
  readiness: string;
}

const labels: Record<string, string> = {
  DEGRADED_PERFORMANCE: 'Degraded performance',
  PARTIAL_OUTAGE: 'Partial outage',
  MAJOR_OUTAGE: 'Major outage',
  HEALTHY: 'Operational',
  UNAVAILABLE: 'Unavailable',
  postgresql: 'PostgreSQL',
  valkey: 'Valkey',
  'app-auth-keycloak': 'Application authentication',
  'web-dashboard': 'Web console',
  'backup-subsystem': 'Backups',
  'billing-subsystem': 'Billing',
};

function readable(value: string) {
  return labels[value] ?? value.toLowerCase().replace(/[_-]+/g, ' ').replace(/^./, (letter) => letter.toUpperCase());
}

function StatusBadge({ value }: { value: string }) {
  const variant = ['HEALTHY', 'OPERATIONAL', 'READY', 'RESOLVED'].includes(value)
    ? 'success'
    : ['UNKNOWN', 'CHECKING'].includes(value) ? 'secondary' : 'warning';
  return <Badge className="shrink-0" variant={variant}>{readable(value)}</Badge>;
}

function TimeStamp({ value }: { value: string }) {
  return <time dateTime={value}>{new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}</time>;
}

async function fetchStatus<T>(path: string, signal: AbortSignal): Promise<T | null> {
  try {
    const response = await fetch(path, { cache: 'no-store', signal });
    return response.ok ? await response.json() as T : null;
  } catch {
    return null;
  }
}

export default function PlatformStatusPage() {
  const [snapshot, setSnapshot] = React.useState<StatusSnapshot | null>(null);
  const [refreshing, setRefreshing] = React.useState(true);
  const [revision, refresh] = React.useReducer((value: number) => value + 1, 0);

  React.useEffect(() => {
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(12_000)]);
    setRefreshing(true);
    async function load() {
      const [summary, beta, readiness] = await Promise.all([
        fetchStatus<StatusSummary>('/api/v1/status/summary', signal),
        fetchStatus<BetaStatus>('/api/v1/beta/status', signal),
        fetch('/api/v1/health/ready', { cache: 'no-store', signal })
          .then((response) => response.ok ? 'READY' : response.status === 503 ? 'UNAVAILABLE' : 'UNKNOWN')
          .catch(() => 'UNKNOWN'),
      ]);
      if (controller.signal.aborted) return;
      setSnapshot({ summary, beta, readiness });
      setRefreshing(false);
    }
    void load();
    const timer = window.setTimeout(refresh, 60_000);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [revision]);

  const summary = snapshot?.summary;
  const beta = snapshot?.beta;
  const availability = summary?.overallStatus ?? (refreshing ? 'CHECKING' : 'UNKNOWN');

  return (
    <div className="flex min-h-screen flex-col">
      <PublicHeader />
      <main className="flex-1">
        <section className="landing-hero">
          <div className="product-wrap flex flex-wrap items-end justify-between gap-6 py-14 sm:py-20">
            <div>
              <h1 className="landing-title">Platform status</h1>
              <p className="mt-4 text-base text-[#b4c6cb]">Service health, incidents, and maintenance.</p>
            </div>
            <button className="landing-hero-action cursor-pointer disabled:cursor-wait disabled:opacity-60" type="button" onClick={refresh} disabled={refreshing}>
              <RefreshCw size={16} aria-hidden="true" /> {refreshing ? 'Refreshing…' : 'Refresh status'}
            </button>
          </div>
        </section>
        <div className="product-wrap space-y-5 py-10 sm:py-14">
          <section className="landing-card flex flex-wrap items-center justify-between gap-4">
            <div aria-live="polite">
              <h2 className="text-xl font-semibold">{summary ? readable(availability) : refreshing ? 'Checking platform health' : 'Service status unavailable'}</h2>
              <p className="mt-2 text-sm text-muted-foreground">
                {summary ? <>Last checked <TimeStamp value={summary.checkedAt} /></> : refreshing ? 'Fetching the latest service checks.' : 'The status summary could not be loaded.'}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="text-muted-foreground">Control plane</span>
              <StatusBadge value={snapshot?.readiness ?? 'CHECKING'} />
            </div>
          </section>

          {summary && (
            <>
              <section className="landing-card">
                <h2 className="text-xl font-semibold">Service health</h2>
                {summary.services.length ? (
                  <ul className="mt-3 divide-y divide-border">
                    {summary.services.map(({ service, category, status }) => (
                      <li key={service} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                        <div><span className="font-medium">{readable(service)}</span><p className="text-xs text-muted-foreground">{category}</p></div>
                        <StatusBadge value={status} />
                      </li>
                    ))}
                  </ul>
                ) : <p className="mt-3 text-sm text-muted-foreground">No service checks reported.</p>}
              </section>

              <div className="grid items-start gap-5 md:grid-cols-2">
                <section className="landing-card">
                  <h2 className="text-xl font-semibold">Recent incidents</h2>
                  {summary.incidents.length ? (
                    <ul className="mt-3 divide-y divide-border">
                      {summary.incidents.map((incident) => (
                        <li key={incident.id} className="space-y-2 py-4 text-sm">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <h3 className="font-semibold">{incident.title}</h3>
                            <StatusBadge value={incident.status} />
                          </div>
                          <p className="text-muted-foreground">{incident.customerSafeSummary}</p>
                          <p className="text-xs text-muted-foreground">{incident.incidentNumber} · {readable(incident.severity)} · <TimeStamp value={incident.detectedAt} /></p>
                        </li>
                      ))}
                    </ul>
                  ) : <p className="mt-3 text-sm text-muted-foreground">No recent incidents reported.</p>}
                </section>
                <section className="landing-card">
                  <h2 className="text-xl font-semibold">Maintenance</h2>
                  {summary.maintenance.length ? (
                    <ul className="mt-3 divide-y divide-border">
                      {summary.maintenance.map((notice) => (
                        <li key={notice.id} className="space-y-2 py-4 text-sm">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <h3 className="font-semibold">{notice.title}</h3>
                            <StatusBadge value={notice.status} />
                          </div>
                          <p className="text-muted-foreground">{notice.customerSafeMessage}</p>
                          <p className="text-xs text-muted-foreground"><TimeStamp value={notice.scheduledStart} /> to <TimeStamp value={notice.scheduledEnd} /></p>
                        </li>
                      ))}
                    </ul>
                  ) : <p className="mt-3 text-sm text-muted-foreground">No maintenance notices published.</p>}
                </section>
              </div>
            </>
          )}

          {beta && (
            <details className="landing-card text-sm">
              <summary className="cursor-pointer font-semibold">Registration and feature availability</summary>
              <dl className="mt-4 grid gap-4 sm:grid-cols-3">
                <div><dt className="text-muted-foreground">Environment</dt><dd>{readable(beta.mode)}</dd></div>
                <div><dt className="text-muted-foreground">Registration</dt><dd>{beta.inviteOnlyRegistration ? 'Invite only' : 'Open'}</dd></div>
                <div><dt className="text-muted-foreground">Admission</dt><dd>{beta.emergencyAdmissionFrozen ? 'Paused' : beta.betaCapacityReached ? 'At capacity' : 'Open'}</dd></div>
              </dl>
              <ul className="mt-4 divide-y divide-border border-t border-border">
                {Object.entries(beta.featureGates).map(([key, enabled]) => (
                  <li key={key} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <span>{FEATURE_GATE_LABELS[key]?.label ?? readable(key)}</span>
                    <Badge variant={enabled ? 'success' : 'secondary'}>{enabled ? 'Enabled' : 'Disabled'}</Badge>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      </main>
      <PublicFooter />
    </div>
  );
}
