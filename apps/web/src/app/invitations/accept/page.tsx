'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { CheckCircle2, Cloud, MailCheck, ShieldAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ThemeToggle } from '@/components/ui/theme-toggle';
import { fetchCurrentUser, type MeResponse } from '@/lib/auth-client';
import { acceptInvitation, declineInvitation, getDevVerification, requestDevVerification } from '@/lib/workspace-client';

function AcceptInvitationInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const token = searchParams.get('token') ?? '';

  const [me, setMe] = React.useState<MeResponse | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [verifying, setVerifying] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [accepted, setAccepted] = React.useState<{ workspaceName: string; role: string } | null>(null);
  const [declined, setDeclined] = React.useState(false);

  const loadUser = React.useCallback(async () => {
    setLoading(true);
    const data = await fetchCurrentUser();
    setMe(data);
    setLoading(false);
  }, []);

  React.useEffect(() => {
    void loadUser();
  }, [loadUser]);

  async function handleLocalDevVerify() {
    setError(null);
    setVerifying(true);
    try {
      let info = await getDevVerification();
      if (!info.emailVerified && !info.verificationUrl) {
        info = await requestDevVerification();
      }
      if (info.verificationUrl) {
        const parsed = new URL(info.verificationUrl, window.location.origin);
        const verifyRes = await fetch(`/api/auth/verify-email${parsed.search}`, {
          method: 'GET',
          credentials: 'include',
        });
        if (!verifyRes.ok) {
          throw new Error('Email verification failed.');
        }
      }
      await loadUser();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to verify email.');
    } finally {
      setVerifying(false);
    }
  }

  async function handleAccept() {
    setError(null);
    setSubmitting(true);
    try {
      const res = await acceptInvitation(token);
      setAccepted({ workspaceName: res.workspaceName, role: res.role });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to accept invitation.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDecline() {
    setError(null);
    setSubmitting(true);
    try {
      await declineInvitation(token);
      setDeclined(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to decline invitation.');
    } finally {
      setSubmitting(false);
    }
  }

  const nextUrl = `/invitations/accept${token ? `?token=${encodeURIComponent(token)}` : ''}`;

  return (
    <div className="min-h-screen flex flex-col justify-between p-6">
      <div className="mx-auto flex w-full max-w-6xl items-center justify-between">
        <Link href="/" className="flex items-center gap-2 font-semibold">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--primary)] text-[var(--primary-foreground)]">
            <Cloud className="h-4 w-4" />
          </div>
          <span>Developer Cloud</span>
        </Link>
        <ThemeToggle />
      </div>

      <div className="mx-auto w-full max-w-md py-10">
        <Card>
          <CardHeader>
            <CardTitle>Workspace Invitation</CardTitle>
            <CardDescription>Join a Developer Cloud workspace securely.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {!token ? (
              <div role="alert" className="rounded-lg border border-[var(--destructive)]/40 bg-[var(--destructive)]/10 px-3 py-2 text-sm text-[var(--destructive)]">
                Missing invitation token. Please use the full invitation link provided by your workspace owner.
              </div>
            ) : loading ? (
              <p className="text-sm text-[var(--muted-foreground)]">Checking session...</p>
            ) : accepted ? (
              <div className="space-y-4">
                <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400 text-sm font-medium">
                  <CheckCircle2 className="h-5 w-5" />
                  Joined {accepted.workspaceName} as {accepted.role}.
                </div>
                <Button className="w-full" onClick={() => router.push('/dashboard')}>
                  Go to Dashboard
                </Button>
              </div>
            ) : declined ? (
              <div className="space-y-4">
                <p className="text-sm text-[var(--muted-foreground)]">You have declined this workspace invitation.</p>
                <Link href="/dashboard">
                  <Button variant="outline" className="w-full">Back to Dashboard</Button>
                </Link>
              </div>
            ) : !me ? (
              <div className="space-y-3">
                <p className="text-sm text-[var(--muted-foreground)]">
                  Sign in or create an account with the invited email address to accept this invitation.
                </p>
                <div className="flex flex-col gap-2">
                  <Link href={`/login?next=${encodeURIComponent(nextUrl)}`}>
                    <Button className="w-full">Log in to accept</Button>
                  </Link>
                  <Link href={`/signup?next=${encodeURIComponent(nextUrl)}`}>
                    <Button variant="outline" className="w-full">Create account</Button>
                  </Link>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="rounded-lg border border-[var(--border)] bg-[var(--muted)]/50 p-3 text-xs space-y-1">
                  <div>Signed in as: <span className="font-medium text-[var(--foreground)]">{me.user.email}</span></div>
                  <div>Email verified: <span className="font-medium text-[var(--foreground)]">{me.user.emailVerified ? 'Yes' : 'No'}</span></div>
                </div>

                {error && (
                  <div role="alert" className="rounded-lg border border-[var(--destructive)]/40 bg-[var(--destructive)]/10 px-3 py-2 text-sm text-[var(--destructive)]">
                    {error}
                  </div>
                )}

                {!me.user.emailVerified ? (
                  <div className="space-y-3">
                    <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-700 dark:text-amber-300">
                      <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
                      <span>Verified email ownership is required before accepting invitations.</span>
                    </div>
                    <Button className="w-full" onClick={handleLocalDevVerify} disabled={verifying}>
                      <MailCheck className="h-4 w-4" />
                      {verifying ? 'Verifying email...' : 'Verify email (Local Dev)'}
                    </Button>
                  </div>
                ) : (
                  <div className="flex gap-2">
                    <Button className="flex-1" onClick={handleAccept} disabled={submitting}>
                      {submitting ? 'Accepting...' : 'Accept Invitation'}
                    </Button>
                    <Button variant="outline" onClick={handleDecline} disabled={submitting}>
                      Decline
                    </Button>
                  </div>
                )}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <div />
    </div>
  );
}

export default function AcceptInvitationPage() {
  return (
    <React.Suspense fallback={<div className="min-h-screen flex items-center justify-center text-sm">Loading...</div>}>
      <AcceptInvitationInner />
    </React.Suspense>
  );
}
