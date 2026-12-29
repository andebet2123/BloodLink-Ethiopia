import React, { useEffect, useRef, useState } from 'react';
import { apiRequest } from '../api/client';

declare global {
  interface Window {
    google?: {
      accounts?: {
        id?: {
          initialize: (cfg: {
            client_id: string;
            callback: (resp: { credential?: string }) => void;
            auto_select?: boolean;
            cancel_on_tap_outside?: boolean;
          }) => void;
          renderButton: (el: HTMLElement, opts: Record<string, unknown>) => void;
        };
      };
    };
  }
}

export interface GoogleSignInButtonProps {
  locale?: string;
  text?: 'signin_with' | 'signup_with' | 'continue_with';
  disabled?: boolean;
  onCredential: (idToken: string) => void;
  onError?: (message: string) => void;
}

const GIS_SCRIPT_SRC = 'https://accounts.google.com/gsi/client';

function loadGoogleIdentityScript(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  if (window.google?.accounts?.id) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[src="${GIS_SCRIPT_SRC}"]`) as HTMLScriptElement | null;
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error('Failed to load Google Sign-In script.')), { once: true });
      return;
    }
    const script = document.createElement('script');
    script.src = GIS_SCRIPT_SRC;
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('Failed to load Google Sign-In script.'));
    document.head.appendChild(script);
  });
}

/**
 * Official Google Identity Services (OAuth 2.0 / OIDC) Sign-In button.
 * Uses only the public Client ID — never accesses or exposes GOOGLE_CLIENT_SECRET.
 * Sends the Google-signed ID token to the NestJS backend for cryptographic verification.
 */
export const GoogleSignInButton: React.FC<GoogleSignInButtonProps> = ({
  locale = 'en',
  text = 'continue_with',
  disabled = false,
  onCredential,
  onError,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const envClientId = (
    (import.meta as unknown as { env?: Record<string, string | undefined> }).env?.VITE_GOOGLE_CLIENT_ID || ''
  ).trim();
  const [clientId, setClientId] = useState<string | null>(envClientId || null);
  const [loading, setLoading] = useState<boolean>(!envClientId);
  const [unavailable, setUnavailable] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    if (envClientId) {
      setClientId(envClientId);
      setLoading(false);
      return undefined;
    }
    apiRequest<{ enabled: boolean; clientId: string | null }>('/auth/google/config')
      .then((cfg) => {
        if (cancelled) return;
        if (cfg?.enabled && cfg.clientId) {
          setClientId(cfg.clientId);
        } else {
          setUnavailable(
            locale === 'am'
              ? 'Google Sign-In ገና አልተዋቀረም።'
              : 'Google Sign-In is not configured yet.',
          );
        }
      })
      .catch(() => {
        if (!cancelled) {
          setUnavailable(
            locale === 'am'
              ? 'Google Sign-In አሁን አይገኝም።'
              : 'Google Sign-In is currently unavailable.',
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [envClientId, locale]);

  useEffect(() => {
    let cancelled = false;
    if (!clientId || !containerRef.current || disabled) return undefined;

    loadGoogleIdentityScript()
      .then(() => {
        if (cancelled || !containerRef.current || !window.google?.accounts?.id) return;
        window.google.accounts.id.initialize({
          client_id: clientId,
          callback: (resp) => {
            if (resp?.credential) {
              onCredential(resp.credential);
            } else {
              onError?.(
                locale === 'am'
                  ? 'የGoogle ማረጋገጫ ቶከን አልተገኘም።'
                  : 'Google did not return a valid credential.',
              );
            }
          },
          auto_select: false,
          cancel_on_tap_outside: true,
        });
        containerRef.current.innerHTML = '';
        window.google.accounts.id.renderButton(containerRef.current, {
          theme: 'outline',
          size: 'large',
          type: 'standard',
          shape: 'rectangular',
          text,
          width: Math.min(containerRef.current.offsetWidth || 320, 380),
          locale: locale === 'am' ? 'am' : 'en',
        });
      })
      .catch((err: Error) => {
        if (!cancelled) {
          setUnavailable(err.message);
          onError?.(err.message);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [clientId, disabled, locale, onCredential, onError, text]);

  return (
    <div className="google-auth-block">
      <div className="auth-divider" aria-hidden="true">
        <span>{locale === 'am' ? 'ወይም' : 'OR'}</span>
      </div>
      {clientId && !unavailable ? (
        <div
          ref={containerRef}
          className="google-btn-slot"
          aria-label={locale === 'am' ? 'በGoogle ይቀጥሉ' : 'Continue with Google'}
        />
      ) : (
        <button
          type="button"
          className="btn google-fallback-btn"
          disabled
          title={unavailable || (locale === 'am' ? 'በመጫን ላይ...' : 'Loading...')}
        >
          {loading
            ? (locale === 'am' ? 'በGoogle በመጫን ላይ...' : 'Loading Google Sign-In...')
            : (locale === 'am' ? 'በGoogle ይቀጥሉ (አልተዋቀረም)' : 'Continue with Google (not configured)')}
        </button>
      )}
    </div>
  );
};
