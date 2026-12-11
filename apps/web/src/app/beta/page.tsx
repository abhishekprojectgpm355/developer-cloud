'use client';

import * as React from 'react';
import { KeyRound } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PublicFooter } from '@/components/public/public-footer';
import { PublicHeader } from '@/components/public/public-header';

export default function BetaAccessPage() {
  const [email, setEmail] = React.useState('');
  const [token, setToken] = React.useState('');
  const [result, setResult] = React.useState<{ ok: boolean; text: string } | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  async function handleRedeem(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setResult(null);
    try {
      const res = await fetch('/api/v1/beta/invitations/redeem', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, token }),
      });
      const json = (await res.json().catch(() => ({}))) as { message?: string; redeemed?: boolean };
      if (!res.ok) throw new Error(json.message ?? `Failed (${res.status})`);
      setResult({ ok: true, text: 'Invitation verified! Proceed to /signup to create your beta account.' });
    } catch (err) {
      setResult({ ok: false, text: err instanceof Error ? err.message : 'Invitation redemption failed.' });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col bg-[var(--background)] text-[var(--foreground)]">
      <PublicHeader />
      <main className="mx-auto w-full max-w-xl flex-1 px-4 py-12 sm:px-6">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <KeyRound className="h-5 w-5 text-[var(--primary)]" />
              Redeem Beta Invitation
            </CardTitle>
            <CardDescription>
              Beta invitations are single-use, email-bound, and issued by platform operators.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleRedeem} className="space-y-4">
              {result && (
                <div className={`rounded border p-3 text-xs ${result.ok ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-600' : 'border-red-500/40 bg-red-500/10 text-red-500'}`}>
                  {result.text}
                </div>
              )}
              <div className="space-y-1.5">
                <Label htmlFor="beta-email">Invited Email</Label>
                <Input id="beta-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="beta-token">Invitation Token</Label>
                <Input id="beta-token" value={token} onChange={(e) => setToken(e.target.value)} placeholder="dcloud_beta_..." required />
              </div>
              <Button type="submit" disabled={submitting}>
                {submitting ? 'Verifying...' : 'Redeem Invitation'}
              </Button>
            </form>
          </CardContent>
        </Card>
      </main>
      <PublicFooter />
    </div>
  );
}
