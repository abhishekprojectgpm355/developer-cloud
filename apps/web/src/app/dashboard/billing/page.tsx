'use client';

import * as React from 'react';
import { AlertCircle, Bell, CheckCircle2, CreditCard, FileText, Info, RefreshCw } from 'lucide-react';
import { useDashboardUser } from '@/components/dashboard/dashboard-shell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { CardGridSkeleton } from '@/components/ui/skeleton';
import { ErrorState } from '@/components/ui/state-panel';
import {
  acknowledgeUsageAlert,
  formatMinorInr,
  generateDraftStatement,
  getBillingProfile,
  getBillingSummary,
  getCatalogPlans,
  listCommercialInvoices,
  listLedgerEntries,
  updateBudgetConfig,
  upsertBillingProfile,
  type BillingSummaryResponse,
  type CatalogPlanItem,
  type CommercialInvoiceRecord,
} from '@/lib/billing-client';

export default function BillingPage() {
  const { activeWorkspace } = useDashboardUser();
  const [summary, setSummary] = React.useState<BillingSummaryResponse | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [statusMsg, setStatusMsg] = React.useState<string | null>(null);

  const [budgetRupees, setBudgetRupees] = React.useState('');
  const [thresholdsInput, setThresholdsInput] = React.useState('80, 90, 100');
  const [savingBudget, setSavingBudget] = React.useState(false);
  const [generating, setGenerating] = React.useState(false);
  const [plans, setPlans] = React.useState<CatalogPlanItem[]>([]);
  const [invoices, setInvoices] = React.useState<CommercialInvoiceRecord[]>([]);
  const [ledgerBalanceMinor, setLedgerBalanceMinor] = React.useState<number>(0);
  const [profileLegalName, setProfileLegalName] = React.useState('');
  const [profileEmail, setProfileEmail] = React.useState('');
  const [profileTaxId, setProfileTaxId] = React.useState('');
  const [savingProfile, setSavingProfile] = React.useState(false);

  const canManage = activeWorkspace?.role === 'OWNER' || activeWorkspace?.role === 'ADMIN';

  const loadBilling = React.useCallback(async () => {
    if (!activeWorkspace) return;
    setLoading(true);
    try {
      const [data, catalogRes, profileRes, invRes, ledgerRes] = await Promise.all([
        getBillingSummary(activeWorkspace.id),
        getCatalogPlans(activeWorkspace.id),
        getBillingProfile(activeWorkspace.id).catch(() => null),
        listCommercialInvoices(activeWorkspace.id).catch(() => ({ workspaceId: activeWorkspace.id, invoices: [] })),
        listLedgerEntries(activeWorkspace.id).catch(() => ({ workspaceId: activeWorkspace.id, balanceMinor: 0, entries: [] })),
      ]);
      setSummary(data);
      setPlans(catalogRes.plans);
      setInvoices(invRes.invoices);
      setLedgerBalanceMinor(ledgerRes.balanceMinor);
      if (profileRes?.profile) {
        setProfileLegalName(profileRes.profile.legalName);
        setProfileEmail(profileRes.profile.contactEmail);
        setProfileTaxId(profileRes.profile.taxIdOptional ?? '');
      }
      setBudgetRupees(
        data.budgetConfig.monthlyBudgetMinor !== null
          ? String(Math.floor(data.budgetConfig.monthlyBudgetMinor / 100))
          : '',
      );
      setThresholdsInput((data.budgetConfig.thresholdPercents ?? [80, 90, 100]).join(', '));
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load billing summary.');
    } finally {
      setLoading(false);
    }
  }, [activeWorkspace]);

  React.useEffect(() => {
    void loadBilling();
  }, [loadBilling]);

  async function handleGenerateStatement() {
    if (!activeWorkspace) return;
    setGenerating(true);
    setError(null);
    setStatusMsg(null);
    try {
      await generateDraftStatement(activeWorkspace.id, summary?.periodKey);
      setStatusMsg('Draft local billing statement generated.');
      await loadBilling();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate draft statement.');
    } finally {
      setGenerating(false);
    }
  }

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    if (!activeWorkspace) return;
    setSavingProfile(true);
    setError(null);
    setStatusMsg(null);
    try {
      await upsertBillingProfile(activeWorkspace.id, {
        legalName: profileLegalName,
        contactEmail: profileEmail,
        taxIdOptional: profileTaxId || undefined,
      });
      setStatusMsg('Billing profile saved.');
      await loadBilling();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save billing profile.');
    } finally {
      setSavingProfile(false);
    }
  }

  async function handleSaveBudget(e: React.FormEvent) {
    e.preventDefault();
    if (!activeWorkspace) return;
    setSavingBudget(true);
    setError(null);
    setStatusMsg(null);
    try {
      const parsedRupees = budgetRupees.trim() === '' ? null : Number(budgetRupees.trim());
      const monthlyBudgetMinor =
        parsedRupees === null || Number.isNaN(parsedRupees)
          ? null
          : Math.max(0, Math.round(parsedRupees * 100));
      const thresholdPercents = thresholdsInput
        .split(',')
        .map((s) => Number(s.trim()))
        .filter((n) => Number.isFinite(n) && n >= 1 && n <= 200);
      await updateBudgetConfig(activeWorkspace.id, {
        monthlyBudgetMinor,
        thresholdPercents: thresholdPercents.length > 0 ? thresholdPercents : [80, 90, 100],
        notifyInApp: true,
      });
      setStatusMsg('Budget thresholds saved.');
      await loadBilling();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save budget configuration.');
    } finally {
      setSavingBudget(false);
    }
  }

  async function handleAckAlert(alertId: string) {
    if (!activeWorkspace) return;
    try {
      await acknowledgeUsageAlert(activeWorkspace.id, alertId);
      await loadBilling();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to acknowledge alert.');
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight flex items-center gap-2">
              <CreditCard className="h-6 w-6 text-[var(--primary)]" />
              Billing & Plan
            </h1>
            {summary && <Badge variant="default">{summary.subscription.planCode}</Badge>}
            {summary && <Badge variant="secondary">{summary.subscription.subscriptionStatus}</Badge>}
          </div>
          <p className="text-sm text-[var(--muted-foreground)] mt-1">
            Subscription lifecycle, current-period cost estimation, local statements, and budget alerts.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => void loadBilling()}>
          <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
          Refresh
        </Button>
      </div>

      {summary && (
        <div className="flex items-start gap-2 rounded-lg border border-[var(--border)] bg-[var(--muted)]/40 px-4 py-3 text-xs text-[var(--muted-foreground)]">
          <Info className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{summary.notice}</span>
        </div>
      )}

      {error && <ErrorState message={error} onRetry={() => void loadBilling()} />}

      {statusMsg && (
        <div className="flex items-center gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-600 dark:text-emerald-400">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{statusMsg}</span>
        </div>
      )}

      {loading && !summary ? (
        <CardGridSkeleton count={3} />
      ) : summary ? (
        <>
          <div className="grid gap-4 md:grid-cols-3">
            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Current Plan</CardDescription>
                <CardTitle className="text-xl">
                  {summary.subscription.planName} (v{summary.subscription.versionNumber})
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-[var(--muted-foreground)] space-y-1">
                <div>Status: <span className="font-medium text-[var(--foreground)]">{summary.subscription.subscriptionStatus}</span></div>
                <div>
                  UTC Cycle: {new Date(summary.periodStart).toISOString().slice(0, 10)} →{' '}
                  {new Date(summary.periodEnd).toISOString().slice(0, 10)}
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Estimated Current Period Total</CardDescription>
                <CardTitle className="text-2xl font-mono">{summary.estimate.formattedTotal}</CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-[var(--muted-foreground)] space-y-1">
                <div>
                  {summary.estimate.isFree
                    ? 'FREE plan payable amount is always INR 0.00.'
                    : `Base ${formatMinorInr(summary.estimate.baseAmountMinor, summary.estimate.currency)} + Usage ${formatMinorInr(summary.estimate.usageAmountMinor, summary.estimate.currency)}`}
                </div>
                {summary.estimate.incompleteDataWarning && (
                  <div className="text-amber-600 dark:text-amber-400">
                    Some provider metrics are UNAVAILABLE; unmeasured metrics are never billed.
                  </div>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Local Statements</CardDescription>
                <CardTitle className="text-xl">{summary.statements.length} statement(s)</CardTitle>
              </CardHeader>
              <CardContent>
                {canManage && (
                  <Button size="sm" onClick={() => void handleGenerateStatement()} disabled={generating}>
                    <FileText className="mr-1.5 h-3.5 w-3.5" />
                    {generating ? 'Generating...' : 'Generate Draft Statement'}
                  </Button>
                )}
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle>Plan Catalog</CardTitle>
              <CardDescription>
                Paid plans remain in DRAFT until commercial pricing and payment collection are approved.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4 md:grid-cols-2">
              {summary.planCatalog.map((plan) => {
                const isCurrent = plan.code === summary.subscription.planCode;
                return (
                  <div
                    key={plan.id}
                    className="rounded-lg border border-[var(--border)] p-4 flex flex-col justify-between gap-3"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold">{plan.name}</span>
                        <div className="flex items-center gap-1.5">
                          <Badge variant={plan.status === 'ACTIVE' ? 'success' : 'secondary'}>
                            {plan.status}
                          </Badge>
                          {isCurrent && <Badge variant="default">Current</Badge>}
                        </div>
                      </div>
                      <p className="text-xs text-[var(--muted-foreground)]">{plan.description}</p>
                      {plan.latestVersion && (
                        <p className="text-xs font-mono text-[var(--muted-foreground)] pt-1">
                          v{plan.latestVersion.versionNumber} · Max {plan.latestVersion.maxTotalResources} resources
                        </p>
                      )}
                    </div>
                    <div className="text-xs text-[var(--muted-foreground)]">
                      {isCurrent
                        ? 'Active workspace plan (INR 0.00 / month)'
                        : 'Coming soon — unavailable for purchase in local development'}
                    </div>
                  </div>
                );
              })}
            </CardContent>
          </Card>

          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Bell className="h-4 w-4 text-[var(--primary)]" />
                  Budget & Threshold Alerts
                </CardTitle>
                <CardDescription>
                  Informational in-app warnings only. Never triggers automatic charges or resource deletion.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {canManage && (
                  <form onSubmit={handleSaveBudget} className="space-y-3">
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div className="space-y-1">
                        <Label htmlFor="budget-inr">Monthly Budget (INR, optional)</Label>
                        <Input
                          id="budget-inr"
                          type="number"
                          min={0}
                          placeholder="e.g. 500"
                          value={budgetRupees}
                          onChange={(e) => setBudgetRupees(e.target.value)}
                        />
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor="budget-thresholds">Alert Thresholds (%)</Label>
                        <Input
                          id="budget-thresholds"
                          value={thresholdsInput}
                          onChange={(e) => setThresholdsInput(e.target.value)}
                        />
                      </div>
                    </div>
                    <Button type="submit" size="sm" disabled={savingBudget}>
                      {savingBudget ? 'Saving...' : 'Save Thresholds'}
                    </Button>
                  </form>
                )}

                <div className="space-y-2 pt-2">
                  {summary.alerts.length === 0 ? (
                    <p className="text-xs text-[var(--muted-foreground)]">No usage threshold alerts triggered yet.</p>
                  ) : (
                    summary.alerts.map((alert) => (
                      <div
                        key={alert.id}
                        className="rounded-md border border-[var(--border)] p-3 text-xs flex items-start justify-between gap-3"
                      >
                        <div className="space-y-0.5">
                          <div className="font-medium">
                            {alert.metricId} ({alert.thresholdPercent}% threshold)
                          </div>
                          <div className="text-[var(--muted-foreground)]">{alert.message}</div>
                        </div>
                        {!alert.acknowledgedAt && canManage ? (
                          <Button size="sm" variant="outline" onClick={() => void handleAckAlert(alert.id)}>
                            Ack
                          </Button>
                        ) : (
                          <Badge variant="secondary">Acked</Badge>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Billing Statements</CardTitle>
                <CardDescription>
                  Local development statements (not tax invoices). Finalized statements are immutable.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {summary.statements.length === 0 ? (
                  <p className="text-xs text-[var(--muted-foreground)]">
                    No statements generated yet. Click &ldquo;Generate Draft Statement&rdquo; above.
                  </p>
                ) : (
                  summary.statements.map((stmt) => (
                    <div key={stmt.id} className="rounded-lg border border-[var(--border)] p-3 text-xs space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-medium">
                          {new Date(stmt.periodStart).toISOString().slice(0, 10)} →{' '}
                          {new Date(stmt.periodEnd).toISOString().slice(0, 10)}
                        </span>
                        <div className="flex items-center gap-2">
                          <Badge variant={stmt.status === 'FINALIZED' ? 'success' : 'secondary'}>
                            {stmt.status}
                          </Badge>
                          <span className="font-mono font-semibold">
                            {formatMinorInr(stmt.totalAmountMinor, stmt.currency)}
                          </span>
                        </div>
                      </div>
                      <div className="text-[var(--muted-foreground)]">
                        Base {formatMinorInr(stmt.baseAmountMinor, stmt.currency)} · Usage{' '}
                        {formatMinorInr(stmt.usageAmountMinor, stmt.currency)} · Adjustments{' '}
                        {formatMinorInr(stmt.adjustmentAmountMinor, stmt.currency)}
                      </div>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>Commercial Plan Catalog</CardTitle>
                <CardDescription>
                  Paid plans remain in DRAFT until owner release approval. Free plan limits are unchanged.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {plans.map((plan) => (
                  <div key={plan.id} className="rounded-lg border border-[var(--border)] p-3 text-xs space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold">
                        {plan.name} ({plan.code} v{plan.versionNumber})
                      </span>
                      <div className="flex items-center gap-2">
                        <Badge variant={plan.isDraft ? 'secondary' : 'success'}>{plan.status}</Badge>
                        <span className="font-mono font-semibold">
                          {formatMinorInr(plan.monthlyBaseMinor, plan.currency)}/mo
                        </span>
                      </div>
                    </div>
                    <p className="text-[var(--muted-foreground)]">{plan.availabilityNotice}</p>
                    <p className="text-[var(--muted-foreground)]">
                      Max resources: {plan.maxTotalResources}
                    </p>
                  </div>
                ))}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Billing Profile &amp; Ledger</CardTitle>
                <CardDescription>
                  Minimal billing contact details for invoice display. Ledger balance:{' '}
                  <span className="font-mono font-semibold">{formatMinorInr(ledgerBalanceMinor, 'INR')}</span>
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <form onSubmit={handleSaveProfile} className="space-y-2.5">
                  <div>
                    <Label htmlFor="billing-legal-name" className="text-xs">Legal / Workspace Name</Label>
                    <Input
                      id="billing-legal-name"
                      value={profileLegalName}
                      onChange={(e) => setProfileLegalName(e.target.value)}
                      placeholder="StudentHub Engineering"
                      disabled={!canManage || savingProfile}
                    />
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <div>
                      <Label htmlFor="billing-contact-email" className="text-xs">Billing Contact Email</Label>
                      <Input
                        id="billing-contact-email"
                        type="email"
                        value={profileEmail}
                        onChange={(e) => setProfileEmail(e.target.value)}
                        placeholder="billing@example.com"
                        disabled={!canManage || savingProfile}
                      />
                    </div>
                    <div>
                      <Label htmlFor="billing-tax-id" className="text-xs">Tax ID (Optional)</Label>
                      <Input
                        id="billing-tax-id"
                        value={profileTaxId}
                        onChange={(e) => setProfileTaxId(e.target.value)}
                        placeholder="Optional GSTIN / Tax ID"
                        disabled={!canManage || savingProfile}
                      />
                    </div>
                  </div>
                  {canManage && (
                    <Button type="submit" size="sm" disabled={savingProfile}>
                      {savingProfile ? 'Saving...' : 'Save Billing Profile'}
                    </Button>
                  )}
                </form>

                <div className="border-t border-[var(--border)] pt-3 space-y-2">
                  <div className="text-xs font-medium">Issued Invoices ({invoices.length})</div>
                  {invoices.length === 0 ? (
                    <p className="text-xs text-[var(--muted-foreground)]">No issued invoices yet.</p>
                  ) : (
                    invoices.map((inv) => (
                      <div key={inv.id} className="rounded border border-[var(--border)] p-2 text-xs flex items-center justify-between gap-2">
                        <div>
                          <div className="font-mono font-medium">{inv.invoiceNumber}</div>
                          <div className="text-[var(--muted-foreground)]">{inv.taxDisclaimer}</div>
                        </div>
                        <div className="flex items-center gap-2">
                          <Badge variant={inv.status === 'PAID' ? 'success' : 'secondary'}>{inv.status}</Badge>
                          <span className="font-mono">{formatMinorInr(inv.totalAmountMinor, inv.currency)}</span>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </CardContent>
            </Card>
          </div>
        </>
      ) : null}
    </div>
  );
}
