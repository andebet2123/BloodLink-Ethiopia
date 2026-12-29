import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { apiRequest, clearStoredTokens, setStoredTokens } from '../api/client';
import { Locale } from '../utils/ethiopianCalendar';
import { COPY } from '../i18n/messages';

export interface AuthUser {
  id: string;
  fullName: string;
  email: string | null;
  phone: string;
  role: string;
  facilityId: string | null;
  preferredLocale: string;
  preferredCalendar: string;
  isActive: boolean;
  faydaVerified: boolean;
  avatarUrl?: string | null;
  permissions: string[];
}

export function getDashboardPathForRole(role: string): string {
  switch (role) {
    case 'SUPER_ADMIN':
    case 'SYSTEM_ADMIN':
      return '/dashboard/super-admin';
    case 'ADMIN':
      return '/dashboard/admin';
    case 'HOSPITAL_ADMIN':
    case 'HOSPITAL_STAFF':
      return '/dashboard/hospital';
    case 'BLOOD_BANK_ADMIN':
    case 'BLOOD_BANK_STAFF':
      return '/dashboard/blood-bank';
    case 'MEDICAL_STAFF':
    case 'LAB_TECH':
      return '/dashboard/medical';
    case 'REQUESTER':
      return '/dashboard/requester';
    case 'VOLUNTEER':
      return '/dashboard/volunteer';
    case 'DONOR':
    default:
      return '/dashboard/donor';
  }
}

export type ThemePreference = 'light' | 'dark' | 'system';

interface AppContextValue {
  path: string;
  navigate: (to: string) => void;
  locale: Locale;
  toggleLocale: () => void;
  t: Record<string, string>;
  theme: 'light' | 'dark';
  themePreference: ThemePreference;
  setThemePreference: (pref: ThemePreference) => void;
  toggleTheme: () => void;
  useEthiopian: boolean;
  toggleCalendar: () => void;
  user: AuthUser | null;
  authLoading: boolean;
  loginWithPassword: (identifier: string, password: string, mfaCode?: string) => Promise<AuthUser>;
  loginWithOtp: (phone: string, otp: string) => Promise<AuthUser>;
  loginWithGoogle: (idToken: string, opts?: { role?: string; mfaCode?: string; preferredLocale?: string }) => Promise<AuthUser>;
  registerAccount: (payload: Record<string, unknown>) => Promise<AuthUser>;
  logout: () => Promise<void>;
  refreshSession: () => Promise<void>;
}

const AppContext = createContext<AppContextValue | null>(null);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [path, setPath] = useState<string>(() => window.location.pathname || '/');
  const [locale, setLocale] = useState<Locale>(() => (localStorage.getItem('bl_locale') === 'en' ? 'en' : 'am'));
  const [themePreference, setThemePreferenceState] = useState<ThemePreference>(() => {
    const saved = localStorage.getItem('bl_theme');
    return saved === 'dark' || saved === 'light' || saved === 'system' ? saved : 'system';
  });
  const [systemPrefersDark, setSystemPrefersDark] = useState<boolean>(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-color-scheme: dark)').matches
      : false,
  );
  const theme: 'light' | 'dark' =
    themePreference === 'system' ? (systemPrefersDark ? 'dark' : 'light') : themePreference;
  const [useEthiopian, setUseEthiopian] = useState<boolean>(true);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authLoading, setAuthLoading] = useState<boolean>(true);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return undefined;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e: MediaQueryListEvent) => setSystemPrefersDark(e.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  useEffect(() => {
    document.documentElement.lang = locale;
    localStorage.setItem('bl_locale', locale);
  }, [locale]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('bl_theme', themePreference);
  }, [theme, themePreference]);

  const setThemePreference = useCallback((pref: ThemePreference) => {
    setThemePreferenceState(pref);
  }, []);

  useEffect(() => {
    const onPop = () => setPath(window.location.pathname || '/');
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const navigate = useCallback((to: string) => {
    if (to !== window.location.pathname) {
      window.history.pushState({}, '', to);
    }
    setPath(to);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const refreshSession = useCallback(async () => {
    try {
      const data = await apiRequest<{ user: AuthUser }>('/auth/me');
      setUser(data.user);
    } catch {
      clearStoredTokens();
      setUser(null);
    } finally {
      setAuthLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshSession();
  }, [refreshSession]);

  const loginWithPassword = async (identifier: string, password: string, mfaCode?: string) => {
    const data = await apiRequest('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identifier, password, ...(mfaCode ? { mfaCode } : {}) }),
    });
    setStoredTokens(data.accessToken, data.refreshToken);
    setUser(data.user);
    return data.user as AuthUser;
  };

  const loginWithOtp = async (phone: string, otp: string) => {
    const data = await apiRequest('/auth/otp/verify', {
      method: 'POST',
      body: JSON.stringify({ phone, otp }),
    });
    setStoredTokens(data.accessToken, data.refreshToken);
    setUser(data.user);
    return data.user as AuthUser;
  };

  const loginWithGoogle = async (
    idToken: string,
    opts: { role?: string; mfaCode?: string; preferredLocale?: string } = {},
  ) => {
    const data = await apiRequest('/auth/google', {
      method: 'POST',
      body: JSON.stringify({ idToken, ...opts }),
    });
    setStoredTokens(data.accessToken, data.refreshToken);
    setUser(data.user);
    return data.user as AuthUser;
  };

  const registerAccount = async (payload: Record<string, unknown>) => {
    const data = await apiRequest('/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    setStoredTokens(data.accessToken, data.refreshToken);
    setUser(data.user);
    return data.user as AuthUser;
  };

  const logout = async () => {
    try {
      await apiRequest('/auth/logout', {
        method: 'POST',
        body: JSON.stringify({}),
      });
    } catch {
      // Ignore network failure on logout cleanup
    }
    clearStoredTokens();
    setUser(null);
    navigate('/');
  };

  return (
    <AppContext.Provider
      value={{
        path,
        navigate,
        locale,
        toggleLocale: () => setLocale((l) => (l === 'am' ? 'en' : 'am')),
        t: COPY[locale],
        theme,
        themePreference,
        setThemePreference,
        toggleTheme: () => setThemePreferenceState((v) => (v === 'dark' ? 'light' : 'dark')),
        useEthiopian,
        toggleCalendar: () => setUseEthiopian((v) => !v),
        user,
        authLoading,
        loginWithPassword,
        loginWithOtp,
        loginWithGoogle,
        registerAccount,
        logout,
        refreshSession,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
