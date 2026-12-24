import { useEffect } from 'react';
import { API_BASE_URL, apiRequest, getStoredTokens } from '../api/client';

/**
 * SEC-07: Subscribes to backend Server-Sent Events (/api/v1/events/stream) using a short-lived
 * single-use opaque ticket from POST /api/v1/events/ticket — NEVER puts JWTs in the URL query string.
 */
export function useLiveEvents(onEvent: (eventType: string) => void) {
  useEffect(() => {
    const { accessToken } = getStoredTokens();
    if (!accessToken || typeof EventSource === 'undefined') return undefined;

    let cancelled = false;
    let es: EventSource | null = null;
    const types = ['request.updated', 'inventory.updated', 'alert.updated', 'payment.updated'];
    const handle = (e: Event) => {
      onEvent(e.type);
    };

    void (async () => {
      try {
        const { ticket } = await apiRequest<{ ticket: string }>('/events/ticket', { method: 'POST' });
        if (cancelled || !ticket) return;
        es = new EventSource(`${API_BASE_URL}/events/stream?ticket=${encodeURIComponent(ticket)}`);
        for (const type of types) {
          es.addEventListener(type, handle);
        }
      } catch {
        // Silently skip live updates if ticket issuance fails (user still has normal polling/refresh)
      }
    })();

    return () => {
      cancelled = true;
      if (es) {
        for (const type of types) {
          es.removeEventListener(type, handle);
        }
        es.close();
      }
    };
  }, [onEvent]);
}
