import type { ApiError, AuthResponse } from '@homelink/contracts';

/**
 * API client. The access token lives in memory only; the refresh token is an
 * httpOnly cookie the browser sends to /api/v1/auth. A 401 triggers one
 * silent refresh, then the original request is retried once.
 *
 * "The server refused the session" and "the server could not be reached" are
 * kept apart: only the first one signs the person out.
 */
const BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/$/, '') ?? '';

/** Generous because a sleeping free-tier API can take most of a minute to answer. */
const REFRESH_TIMEOUT_MS = 60_000;

let accessToken: string | null = null;
let sessionUserId: string | null = null;
let refreshing: Promise<AuthResponse | null> | null = null;
let onSessionLost: (() => void) | null = null;

export class ApiRequestError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
  }
}

export function setSession(session: AuthResponse | null) {
  accessToken = session?.accessToken ?? null;
  sessionUserId = session?.user.id ?? null;
}
export function setSessionLostHandler(fn: () => void) {
  onSessionLost = fn;
}

async function raw(path: string, init: RequestInit & { json?: unknown } = {}) {
  const headers = new Headers(init.headers);
  headers.set('X-HL-Client', 'web');
  if (init.json !== undefined) headers.set('Content-Type', 'application/json');
  if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`);
  const { json, ...rest } = init;
  return fetch(`${BASE}${path}`, {
    ...rest,
    headers,
    body: json !== undefined ? JSON.stringify(json) : rest.body,
    credentials: 'include',
  });
}

async function toError(res: Response): Promise<ApiRequestError> {
  let body: ApiError | null = null;
  try {
    body = (await res.json()) as ApiError;
  } catch {
    /* non-JSON error */
  }
  return new ApiRequestError(
    res.status,
    body?.error.code ?? 'http_error',
    body?.error.message ?? `Request failed (${res.status})`,
    body?.error.details,
  );
}

const unreachable = () => new ApiRequestError(0, 'network', 'Cannot reach Home Link. Check your connection.');

/**
 * Refresh tokens work once, so two tabs must not refresh at the same moment:
 * the server would treat the second use as theft and end the session. The
 * lock makes tabs take turns; each then uses the cookie the last one received.
 */
function oneTabAtATime<T>(fn: () => Promise<T>): Promise<T> {
  return navigator.locks ? (navigator.locks.request('hl-refresh', fn) as Promise<T>) : fn();
}

/** Resolves to null if the server refused the session; throws if no answer could be had. */
export function refreshSession(): Promise<AuthResponse | null> {
  refreshing ??= (async () => {
    try {
      return await oneTabAtATime(async () => {
        let res: Response;
        try {
          res = await raw('/api/v1/auth/refresh', { method: 'POST', signal: AbortSignal.timeout(REFRESH_TIMEOUT_MS) });
        } catch {
          throw unreachable();
        }
        if (res.status === 401 || res.status === 403) return null;
        if (!res.ok) throw await toError(res);
        return (await res.json()) as AuthResponse;
      });
    } finally {
      setTimeout(() => (refreshing = null), 0);
    }
  })();
  return refreshing;
}

/** Endpoints where a 401 is the answer itself, not an expired access token. */
const NO_REFRESH = /^\/api\/v1\/auth\/(login|register|refresh|logout|password\/reset|email\/verify\/confirm)/;

export async function api<T>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  let res: Response;
  try {
    res = await raw(path, init);
  } catch {
    throw unreachable();
  }
  if (res.status === 401 && !NO_REFRESH.test(path)) {
    const session = await refreshSession();
    // Another tab may have signed in as someone else: never mix two people's data.
    if (!session || (sessionUserId && session.user.id !== sessionUserId)) {
      setSession(null);
      onSessionLost?.();
      throw await toError(res);
    }
    setSession(session);
    try {
      res = await raw(path, init);
    } catch {
      throw unreachable();
    }
  }
  if (!res.ok) throw await toError(res);
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}
