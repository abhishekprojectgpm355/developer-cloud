'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Activity, AlertCircle, ArrowRight, Cloud, Eye, EyeOff, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PublicHeader } from '@/components/public/public-header';
import { PublicFooter } from '@/components/public/public-footer';
import { signInWithEmail } from '@/lib/auth-client';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [showPassword, setShowPassword] = React.useState(false);
  const [capsLockOn, setCapsLockOn] = React.useState(false);
  const [fieldErrors, setFieldErrors] = React.useState<{ email?: string; password?: string }>({});
  const [error, setError] = React.useState<string | null>(null);
  const [retryable, setRetryable] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);
  const [nextPath, setNextPath] = React.useState<string | null>(null);

  React.useEffect(() => {
    const { origin, search } = window.location;
    const next = new URLSearchParams(search).get('next');
    if (!next?.startsWith('/') || !URL.canParse(next, origin)) return;
    const destination = new URL(next, origin);
    if (destination.origin === origin && !destination.pathname.startsWith('//')) {
      setNextPath(destination.pathname + destination.search + destination.hash);
    }
  }, []);

  const emailRef = React.useRef<HTMLInputElement>(null);
  const passwordRef = React.useRef<HTMLInputElement>(null);

  function validateEmail(raw: string): string | undefined {
    const trimmed = raw.trim();
    if (!trimmed) return 'Email address is required.';
    if (trimmed.length > 254 || !EMAIL_RE.test(trimmed)) return 'Please enter a valid email address.';
    return undefined;
  }

  function validatePassword(raw: string): string | undefined {
    if (!raw) return 'Password is required.';
    return undefined;
  }

  async function attemptSignIn() {
    if (submitting) return;
    setError(null);
    setRetryable(false);

    const trimmedEmail = email.trim();
    setEmail(trimmedEmail);
    const nextErrors = {
      email: validateEmail(trimmedEmail),
      password: validatePassword(password),
    };
    setFieldErrors(nextErrors);

    if (nextErrors.email) {
      emailRef.current?.focus();
      return;
    }
    if (nextErrors.password) {
      passwordRef.current?.focus();
      return;
    }

    setSubmitting(true);
    try {
      const res = await signInWithEmail({
        email: trimmedEmail,
        password,
      });
      if (!res.ok) {
        setError(res.error ?? 'Invalid email or password.');
        setRetryable(Boolean(res.retryable));
        return;
      }
      router.replace(nextPath ?? '/dashboard');
      router.refresh();
    } finally {
      setSubmitting(false);
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    void attemptSignIn();
  }

  function handleCapsLock(e: React.KeyboardEvent<HTMLInputElement>) {
    setCapsLockOn(e.getModifierState('CapsLock'));
  }

  return (
    <div className="min-h-screen flex flex-col justify-between bg-[var(--background)] text-[var(--foreground)]">
      <PublicHeader />

      <main className="product-wrap flex flex-1 items-start justify-center py-8 sm:py-14">
        <div className="grid w-full max-w-5xl overflow-hidden rounded-2xl border border-border bg-[var(--card)] lg:grid-cols-[0.85fr_1fr]">
          <div className="landing-hero hidden flex-col justify-between gap-10 p-10 lg:flex">
            <div>
              <span className="inline-grid size-12 place-items-center rounded-xl bg-[#a2edda] text-[#092621]">
                <Cloud size={23} aria-hidden="true" />
              </span>
              <p className="mt-7 text-2xl font-semibold tracking-tight">Developer Cloud console</p>
              <p className="mt-3 text-sm leading-relaxed text-[#b4c6cb]">
                Manage your deployments, databases, and storage from your workspace.
              </p>
            </div>
            <Link href="/status" className="landing-hero-action self-start">
              <Activity size={16} aria-hidden="true" /> Platform status
            </Link>
          </div>
          <section className="mx-auto w-full max-w-lg px-5 py-8 sm:px-9 sm:py-10" aria-labelledby="login-title">
            <h1 id="login-title" className="text-3xl font-semibold tracking-tight sm:text-4xl">Sign in</h1>
            <p className="mt-2 text-sm text-muted-foreground">
              Don&apos;t have an account?{' '}
              <Link href={nextPath ? { pathname: '/signup', query: { next: nextPath } } : '/signup'} className="font-semibold text-[var(--primary)] hover:underline">
                Sign up
              </Link>
            </p>
            <form onSubmit={handleSubmit} noValidate aria-busy={submitting} className="mt-7 space-y-4">
              {error && (
                <div
                  role="alert"
                  aria-live="assertive"
                  className="flex items-start gap-2.5 rounded-lg border border-[var(--destructive)]/40 bg-[var(--destructive)]/10 px-3 py-2.5 text-sm text-[var(--destructive)]"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <div className="space-y-1.5">
                    <p>{error}</p>
                    {retryable && (
                      <button
                        type="button"
                        onClick={() => void attemptSignIn()}
                        disabled={submitting}
                        className="inline-flex items-center gap-1 rounded border border-current/30 px-2 py-0.5 text-xs font-medium hover:bg-black/5 dark:hover:bg-white/5"
                      >
                        <RefreshCw className="h-3 w-3" aria-hidden="true" />
                        Retry
                      </button>
                    )}
                  </div>
                </div>
              )}

              <div className="space-y-1.5">
                <Label htmlFor="email">Email address</Label>
                <Input
                  ref={emailRef}
                  id="email"
                  name="email"
                  type="email"
                  required
                  maxLength={254}
                  autoComplete="username"
                  className="h-11"
                  aria-invalid={Boolean(fieldErrors.email)}
                  aria-describedby={fieldErrors.email ? 'login-email-error' : undefined}
                  value={email}
                  onChange={(e) => {
                    const val = e.target.value;
                    setEmail(val);
                    if (fieldErrors.email) {
                      setFieldErrors((prev) => ({ ...prev, email: validateEmail(val) }));
                    }
                  }}
                  onBlur={() => {
                    const trimmed = email.trim();
                    setEmail(trimmed);
                    setFieldErrors((prev) => ({ ...prev, email: validateEmail(trimmed) }));
                  }}
                />
                {fieldErrors.email && (
                  <p id="login-email-error" role="alert" className="text-xs text-[var(--destructive)]">
                    {fieldErrors.email}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="password">Password</Label>
                <div className="relative">
                  <Input
                    ref={passwordRef}
                    id="password"
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    maxLength={128}
                    autoComplete="current-password"
                    className="h-11 pr-11"
                    aria-invalid={Boolean(fieldErrors.password)}
                    aria-describedby={fieldErrors.password ? 'login-password-error' : undefined}
                    value={password}
                    onChange={(e) => {
                      const val = e.target.value;
                      setPassword(val);
                      if (fieldErrors.password) {
                        setFieldErrors((prev) => ({ ...prev, password: validatePassword(val) }));
                      }
                    }}
                    onBlur={() => {
                      setCapsLockOn(false);
                      setFieldErrors((prev) => ({ ...prev, password: validatePassword(password) }));
                    }}
                    onKeyDown={handleCapsLock}
                    onKeyUp={handleCapsLock}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    aria-pressed={showPassword}
                    className="absolute inset-y-0 right-0 flex items-center px-3 text-[var(--muted-foreground)] hover:text-[var(--foreground)] focus:outline-none focus:ring-2 focus:ring-[var(--primary)] rounded-r-md"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
                  </button>
                </div>
                {capsLockOn && (
                  <p role="status" className="text-xs text-amber-500">
                    Caps Lock is on
                  </p>
                )}
                {fieldErrors.password && (
                  <p id="login-password-error" role="alert" className="text-xs text-[var(--destructive)]">
                    {fieldErrors.password}
                  </p>
                )}
              </div>

              <Button type="submit" className="h-11 w-full" disabled={submitting}>
                {submitting ? 'Signing in…' : 'Log in'}
                {!submitting && <ArrowRight size={16} aria-hidden="true" />}
              </Button>
            </form>
            <p className="mt-5 text-center text-sm text-muted-foreground lg:hidden">
              <Link href="/status" className="font-medium hover:text-[var(--primary)] hover:underline">Platform status</Link>
            </p>
          </section>
        </div>
      </main>

      <PublicFooter />
    </div>
  );
}
