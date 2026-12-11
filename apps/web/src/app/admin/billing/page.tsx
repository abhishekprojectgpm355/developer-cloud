'use client';

import * as React from 'react';
import { AdminPageHeader } from '@/components/admin/admin-page-header';
import { Server } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  adminFinalizeStatement,
  adminUpdateInfraCost,
  adminVoidInvoice,
  adminVoidStatement,
  formatMinorInr,
  getAdminBillingOverview,
  getAdminCommercialOverview,
} from '@/lib/billing-client';

interface AdminBillingOverview {
  plans: Array<{
    id: string;
    code: string;
    name: string;
    status: string;
    versions: Array<{ id: string; versionNumber: number; isImmutable: boolean; maxTotalResources: number }>;
  }>;
  pricingVersions: Array<{
    id: string;
    code: string;
    currency: string;
    monthlyBaseMinor: number;
    status: string;
    isSyntheticFixture: boolean;
  }>;
  subscriptions: Array<{
    id: string;
    subscriptionStatus: string;
    workspace: { id: string; name: string; slug: string };
    plan: { code: string; name: string };
    planVersion: { versionNumber: number };
  }>;
  statements: Array<{
    id: string;
    status: string;
    currency: string;
    totalAmountMinor: number;
    periodStart: string;
    periodEnd: string;
    workspace: { name: string };
  }>;
  meteringRuns: Array<{
    id: string;
    windowKey: string;
    status: string;
    collectedCount: number;
    unavailableCount: number;
    errorSummary: string | null;
  }>;
  infraCosts: Array<{
    id: string;
    category: string;
    label: string;
    monthlyCostMinor: number | null;
    currency: string;
    allocationDimension: string;
  }>;
  infraCostSummary: {
    configuredCount: number;
    totalCategories: number;
    formattedTotal: string;
    disclaimer: string;
  };
}

export default function AdminBillingPage() {
  const [data, setData] = React.useState<AdminBillingOverview | null>(null);
  const [commercial, setCommercial] = React.useState<Awaited<ReturnType<typeof getAdminCommercialOverview>> | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [reason, setReason] = React.useState('Local admin billing review');
  const [costCategory, setCostCategory] = React.useState('SERVER');
  const [costRupees, setCostRupees] = React.useState('');

  const load = React.useCallback(async () => {
    try {
      const [res, comm] = await Promise.all([
        getAdminBillingOverview() as unknown as Promise<AdminBillingOverview>,
        getAdminCommercialOverview().catch(() => null),
      ]);
      setData(res);
      setCommercial(comm);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load admin billing overview.');
    }
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  async function handleFinalize(statementId: string) {
    try {
      await adminFinalizeStatement(statementId, reason);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Finalize failed.');
    }
  }

  async function handleVoid(statementId: string) {
    try {
      await adminVoidStatement(statementId, reason);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Void failed.');
    }
  }

  async function handleSaveInfraCost(e: React.FormEvent) {
    e.preventDefault();
    try {
      const minor = costRupees.trim() === '' ? null : Math.round(Number(costRupees.trim()) * 100);
      await adminUpdateInfraCost({
        category: costCategory,
        monthlyCostMinor: minor,
        reason,
      });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update infra cost.');
    }
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Billing, Metering & Cost Accounting"
        description={<>Platform plan catalog, pricing versions, billing statements, metering worker runs, and operator infra costs.</>}
        onRefresh={() => void load()}
      />

      {error && (
        <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-500">
          {error}
        </div>
      )}

      {!data ? (
        <p className="text-sm text-[var(--muted-foreground)]">Loading admin billing data...</p>
      ) : (
        <>
          <div className="grid gap-4 md:grid-cols-3">
            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Plan Catalog</CardDescription>
                <CardTitle>{data.plans.length} plans</CardTitle>
              </CardHeader>
              <CardContent className="space-y-1 text-xs">
                {data.plans.map((p) => (
                  <div key={p.id} className="flex items-center justify-between">
                    <span>{p.code}</span>
                    <Badge variant={p.status === 'ACTIVE' ? 'success' : 'secondary'}>{p.status}</Badge>
                  </div>
                ))}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Active Subscriptions</CardDescription>
                <CardTitle>{data.subscriptions.length} workspaces</CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-[var(--muted-foreground)]">
                All mutations require an administrative reason and write to `platform_admin_audit_event`.
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Estimated Monthly Infra Cost</CardDescription>
                <CardTitle className="font-mono">{data.infraCostSummary.formattedTotal}</CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-[var(--muted-foreground)]">
                {data.infraCostSummary.configuredCount}/{data.infraCostSummary.totalCategories} categories configured.
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle>Audit Reason (Required for Admin Mutations)</CardTitle>
            </CardHeader>
            <CardContent>
              <Input value={reason} onChange={(e) => setReason(e.target.value)} minLength={5} />
            </CardContent>
          </Card>

          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Server className="h-4 w-4" />
                  Infrastructure Cost Configuration
                </CardTitle>
                <CardDescription>{data.infraCostSummary.disclaimer}</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-2 text-xs">
                  {data.infraCosts.map((c) => (
                    <div key={c.id} className="flex items-center justify-between rounded-md border border-[var(--border)] p-2.5">
                      <div>
                        <div className="font-medium">{c.label}</div>
                        <div className="text-[var(--muted-foreground)] font-mono">{c.category} · {c.allocationDimension}</div>
                      </div>
                      <span className="font-mono font-semibold">
                        {c.monthlyCostMinor === null ? 'UNKNOWN' : formatMinorInr(c.monthlyCostMinor, c.currency)}
                      </span>
                    </div>
                  ))}
                </div>
                <form onSubmit={handleSaveInfraCost} className="grid gap-2 sm:grid-cols-3 items-end">
                  <div className="space-y-1">
                    <Label htmlFor="infra-cat">Category</Label>
                    <select
                      id="infra-cat"
                      value={costCategory}
                      onChange={(e) => setCostCategory(e.target.value)}
                      className="h-9 w-full rounded-md border border-[var(--input)] bg-[var(--background)] px-2 text-xs"
                    >
                      {data.infraCosts.map((c) => (
                        <option key={c.category} value={c.category}>{c.category}</option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="infra-inr">Monthly Cost (INR)</Label>
                    <Input
                      id="infra-inr"
                      type="number"
                      min={0}
                      placeholder="blank = unknown"
                      value={costRupees}
                      onChange={(e) => setCostRupees(e.target.value)}
                    />
                  </div>
                  <Button type="submit" size="sm">Update Cost</Button>
                </form>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Metering Worker Runs</CardTitle>
                <CardDescription>Recent scheduled 5-minute collection windows.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2 text-xs">
                {data.meteringRuns.length === 0 ? (
                  <p className="text-[var(--muted-foreground)]">No metering runs recorded yet.</p>
                ) : (
                  data.meteringRuns.map((run) => (
                    <div key={run.id} className="rounded-md border border-[var(--border)] p-2.5 flex items-center justify-between gap-2">
                      <div>
                        <div className="font-mono">{run.windowKey}</div>
                        <div className="text-[var(--muted-foreground)]">
                          collected={run.collectedCount} · unavailable={run.unavailableCount}
                        </div>
                      </div>
                      <Badge variant={run.status === 'SUCCEEDED' ? 'success' : 'secondary'}>{run.status}</Badge>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle>Workspace Billing Statements</CardTitle>
              <CardDescription>Finalize draft statements (immutable) or void with audit reason.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2 text-xs">
              {data.statements.length === 0 ? (
                <p className="text-[var(--muted-foreground)]">No billing statements yet.</p>
              ) : (
                data.statements.map((stmt) => (
                  <div key={stmt.id} className="rounded-md border border-[var(--border)] p-3 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="font-medium">{stmt.workspace.name}</div>
                      <div className="font-mono text-[var(--muted-foreground)]">
                        {new Date(stmt.periodStart).toISOString().slice(0, 10)} →{' '}
                        {new Date(stmt.periodEnd).toISOString().slice(0, 10)} ·{' '}
                        {formatMinorInr(stmt.totalAmountMinor, stmt.currency)}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge variant={stmt.status === 'FINALIZED' ? 'success' : 'secondary'}>{stmt.status}</Badge>
                      {stmt.status === 'DRAFT' && (
                        <>
                          <Button size="sm" variant="default" onClick={() => void handleFinalize(stmt.id)}>
                            Finalize
                          </Button>
                          <Button size="sm" variant="outline" onClick={() => void handleVoid(stmt.id)}>
                            Void
                          </Button>
                        </>
                      )}
                    </div>
                  </div>
                ))
              )}
            </CardContent>
          </Card>

          {commercial && (
            <Card>
              <CardHeader>
                <CardTitle>Commercial Invoices &amp; Ledger ({commercial.releaseMode})</CardTitle>
                <CardDescription>
                  Paid plans approved: {commercial.paidPlansApproved ? 'Yes' : 'No (Draft Only)'} · Invoices:{' '}
                  {commercial.invoices.length} · Ledger entries: {commercial.ledgerEntries.length} · Webhooks:{' '}
                  {commercial.webhookEvents.length}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2 text-xs">
                {commercial.invoices.length === 0 ? (
                  <p className="text-[var(--muted-foreground)]">No commercial invoices issued yet.</p>
                ) : (
                  commercial.invoices.map((inv) => (
                    <div key={inv.id} className="rounded-md border border-[var(--border)] p-3 flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="font-mono font-medium">
                          {inv.invoiceNumber} · {inv.workspace.name}
                        </div>
                        <div className="text-[var(--muted-foreground)]">{inv.taxDisclaimer}</div>
                      </div>
                      <div className="flex items-center gap-2">
                        <Badge variant={inv.status === 'PAID' ? 'success' : 'secondary'}>{inv.status}</Badge>
                        <span className="font-mono">{formatMinorInr(inv.totalAmountMinor, inv.currency)}</span>
                        {inv.status === 'OPEN' && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => void adminVoidInvoice(inv.id, reason).then(() => load())}
                          >
                            Void
                          </Button>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
          )}
        </>
      )}
    </div>
  );
}
