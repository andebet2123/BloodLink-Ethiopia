import React, { useState, useEffect } from 'react';
import { getDashboardPathForRole, useApp } from '../context/AppContext';
import { apiRequest } from '../api/client';
import { BrandLogo } from './UiPrimitives';
import { AvatarDisplay } from './AvatarDisplay';
import { useToast } from './ToastContext';

interface NavItem {
  to: string;
  key: string;
}

const PUBLIC_NAV: NavItem[] = [
  { to: '/', key: 'navHome' },
  { to: '/about', key: 'navAbout' },
  { to: '/how-it-works', key: 'navHow' },
  { to: '/donate', key: 'navDonate' },
  { to: '/find-blood', key: 'navFind' },
  { to: '/campaigns', key: 'navCampaigns' },
  { to: '/tools', key: 'navTools' },
  { to: '/contact', key: 'navContact' },
];

export const PublicLayout: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { path, navigate, t, locale, toggleLocale, themePreference, setThemePreference, user, logout } = useApp();
  const { showToast } = useToast();
  const [menuOpen, setMenuOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [settings, setSettings] = useState<any>(null);

  const cycleTheme = () => {
    const next = themePreference === 'light' ? 'dark' : themePreference === 'dark' ? 'system' : 'light';
    setThemePreference(next);
  };

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const handleLogout = async () => {
    await logout();
    showToast({ type: 'info', message: locale === 'am' ? 'በተሳካ ሁኔታ ወጥተዋል።' : 'You have been signed out.' });
  };

  useEffect(() => {
    apiRequest('/public/settings').then(setSettings).catch(() => setSettings(null));
  }, []);

  const handleNav = (e: React.MouseEvent, to: string) => {
    e.preventDefault();
    setMenuOpen(false);
    navigate(to);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', minHeight: '100vh' }}>
      <a href="#main-content" className="skip-link">
        {t.skipToContent}
      </a>

      <header className={`public-header${scrolled ? ' scrolled' : ''}`}>
        <div className="public-header-inner">
          <a href="/" className="brand-link" onClick={(e) => handleNav(e, '/')}>
            <BrandLogo />
            <span>{t.brand}</span>
          </a>

          <nav className="desktop-nav" aria-label="Main navigation">
            {PUBLIC_NAV.map((item) => (
              <a
                key={item.to}
                href={item.to}
                className={`nav-link${path === item.to ? ' active' : ''}`}
                aria-current={path === item.to ? 'page' : undefined}
                onClick={(e) => handleNav(e, item.to)}
              >
                {t[item.key]}
              </a>
            ))}
          </nav>

          <div className="header-actions">
            <button type="button" className="btn btn-ghost btn-sm" onClick={toggleLocale}>
              {locale === 'am' ? 'EN' : 'አማ'}
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm theme-cycle-btn"
              onClick={cycleTheme}
              aria-label={`${t.themeToggle}: ${themePreference}`}
              title={`${t.themeToggle}: ${themePreference}`}
            >
              <span aria-hidden="true">{themePreference === 'light' ? '☀️' : themePreference === 'dark' ? '🌙' : '💻'}</span>
              <span className="theme-cycle-lbl">
                {themePreference === 'light'
                  ? locale === 'am' ? 'ብሩህ' : 'Light'
                  : themePreference === 'dark'
                    ? locale === 'am' ? 'ጨለማ' : 'Dark'
                    : locale === 'am' ? 'ስርዓት' : 'Auto'}
              </span>
            </button>

            <div className="header-auth-desktop" style={{ display: 'flex', gap: '0.5rem' }}>
              {user ? (
                <>
                  <a
                    href={getDashboardPathForRole(user.role)}
                    className="btn btn-primary btn-sm"
                    onClick={(e) => handleNav(e, getDashboardPathForRole(user.role))}
                  >
                    <AvatarDisplay name={user.fullName} avatarUrl={user.avatarUrl} size={22} />
                    <span>{t.navDashboard}</span>
                  </a>
                  <button type="button" className="btn btn-sm" onClick={handleLogout}>
                    {t.navLogout}
                  </button>
                </>
              ) : (
                <>
                  <a href="/login" className="btn btn-sm" onClick={(e) => handleNav(e, '/login')}>
                    {t.navLogin}
                  </a>
                  <a href="/register" className="btn btn-primary btn-sm" onClick={(e) => handleNav(e, '/register')}>
                    {t.navRegister}
                  </a>
                </>
              )}
            </div>

            <button
              type="button"
              className="btn btn-sm mobile-menu-btn"
              aria-expanded={menuOpen}
              aria-label={t.navMenu}
              onClick={() => setMenuOpen((o) => !o)}
            >
              {menuOpen ? '✕' : '☰'}
            </button>
          </div>
        </div>

        <nav className={`mobile-nav-drawer${menuOpen ? ' open' : ''}`} aria-label="Mobile navigation">
          {PUBLIC_NAV.map((item) => (
            <a
              key={item.to}
              href={item.to}
              className={`nav-link${path === item.to ? ' active' : ''}`}
              onClick={(e) => handleNav(e, item.to)}
            >
              {t[item.key]}
            </a>
          ))}
          <hr style={{ border: 0, borderTop: '1px solid var(--border-color)', width: '100%' }} />
          {user ? (
            <>
              <a
                href={getDashboardPathForRole(user.role)}
                className="btn btn-primary"
                onClick={(e) => handleNav(e, getDashboardPathForRole(user.role))}
              >
                {t.navDashboard}
              </a>
              <button type="button" className="btn" onClick={logout}>
                {t.navLogout}
              </button>
            </>
          ) : (
            <div style={{ display: 'flex', gap: '0.5rem' }}>
              <a href="/login" className="btn" style={{ flex: 1 }} onClick={(e) => handleNav(e, '/login')}>
                {t.navLogin}
              </a>
              <a href="/register" className="btn btn-primary" style={{ flex: 1 }} onClick={(e) => handleNav(e, '/register')}>
                {t.navRegister}
              </a>
            </div>
          )}
        </nav>
      </header>

      <main id="main-content" style={{ flex: 1 }}>
        {children}
      </main>

      <footer className="public-footer">
        <div className="container">
          <div className="footer-grid">
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.75rem' }}>
                <BrandLogo />
                <strong style={{ fontSize: '1.15rem', color: '#fff' }}>{t.brand}</strong>
              </div>
              <p style={{ color: '#cbd5e1', fontSize: '0.9rem' }}>{t.tagline}</p>
            </div>
            <div>
              <h3>{t.footerQuick}</h3>
              <ul className="footer-links">
                <li><a href="/" onClick={(e) => handleNav(e, '/')}>{t.navHome}</a></li>
                <li><a href="/about" onClick={(e) => handleNav(e, '/about')}>{t.navAbout}</a></li>
                <li><a href="/how-it-works" onClick={(e) => handleNav(e, '/how-it-works')}>{t.navHow}</a></li>
                <li><a href="/campaigns" onClick={(e) => handleNav(e, '/campaigns')}>{t.navCampaigns}</a></li>
              </ul>
            </div>
            <div>
              <h3>{t.footerSupport}</h3>
              <ul className="footer-links">
                <li><a href="/contact" onClick={(e) => handleNav(e, '/contact')}>{t.navContact}</a></li>
                <li><a href="/privacy" onClick={(e) => handleNav(e, '/privacy')}>{t.privacyPolicy}</a></li>
                <li><a href="/terms" onClick={(e) => handleNav(e, '/terms')}>{t.terms}</a></li>
                <li><a href="/accessibility" onClick={(e) => handleNav(e, '/accessibility')}>{t.accessibility}</a></li>
              </ul>
            </div>
            <div>
              <h3>{t.footerContact}</h3>
              <ul className="footer-links">
                <li>{settings?.contactEmail || 'lovemory484@gmail.com'}</li>
                <li>{settings?.contactPhone || '+251 933253406'}</li>
                <li>Emergency Hotline: {settings?.emergencyHotline || '907'}</li>
                <li>{locale === 'am' ? (settings?.addressAm || 'አዲስ አበባ፣ ኢትዮጵያ') : (settings?.address || 'Addis Ababa, Ethiopia')}</li>
              </ul>
            </div>
          </div>

          <div className="footer-bottom">
            <span>{t.copyright}</span>
            <button
              type="button"
              className="btn btn-sm"
              style={{ background: 'transparent', color: '#fff', borderColor: 'rgba(255,255,255,0.3)' }}
              onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
            >
              ↑ {t.backToTop}
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
};
