'use client';

import * as React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Cloud, Menu, X } from 'lucide-react';
import { ThemeToggle } from '@/components/ui/theme-toggle';
import { usePublicAccount } from '@/components/public/public-account';
import { cn } from '@/lib/utils';

const publicNavLinks = [
  { href: '/services', label: 'Services' },
  { href: '/pricing', label: 'Pricing' },
  { href: '/docs', label: 'Docs' },
  { href: '/status', label: 'Status' },
];

export function PublicHeader() {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const account = usePublicAccount();

  const initials = account?.name.trim().split(/\s+/).slice(0, 2).map((part) => Array.from(part)[0]?.toUpperCase()).join('') || 'U';

  return (
    <header className="sticky top-0 z-30 border-b border-[var(--border)] bg-[var(--card)]/90 backdrop-blur-md">
      <div className="product-wrap flex h-[4.25rem] items-center justify-between gap-2">
        <Link href="/" className="flex min-w-0 items-center gap-2.5 font-semibold tracking-tight">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--primary)] text-[var(--primary-foreground)]">
            <Cloud className="h-4 w-4" />
          </div>
          <span className="truncate">Developer Cloud</span>
        </Link>

        <nav aria-label="Primary" className="hidden items-center gap-1 md:flex">
          {publicNavLinks.map((item) => {
            const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'rounded-md px-3 py-1.5 text-sm font-medium transition-colors',
                  active
                    ? 'bg-[var(--muted)] text-[var(--foreground)]'
                    : 'text-[var(--muted-foreground)] hover:text-[var(--foreground)]',
                )}
              >
                {item.label}
              </Link>
            );
          })}
          {account && <Link href="/#profile" className="rounded-md px-3 py-1.5 text-sm font-medium text-muted-foreground hover:text-foreground">Profile</Link>}
        </nav>

        <div className="flex shrink-0 items-center gap-2">
          <ThemeToggle />
          {account ? (
            <Link href="/dashboard" aria-label={`Dashboard for ${account.name}`} title={account.name}
              className="flex min-h-9 items-center gap-2 rounded-lg border border-border p-1 hover:bg-muted md:pr-3">
              <span className="grid size-7 shrink-0 place-items-center rounded-md bg-[var(--primary)] text-xs font-semibold text-[var(--primary-foreground)]" aria-hidden="true">{initials}</span>
              <span className="hidden min-w-0 text-left md:block">
                <span className="block max-w-24 truncate text-xs font-semibold lg:max-w-40">{account.name}</span>
                <span className="block text-[11px] text-muted-foreground">Dashboard</span>
              </span>
            </Link>
          ) : account === null ? (
            <>
              <Link href="/login" className="hidden rounded-md px-3 py-2 text-xs font-medium hover:bg-muted md:inline-flex">Log in</Link>
              <Link href="/signup" className="hidden rounded-md bg-[var(--primary)] px-3 py-2 text-xs font-semibold text-[var(--primary-foreground)] hover:opacity-90 md:inline-flex">Sign up</Link>
            </>
          ) : null}
          <button
            type="button"
            aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={mobileOpen}
            onClick={() => setMobileOpen((v) => !v)}
            className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-[var(--border)] text-[var(--foreground)] md:hidden"
          >
            {mobileOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <div className="border-t border-[var(--border)] bg-[var(--card)] px-4 py-4 md:hidden">
          <nav aria-label="Mobile navigation" className="flex flex-col gap-1">
            {publicNavLinks.map((item) => {
              const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setMobileOpen(false)}
                  className={cn(
                    'rounded-md px-3 py-2 text-sm font-medium',
                    active
                      ? 'bg-[var(--muted)] text-[var(--foreground)]'
                      : 'text-[var(--muted-foreground)] hover:bg-[var(--muted)]/50 hover:text-[var(--foreground)]',
                  )}
                >
                  {item.label}
                </Link>
              );
            })}
            {account !== undefined && (
              <div className="mt-3 flex flex-col gap-2 border-t border-border pt-3">
                {account ? (
                  <>
                    <p className="break-words px-3 text-sm font-medium">{account.name}</p>
                    <Link href="/#profile" className="product-action" onClick={() => setMobileOpen(false)}>View profile</Link>
                    <Link href="/dashboard" className="product-action product-action-primary" onClick={() => setMobileOpen(false)}>Open dashboard</Link>
                  </>
                ) : (
                  <>
                    <Link href="/login" className="product-action" onClick={() => setMobileOpen(false)}>Log in</Link>
                    <Link href="/signup" className="product-action product-action-primary" onClick={() => setMobileOpen(false)}>Sign up</Link>
                  </>
                )}
              </div>
            )}
          </nav>
        </div>
      )}
    </header>
  );
}

