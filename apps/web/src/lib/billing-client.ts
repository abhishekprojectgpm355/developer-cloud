export interface UsageDetailsResponse {
  workspaceId: string;
  periodKey: string;
  periodStart: string;
  periodEnd: string;
  reservedVsObserved: Array<{
    resourceType: string;
    quota: {
      maxCount: number;
      maxStorageMb: number;
      maxMemoryMb: number;
      maxCpuMillicores: number;
    };
    reserved: {
      count: number;
      storageMb: number;
      memoryMb: number;
      cpuMillicores: number;
    };
    overLimit: boolean;
    metrics: Array<{
      metricId: string;
      resourceId: string | null;
      resourceName: string;
      resourceStatus: string;
      observedTotal: string;
      unit: string;
      aggregationMethod: string;
      sampleCount: number;
      missingCount: number;
      quality: string;
      lastObservedAt: string | null;
    }>;
  }>;
  dailyHistory: Array<{
    id: string;
    metricId: string;
    resourceType: string | null;
    periodStart: string;
    observedTotal: string;
    unit: string;
    quality: string;
    sampleCount: number;
    missingCount: number;
  }>;
  missingObservations: Array<{
    metricId: string;
    resourceId: string | null;
    quality: string;
    missingCount: number;
  }>;
  alerts: Array<{
    id: string;
    metricId: string;
    thresholdPercent: number;
    utilizationPercent: number;
    message: string;
    acknowledgedAt: string | null;
    createdAt: string;
  }>;
}

export interface BillingSummaryResponse {
  workspaceId: string;
  periodKey: string;
  periodStart: string;
  periodEnd: string;
  notice: string;
  subscription: {
    planCode: string;
    planName: string;
    planStatus: string;
    planVersionId: string | null;
    versionNumber: number;
    subscriptionStatus: string;
    billingCycleStart: string;
    billingCycleEnd: string;
    cancelAtPeriodEnd: boolean;
  };
  estimate: {
    currency: string;
    isFree: boolean;
    baseAmountMinor: number;
    usageAmountMinor: number;
    adjustmentAmountMinor: number;
    totalAmountMinor: number;
    formattedTotal: string;
    incompleteDataWarning: boolean;
    pricingVersionCode: string | null;
    isSyntheticPricing: boolean;
    lineItems: Array<{
      serviceType: string | null;
      metricId: string | null;
      description: string;
      quantity: string;
      includedQuantity: string;
      billableQuantity: string;
      unit: string;
      amountMinor: number;
      isEstimated: boolean;
    }>;
  };
  planCatalog: Array<{
    id: string;
    code: string;
    name: string;
    description: string;
    status: string;
    purchasable: boolean;
    latestVersion: {
      id: string;
      versionNumber: number;
      maxTotalResources: number;
      quotasJson: Record<string, unknown>;
    } | null;
  }>;
  budgetConfig: {
    workspaceId: string;
    monthlyBudgetMinor: number | null;
    thresholdPercents: number[];
    notifyInApp: boolean;
  };
  alerts: UsageDetailsResponse['alerts'];
  statements: Array<{
    id: string;
    periodStart: string;
    periodEnd: string;
    currency: string;
    baseAmountMinor: number;
    usageAmountMinor: number;
    adjustmentAmountMinor: number;
    totalAmountMinor: number;
    status: 'DRAFT' | 'FINALIZED' | 'VOID';
    incompleteDataWarning: boolean;
    finalizedAt: string | null;
    createdAt: string;
    lineItems: Array<{
      id: string;
      description: string;
      quantity: string;
      billableQuantity: string;
      unit: string;
      amountMinor: number;
    }>;
  }>;
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    credentials: 'include',
    cache: 'no-store',
    headers: {
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init?.headers ?? {}),
    },
  });
  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const body = (await res.json()) as { message?: string | string[] };
      if (Array.isArray(body?.message)) message = body.message.join(', ');
      else if (typeof body?.message === 'string') message = body.message;
    } catch {
      // ignore
    }
    throw new Error(message);
  }
  return (await res.json()) as T;
}

export function formatMinorInr(minor: number, currency = 'INR'): string {
  const abs = Math.abs(minor);
  const whole = Math.floor(abs / 100);
  const frac = String(abs % 100).padStart(2, '0');
  return `${minor < 0 ? '-' : ''}${currency} ${whole}.${frac}`;
}

export function getUsageDetails(workspaceId: string, period?: string): Promise<UsageDetailsResponse> {
  const q = period ? `?period=${encodeURIComponent(period)}` : '';
  return requestJson<UsageDetailsResponse>(`/api/v1/workspaces/${workspaceId}/usage/details${q}`);
}

export function getBillingSummary(workspaceId: string, period?: string): Promise<BillingSummaryResponse> {
  const q = period ? `?period=${encodeURIComponent(period)}` : '';
  return requestJson<BillingSummaryResponse>(`/api/v1/workspaces/${workspaceId}/billing/summary${q}`);
}

export function generateDraftStatement(workspaceId: string, period?: string) {
  return requestJson(`/api/v1/workspaces/${workspaceId}/billing/statements/generate`, {
    method: 'POST',
    body: JSON.stringify(period ? { period } : {}),
  });
}

export function updateBudgetConfig(
  workspaceId: string,
  body: { monthlyBudgetMinor?: number | null; thresholdPercents?: number[]; notifyInApp?: boolean },
) {
  return requestJson(`/api/v1/workspaces/${workspaceId}/billing/budget`, {
    method: 'PUT',
    body: JSON.stringify(body),
  });
}

export function acknowledgeUsageAlert(workspaceId: string, alertId: string) {
  return requestJson(`/api/v1/workspaces/${workspaceId}/billing/alerts/${alertId}/ack`, {
    method: 'POST',
  });
}

export function getAdminBillingOverview() {
  return requestJson<Record<string, unknown>>('/api/v1/admin/billing/overview');
}

export function adminFinalizeStatement(statementId: string, reason: string) {
  return requestJson(`/api/v1/admin/billing/statements/${statementId}/finalize`, {
    method: 'POST',
    body: JSON.stringify({ reason }),
  });
}

export function adminVoidStatement(statementId: string, reason: string) {
  return requestJson(`/api/v1/admin/billing/statements/${statementId}/void`, {
    method: 'POST',
    body: JSON.stringify({ reason }),
  });
}

export function adminCreateAdjustment(body: {
  workspaceId: string;
  statementId?: string;
  period?: string;
  amountMinor: number;
  reason: string;
}) {
  return requestJson('/api/v1/admin/billing/adjustments', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function adminUpdateInfraCost(body: {
  category: string;
  monthlyCostMinor: number | null;
  notes?: string;
  reason: string;
}) {
  return requestJson('/api/v1/admin/billing/infra-costs', {
    method: 'PUT',
    body: JSON.stringify(body),
  });
}

export interface CatalogPlanItem {
  id: string;
  code: string;
  name: string;
  description: string;
  status: string;
  isDraft: boolean;
  isPurchasable: boolean;
  availabilityNotice: string;
  versionNumber: number;
  maxTotalResources: number;
  currency: string;
  monthlyBaseMinor: number;
}

export interface BillingProfileRecord {
  legalName: string;
  contactEmail: string;
  billingAddressLine1: string | null;
  city: string | null;
  state: string | null;
  postalCode: string | null;
  countryCode: string;
  taxIdOptional: string | null;
}

export interface CommercialInvoiceRecord {
  id: string;
  invoiceNumber: string;
  currency: string;
  subtotalMinor: number;
  adjustmentMinor: number;
  totalAmountMinor: number;
  status: string;
  isSandbox: boolean;
  taxDisclaimer: string;
  issuedAt: string | null;
  periodStart: string;
  periodEnd: string;
}

export function getCatalogPlans(workspaceId: string) {
  return requestJson<{
    workspaceId: string;
    currentPlanCode: string;
    currentSubscriptionStatus: string;
    plans: CatalogPlanItem[];
  }>(`/api/v1/workspaces/${workspaceId}/billing/plans`);
}

export function getBillingProfile(workspaceId: string) {
  return requestJson<{
    workspaceId: string;
    profile: BillingProfileRecord | null;
    dataMinimizationNotice: string;
  }>(`/api/v1/workspaces/${workspaceId}/billing/profile`);
}

export function upsertBillingProfile(
  workspaceId: string,
  body: {
    legalName: string;
    contactEmail: string;
    billingAddressLine1?: string;
    city?: string;
    state?: string;
    postalCode?: string;
    countryCode?: string;
    taxIdOptional?: string;
  },
) {
  return requestJson(`/api/v1/workspaces/${workspaceId}/billing/profile`, {
    method: 'PUT',
    body: JSON.stringify(body),
  });
}

export function listCommercialInvoices(workspaceId: string) {
  return requestJson<{ workspaceId: string; invoices: CommercialInvoiceRecord[] }>(
    `/api/v1/workspaces/${workspaceId}/billing/invoices`,
  );
}

export function listLedgerEntries(workspaceId: string) {
  return requestJson<{
    workspaceId: string;
    balanceMinor: number;
    entries: Array<{
      id: string;
      entryType: string;
      amountMinor: number;
      currency: string;
      description: string;
      createdAt: string;
    }>;
  }>(`/api/v1/workspaces/${workspaceId}/billing/ledger`);
}

export function getAdminCommercialOverview() {
  return requestJson<{
    releaseMode: string;
    paidPlansApproved: boolean;
    invoices: Array<CommercialInvoiceRecord & { workspace: { id: string; name: string; slug: string } }>;
    ledgerEntries: Array<{
      id: string;
      workspaceId: string;
      entryType: string;
      amountMinor: number;
      currency: string;
      description: string;
      createdAt: string;
    }>;
    paymentSessions: Array<{
      id: string;
      workspaceId: string;
      provider: string;
      providerSessionId: string;
      status: string;
      amountMinor: number;
      currency: string;
    }>;
    webhookEvents: Array<{
      id: string;
      provider: string;
      eventId: string;
      eventType: string;
      status: string;
      signatureValid: boolean;
      createdAt: string;
    }>;
  }>('/api/v1/admin/billing/commercial');
}

export function adminVoidInvoice(invoiceId: string, reason: string) {
  return requestJson(`/api/v1/admin/billing/invoices/${invoiceId}/void`, {
    method: 'POST',
    body: JSON.stringify({ reason }),
  });
}

export function adminCreateLedgerAdjustment(body: {
  workspaceId: string;
  invoiceId?: string;
  entryType: 'CREDIT_ADJUSTMENT' | 'DEBIT_ADJUSTMENT';
  amountMinor: number;
  reason: string;
}) {
  return requestJson('/api/v1/admin/billing/ledger/adjustments', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}
