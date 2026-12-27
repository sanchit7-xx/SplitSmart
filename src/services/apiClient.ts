import { Platform } from 'react-native';

const API_URL = process.env.EXPO_PUBLIC_API_URL;

function normalizeApiBaseUrl(rawUrl: string | undefined): string {
  const trimmed = rawUrl?.trim().replace(/\/+$/, '');
  if (!trimmed) {
    if (typeof __DEV__ !== 'undefined' && !__DEV__) {
      throw new Error(
        'Missing EXPO_PUBLIC_API_URL environment variable in production.'
      );
    }
    return '';
  }
  return trimmed.endsWith('/api') ? trimmed : `${trimmed}/api`;
}

function normalizeApiPath(path: string): string {
  const withLeadingSlash = path.startsWith('/') ? path : `/${path}`;
  return withLeadingSlash.replace(/^\/api(?=\/|$)/, '') || '/';
}

export const API_BASE_URL = normalizeApiBaseUrl(API_URL);

export class ApiError extends Error {
  status: number;
  payload: unknown;

  constructor(message: string, status: number, payload?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.payload = payload;
  }
}

const ACCESS_TOKEN_KEY = 'splitsmart_jwt_access';
const REFRESH_TOKEN_KEY = 'splitsmart_jwt_refresh';

function readStoredToken(key: string): string | null {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStoredToken(key: string, value: string | null) {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return;
  try {
    if (value) {
      window.localStorage.setItem(key, value);
    } else {
      window.localStorage.removeItem(key);
    }
  } catch {
    // Ignore storage quota/privacy mode failures
  }
}

let accessToken: string | null = readStoredToken(ACCESS_TOKEN_KEY);
let refreshToken: string | null = readStoredToken(REFRESH_TOKEN_KEY);

export function setAuthTokens(access: string | null, refresh: string | null) {
  accessToken = access;
  refreshToken = refresh;
  writeStoredToken(ACCESS_TOKEN_KEY, access);
  writeStoredToken(REFRESH_TOKEN_KEY, refresh);
}

export function getAuthTokens() {
  return { accessToken, refreshToken };
}

async function tryRefreshAccessToken(): Promise<string | null> {
  if (!refreshToken) return null;
  try {
    const resp = await fetch(`${API_BASE_URL}/auth/refresh/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh: refreshToken }),
    });
    if (!resp.ok) {
      setAuthTokens(null, null);
      return null;
    }
    const data = (await resp.json()) as { access: string; refresh?: string };
    setAuthTokens(data.access, data.refresh ?? refreshToken);
    return data.access;
  } catch {
    return null;
  }
}

export async function apiRequest<T>(
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
    body?: unknown;
    auth?: boolean;
    retryOn401?: boolean;
  } = {}
): Promise<T> {
  const {
    method = 'GET',
    body,
    auth = true,
    retryOn401 = true,
  } = options;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };

  if (auth && accessToken) {
    headers.Authorization = `Bearer ${accessToken}`;
  }

  const requestUrl = `${API_BASE_URL}${normalizeApiPath(path)}`;

  let response: Response;
  try {
    response = await fetch(requestUrl, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(
      `Unable to reach SplitSmart backend at ${API_BASE_URL}. Please check your connection and try again.`,
      0
    );
  }

  if (response.status === 401 && auth && retryOn401 && refreshToken) {
    const newAccess = await tryRefreshAccessToken();
    if (newAccess) {
      return apiRequest<T>(path, { ...options, retryOn401: false });
    }
  }

  const text = await response.text();
  let parsed: unknown = null;
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = text;
    }
  }

  if (!response.ok) {
    const errObj =
      parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
    const msg =
      (errObj?.message as string | undefined) ||
      (errObj?.detail as string | undefined) ||
      `Request failed with status ${response.status}`;
    throw new ApiError(msg, response.status, parsed);
  }

  return parsed as T;
}
