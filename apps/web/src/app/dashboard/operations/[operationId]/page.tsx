'use client';

import * as React from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useDashboardUser } from '@/components/dashboard/dashboard-shell';
import { formatStatusLabel } from '@/lib/format-labels';

interface Operation {
  id: string;
  type: string;
  status: string;
  attemptCount: number;
  maxAttempts: number;
  errorMessage?: string | null;
  resource?: { id: string; name: string; type: string; status: string; projectId: string; environmentId: string; isSimulation: boolean };
}

export default function WorkspaceOperationDetailPage() {
  const { operationId } = useParams<{ operationId: string }>();
  const { activeWorkspace } = useDashboardUser();
  const workspace = activeWorkspace?.id ?? '';
  const router = useRouter();
  const retryToken = React.useRef<{ url: string; key: string } | null>(null);
  const [state, setState] = React.useState<{ key: string; operation?: Operation; error?: string }>();
  const [retrying, setRetrying] = React.useState(false);
  const [retryError, setRetryError] = React.useState('');
  const url = `/api/v1/workspaces/${encodeURIComponent(workspace)}/operations/${encodeURIComponent(operationId)}`;
  const current = state?.key === url ? state : undefined;
  const operation = current?.operation;
  const role = activeWorkspace?.role;
  const canRetry = role && ['OWNER', 'ADMIN', 'DEVELOPER'].includes(role);
  const active = !operation || ['PENDING', 'RUNNING', 'QUEUED', 'RETRYING'].includes(operation.status);
  const resource = operation?.resource;
  const service = operation?.status === 'SUCCEEDED' && resource?.status === 'READY' && !resource.isSimulation
    ? `/dashboard/resources/${encodeURIComponent(resource.id)}`
    : null;

  React.useEffect(() => {
    if (!workspace || !active) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function load() {
      try {
        const response = await fetch(url, { credentials: 'include', signal: controller.signal });
        if (!response.ok) throw new Error(`Could not load operation (HTTP ${response.status})`);
        const data = await response.json() as Operation;
        if (controller.signal.aborted) return;
        setState({ key: url, operation: data });
        if (['PENDING', 'RUNNING', 'QUEUED', 'RETRYING'].includes(data.status)) {
          timer = setTimeout(() => void load(), 2000);
        }
      } catch (error) {
        if (!controller.signal.aborted) setState({ key: url, error: error instanceof Error ? error.message : 'Could not load operation' });
      }
    }
    void load();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [active, url, workspace]);

  async function retry() {
    setRetryError('');
    setRetrying(true);
    if (retryToken.current?.url !== url) retryToken.current = { url, key: crypto.randomUUID() };
    try {
      const response = await fetch(url + '/retry', {
        method: 'POST', credentials: 'include', headers: { 'idempotency-key': retryToken.current.key },
      });
      if (!response.ok) throw new Error(`Retry rejected (HTTP ${response.status})`);
      const result = await response.json() as { operation?: { id?: string } };
      if (!result.operation?.id) throw new Error('Retry accepted without an operation ID');
      router.push(`/dashboard/operations/${encodeURIComponent(result.operation.id)}`);
    } catch (error) {
      setRetryError(error instanceof Error ? error.message : 'Could not retry operation');
    } finally {
      setRetrying(false);
    }
  }

  return (
    <section className="space-y-4">
      <h1 className="text-3xl font-semibold tracking-tight">{resource?.name ?? 'Operation'}</h1>
      {!current && <p role="status" className="text-sm text-muted-foreground">Loading operation…</p>}
      {current?.error && <p role="alert" className="text-sm text-destructive">{current.error}</p>}
      {operation && (
        <div className="console-panel space-y-4 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-semibold">{formatStatusLabel(operation.type)}</h2>
            <Badge variant={operation.status === 'SUCCEEDED' ? 'success' : 'secondary'}>{formatStatusLabel(operation.status)}</Badge>
          </div>
          <p role="status" className="text-sm text-muted-foreground">Attempts {operation.attemptCount}/{operation.maxAttempts}</p>
          {operation.errorMessage && <p role="alert" className="text-sm text-destructive">{operation.errorMessage}</p>}
          {retryError && <p role="alert" className="text-sm text-destructive">{retryError}</p>}
          {operation.status === 'FAILED' && canRetry && <Button onClick={() => void retry()} disabled={retrying}>Retry operation</Button>}
          {service && <Link href={service} className="product-action product-action-primary">Open resource</Link>}
          <details className="text-xs text-muted-foreground">
            <summary className="cursor-pointer">Operation ID</summary>
            <p className="mt-2 break-all font-mono">{operation.id}</p>
          </details>
        </div>
      )}
    </section>
  );
}
