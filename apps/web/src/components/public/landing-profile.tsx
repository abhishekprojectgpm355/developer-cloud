'use client';

import Link from 'next/link';
import { Settings, UserRound } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { usePublicAccount } from '@/components/public/public-account';

export function LandingProfile() {
  const account = usePublicAccount();

  return (
    <div id="profile" className="scroll-mt-24">
      {account && (
        <section aria-labelledby="landing-profile-title" className="product-wrap pt-8 sm:pt-12">
          <div className="landing-card">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="flex min-w-0 items-center gap-3">
                <span className="landing-icon"><UserRound size={21} aria-hidden="true" /></span>
                <h2 id="landing-profile-title" className="text-xl font-semibold tracking-tight">Your profile</h2>
              </div>
              <Link href="/dashboard/settings" className="product-action">
                <Settings size={15} aria-hidden="true" /> Edit profile
              </Link>
            </div>
            <dl className="mt-5 grid gap-4 border-t border-border pt-4 text-sm md:grid-cols-3">
              <div className="min-w-0"><dt className="text-xs text-muted-foreground">Display name</dt><dd className="mt-1 break-words font-medium">{account.name}</dd></div>
              <div className="min-w-0"><dt className="text-xs text-muted-foreground">Email address</dt><dd className="mt-1 break-all font-medium">{account.email}</dd></div>
              <div>
                <dt className="text-xs text-muted-foreground">Email verification</dt>
                <dd className="mt-1"><Badge variant={account.emailVerified ? 'success' : 'secondary'}>{account.emailVerified ? 'Verified' : 'Not verified'}</Badge></dd>
              </div>
            </dl>
          </div>
        </section>
      )}
    </div>
  );
}
