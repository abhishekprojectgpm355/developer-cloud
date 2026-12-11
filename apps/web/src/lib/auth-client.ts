export interface AuthUser {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  createdAt: string;
  updatedAt?: string;
}

export interface MeResponse {
  user: AuthUser;
  session: {
    id: string;
    expiresAt: string;
  };
}

interface ApiErrorBody {
  message?: string;
  code?: string;
}

export interface AuthActionResult {
  ok: boolean;
  error?: string;
  status?: number;
  retryable?: boolean;
}

async function parseError(res: Response, fallback: string): Promise<string> {
  if (res.status === 429) {
    return 'Too many attempts. Please wait a moment and try again.';
  }
  if (res.status === 502 || res.status === 503 || res.status === 504) {
    return 'Authentication service is temporarily unavailable. Please try again.';
  }
  if (res.status >= 500) {
    return 'An unexpected authentication error occurred. Please try again.';
  }
  try {
    const data = (await res.json()) as ApiErrorBody;
    if (data?.message && typeof data.message === 'string') {
      return data.message;
    }
  } catch {
    // ignore JSON parse failure
  }
  if (res.status === 401) return 'Invalid email or password.';
  if (res.status === 403) return 'Access denied.';
  if (res.status === 409) return 'An account with this email already exists.';
  return fallback;
}

export async function signUpWithEmail(input: { name: string; email: string; password: string }): Promise<AuthActionResult> {
  try {
    const res = await fetch('/api/auth/sign-up/email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify(input),
    });
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        retryable: res.status === 429 || res.status >= 500,
        error: await parseError(res, 'Unable to create account.'),
      };
    }
    return { ok: true };
  } catch {
    return {
      ok: false,
      status: 0,
      retryable: true,
      error: 'Unable to reach Developer Cloud. Check your connection and try again.',
    };
  }
}

export async function signInWithEmail(input: { email: string; password: string }): Promise<AuthActionResult> {
  try {
    const res = await fetch('/api/auth/sign-in/email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify(input),
    });
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        retryable: res.status === 429 || res.status >= 500,
        error: await parseError(res, 'Invalid email or password.'),
      };
    }
    return { ok: true };
  } catch {
    return {
      ok: false,
      status: 0,
      retryable: true,
      error: 'Unable to reach Developer Cloud. Check your connection and try again.',
    };
  }
}

export async function signOutSession(): Promise<void> {
  const response = await fetch('/api/auth/sign-out', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify({}),
  });
  if (!response.ok) throw new Error('Could not sign out. Try again.');
}

export async function fetchCurrentUser(): Promise<MeResponse | null> {
  const res = await fetch('/api/v1/users/me', {
    method: 'GET',
    credentials: 'include',
    cache: 'no-store',
  });
  if (!res.ok) {
    return null;
  }
  return (await res.json()) as MeResponse;
}

export async function updateProfileName(name: string): Promise<{ ok: boolean; user?: AuthUser; error?: string }> {
  const res = await fetch('/api/v1/users/me', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify({ name }),
  });
  if (!res.ok) {
    return { ok: false, error: await parseError(res, 'Failed to update profile.') };
  }
  const data = (await res.json()) as { user: AuthUser };
  return { ok: true, user: data.user };
}
