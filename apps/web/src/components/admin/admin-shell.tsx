'use client';

import * as React from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Activity,
  ArrowLeft,
  Building2,
  ChevronRight,
  CreditCard,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  RefreshCw,
  Server,
  ShieldAlert,
  Users,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { AdminMfaChallenge } from '@/components/admin/admin-mfa-challenge';
import { Skeleton } from '@/components/ui/skeleton';
import { ThemeToggle } from '@/components/ui/theme-toggle';
import { getAdminProfile, type AdminProfile } from '@/lib/admin-client';
import { signOutSession } from '@/lib/auth-client';
import { cn } from '@/lib/utils';

const AdminContext = React.createContext<{ profile: AdminProfile | null }>({ profile: null });

export function useAdminProfile() {
  return React.useContext(AdminContext);
}

const adminNavigation = [
  { label: 'Platform', items: [
    { href: '/admin', label: 'Overview', icon: LayoutDashboard },
    { href: '/admin/operations', label: 'Operations', icon: RefreshCw },
    { href: '/admin/capacity', label: 'Capacity & Health', icon: Server },
  ] },
  { label: 'Accounts', items: [
    { href: '/admin/users', label: 'Users', icon: Users },
    { href: '/admin/workspaces', label: 'Workspaces', icon: Building2 },
    { href: '/admin/plans', label: 'Plans & Quotas', icon: CreditCard },
    { href: '/admin/billing', label: 'Billing & Cost', icon: Activity },
  ] },
  { label: 'Governance', items: [
    { href: '/admin/beta', label: 'Beta & Gates', icon: ShieldAlert },
    { href: '/admin/audit', label: 'Audit & Roles', icon: History },
  ] },
];

export function AdminShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const currentSection = adminNavigation.flatMap(({ items }) => items).find(({ href }) =>
    pathname === href || (href !== '/admin' && pathname.startsWith(href + '/')),
  );
  const [profile, setProfile] = React.useState<AdminProfile | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [sidebarOpen, setSidebarOpen] = React.useState(false);
  const [signingOut, setSigningOut] = React.useState(false);
  const [logoutError, setLogoutError] = React.useState(false);

  async function logOut() {
    setSigningOut(true);
    setLogoutError(false);
    try {
      await signOutSession();
      router.replace('/login?next=%2Fadmin');
      router.refresh();
    } catch {
      setLogoutError(true);
      setSigningOut(false);
    }
  }

  React.useEffect(() => {
    getAdminProfile()
      .then((p) => {
        setProfile(p);
        setLoading(false);
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : 'Platform administrator access denied.');
        setLoading(false);
      });
  }, []);

  if (loading) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-[var(--background)] p-6">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-4 w-64" />
      </div>
    );
  }

  if (!profile) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--background)] p-6">
        <Card className="max-w-md">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-red-600 dark:text-red-400">
              <ShieldAlert className="h-5 w-5" />
              Platform Admin Access Required
            </CardTitle>
            <CardDescription>
              {error ?? 'Your account does not hold an active platform administrator role.'}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Link href="/dashboard">
              <Button variant="outline" size="sm">
                <ArrowLeft className="mr-2 h-4 w-4" />
                Return to Developer Dashboard
              </Button>
            </Link>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (profile.mfaEnforced && !profile.mfaVerified) {
    return <AdminMfaChallenge profile={profile} onVerified={() => getAdminProfile().then(setProfile)} />;
  }

  const sidebarContent = (
    <>
      <div className="border-b border-white/10 p-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-semibold">
            <Activity className="h-5 w-5 text-[#a0f2d8]" />
            <span>Platform Admin</span>
          </div>
          <button
            type="button"
            aria-label="Close admin sidebar"
            onClick={() => setSidebarOpen(false)}
            className="rounded-md p-1 text-[#a9c0ba] hover:text-white lg:hidden"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="mt-2 flex items-center gap-2">
          <span className="rounded-full bg-white/10 px-2.5 py-1 text-xs font-medium text-[#d4e4df]">{profile.role.toLowerCase().replaceAll('_', ' ')}</span>
        </div>
      </div>

      <nav aria-label="Admin Navigation" className="min-h-0 flex-1 space-y-5 overflow-y-auto px-3 py-4">
        {adminNavigation.map(({ label, items }) => (
          <div key={label}>
            <p className="px-3 pb-2 text-xs font-semibold text-[#a9c0ba]">{label}</p>
            <ul className="space-y-1">
              {items.map(({ href, label: name, icon: Icon }) => {
                const active = pathname === href || (href !== '/admin' && pathname.startsWith(href + '/'));
                return (
                  <li key={href}>
                    <Link href={href} aria-current={active ? 'page' : undefined} onClick={() => setSidebarOpen(false)}
                      className={cn('flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium',
                        active ? 'bg-[#25483d] text-[#a0f2d8]' : 'text-[#d4e4df] hover:bg-white/10 hover:text-white')}>
                      <Icon className="size-4 shrink-0" aria-hidden="true" /> {name}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      <div className="shrink-0 space-y-2 border-t border-white/10 p-3">
        <div className="px-3">
          <p className="truncate text-sm font-semibold">{profile.user.name}</p>
          <p className="truncate text-xs text-[#a9c0ba]">{profile.user.email}</p>
        </div>
        <Link href="/dashboard" onClick={() => setSidebarOpen(false)}
          className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm hover:bg-white/10">
          <ArrowLeft size={15} aria-hidden="true" /> Developer Dashboard
        </Link>
        <button type="button" onClick={() => void logOut()} disabled={signingOut}
          className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-sm hover:bg-white/10 disabled:opacity-50">
          <LogOut size={15} aria-hidden="true" /> {signingOut ? 'Logging out…' : 'Log out'}
        </button>
        {logoutError && <p role="alert" className="px-3 text-xs text-red-300">Could not sign out. Try again.</p>}
      </div>
    </>
  );

  return (
    <AdminContext.Provider value={{ profile }}>
      <div className="flex min-h-screen bg-[var(--background)] text-[var(--foreground)]">
        {/* Desktop Sidebar */}
        <aside className="hidden h-dvh w-60 shrink-0 flex-col self-start border-r border-white/10 bg-[#10211e] text-[#eaf3f0] lg:sticky lg:top-0 lg:flex">
          {sidebarContent}
        </aside>

        {/* Mobile / Tablet Drawer (< 1024px) */}
        {sidebarOpen && (
          <div className="fixed inset-0 z-40 flex lg:hidden">
            <div
              className="fixed inset-0 bg-black/60"
              onClick={() => setSidebarOpen(false)}
              aria-hidden="true"
            />
            <aside className="relative z-50 flex w-64 max-w-[85vw] flex-col border-r border-white/10 bg-[#10211e] text-[#eaf3f0]">
              {sidebarContent}
            </aside>
          </div>
        )}

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="flex min-h-14 flex-wrap items-center justify-between gap-2 border-b border-border bg-[var(--card)] px-4 py-2 text-sm sm:px-6">
            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-label="Open admin navigation"
                aria-expanded={sidebarOpen}
                onClick={() => setSidebarOpen(true)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-[var(--border)] text-[var(--foreground)] lg:hidden"
              >
                <Menu className="h-4 w-4" />
              </button>
              <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-2 text-sm">
                <Link href="/admin" className="font-medium text-muted-foreground hover:text-foreground">Admin</Link>
                {currentSection && (
                  <>
                    <ChevronRight size={14} aria-hidden="true" className="shrink-0 text-muted-foreground" />
                    <Link href={currentSection.href} aria-current={pathname === currentSection.href ? 'page' : undefined} className="truncate font-semibold">{currentSection.label}</Link>
                  </>
                )}
              </nav>
            </div>
            <div className="flex items-center gap-3">
              {profile.mfaVerified && <span className="hidden text-xs text-muted-foreground md:inline">MFA verified</span>}
              <ThemeToggle />
            </div>
          </header>
          <main className="mx-auto w-full max-w-[96rem] min-w-0 flex-1 p-4 sm:p-6 xl:px-8">{children}</main>
        </div>
      </div>
    </AdminContext.Provider>
  );
}
