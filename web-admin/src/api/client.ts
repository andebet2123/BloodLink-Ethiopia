// BloodLink Ethiopia — Real REST API Client (SEC-07: In-memory access JWT + HttpOnly refresh cookie; NO localStorage tokens!)

export interface ApiError extends Error {
  status?: number;
}

export const API_BASE_URL: string = (
  (import.meta as unknown as { env?: Record<string, string | undefined> }).env?.VITE_API_BASE_URL || '/api/v1'
).replace(/\/+$/, '');

let inMemoryAccessToken: string | null = null;

// One-time cleanup of any legacy tokens stored in localStorage by older builds.
try {
  localStorage.removeItem('bloodlink_access_token');
  localStorage.removeItem('bloodlink_refresh_token');
} catch {
  // Ignore when running outside browser
}

export function getStoredTokens() {
  return {
    accessToken: inMemoryAccessToken,
    refreshToken: null as string | null,
  };
}

export function setStoredTokens(accessToken: string, _refreshToken?: string | null) {
  inMemoryAccessToken = accessToken || null;
}

export function clearStoredTokens() {
  inMemoryAccessToken = null;
}

async function tryRefresh(): Promise<string | null> {
  try {
    const res = await fetch(`${API_BASE_URL}/auth/refresh`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    if (!res.ok) {
      clearStoredTokens();
      return null;
    }
    const data = await res.json();
    inMemoryAccessToken = data.accessToken || null;
    return inMemoryAccessToken;
  } catch {
    return null;
  }
}

export async function apiRequest<T = any>(
  path: string,
  options: RequestInit = {},
  retry = true,
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) || {}),
  };
  if (inMemoryAccessToken) {
    headers.Authorization = `Bearer ${inMemoryAccessToken}`;
  }

  const res = await fetch(`${API_BASE_URL}${path}`, { ...options, headers, credentials: 'include' });
  if (res.status === 401 && retry && !path.startsWith('/auth/login') && !path.startsWith('/auth/otp') && !path.startsWith('/auth/refresh')) {
    const refreshed = await tryRefresh();
    if (refreshed) {
      return apiRequest<T>(path, options, false);
    }
  }

  let data: any = null;
  const text = await res.text();
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { error: text };
    }
  }

  if (!res.ok) {
    const err = new Error(data?.error || data?.message || `Request failed (${res.status})`) as ApiError;
    err.status = res.status;
    throw err;
  }
  return data as T;
}
