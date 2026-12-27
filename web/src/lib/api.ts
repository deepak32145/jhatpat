import { useAuth } from './auth.ts';
import type { User } from './types.ts';

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

interface Options {
  method?: string;
  body?: unknown;
  headers?: Record<string, string>;
}

async function send(path: string, { method = 'GET', body, headers }: Options, token: string | null): Promise<Response> {
  try {
    return await fetch(`/api${path}`, {
      method,
      headers: {
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'OFFLINE', 'We could not reach the server. Check your connection and try again.');
  }
}

async function read<T>(res: Response): Promise<T> {
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    // Not from our services, for example an error page from a proxy.
  }
  if (res.ok) return data as T;
  const error = (data ?? {}) as { code?: string; message?: string };
  throw new ApiError(res.status, error.code ?? 'UNKNOWN', error.message ?? 'Something went wrong. Please try again.');
}

let refreshing: Promise<string | null> | null = null;

/** Gets a new access token from the refresh cookie. Parallel callers share one request. */
export function refresh(): Promise<string | null> {
  refreshing ??= (async () => {
    try {
      const session = await read<{ accessToken: string; user: User }>(
        await send('/identity/auth/refresh', { method: 'POST' }, null),
      );
      useAuth.getState().signedIn(session.accessToken, session.user);
      return session.accessToken;
    } catch (e) {
      // Only a clear "no" ends the session; a network fault does not.
      if (e instanceof ApiError && e.status === 401) {
        useAuth.getState().signedOut();
        return null;
      }
      throw e;
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}

export async function api<T = void>(path: string, options: Options = {}): Promise<T> {
  const token = useAuth.getState().token;
  let res = await send(path, options, token);
  if (res.status === 401 && token) {
    const next = await refresh();
    if (next) res = await send(path, options, next);
  }
  return read<T>(res);
}

export const messageOf = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');
