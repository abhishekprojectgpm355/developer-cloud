'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AlertCircle, ArrowRight, BookOpen, Cloud, Eye, EyeOff, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PublicHeader } from '@/components/public/public-header';
import { PublicFooter } from '@/components/public/public-footer';
import { signUpWithEmail } from '@/lib/auth-client';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const NAME_RE = /^[\p{L}\p{M}' .-]{1,80}$/u;
const MIN_PASSWORD_LENGTH = 8;

function getPasswordStrength(pw: string) {
  const lenOk = pw.length >= MIN_PASSWORD_LENGTH;
  const classes =
    (/[A-Z]/.test(pw) ? 1 : 0) +
    (/[a-z]/.test(pw) ? 1 : 0) +
    (/[0-9]/.test(pw) ? 1 : 0) +
    (/[^A-Za-z0-9]/.test(pw) ? 1 : 0);
  let score = 0;
  if (pw.length > 0) score += 1;
  if (lenOk) score += 1;
  if (classes >= 2 && lenOk) score += 1;
  if (classes >= 3 && pw.length >= 12) score += 1;

  const labels = ['Empty', 'Weak', 'Fair', 'Good', 'Strong'];
  const colors = ['bg-slate-400', 'bg-red-500', 'bg-amber-500', 'bg-blue-500', 'bg-emerald-500'];
  return { score, label: labels[score], barClass: colors[score] };
}

export default function SignupPage() {
  const router = useRouter();
  const [name, setName] = React.useState('');
  const [email, setEmail] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [confirmPassword, setConfirmPassword] = React.useState('');
  const [showPassword, setShowPassword] = React.useState(false);
  const [capsLockOn, setCapsLockOn] = React.useState(false);
  const [fieldErrors, setFieldErrors] = React.useState<{
    name?: string;
    email?: string;
    password?: string;
    confirmPassword?: string;
  }>({});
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

  const nameRef = React.useRef<HTMLInputElement>(null);
  const emailRef = React.useRef<HTMLInputElement>(null);
  const passwordRef = React.useRef<HTMLInputElement>(null);
  const confirmRef = React.useRef<HTMLInputElement>(null);

  const strength = getPasswordStrength(password);

  function validateName(raw: string): string | undefined {
    const trimmed = raw.trim();
    if (!trimmed) return 'Full name is required.';
    if (!NAME_RE.test(trimmed)) return 'Full name may only contain letters, spaces, hyphens, apostrophes, or periods.';
    return undefined;
  }

  function validateEmail(raw: string): string | undefined {
    const trimmed = raw.trim();
    if (!trimmed) return 'Email address is required.';
    if (trimmed.length > 254 || !EMAIL_RE.test(trimmed)) return 'Please enter a valid email address.';
    return undefined;
  }

  function validatePassword(raw: string): string | undefined {
    if (!raw) return 'Password is required.';
    if (raw.length < MIN_PASSWORD_LENGTH) return `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`;
    if (raw.length > 128) return 'Password must be 128 characters or fewer.';
    return undefined;
  }

  function validateConfirm(pw: string, confirm: string): string | undefined {
    if (!confirm) return 'Please confirm your password.';
    if (confirm !== pw) return 'Passwords do not match.';
    return undefined;
  }

  async function attemptSignUp() {
    if (submitting) return;
    setError(null);
    setRetryable(false);

    const trimmedName = name.trim();
    const trimmedEmail = email.trim();
    setName(trimmedName);
    setEmail(trimmedEmail);

    const nextErrors = {
      name: validateName(trimmedName),
      email: validateEmail(trimmedEmail),
      password: validatePassword(password),
      confirmPassword: validateConfirm(password, confirmPassword),
    };
    setFieldErrors(nextErrors);

    if (nextErrors.name) {
      nameRef.current?.focus();
      return;
    }
    if (nextErrors.email) {
      emailRef.current?.focus();
      return;
    }
    if (nextErrors.password) {
      passwordRef.current?.focus();
      return;
    }
    if (nextErrors.confirmPassword) {
      confirmRef.current?.focus();
      return;
    }

    setSubmitting(true);
    try {
      const res = await signUpWithEmail({
        name: trimmedName,
        email: trimmedEmail,
        password,
      });
      if (!res.ok) {
        setError(res.error ?? 'Registration failed.');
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
    void attemptSignUp();
  }

  return (
    <div className="min-h-screen flex flex-col justify-between bg-[var(--background)] text-[var(--foreground)]">
      <PublicHeader />

      <main className="product-wrap flex flex-1 items-start justify-center py-8 sm:py-14">
        <div className="grid w-full max-w-5xl overflow-hidden rounded-2xl border border-border bg-[var(--card)] lg:grid-cols-[0.85fr_1fr]">
          <aside className="landing-hero hidden flex-col justify-between gap-10 p-10 lg:flex">
            <div>
              <span className="inline-grid size-12 place-items-center rounded-xl bg-[#a2edda] text-[#092621]">
                <Cloud size={23} aria-hidden="true" />
              </span>
              <p className="mt-7 text-2xl font-semibold tracking-tight">Your Developer Cloud workspace</p>
              <p className="mt-3 text-sm leading-relaxed text-[#b4c6cb]">
                Deploy apps and manage PostgreSQL, object storage, and authentication from one console.
              </p>
            </div>
            <Link href="/docs#quickstarts" className="landing-hero-action self-start">
              <BookOpen size={16} aria-hidden="true" /> Read the quickstarts
            </Link>
          </aside>
          <section className="mx-auto w-full max-w-lg px-5 py-8 sm:px-9 sm:py-10" aria-labelledby="signup-title">
            <h1 id="signup-title" className="text-3xl font-semibold tracking-tight sm:text-4xl">Create your account</h1>
            <p className="mt-2 text-sm text-muted-foreground">
              Already have an account?{' '}
              <Link href={nextPath ? { pathname: '/login', query: { next: nextPath } } : '/login'} className="font-semibold text-[var(--primary)] hover:underline">
                Log in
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
                        onClick={() => void attemptSignUp()}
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
                <Label htmlFor="name">Full name</Label>
                <Input
                  ref={nameRef}
                  id="name"
                  name="name"
                  type="text"
                  required
                  maxLength={80}
                  autoComplete="name"
                  className="h-11"
                  aria-invalid={Boolean(fieldErrors.name)}
                  aria-describedby={fieldErrors.name ? 'signup-name-error' : undefined}
                  value={name}
                  onChange={(e) => {
                    const val = e.target.value;
                    setName(val);
                    if (fieldErrors.name) setFieldErrors((prev) => ({ ...prev, name: validateName(val) }));
                  }}
                  onBlur={() => {
                    const trimmed = name.trim();
                    setName(trimmed);
                    setFieldErrors((prev) => ({ ...prev, name: validateName(trimmed) }));
                  }}
                />
                {fieldErrors.name && (
                  <p id="signup-name-error" role="alert" className="text-xs text-[var(--destructive)]">
                    {fieldErrors.name}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="email">Email</Label>
                <Input
                  ref={emailRef}
                  id="email"
                  name="email"
                  type="email"
                  required
                  maxLength={254}
                  autoComplete="email"
                  className="h-11"
                  aria-invalid={Boolean(fieldErrors.email)}
                  aria-describedby={fieldErrors.email ? 'signup-email-error' : undefined}
                  value={email}
                  onChange={(e) => {
                    const val = e.target.value;
                    setEmail(val);
                    if (fieldErrors.email) setFieldErrors((prev) => ({ ...prev, email: validateEmail(val) }));
                  }}
                  onBlur={() => {
                    const trimmed = email.trim();
                    setEmail(trimmed);
                    setFieldErrors((prev) => ({ ...prev, email: validateEmail(trimmed) }));
                  }}
                />
                {fieldErrors.email && (
                  <p id="signup-email-error" role="alert" className="text-xs text-[var(--destructive)]">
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
                    minLength={MIN_PASSWORD_LENGTH}
                    maxLength={128}
                    autoComplete="new-password"
                    className="h-11 pr-11"
                    aria-invalid={Boolean(fieldErrors.password)}
                    aria-describedby={fieldErrors.password ? 'signup-password-hint signup-password-error' : 'signup-password-hint'}
                    value={password}
                    onChange={(e) => {
                      const val = e.target.value;
                      setPassword(val);
                      if (fieldErrors.password) setFieldErrors((prev) => ({ ...prev, password: validatePassword(val) }));
                      if (confirmPassword) {
                        setFieldErrors((prev) => ({ ...prev, confirmPassword: validateConfirm(val, confirmPassword) }));
                      }
                    }}
                    onBlur={() => {
                      setCapsLockOn(false);
                      setFieldErrors((prev) => ({ ...prev, password: validatePassword(password) }));
                    }}
                    onKeyDown={(e) => setCapsLockOn(e.getModifierState('CapsLock'))}
                    onKeyUp={(e) => setCapsLockOn(e.getModifierState('CapsLock'))}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide passwords' : 'Show passwords'}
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
                  <p id="signup-password-error" role="alert" className="text-xs text-[var(--destructive)]">
                    {fieldErrors.password}
                  </p>
                )}

                <div id="signup-password-hint" className="space-y-2 text-xs text-muted-foreground">
                  <div className="flex flex-wrap items-center justify-between gap-1">
                    <span>Use at least {MIN_PASSWORD_LENGTH} characters.</span>
                    {password && <span className="font-medium">Strength: {strength.label}</span>}
                  </div>
                  {password && (
                    <div className="h-1 overflow-hidden rounded-full bg-border" aria-hidden="true">
                      <div className={`h-full transition-all ${strength.barClass}`} style={{ width: `${(strength.score / 4) * 100}%` }} />
                    </div>
                  )}
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="confirmPassword">Confirm password</Label>
                <Input
                  ref={confirmRef}
                  id="confirmPassword"
                  name="confirmPassword"
                  type={showPassword ? 'text' : 'password'}
                  required
                  maxLength={128}
                  autoComplete="new-password"
                  className="h-11"
                  aria-invalid={Boolean(fieldErrors.confirmPassword)}
                  aria-describedby={fieldErrors.confirmPassword ? 'signup-confirm-error' : undefined}
                  value={confirmPassword}
                  onChange={(e) => {
                    const val = e.target.value;
                    setConfirmPassword(val);
                    if (fieldErrors.confirmPassword) {
                      setFieldErrors((prev) => ({ ...prev, confirmPassword: validateConfirm(password, val) }));
                    }
                  }}
                  onBlur={() =>
                    setFieldErrors((prev) => ({
                      ...prev,
                      confirmPassword: validateConfirm(password, confirmPassword),
                    }))
                  }
                />
                {fieldErrors.confirmPassword && (
                  <p id="signup-confirm-error" role="alert" className="text-xs text-[var(--destructive)]">
                    {fieldErrors.confirmPassword}
                  </p>
                )}
              </div>

              <Button type="submit" className="h-11 w-full" disabled={submitting}>
                {submitting ? 'Creating account…' : 'Create account'}
                {!submitting && <ArrowRight size={16} aria-hidden="true" />}
              </Button>
            </form>
          </section>
        </div>
      </main>

      <PublicFooter />
    </div>
  );
}
