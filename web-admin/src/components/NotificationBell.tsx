import React, { useCallback, useEffect, useRef, useState } from 'react';
import { apiRequest } from '../api/client';
import { useApp } from '../context/AppContext';
import { formatDisplayDate } from '../utils/ethiopianCalendar';
import { useToast } from './ToastContext';

interface NotificationRecord {
  id: string;
  kind: string;
  title: string;
  titleAm: string;
  body: string;
  bodyAm: string;
  isRead: boolean;
  sentAt: string;
}

export const NotificationBell: React.FC = () => {
  const { locale, useEthiopian } = useApp();
  const { showToast } = useToast();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<NotificationRecord[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiRequest<{ notifications: NotificationRecord[]; unreadCount: number }>('/notifications');
      setItems(data.notifications || []);
      setUnreadCount(data.unreadCount || 0);
    } catch {
      // Fail quietly during background poll
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    const timer = window.setInterval(load, 30000);
    return () => window.clearInterval(timer);
  }, [load]);

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, []);

  const markRead = async (id: string) => {
    try {
      const wasUnread = items.some((n) => n.id === id && !n.isRead);
      const res = await apiRequest<{ unreadCount?: number }>(`/notifications/${id}/read`, { method: 'PATCH' });
      setItems((prev) => prev.map((n) => (n.id === id ? { ...n, isRead: true } : n)));
      setUnreadCount((prev) =>
        typeof res?.unreadCount === 'number' ? res.unreadCount : (wasUnread ? Math.max(0, prev - 1) : prev),
      );
    } catch (err: any) {
      showToast({ type: 'error', message: err.message });
    }
  };

  const markAllRead = async () => {
    try {
      await apiRequest('/notifications/read-all', { method: 'PATCH' });
      setItems((prev) => prev.map((n) => ({ ...n, isRead: true })));
      setUnreadCount(0);
      showToast({
        type: 'success',
        message: locale === 'am' ? 'ሁሉም ማሳወቂያዎች እንደተነበቡ ተመዝግበዋል።' : 'All notifications marked as read.',
      });
    } catch (err: any) {
      showToast({ type: 'error', message: err.message });
    }
  };

  const ariaLabel = locale === 'am'
    ? `ማሳወቂያዎች (${unreadCount} ያልተነበቡ)`
    : `Notifications (${unreadCount} unread)`;

  return (
    <div className="notif-wrapper" ref={wrapperRef}>
      <button
        type="button"
        className="btn btn-sm notif-bell-btn"
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-haspopup="true"
        onClick={() => {
          setOpen((v) => !v);
          if (!open) load();
        }}
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
          <path d="M13.73 21a2 2 0 0 1-3.46 0" />
        </svg>
        {unreadCount > 0 && (
          <span className="notif-badge" aria-hidden="true">{unreadCount > 99 ? '99+' : unreadCount}</span>
        )}
      </button>

      {open && (
        <section className="notif-drawer card" role="region" aria-label={locale === 'am' ? 'የማሳወቂያ ዝርዝር' : 'Notifications panel'} aria-live="polite">
          <div className="notif-drawer-header">
            <strong>{locale === 'am' ? 'ማሳወቂያዎች' : 'Notifications'} ({unreadCount})</strong>
            {unreadCount > 0 && (
              <button type="button" className="btn btn-ghost btn-sm" onClick={markAllRead}>
                {locale === 'am' ? 'ሁሉንም አንብብ' : 'Mark all read'}
              </button>
            )}
          </div>
          <div className="notif-list">
            {loading && items.length === 0 ? (
              <p className="text-small text-muted" style={{ padding: '0.75rem' }}>
                {locale === 'am' ? 'በመጫን ላይ…' : 'Loading…'}
              </p>
            ) : items.length === 0 ? (
              <p className="text-small text-muted" style={{ padding: '0.75rem', marginBottom: 0 }}>
                {locale === 'am' ? 'ምንም አዲስ ማሳወቂያ የለም።' : 'No notifications yet.'}
              </p>
            ) : (
              items.map((n) => (
                <article key={n.id} className={`notif-item${n.isRead ? '' : ' unread'}`}>
                  <div className="notif-item-head">
                    <strong>{locale === 'am' ? n.titleAm : n.title}</strong>
                    {!n.isRead && (
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => markRead(n.id)}>
                        {locale === 'am' ? 'አንብቤያለሁ' : 'Mark read'}
                      </button>
                    )}
                  </div>
                  <p className="text-small text-muted" style={{ margin: '0.2rem 0' }}>
                    {locale === 'am' ? n.bodyAm : n.body}
                  </p>
                  <time className="text-small text-muted" dateTime={n.sentAt}>
                    {formatDisplayDate(n.sentAt, locale, useEthiopian)}
                  </time>
                </article>
              ))
            )}
          </div>
        </section>
      )}
    </div>
  );
};
