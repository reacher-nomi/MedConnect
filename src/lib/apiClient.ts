/**
 * The single place in the app where `fetch` is called.
 *
 * Everything else goes through this: it owns the base URL, credentials,
 * CSRF headers, error shaping, and unwrapping Django's `{ success, ... }`
 * envelope. If you find yourself writing `fetch(` anywhere else, that logic
 * belongs here instead.
 */

/**
 * In dev, Vite proxies /api to Django (see vite.config.ts), so the browser
 * sees ONE origin. That makes session cookies first-party and CSRF work
 * without any CORS configuration. In production, nginx does the same thing.
 * Override with VITE_API_BASE_URL only if you really need a split origin.
 */
const BASE = import.meta.env.VITE_API_BASE_URL ?? '/api';

/**
 * Fallback CSRF token for when frontend and backend are on different origins
 * (e.g. GitHub Pages + Render). `document.cookie` only ever exposes cookies
 * belonging to the page's OWN origin — a cookie set by a cross-origin API
 * response is invisible to this page's JS no matter what SameSite/credentials
 * settings are used. The backend also returns the token in the JSON body
 * (see api_csrf, api_login and the register endpoints) specifically so this fallback has something to
 * read. Same-origin deployments never need this — the cookie read below wins.
 */
let csrfTokenMemo: string | null = null;

/** Methods that Django's CSRF middleware considers "unsafe" and will check. */
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS', 'TRACE']);

function getCookie(name: string): string | null {
  const match = document.cookie
    .split('; ')
    .find((row) => row.startsWith(`${name}=`));
  return match ? decodeURIComponent(match.slice(name.length + 1)) : null;
}

/** An HTTP error carrying the status code, so callers can branch on it. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly payload?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }

  get isUnauthorized(): boolean {
    return this.status === 401;
  }

  get isForbidden(): boolean {
    return this.status === 403;
  }
}

/**
 * Fired when any request comes back 401. AuthProvider listens for this and
 * clears the session, so an expired cookie logs the user out everywhere at
 * once instead of leaving half the UI in a stale signed-in state.
 */
export const AUTH_EXPIRED_EVENT = 'medconnect:auth-expired';

export interface ApiOptions extends Omit<RequestInit, 'body'> {
  body?: unknown;
}

/**
 * True when Django refused the request because the CSRF token was wrong or
 * missing. The backend's CSRF_FAILURE_VIEW (medconnect_app/csrf.py) answers
 * those with `{ code: "csrf_failed" }` so we can tell them apart from a normal
 * permission error.
 */
function isCsrfFailure(status: number, data: unknown): boolean {
  return (
    status === 403 &&
    !!data &&
    typeof data === 'object' &&
    (data as { code?: unknown }).code === 'csrf_failed'
  );
}

export async function apiClient<T = unknown>(
  path: string,
  options: ApiOptions = {},
  /** Internal: 1 on the single retry after refreshing a stale CSRF token. */
  attempt = 0,
): Promise<T> {
  const { body, ...rest } = options;
  const method = (rest.method ?? 'GET').toUpperCase();
  const headers = new Headers(rest.headers);

  // FormData must set its own Content-Type — it needs to append the multipart
  // boundary, and setting it manually silently breaks file uploads.
  const isFormData = body instanceof FormData;
  let requestBody: BodyInit | undefined;

  if (isFormData) {
    requestBody = body;
  } else if (body !== undefined) {
    headers.set('Content-Type', 'application/json');
    requestBody = JSON.stringify(body);
  }

  // Django reads the CSRF token from this header and compares it to the cookie.
  // Requires CSRF_COOKIE_HTTPONLY = False in settings.py so JS can read it.
  //
  // Fetching the token here (rather than expecting every caller to remember)
  // means no endpoint can be missed. ensureCsrfCookie issues a GET, which is a
  // safe method, so this cannot recurse.
  if (!SAFE_METHODS.has(method)) {
    await ensureCsrfCookie();
    const token = getCookie('csrftoken') ?? csrfTokenMemo;
    if (token) headers.set('X-CSRFToken', token);
  }

  const response = await fetch(`${BASE}${path}`, {
    ...rest,
    method,
    headers,
    body: requestBody,
    credentials: 'include', // send the session cookie
  });

  if (response.status === 401) {
    window.dispatchEvent(new CustomEvent(AUTH_EXPIRED_EVENT));
  }

  // 204 No Content has no body to parse.
  const data =
    response.status === 204
      ? null
      : await response.json().catch(() => null);

  // Whenever the backend hands us a fresh token (initial /csrf/ call, or a
  // rotation on login), remember it for the cross-origin fallback above.
  if (data && typeof data === 'object' && 'csrfToken' in data) {
    const token = (data as { csrfToken?: unknown }).csrfToken;
    if (typeof token === 'string' && token) csrfTokenMemo = token;
  }

  // The token we sent was stale: Django rotates it on every login, and a
  // cross-origin page cannot see the new cookie. Fetch a fresh token and
  // retry once instead of failing every save until the user reloads.
  if (attempt === 0 && !SAFE_METHODS.has(method) && isCsrfFailure(response.status, data)) {
    csrfTokenMemo = null;
    try {
      await apiClient('/csrf/');
    } catch {
      // Fall through to the retry; it will report the real error.
    }
    return apiClient<T>(path, options, 1);
  }

  if (!response.ok) {
    const message =
      (data as { message?: string } | null)?.message ?? response.statusText;
    throw new ApiError(response.status, message, data);
  }

  // Django returns { success: false, message } with a 200 in a few places.
  // Normalise that to a thrown error so callers only handle one failure mode.
  if (data && typeof data === 'object' && 'success' in data) {
    const envelope = data as { success: boolean; message?: string };
    if (!envelope.success) {
      throw new ApiError(response.status, envelope.message ?? 'Request failed', data);
    }
  }

  return data as T;
}

/**
 * Fetch the CSRF cookie before the first unsafe request.
 *
 * Django only sets `csrftoken` on a response from a view that requested a
 * token. On a pure JSON API no view does that by default, so a fresh visitor
 * has no cookie and their first POST would be rejected with 403. The backend
 * exposes GET /api/csrf/ decorated with @ensure_csrf_cookie for exactly this.
 *
 * Safe to call repeatedly — it returns immediately once the cookie exists.
 */
export async function ensureCsrfCookie(): Promise<void> {
  if (getCookie('csrftoken') || csrfTokenMemo) return;
  try {
    await apiClient('/csrf/'); // response includes csrfToken; the branch in
    // apiClient above stores it in csrfTokenMemo as a side effect.
  } catch {
    // Non-fatal: the request below will surface a clearer error if it matters.
  }
}
