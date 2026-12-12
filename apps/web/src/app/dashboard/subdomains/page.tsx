'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { Globe, Trash2 } from 'lucide-react';
import { useDashboardUser } from '@/components/dashboard/dashboard-shell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

type Subdomain = {
  id: string;
  hostname: string;
  target: string | null;
  verificationLabel: string | null;
  verificationValue: string | null;
};

type Directory = {
  suffix: string | null;
  dnsProvider?: 'CLOUDFLARE' | 'LOCAL_COREDNS' | 'UNCONFIGURED';
  dnsAvailable: boolean;
  limit: number;
  subdomains: Subdomain[];
};

async function request<T>(url: string, method = 'GET', body?: object, signal?: AbortSignal): Promise<T> {
  const response = await fetch(url, {
    method,
    signal,
    cache: 'no-store',
    credentials: 'same-origin',
    ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok) throw new Error(typeof result?.message === 'string' ? result.message : 'The subdomain request failed.');
  return result as T;
}

export default function SubdomainsPage() {
  const { activeWorkspace } = useDashboardUser();
  if (!activeWorkspace) return <p>Select a workspace to manage subdomains.</p>;
  return (
    <WorkspaceSubdomains
      key={activeWorkspace.id}
      workspaceId={activeWorkspace.id}
      canManage={activeWorkspace.role === 'OWNER' || activeWorkspace.role === 'ADMIN'}
    />
  );
}

function WorkspaceSubdomains({ workspaceId, canManage }: { workspaceId: string; canManage: boolean }) {
  const [directory, setDirectory] = useState<Directory>();
  const [label, setLabel] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const url = `/api/v1/workspaces/${encodeURIComponent(workspaceId)}/subdomains`;

  useEffect(() => {
    const controller = new AbortController();
    void request<Directory>(url, 'GET', undefined, controller.signal)
      .then(setDirectory)
      .catch((err: Error) => {
        if (!controller.signal.aborted) setError(err.message);
      });
    return () => controller.abort();
  }, [url]);

  async function change(path: string, method: string, body: object | undefined, message: string) {
    setBusy(true);
    setError('');
    setStatus('');
    try {
      const result = await request<Subdomain & { deleted?: boolean }>(path, method, body);
      setDirectory((previous) => {
        if (!previous) return previous;
        if (method === 'DELETE' && result.deleted) {
          return { ...previous, subdomains: previous.subdomains.filter((entry) => entry.id !== result.id) };
        }
        const subdomains = previous.subdomains.some((entry) => entry.id === result.id)
          ? previous.subdomains.map((entry) => (entry.id === result.id ? result : entry))
          : [...previous.subdomains, result];
        return { ...previous, subdomains };
      });
      setStatus(message);
      if (method === 'POST') setLabel('');
      if (method === 'DELETE') setConfirmDeleteId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The subdomain request failed.');
    } finally {
      setBusy(false);
    }
  }

  function reserve(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void change(url, 'POST', { label }, 'Subdomain reserved.');
  }

  const providerBadgeLabel =
    directory?.dnsProvider === 'CLOUDFLARE'
      ? 'Cloudflare DNS'
      : directory?.dnsProvider === 'LOCAL_COREDNS'
        ? 'Local CoreDNS (devcloud.test)'
        : 'DNS Unconfigured';

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div className="space-y-1">
          <h1 className="flex items-center gap-2 text-2xl font-semibold">
            <Globe className="h-5 w-5 text-[var(--primary)]" />
            Subdomains
          </h1>
          <p className="text-sm text-muted-foreground">
            Reserve a workspace hostname and point it to a Developer Cloud deployment or any external provider.
          </p>
        </div>
        {directory && (
          <Badge variant={directory.dnsAvailable ? 'success' : 'secondary'}>
            {providerBadgeLabel}
          </Badge>
        )}
      </header>

      {error && <p role="alert" className="rounded-md border border-red-500/40 bg-red-500/10 p-2.5 text-sm text-red-500">{error}</p>}
      {status && <p role="status" className="rounded-md border border-emerald-500/40 bg-emerald-500/10 p-2.5 text-sm">{status}</p>}
      {!directory && !error && <p role="status" className="text-sm text-muted-foreground">Loading subdomains…</p>}

      {directory && (
        <>
          {canManage && (
            <Card>
              <CardHeader>
                <CardTitle>Reserve a subdomain</CardTitle>
                <CardDescription>
                  Reserved hostnames belong exclusively to this workspace and can be configured via UI or REST API (`subdomains:manage`).
                </CardDescription>
              </CardHeader>
              <CardContent>
                {directory.suffix ? (
                  <form onSubmit={reserve} className="space-y-3">
                    <Label htmlFor="subdomain-label">Subdomain label</Label>
                    <div className="flex flex-wrap items-center gap-2">
                      <Input
                        id="subdomain-label"
                        className="w-full sm:w-56"
                        value={label}
                        onChange={(event) => setLabel(event.target.value)}
                        required
                        maxLength={63}
                        placeholder="my-app"
                      />
                      <span className="break-all text-sm text-muted-foreground">.{directory.suffix}</span>
                      <Button disabled={busy || directory.subdomains.length >= directory.limit}>Reserve</Button>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {directory.subdomains.length} of {directory.limit} reserved.
                    </p>
                  </form>
                ) : (
                  <p className="text-sm">An operator must configure the platform DNS suffix.</p>
                )}
                {directory.suffix && !directory.dnsAvailable && (
                  <p className="mt-3 text-sm text-muted-foreground">DNS publishing is waiting for provider configuration.</p>
                )}
              </CardContent>
            </Card>
          )}

          {directory.subdomains.length === 0 && (
            <p className="text-sm text-muted-foreground">No subdomains reserved in this workspace.</p>
          )}

          {directory.subdomains.map((entry) => (
            <Card key={entry.id}>
              <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
                <div className="space-y-1">
                  <CardTitle className="break-all font-mono text-base">{entry.hostname}</CardTitle>
                  <p className="break-all text-xs text-muted-foreground">
                    {entry.target ? `CNAME → ${entry.target}` : 'Reserved · Destination CNAME not connected yet'}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      void navigator.clipboard?.writeText(entry.hostname);
                      setCopiedId(entry.id);
                      setTimeout(() => setCopiedId(null), 2000);
                    }}
                  >
                    {copiedId === entry.id ? 'Copied' : 'Copy Host'}
                  </Button>
                  {canManage && (
                    confirmDeleteId === entry.id ? (
                      <>
                        <Button
                          type="button"
                          size="sm"
                          variant="destructive"
                          disabled={busy}
                          onClick={() => void change(`${url}/${entry.id}`, 'DELETE', undefined, `Released ${entry.hostname}.`)}
                        >
                          Confirm Release
                        </Button>
                        <Button type="button" size="sm" variant="ghost" onClick={() => setConfirmDeleteId(null)}>
                          Cancel
                        </Button>
                      </>
                    ) : (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        onClick={() => setConfirmDeleteId(entry.id)}
                      >
                        <Trash2 className="mr-1 h-3.5 w-3.5" />
                        Release
                      </Button>
                    )
                  )}
                </div>
              </CardHeader>
              <CardContent className="space-y-3">
                {canManage && (
                  <form
                    key={entry.target ?? ''}
                    className="space-y-2"
                    onSubmit={(event) => {
                      event.preventDefault();
                      const target = new FormData(event.currentTarget).get('target');
                      void change(`${url}/${entry.id}`, 'PUT', { target }, 'DNS target saved.');
                    }}
                  >
                    <Label htmlFor={`target-${entry.id}`}>Destination hostname (CNAME)</Label>
                    <div className="flex flex-wrap gap-2">
                      <Input
                        name="target"
                        id={`target-${entry.id}`}
                        className="w-full sm:w-72"
                        defaultValue={entry.target ?? ''}
                        required
                        maxLength={254}
                        placeholder="service.provider.com"
                      />
                      <Button disabled={busy || !directory.dnsAvailable}>Save DNS</Button>
                      {entry.target && (
                        <Button
                          type="button"
                          variant="outline"
                          disabled={busy || !directory.dnsAvailable}
                          onClick={() =>
                            void change(
                              `${url}/${entry.id}`,
                              'PUT',
                              { target: null },
                              'DNS disconnected. Your reservation is still active.',
                            )
                          }
                        >
                          Disconnect
                        </Button>
                      )}
                    </div>
                  </form>
                )}

                {canManage && (
                  <details className="space-y-3 rounded-md border border-[var(--border)] p-3">
                    <summary className="cursor-pointer text-sm font-medium">
                      Domain ownership verification (TXT record)
                    </summary>
                    <form
                      key={`${entry.verificationLabel}:${entry.verificationValue}`}
                      className="space-y-2 pt-2"
                      onSubmit={(event) => {
                        event.preventDefault();
                        const values = new FormData(event.currentTarget);
                        void change(
                          `${url}/${entry.id}/verification`,
                          'PUT',
                          { label: values.get('label'), value: values.get('value') },
                          'Verification TXT record saved.',
                        );
                      }}
                    >
                      <Label htmlFor={`verification-label-${entry.id}`}>TXT label</Label>
                      <Input
                        id={`verification-label-${entry.id}`}
                        name="label"
                        defaultValue={entry.verificationLabel ?? ''}
                        required
                        maxLength={63}
                        placeholder="_devcloud-verify"
                      />
                      <Label htmlFor={`verification-value-${entry.id}`}>TXT value</Label>
                      <Input
                        id={`verification-value-${entry.id}`}
                        name="value"
                        defaultValue={entry.verificationValue ?? ''}
                        required
                        maxLength={255}
                      />
                      <div className="flex flex-wrap gap-2">
                        <Button disabled={busy || !directory.dnsAvailable}>Save TXT</Button>
                        {entry.verificationLabel && (
                          <Button
                            type="button"
                            variant="outline"
                            disabled={busy || !directory.dnsAvailable}
                            onClick={() =>
                              void change(
                                `${url}/${entry.id}/verification`,
                                'PUT',
                                { value: null },
                                'Verification TXT record removed.',
                              )
                            }
                          >
                            Remove TXT
                          </Button>
                        )}
                      </div>
                    </form>
                  </details>
                )}
              </CardContent>
            </Card>
          ))}

          {directory.subdomains.length > 0 && (
            <p className="text-sm text-muted-foreground">
              Add the reserved hostname as a custom domain at your destination provider or platform service. That provider serves HTTPS when its domain setup is complete.
            </p>
          )}
        </>
      )}
    </div>
  );
}
