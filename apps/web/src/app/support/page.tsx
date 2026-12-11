'use client';

import * as React from 'react';
import Link from 'next/link';
import { LifeBuoy, MessageSquare, ShieldAlert } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PublicFooter } from '@/components/public/public-footer';
import { PublicHeader } from '@/components/public/public-header';

interface SupportTicket {
  id: string;
  ticketNumber: string;
  category: string;
  subject: string;
  status: string;
  createdAt: string;
  messages: Array<{ id: string; authorRole: string; body: string; createdAt: string }>;
}

const HELP_ARTICLES = [
  {
    title: 'Database connection or quota rejected',
    body: 'Check workspace resource limits on the Billing & Quotas page. Credentials are encrypted in Secrets Manager and bound to your application environment.',
    href: '/docs#databases',
  },
  {
    title: 'Deployment build or rollback issues',
    body: 'Verify your repository or trusted Dockerfile matches supported build rules, then inspect deployment logs or roll back to the previous verified artifact.',
    href: '/docs#hosting',
  },
  {
    title: 'Queue jobs or schedules not running',
    body: 'Ensure your managed background worker is running and connected to the target queue. Schedules use at-least-once delivery semantics.',
    href: '/docs#background-services',
  },
];

export default function SupportAndAbusePage() {
  const [workspaces, setWorkspaces] = React.useState<Array<{ id: string; name: string }>>([]);
  const [selectedWs, setSelectedWs] = React.useState('');
  const [tickets, setTickets] = React.useState<SupportTicket[]>([]);
  const [category, setCategory] = React.useState('GENERAL');
  const [subject, setSubject] = React.useState('');
  const [description, setDescription] = React.useState('');
  const [ticketMsg, setTicketMsg] = React.useState<string | null>(null);
  const [replyText, setReplyText] = React.useState<Record<string, string>>({});

  const [reporterEmail, setReporterEmail] = React.useState('');
  const [targetType, setTargetType] = React.useState('STATIC_SITE');
  const [targetValue, setTargetValue] = React.useState('');
  const [reason, setReason] = React.useState('');
  const [msg, setMsg] = React.useState<string | null>(null);

  const loadTickets = React.useCallback(async (wsId: string) => {
    if (!wsId) return;
    const res = await fetch(`/api/v1/workspaces/${wsId}/support/tickets`, { credentials: 'include' });
    if (res.ok) {
      setTickets((await res.json()) as SupportTicket[]);
    }
  }, []);

  React.useEffect(() => {
    fetch('/api/v1/workspaces', { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : []))
      .then((list: Array<{ id: string; name: string }>) => {
        if (Array.isArray(list) && list.length > 0) {
          setWorkspaces(list);
          setSelectedWs(list[0]!.id);
          void loadTickets(list[0]!.id);
        }
      })
      .catch(() => {});
  }, [loadTickets]);

  async function handleCreateTicket(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedWs) return;
    setTicketMsg(null);
    const res = await fetch(`/api/v1/workspaces/${selectedWs}/support/tickets`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ category, subject, description }),
    });
    if (res.ok) {
      setTicketMsg('Support request created.');
      setSubject('');
      setDescription('');
      await loadTickets(selectedWs);
    } else {
      const err = (await res.json().catch(() => ({}))) as { message?: string };
      setTicketMsg(err.message ?? 'Failed to create support request.');
    }
  }

  async function handleReply(ticketId: string) {
    const body = replyText[ticketId]?.trim();
    if (!selectedWs || !body) return;
    const res = await fetch(`/api/v1/workspaces/${selectedWs}/support/tickets/${ticketId}/messages`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ body }),
    });
    if (res.ok) {
      setReplyText((prev) => ({ ...prev, [ticketId]: '' }));
      await loadTickets(selectedWs);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    const res = await fetch('/api/v1/beta/abuse-reports', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reporterEmail, targetType, targetValue, reason }),
    });
    if (res.ok) {
      setMsg('Abuse/support report recorded for platform operator review.');
      setTargetValue('');
      setReason('');
    } else {
      const err = (await res.json().catch(() => ({}))) as { message?: string };
      setMsg(err.message ?? 'Submission failed.');
    }
  }

  return (
    <div className="flex min-h-screen flex-col bg-[var(--background)] text-[var(--foreground)]">
      <PublicHeader />
      <main className="mx-auto w-full max-w-5xl flex-1 space-y-8 px-4 py-12 sm:px-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="space-y-1">
            <h1 className="text-3xl font-bold tracking-tight">Help Center &amp; Support</h1>
            <p className="text-sm text-[var(--muted-foreground)]">
              Troubleshooting guides, workspace support tickets, and platform status. Best-effort support; no 24/7 SLA is claimed.
            </p>
          </div>
          <Link href="/status">
            <Button variant="outline" size="sm">Check Service Status</Button>
          </Link>
        </div>

        <div className="grid gap-4 md:grid-cols-3">
          {HELP_ARTICLES.map((art) => (
            <Card key={art.title}>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm flex items-center gap-2">
                  <LifeBuoy className="h-4 w-4 text-[var(--primary)]" />
                  {art.title}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-xs text-[var(--muted-foreground)]">
                <p>{art.body}</p>
                <Link href={art.href} className="inline-block font-medium text-[var(--primary)] hover:underline">
                  Read guide &rarr;
                </Link>
              </CardContent>
            </Card>
          ))}
        </div>

        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <MessageSquare className="h-4 w-4 text-[var(--primary)]" />
                Workspace Support Requests
              </CardTitle>
              <CardDescription>
                Do not include passwords, API keys, database credentials, or secret values in support tickets.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {workspaces.length === 0 ? (
                <div className="rounded-md border border-[var(--border)] p-4 text-xs space-y-2">
                  <p className="text-[var(--muted-foreground)]">
                    Sign in to create and track workspace-scoped support requests.
                  </p>
                  <Link href="/login">
                    <Button size="sm">Sign In</Button>
                  </Link>
                </div>
              ) : (
                <>
                  <form onSubmit={handleCreateTicket} className="space-y-3">
                    {ticketMsg && <div className="rounded border border-[var(--border)] p-2.5 text-xs">{ticketMsg}</div>}
                    <div className="grid gap-2 sm:grid-cols-2">
                      <div>
                        <Label htmlFor="ticket-ws" className="text-xs">Workspace</Label>
                        <select
                          id="ticket-ws"
                          value={selectedWs}
                          onChange={(e) => {
                            setSelectedWs(e.target.value);
                            void loadTickets(e.target.value);
                          }}
                          className="h-9 w-full rounded-md border border-[var(--input)] bg-[var(--background)] px-2 text-xs"
                        >
                          {workspaces.map((w) => (
                            <option key={w.id} value={w.id}>{w.name}</option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <Label htmlFor="ticket-cat" className="text-xs">Category</Label>
                        <select
                          id="ticket-cat"
                          value={category}
                          onChange={(e) => setCategory(e.target.value)}
                          className="h-9 w-full rounded-md border border-[var(--input)] bg-[var(--background)] px-2 text-xs"
                        >
                          <option value="GENERAL">General</option>
                          <option value="DATABASES">Databases</option>
                          <option value="STORAGE">Storage</option>
                          <option value="AUTHENTICATION">Authentication</option>
                          <option value="HOSTING">Hosting</option>
                          <option value="WORKERS_QUEUES">Workers &amp; Queues</option>
                          <option value="BILLING">Billing</option>
                          <option value="SECURITY">Security</option>
                        </select>
                      </div>
                    </div>
                    <div>
                      <Label htmlFor="ticket-subj" className="text-xs">Subject (5–140 chars)</Label>
                      <Input
                        id="ticket-subj"
                        value={subject}
                        onChange={(e) => setSubject(e.target.value)}
                        minLength={5}
                        maxLength={140}
                        required
                      />
                    </div>
                    <div>
                      <Label htmlFor="ticket-desc" className="text-xs">Description (min 10 chars; no secrets)</Label>
                      <textarea
                        id="ticket-desc"
                        value={description}
                        onChange={(e) => setDescription(e.target.value)}
                        minLength={10}
                        maxLength={4000}
                        required
                        rows={3}
                        className="w-full rounded-md border border-[var(--input)] bg-[var(--background)] p-2 text-xs"
                      />
                    </div>
                    <Button type="submit" size="sm">Create Support Request</Button>
                  </form>

                  <div className="space-y-2 border-t border-[var(--border)] pt-3">
                    <div className="text-xs font-medium">Your Workspace Tickets ({tickets.length})</div>
                    {tickets.map((t) => (
                      <div key={t.id} className="rounded border border-[var(--border)] p-2.5 text-xs space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold">{t.ticketNumber} · {t.subject}</span>
                          <Badge variant={t.status === 'RESOLVED' ? 'success' : 'secondary'}>{t.status}</Badge>
                        </div>
                        <div className="space-y-1 text-[11px] text-[var(--muted-foreground)]">
                          {t.messages.map((m) => (
                            <div key={m.id}>
                              <strong>{m.authorRole}:</strong> {m.body}
                            </div>
                          ))}
                        </div>
                        <div className="flex gap-2">
                          <Input
                            placeholder="Add reply..."
                            value={replyText[t.id] ?? ''}
                            onChange={(e) => setReplyText((p) => ({ ...p, [t.id]: e.target.value }))}
                          />
                          <Button size="sm" variant="outline" onClick={() => void handleReply(t.id)}>
                            Reply
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <ShieldAlert className="h-4 w-4 text-[var(--primary)]" />
                Report Abuse or Public Inquiry
              </CardTitle>
              <CardDescription>
                Reports are logged to the platform administration queue for manual review.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleSubmit} className="space-y-3">
                {msg && <div className="rounded border border-[var(--border)] p-3 text-xs">{msg}</div>}
                <div className="space-y-1.5">
                  <Label htmlFor="sup-email" className="text-xs">Your Email (optional)</Label>
                  <Input id="sup-email" type="email" value={reporterEmail} onChange={(e) => setReporterEmail(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="sup-type" className="text-xs">Target Category</Label>
                  <select id="sup-type" value={targetType} onChange={(e) => setTargetType(e.target.value)} className="h-9 w-full rounded-md border border-[var(--input)] bg-[var(--background)] px-3 text-xs">
                    <option value="STATIC_SITE">Static Site / Domain</option>
                    <option value="CONTAINER_APP">Container App</option>
                    <option value="ACCOUNT">Account / Workspace</option>
                    <option value="SUPPORT">General Beta Support</option>
                  </select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="sup-val" className="text-xs">Hostname, Resource ID, or Subject</Label>
                  <Input id="sup-val" value={targetValue} onChange={(e) => setTargetValue(e.target.value)} required />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="sup-reason" className="text-xs">Details (min 10 chars)</Label>
                  <Input id="sup-reason" value={reason} onChange={(e) => setReason(e.target.value)} minLength={10} required />
                </div>
                <Button type="submit" size="sm">Submit Report</Button>
              </form>
            </CardContent>
          </Card>
        </div>

        <p className="text-center text-xs text-[var(--muted-foreground)]">
          Review <Link href="/legal" className="underline hover:text-[var(--foreground)]">Policies &amp; Legal Drafts</Link>.
        </p>
      </main>
      <PublicFooter />
    </div>
  );
}
