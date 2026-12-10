const USER_TOKEN_KEY = 'roxen_user_session_v1';
const ADMIN_TOKEN_KEY = 'roxen_admin_session_v1';

let memoryUserToken: string | null = null;
let memoryAdminToken: string | null = null;

export function setUserSessionToken(token: string | null): void {
  memoryUserToken = token;
  if (typeof window !== 'undefined') {
    try {
      if (token) window.sessionStorage.setItem(USER_TOKEN_KEY, token);
      else window.sessionStorage.removeItem(USER_TOKEN_KEY);
    } catch {
      // Ignore storage errors inside restricted webviews
    }
  }
}

export function getUserSessionToken(): string | null {
  if (memoryUserToken) return memoryUserToken;
  if (typeof window !== 'undefined') {
    try {
      memoryUserToken = window.sessionStorage.getItem(USER_TOKEN_KEY);
    } catch {
      return null;
    }
  }
  return memoryUserToken;
}

export function setAdminSessionToken(token: string | null): void {
  memoryAdminToken = token;
  if (typeof window !== 'undefined') {
    try {
      if (token) window.sessionStorage.setItem(ADMIN_TOKEN_KEY, token);
      else window.sessionStorage.removeItem(ADMIN_TOKEN_KEY);
    } catch {
      // Ignore storage errors
    }
  }
}

export function getAdminSessionToken(): string | null {
  if (memoryAdminToken) return memoryAdminToken;
  if (typeof window !== 'undefined') {
    try {
      memoryAdminToken = window.sessionStorage.getItem(ADMIN_TOKEN_KEY);
    } catch {
      return null;
    }
  }
  return memoryAdminToken;
}

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');

function resolveApiUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  if (!API_BASE_URL) return path;
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${API_BASE_URL}${normalizedPath}`;
}

export async function apiRequest<T>(
  path: string,
  options?: {
    method?: string;
    body?: unknown;
    scope?: 'user' | 'admin' | 'public';
  },
): Promise<T> {
  const scope = options?.scope ?? 'user';
  const token =
    scope === 'admin'
      ? getAdminSessionToken()
      : scope === 'user'
        ? getUserSessionToken()
        : null;

  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  if (options?.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(resolveApiUrl(path), {
    method: options?.method || (options?.body !== undefined ? 'POST' : 'GET'),
    headers,
    body: options?.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const text = await res.text();
  let parsed: Record<string, unknown> = {};
  if (text) {
    try {
      parsed = JSON.parse(text) as Record<string, unknown>;
    } catch {
      parsed = { error: text };
    }
  }

  if (!res.ok) {
    const errMsg = typeof parsed.error === 'string' ? parsed.error : `Request failed (${res.status})`;
    throw new Error(errMsg);
  }

  return parsed as T;
}
