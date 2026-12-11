'use client';

import * as React from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { enrollAdminMfa, verifyAdminMfa, type AdminProfile } from '@/lib/admin-client';

export function AdminMfaChallenge({ profile, onVerified }: { profile: AdminProfile; onVerified: () => Promise<void> }) {
  const [setup, setSetup] = React.useState<Awaited<ReturnType<typeof enrollAdminMfa>> | null>(null);
  const [code, setCode] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to verify administrator access.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="product-wrap flex min-h-screen items-start justify-center py-12">
      <section className="landing-card w-full max-w-md space-y-5">
        <div>
          <h1 className="text-2xl font-semibold">Administrator verification</h1>
          <p className="mt-2 break-all text-sm text-muted-foreground">{profile.user.email}</p>
        </div>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {!profile.mfaEnabled && !setup ? (
          <Button disabled={busy} onClick={() => void run(async () => setSetup(await enrollAdminMfa()))}>Set up authenticator</Button>
        ) : (
          <>
            {setup && (
              <div className="space-y-3 rounded-lg border border-border p-3 text-sm">
                <p>Add an account manually in your authenticator app using this setup key.</p>
                <code className="block break-all">{setup.secretBase32}</code>
                <p>Save these recovery codes somewhere private before continuing.</p>
                <ul className="grid grid-cols-2 gap-1 font-mono">{setup.recoveryCodes.map((item) => <li key={item}>{item}</li>)}</ul>
              </div>
            )}
            <form className="space-y-3" onSubmit={(event) => {
              event.preventDefault();
              void run(async () => {
                await verifyAdminMfa(code.trim());
                await onVerified();
              });
            }}>
              <Label htmlFor="admin-mfa-code">{setup ? 'Authenticator code' : 'Authenticator or recovery code'}</Label>
              <Input id="admin-mfa-code" value={code} required autoComplete="one-time-code" onChange={(event) => setCode(event.target.value)} />
              <Button type="submit" disabled={busy}>{busy ? 'Verifying…' : 'Verify and continue'}</Button>
            </form>
          </>
        )}
      </section>
    </main>
  );
}
