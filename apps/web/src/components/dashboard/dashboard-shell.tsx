'use client';

import * as React from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Activity,
  AppWindow,
  ChevronDown,
  Cloud,
  CreditCard,
  FolderKanban,
  Gauge,
  Globe,
  KeyRound,
  Layers,
  LayoutDashboard,
  ListChecks,
  LogOut,
  Menu,
  Rocket,
  Search,
  Settings,
  User as UserIcon,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ThemeToggle } from '@/components/ui/theme-toggle';
import { fetchCurrentUser, signOutSession, type MeResponse } from '@/lib/auth-client';
import { listWorkspaces, type WorkspaceSummary } from '@/lib/workspace-client';
import { CommandPalette } from '@/components/dashboard/command-palette';
import { cn } from '@/lib/utils';

interface DashboardContextValue {
  me: MeResponse;
  workspaces: WorkspaceSummary[];
  activeWorkspace: WorkspaceSummary | null;
  setActiveWorkspaceId: (id: string) => void;
  refreshMe: () => Promise<void>;
  refreshWorkspaces: (selectId?: string) => Promise<void>;
}

const DashboardContext = React.createContext<DashboardContextValue | null>(null);

export function useDashboardUser() {
  const ctx = React.useContext(DashboardContext);
  if (!ctx) {
    throw new Error('useDashboardUser must be used within DashboardShell');
  }
  return ctx;
}

const ACTIVE_WS_COOKIE = 'dc_active_workspace';

function readCookie(name: string): string | null {
  if (typeof document === 'undefined') return null;
  const match = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
  return match ? decodeURIComponent(match[1]) : null;
}

function writeCookie(name: string, value: string): void {
  if (typeof document === 'undefined') return;
  document.cookie = `${name}=${encodeURIComponent(value)}; path=/; SameSite=Lax`;
}

const navigation = [
  { href: '/dashboard', label: 'Overview', icon: LayoutDashboard },
  { href: '/dashboard/projects', label: 'Projects', icon: FolderKanban },
  { href: '/dashboard/resources', label: 'Resources', icon: Layers },
  { href: '/dashboard/applications', label: 'Applications', icon: AppWindow },
  { href: '/dashboard/subdomains', label: 'Subdomains', icon: Globe },
  { href: '/dashboard/deployments', label: 'Deployments', icon: Rocket },
  { href: '/dashboard/subdomains', label: 'Subdomains', icon: Globe },
  { href: '/dashboard/operations', label: 'Operations', icon: ListChecks },
  { href: '/dashboard/observability', label: 'Monitoring', icon: Activity },
  { href: '/dashboard/api-keys', label: 'API Keys', icon: KeyRound },
  { href: '/dashboard/usage', label: 'Usage', icon: Gauge },
  { href: '/dashboard/billing', label: 'Billing', icon: CreditCard },
  { href: '/dashboard/settings', label: 'Settings', icon: Settings },
];

export function DashboardShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [me, setMe] = React.useState<MeResponse | null>(null);
  const [workspaces, setWorkspaces] = React.useState<WorkspaceSummary[]>([]);
  const [activeWorkspaceId, setActiveWorkspaceIdState] = React.useState<string>('');
  const [loading, setLoading] = React.useState(true);
  const [sidebarOpen, setSidebarOpen] = React.useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = React.useState(false);
  const [logoutError, setLogoutError] = React.useState<'sidebar' | 'profile' | null>(null);
  const [signingOut, setSigningOut] = React.useState(false);
  const [searchOpen, setSearchOpen] = React.useState(false);

  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const setActiveWorkspaceId = React.useCallback((id: string) => {
    setActiveWorkspaceIdState(id);
    writeCookie(ACTIVE_WS_COOKIE, id);
  }, []);

  const refreshWorkspaces = React.useCallback(async (selectId?: string) => {
    const list = await listWorkspaces();
    setWorkspaces(list);
    const selected = selectId && list.find(({ id, slug }) => id === selectId || slug === selectId);
    if (selected) {
      setActiveWorkspaceId(selected.id);
      return;
    }
    const saved = readCookie(ACTIVE_WS_COOKIE);
    if (saved && list.some((w) => w.id === saved)) {
      setActiveWorkspaceIdState(saved);
    } else if (list.length > 0) {
      setActiveWorkspaceId(list[0].id);
    } else {
      setActiveWorkspaceIdState('');
    }
  }, [setActiveWorkspaceId]);

  const loadAll = React.useCallback(async () => {
    const data = await fetchCurrentUser();
    if (!data) {
      const currentPath = window.location.pathname + window.location.search;
      router.replace(`/login?next=${encodeURIComponent(currentPath)}`);
      return;
    }
    setMe(data);
    try {
      await refreshWorkspaces(new URLSearchParams(window.location.search).get('workspace') ?? undefined);
    } catch {
      setWorkspaces([]);
    }
    setLoading(false);
  }, [refreshWorkspaces, router]);

  React.useEffect(() => {
    void loadAll();
  }, [loadAll]);

  React.useEffect(() => {
    if (
      !loading &&
      me &&
      workspaces.length === 0 &&
      pathname !== '/dashboard/onboarding' &&
      pathname !== '/dashboard/workspaces/new' &&
      pathname !== '/dashboard/workspaces'
    ) {
      router.replace('/dashboard/onboarding');
    }
  }, [loading, me, pathname, router, workspaces.length]);

  async function handleLogout(source: 'sidebar' | 'profile') {
    if (signingOut) return;
    setSigningOut(true);
    setLogoutError(null);
    try {
      await signOutSession();
      router.replace('/login');
      router.refresh();
    } catch {
      setLogoutError(source);
      setSigningOut(false);
    }
  }

  if (loading || !me) {
    return (
      <div className="min-h-screen flex items-center justify-center text-sm text-[var(--muted-foreground)]">
        Loading workspace...
      </div>
    );
  }

  const activeWorkspace = workspaces.find((w) => w.id === activeWorkspaceId) ?? workspaces[0] ?? null;

  const initials = me.user.name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('') || 'U';

  return (
    <DashboardContext.Provider
      value={{
        me,
        workspaces,
        activeWorkspace,
        setActiveWorkspaceId,
        refreshMe: loadAll,
        refreshWorkspaces,
      }}
    >
      <div className="min-h-screen flex bg-[var(--background)]">
        {sidebarOpen && (
          <div
            className="fixed inset-0 z-30 bg-black/55 lg:hidden"
            onClick={() => setSidebarOpen(false)}
          />
        )}

        <aside
          className={cn(
            'fixed inset-y-0 left-0 z-40 flex w-60 flex-col border-r border-white/10 bg-[#10211e] text-[#eaf3f0] transition-transform',
            'lg:sticky lg:top-0 lg:h-dvh lg:shrink-0 lg:visible lg:translate-x-0',
            sidebarOpen ? 'visible translate-x-0' : 'invisible -translate-x-full',
          )}
        >
          <div className="flex h-16 items-center justify-between border-b border-white/10 px-5">
            <Link href="/dashboard" className="flex items-center gap-2.5 text-sm font-semibold tracking-tight" onClick={() => setSidebarOpen(false)}>
              <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#a0f2d8] text-[#10211e]">
                <Cloud className="h-4 w-4" />
              </div>
              <span>Developer Cloud</span>
            </Link>
            <button
              type="button"
              className="p-1 text-[#b2c7c0] lg:hidden"
              onClick={() => setSidebarOpen(false)}
              aria-label="Close sidebar"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-5" aria-label="Dashboard navigation">
            {navigation.map(({ href, label, icon: Icon }) => {
              const active = pathname === href || (href !== '/dashboard' && pathname.startsWith(href + '/')) ||
                (label === 'Settings' && pathname.startsWith('/dashboard/workspaces'));
              return (
                <Link key={href} href={href} aria-current={active ? 'page' : undefined}
                  onClick={() => setSidebarOpen(false)}
                  className={cn('flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors',
                    active ? 'bg-[#25483d] text-[#a0f2d8]' : 'text-[#b2c7c0] hover:bg-white/10 hover:text-white')}>
                  <Icon size={16} aria-hidden="true" />
                  {label}
                </Link>
              );
            })}
          </nav>
          <div className="shrink-0 border-t border-white/10 px-3 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            <button
              type="button"
              onClick={() => void handleLogout('sidebar')}
              disabled={signingOut}
              className="flex w-full cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm font-medium text-[#b2c7c0] hover:bg-white/10 hover:text-white disabled:cursor-wait disabled:opacity-60"
            >
              <LogOut size={16} aria-hidden="true" /> {signingOut ? 'Logging out…' : 'Log out'}
            </button>
            {logoutError === 'sidebar' && (
              <p role="alert" className="px-3 pt-2 text-xs text-red-300">Could not sign out. Try again.</p>
            )}
          </div>
        </aside>

        <div className="flex flex-1 flex-col min-w-0">
          <header className="flex h-16 items-center justify-between border-b border-[var(--border)] bg-[var(--card)] px-4 lg:px-8">
            <div className="flex min-w-0 items-center gap-2 sm:gap-3">
              <Button
                variant="outline"
                size="icon"
                className="lg:hidden"
                onClick={() => setSidebarOpen(true)}
                aria-label="Open sidebar"
                aria-expanded={sidebarOpen}
              >
                <Menu className="h-4 w-4" />
              </Button>
              <Link href="/dashboard/workspaces" className="flex min-w-0 items-center gap-2 rounded-xl border border-border px-2.5 py-2 text-sm font-medium hover:bg-[var(--muted)]" aria-label="Manage or switch workspace">
                <FolderKanban size={15} className="shrink-0 text-[var(--primary)]" aria-hidden="true" />
                <span className="max-w-[24vw] truncate sm:max-w-56">{activeWorkspace?.name ?? 'Workspaces'}</span>
                <ChevronDown size={13} className="shrink-0 text-[var(--muted-foreground)]" aria-hidden="true" />
              </Link>
            </div>

            <div className="flex shrink-0 items-center gap-2 sm:gap-3">
              <button
                type="button"
                onClick={() => setSearchOpen(true)}
                className="flex items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--background)] px-2.5 py-1.5 text-xs text-[var(--muted-foreground)] hover:bg-[var(--muted)] hover:text-[var(--foreground)]"
                aria-label="Open global search"
              >
                <Search className="h-3.5 w-3.5" />
                <span className="hidden md:inline">Search...</span>
                <kbd className="hidden sm:inline rounded border border-[var(--border)] px-1 text-[10px] font-mono">
                  Ctrl+K
                </kbd>
              </button>
              <ThemeToggle />
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setProfileMenuOpen((v) => !v)}
                  className="flex items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--background)] px-2.5 py-1.5 text-sm hover:bg-[var(--muted)] cursor-pointer"
                  aria-expanded={profileMenuOpen}
                  aria-label="User profile menu"
                >
                  <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[var(--primary)] text-xs font-semibold text-[var(--primary-foreground)]">
                    {initials}
                  </span>
                  <span className="hidden sm:inline font-medium max-w-[140px] truncate">{me.user.name}</span>
                  <ChevronDown className="h-3.5 w-3.5 text-[var(--muted-foreground)]" />
                </button>

                {profileMenuOpen && (
                  <div className="absolute right-0 mt-2 w-60 rounded-xl border border-[var(--border)] bg-[var(--card)] p-2 shadow-lg z-50">
                    <div className="border-b border-[var(--border)] px-3 py-2 mb-1">
                      <p className="text-sm font-semibold truncate">{me.user.name}</p>
                      <p className="text-xs text-[var(--muted-foreground)] truncate">{me.user.email}</p>
                    </div>
                    <Link
                      href="/dashboard/settings"
                      onClick={() => setProfileMenuOpen(false)}
                      className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm hover:bg-[var(--muted)]"
                    >
                      <UserIcon className="h-4 w-4" /> Settings
                    </Link>
                    <button
                      type="button"
                      onClick={() => void handleLogout('profile')}
                      disabled={signingOut}
                      className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-[var(--destructive)] hover:bg-[var(--muted)] cursor-pointer disabled:cursor-wait disabled:opacity-60"
                    >
                      <LogOut className="h-4 w-4" aria-hidden="true" /> {signingOut ? 'Logging out…' : 'Log out'}
                    </button>
                    {logoutError === 'profile' && <p role="alert" className="px-3 py-2 text-xs text-destructive">Could not sign out. Try again.</p>}
                  </div>
                )}
              </div>
            </div>
          </header>

          <main key={activeWorkspace?.id} className="mx-auto w-full max-w-[96rem] flex-1 min-w-0 px-4 py-5 sm:px-6 sm:py-7 lg:px-8">{children}</main>
        </div>
      </div>
      <CommandPalette
        workspaceId={activeWorkspaceId}
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
      />
    </DashboardContext.Provider>
  );
}
