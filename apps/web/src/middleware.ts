import { NextResponse, type NextRequest } from 'next/server';

const SESSION_COOKIE_NAMES = ['better-auth.session_token', '__Secure-better-auth.session_token'];
const PUBLIC_EXACT_ROUTES = new Set(['/', '/login', '/signup']);
const PUBLIC_PREFIX_ROUTES = ['/services', '/pricing', '/docs', '/status'];
const PRIVATE_CACHE_HEADERS = { 'Cache-Control': 'private, no-store' };

function isPublicRoute(pathname: string): boolean {
  if (PUBLIC_EXACT_ROUTES.has(pathname)) return true;
  return PUBLIC_PREFIX_ROUTES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

function redirectToLogin(request: NextRequest) {
  const loginUrl = new URL('/login', request.url);
  loginUrl.searchParams.set('next', request.nextUrl.pathname + request.nextUrl.search);
  return NextResponse.redirect(loginUrl, { headers: PRIVATE_CACHE_HEADERS });
}

export async function middleware(request: NextRequest) {
  const pathname = request.nextUrl.pathname.replace(/\/$/, '') || '/';
  if (isPublicRoute(pathname)) return NextResponse.next();

  const sessionCookies = SESSION_COOKIE_NAMES.flatMap((name) => {
    const value = request.cookies.get(name)?.value;
    return value ? [`${name}=${encodeURIComponent(value)}`] : [];
  });
  if (!sessionCookies.length) return redirectToLogin(request);

  const isAdminRoute = pathname === '/admin' || pathname.startsWith('/admin/');
  const authPath = isAdminRoute ? '/api/v1/admin/me' : '/api/v1/users/me';
  const apiOrigin = process.env.INTERNAL_API_ORIGIN ?? `http://127.0.0.1:${process.env.API_PORT ?? '4000'}`;

  try {
    const auth = await fetch(new URL(authPath, apiOrigin), {
      headers: { Cookie: sessionCookies.join('; ') },
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(5_000),
    });
    if (auth.ok) {
      const response = NextResponse.next();
      response.headers.set('Cache-Control', PRIVATE_CACHE_HEADERS['Cache-Control']);
      return response;
    }
    if (auth.status === 401) return redirectToLogin(request);
    if (auth.status === 403) {
      return new NextResponse('Access denied.', { status: 403, headers: PRIVATE_CACHE_HEADERS });
    }
  } catch {
    // Authentication must succeed before the request can reach the page.
  }

  return new NextResponse('Unable to verify your session. Please try again.', {
    status: 503,
    headers: PRIVATE_CACHE_HEADERS,
  });
}

export const config = {
  matcher: ['/((?!api(?:/|$)|_next/static(?:/|$)|_next/image(?:/|$)|favicon\\.ico$).*)'],
};
