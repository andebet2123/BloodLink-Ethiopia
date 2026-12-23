import React, { useEffect, useState, useCallback, useMemo } from 'react';
import { useApp } from '../context/AppContext';
import { apiRequest } from '../api/client';
import { formatDisplayDate } from '../utils/ethiopianCalendar';
import { BrandLogo, EmptyState, ErrorState, LoadingState, StatusBadge } from '../components/UiPrimitives';
import { NotificationBell } from '../components/NotificationBell';
import { AvatarDisplay } from '../components/AvatarDisplay';
import { useToast } from '../components/ToastContext';
import { PaginationBar, TableToolbar } from '../components/DataTableControls';
import { AuditModule, DonorModule, ProfileModule, ReportsModule } from './DashboardExtraModules';
import { AlertCenterModule, EnterpriseOverviewModule, PaymentsModule } from './EnterpriseModules';

interface NavTab {
  id: string;
  labelEn: string;
  labelAm: string;
}

const PAGE_SIZE = 6;

function getTabsForRole(role: string): NavTab[] {
  switch (role) {
    case 'SUPER_ADMIN':
    case 'SYSTEM_ADMIN':
      return [
        { id: 'overview', labelEn: 'Overview & Analytics', labelAm: 'አጠቃላይ እይታ' },
        { id: 'alerts', labelEn: 'Alert Center', labelAm: 'የማንቂያ ማዕከል' },
        { id: 'payments', labelEn: 'Payments (Sandbox)', labelAm: 'ክፍያዎች (Sandbox)' },
        { id: 'reports', labelEn: 'Reports & Export', labelAm: 'ሪፖርቶች እና ማውረጃ' },
        { id: 'users', labelEn: 'Users & Roles', labelAm: 'ተጠቃሚዎች እና ሚናዎች' },
        { id: 'facilities', labelEn: 'Facilities', labelAm: 'ተቋማት' },
        { id: 'requests', labelEn: 'Blood Requests', labelAm: 'የደም ጥያቄዎች' },
        { id: 'inventory', labelEn: 'FEFO Inventory', labelAm: 'FEFO ክምችት' },
        { id: 'campaigns', labelEn: 'Campaigns', labelAm: 'ዘመቻዎች' },
        { id: 'rules', labelEn: 'Eligibility Rules', labelAm: 'የብቁነት ህጎች' },
        { id: 'messages', labelEn: 'Contact Inbox', labelAm: 'የመልእክት ሳጥን' },
        { id: 'settings', labelEn: 'System Settings', labelAm: 'የስርዓት ቅንብሮች' },
        { id: 'audit', labelEn: 'Audit Logs', labelAm: 'የኦዲት መዝገብ' },
        { id: 'profile', labelEn: 'Profile & Password', labelAm: 'መገለጫ እና የይለፍ ቃል' },
      ];
    case 'ADMIN':
      return [
        { id: 'overview', labelEn: 'Overview & Analytics', labelAm: 'አጠቃላይ እይታ' },
        { id: 'alerts', labelEn: 'Alert Center', labelAm: 'የማንቂያ ማዕከል' },
        { id: 'payments', labelEn: 'Payments (Sandbox)', labelAm: 'ክፍያዎች (Sandbox)' },
        { id: 'reports', labelEn: 'Reports & Export', labelAm: 'ሪፖርቶች እና ማውረጃ' },
        { id: 'users', labelEn: 'Users', labelAm: 'ተጠቃሚዎች' },
        { id: 'requests', labelEn: 'Blood Requests', labelAm: 'የደም ጥያቄዎች' },
        { id: 'inventory', labelEn: 'Inventory', labelAm: 'ክምችት' },
        { id: 'campaigns', labelEn: 'Campaigns', labelAm: 'ዘመቻዎች' },
        { id: 'messages', labelEn: 'Contact Inbox', labelAm: 'የመልእክት ሳጥን' },
        { id: 'audit', labelEn: 'Audit Logs', labelAm: 'የኦዲት መዝገብ' },
        { id: 'profile', labelEn: 'Profile & Password', labelAm: 'መገለጫ እና የይለፍ ቃል' },
      ];
    case 'HOSPITAL_ADMIN':
    case 'HOSPITAL_STAFF':
      return [
        { id: 'overview', labelEn: 'Overview & Analytics', labelAm: 'አጠቃላይ እይታ' },
        { id: 'alerts', labelEn: 'Alert Center', labelAm: 'የማንቂያ ማዕከል' },
        { id: 'reports', labelEn: 'Reports & Export', labelAm: 'ሪፖርቶች እና ማውረጃ' },
        { id: 'requests', labelEn: 'Hospital Requests', labelAm: 'የሆስፒታል ጥያቄዎች' },
        { id: 'inventory', labelEn: 'Available Stock', labelAm: 'ዝግጁ ክምችት' },
        { id: 'facilities', labelEn: 'Facilities', labelAm: 'ተቋማት' },
        { id: 'profile', labelEn: 'Profile & Password', labelAm: 'መገለጫ እና የይለፍ ቃል' },
      ];
    case 'BLOOD_BANK_ADMIN':
    case 'BLOOD_BANK_STAFF':
      return [
        { id: 'overview', labelEn: 'Overview & Analytics', labelAm: 'አጠቃላይ እይታ' },
        { id: 'alerts', labelEn: 'Alert Center', labelAm: 'የማንቂያ ማዕከል' },
        { id: 'reports', labelEn: 'Reports & Export', labelAm: 'ሪፖርቶች እና ማውረጃ' },
        { id: 'inventory', labelEn: 'FEFO Inventory', labelAm: 'FEFO ክምችት' },
        { id: 'requests', labelEn: 'Requests & Match', labelAm: 'ጥያቄዎች እና ማዛመድ' },
        { id: 'campaigns', labelEn: 'Mobile Drives', labelAm: 'ሞባይል ዘመቻዎች' },
        { id: 'rules', labelEn: 'Eligibility Rules', labelAm: 'የብቁነት ህጎች' },
        { id: 'audit', labelEn: 'Audit Logs', labelAm: 'የኦዲት መዝገብ' },
        { id: 'profile', labelEn: 'Profile & Password', labelAm: 'መገለጫ እና የይለፍ ቃል' },
      ];
    case 'MEDICAL_STAFF':
    case 'LAB_TECH':
      return [
        { id: 'overview', labelEn: 'Overview & Charts', labelAm: 'አጠቃላይ እይታ' },
        { id: 'inventory', labelEn: 'Lab TTI & Units', labelAm: 'ላብ TTI እና ዩኒቶች' },
        { id: 'campaigns', labelEn: 'Drives', labelAm: 'ዘመቻዎች' },
        { id: 'profile', labelEn: 'Profile & Password', labelAm: 'መገለጫ እና የይለፍ ቃል' },
      ];
    case 'REQUESTER':
      return [
        { id: 'overview', labelEn: 'Overview', labelAm: 'አጠቃላይ እይታ' },
        { id: 'requests', labelEn: 'My Blood Requests', labelAm: 'የደም ጥያቄዎቼ' },
        { id: 'profile', labelEn: 'Profile & Password', labelAm: 'መገለጫ እና የይለፍ ቃል' },
      ];
    case 'VOLUNTEER':
      return [
        { id: 'overview', labelEn: 'Overview', labelAm: 'አጠቃላይ እይታ' },
        { id: 'volunteer', labelEn: 'My Campaigns', labelAm: 'ዘመቻዎቼ' },
        { id: 'campaigns', labelEn: 'Browse Drives', labelAm: 'ዘመቻዎችን እይ' },
        { id: 'payments', labelEn: 'Support (Sandbox)', labelAm: 'ድጋፍ (Sandbox)' },
        { id: 'profile', labelEn: 'Profile & Password', labelAm: 'መገለጫ እና የይለፍ ቃል' },
      ];
    case 'DONOR':
    default:
      return [
        { id: 'donor', labelEn: 'Donor Portal', labelAm: 'የለጋሽ ፖርታል' },
        { id: 'campaigns', labelEn: 'Drives & Events', labelAm: 'ዘመቻዎች' },
        { id: 'profile', labelEn: 'Profile & Password', labelAm: 'መገለጫ እና የይለፍ ቃል' },
      ];
  }
}

export const RoleDashboard: React.FC = () => {
  const { user, logout, locale, toggleLocale, themePreference, setThemePreference, useEthiopian, toggleCalendar, t, refreshSession } = useApp();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const tabs = getTabsForRole(user?.role || 'DONOR');
  const [activeTab, setActiveTab] = useState<string>(tabs[0].id);

  useEffect(() => {
    if (user && !tabs.some((tab) => tab.id === activeTab)) {
      setActiveTab(tabs[0].id);
    }
  }, [user?.role]);

  if (!user) return null;
  const currentTabObj = tabs.find((x) => x.id === activeTab) || tabs[0];

  return (
    <div className={`dash-shell${collapsed ? ' collapsed' : ''}`}>
      <aside className={`dash-sidebar${sidebarOpen ? ' open' : ''}${collapsed ? ' collapsed' : ''}`} aria-label="Dashboard navigation">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <BrandLogo />
            <strong className="dash-brand-text" style={{ color: 'var(--color-navy)' }}>{t.brand}</strong>
          </div>
          <button type="button" className="btn btn-sm dash-sidebar-toggle" onClick={() => setSidebarOpen(false)}>✕</button>
          <button
            type="button"
            className="btn btn-ghost btn-sm collapse-btn"
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            onClick={() => setCollapsed((c) => !c)}
          >
            {collapsed ? '»' : '«'}
          </button>
        </div>

        <button
          type="button"
          onClick={() => { setActiveTab('profile'); setSidebarOpen(false); }}
          style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', padding: '0.7rem', borderRadius: 'var(--radius-md)', background: 'var(--bg-subtle)', border: 'none', textAlign: 'left', cursor: 'pointer', color: 'inherit', width: '100%', justifyContent: collapsed ? 'center' : 'flex-start' }}
        >
          <AvatarDisplay name={user.fullName} avatarUrl={user.avatarUrl} size={38} />
          <div className="dash-user-meta" style={{ minWidth: 0 }}>
            <div style={{ fontWeight: 700, fontSize: '0.9rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{user.fullName}</div>
            <div className="text-small text-muted">{user.role.replace(/_/g, ' ')}</div>
          </div>
        </button>

        <nav className="dash-nav" style={{ width: '100%' }}>
          {tabs.map((tab) => {
            const label = locale === 'am' ? tab.labelAm : tab.labelEn;
            const icon = (
              {
                overview: '◫',
                alerts: '⚠',
                payments: '◈',
                reports: '▤',
                users: '◎',
                facilities: '⊞',
                requests: '✚',
                inventory: '⬡',
                campaigns: '⚑',
                rules: '☑',
                messages: '✉',
                settings: '⚙',
                audit: '≡',
                profile: '◉',
                donor: '♥',
                volunteer: '★',
              } as Record<string, string>
            )[tab.id] || '•';
            return (
              <button
                key={tab.id}
                type="button"
                title={label}
                aria-label={label}
                className={`dash-nav-btn${activeTab === tab.id ? ' active' : ''}`}
                onClick={() => { setActiveTab(tab.id); setSidebarOpen(false); }}
              >
                <span aria-hidden="true" style={{ fontSize: '1rem', width: 20, textAlign: 'center', flexShrink: 0 }}>{icon}</span>
                <span className="dash-nav-label">{label}</span>
              </button>
            );
          })}
        </nav>

        <div style={{ marginTop: 'auto', width: '100%' }}>
          <button type="button" className="btn btn-danger" style={{ width: '100%' }} onClick={logout} title={t.navLogout}>
            <span aria-hidden="true">↪</span>
            <span className="dash-nav-label">{t.navLogout}</span>
          </button>
        </div>
      </aside>

      <div className="dash-main">
        <header className="dash-topbar">
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
            <button type="button" className="btn btn-sm dash-sidebar-toggle" onClick={() => setSidebarOpen(true)} aria-label={t.navMenu}>
              ☰
            </button>
            <nav className="breadcrumbs" aria-label="Breadcrumb">
              <span>{t.navDashboard}</span>
              <span aria-hidden="true">/</span>
              <strong style={{ color: 'var(--text-primary)' }}>{locale === 'am' ? currentTabObj.labelAm : currentTabObj.labelEn}</strong>
            </nav>
          </div>
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
            <NotificationBell />
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setActiveTab('profile')} aria-label="Open profile">
              <AvatarDisplay name={user.fullName} avatarUrl={user.avatarUrl} size={30} />
            </button>
            <button type="button" className={`btn btn-sm${useEthiopian ? ' btn-primary' : ''}`} onClick={toggleCalendar}>
              {t.calendarLabel}
            </button>
            <button type="button" className="btn btn-sm" onClick={toggleLocale}>{locale === 'am' ? 'EN' : 'አማ'}</button>
            <div className="theme-seg" role="group" aria-label="Theme mode">
              {(['light', 'dark', 'system'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  className={themePreference === mode ? 'active' : ''}
                  onClick={() => setThemePreference(mode)}
                  aria-pressed={themePreference === mode}
                  title={`Theme: ${mode}`}
                >
                  {mode === 'light' ? '☀' : mode === 'dark' ? '☾' : 'Auto'}
                </button>
              ))}
            </div>
          </div>
        </header>

        <main className="dash-content">
          {activeTab === 'overview' && <EnterpriseOverviewModule />}
          {activeTab === 'alerts' && <AlertCenterModule role={user.role} />}
          {activeTab === 'payments' && <PaymentsModule role={user.role} />}
          {activeTab === 'reports' && <ReportsModule role={user.role} />}
          {activeTab === 'requests' && <RequestsModule role={user.role} />}
          {activeTab === 'inventory' && <InventoryModule role={user.role} />}
          {activeTab === 'campaigns' && <CampaignsModule role={user.role} />}
          {activeTab === 'users' && <UsersModule role={user.role} />}
          {activeTab === 'facilities' && <FacilitiesModule role={user.role} />}
          {activeTab === 'messages' && <MessagesModule />}
          {activeTab === 'settings' && <SettingsModule />}
          {activeTab === 'audit' && <AuditModule />}
          {activeTab === 'rules' && <RulesModule role={user.role} />}
          {activeTab === 'donor' && <DonorModule />}
          {activeTab === 'volunteer' && <VolunteerModule />}
          {activeTab === 'profile' && <ProfileModule onUpdated={refreshSession} />}
        </main>
      </div>
    </div>
  );
};



// ============================================================================
// 2. REQUESTS (Search, Sort, Pagination + Match + Toast)
// ============================================================================
const RequestsModule: React.FC<{ role: string }> = ({ role }) => {
  const { locale, useEthiopian, t } = useApp();
  const { showToast } = useToast();
  const [requests, setRequests] = useState<any[]>([]);
  const [query, setQuery] = useState('');
  const [sortBy, setSortBy] = useState('urgency');
  const [page, setPage] = useState(1);
  const [matchResult, setMatchResult] = useState<any>(null);
  const [form, setForm] = useState({ urgency: 'URGENT', bloodType: 'O-', componentType: 'RBC', unitsRequested: 1, patientRefCode: '', wardLabel: 'Emergency' });
  const [error, setError] = useState<string | null>(null);
  const canCreate = ['SUPER_ADMIN', 'SYSTEM_ADMIN', 'HOSPITAL_ADMIN', 'HOSPITAL_STAFF', 'REQUESTER'].includes(role);
  const canMatch = ['SUPER_ADMIN', 'SYSTEM_ADMIN', 'ADMIN', 'BLOOD_BANK_ADMIN'].includes(role);

  const load = useCallback(() => {
    apiRequest('/requests').then((d) => setRequests(d.requests || [])).catch((e) => setError(e.message));
  }, []);
  useEffect(() => { load(); }, [load]);

  const filtered = useMemo(() => {
    const rank: Record<string, number> = { CRITICAL: 1, URGENT: 2, ROUTINE: 3 };
    return requests
      .filter((r) => `${r.requestCode} ${r.bloodType} ${r.urgency} ${r.patientRefCode} ${r.status}`.toLowerCase().includes(query.toLowerCase()))
      .sort((a, b) => sortBy === 'urgency'
        ? (rank[a.urgency] || 9) - (rank[b.urgency] || 9)
        : new Date(a.neededBy).getTime() - new Date(b.neededBy).getTime());
  }, [requests, query, sortBy]);
  const paged = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setError(null);
    try {
      await apiRequest('/requests', { method: 'POST', body: JSON.stringify(form) });
      showToast({ type: 'success', message: locale === 'am' ? 'የደም ጥያቄው ተመዝግቧል፤ ማሳወቂያም ተልኳል።' : 'Blood request created and alert notifications emitted.' });
      setForm({ ...form, patientRefCode: '' });
      load();
    } catch (err: any) { setError(err.message); showToast({ type: 'error', message: err.message }); }
  };

  const runMatch = async (id: string) => {
    setError(null);
    try {
      const res = await apiRequest(`/requests/${id}/match`, { method: 'POST' });
      setMatchResult(res);
      showToast({ type: 'info', message: `Matched ${res.availableUnitsFefo?.length ?? 0} FEFO unit(s) across ${res.waves?.length ?? 0} wave(s).` });
    } catch (err: any) { setError(err.message); }
  };

  return (
    <>
      <div className="alert alert-info">{t.privacyBanner}</div>
      {error && <ErrorState message={error} />}

      {canCreate && (
        <form className="card" style={{ marginBottom: '1.25rem' }} onSubmit={submit}>
          <h3>{locale === 'am' ? 'አዲስ የደም ጥያቄ' : 'Submit Blood Request'}</h3>
          <div className="grid-4">
            <select className="select" value={form.urgency} onChange={(e) => setForm({ ...form, urgency: e.target.value })}>
              <option value="CRITICAL">CRITICAL</option><option value="URGENT">URGENT</option><option value="ROUTINE">ROUTINE</option>
            </select>
            <select className="select" value={form.bloodType} onChange={(e) => setForm({ ...form, bloodType: e.target.value })}>
              {['O-', 'O+', 'A-', 'A+', 'B-', 'B+', 'AB-', 'AB+'].map((bt) => <option key={bt}>{bt}</option>)}
            </select>
            <input className="input" type="number" min={1} max={20} value={form.unitsRequested} onChange={(e) => setForm({ ...form, unitsRequested: Number(e.target.value) })} />
            <input className="input" placeholder="patientRefCode (NO name!)" value={form.patientRefCode} onChange={(e) => setForm({ ...form, patientRefCode: e.target.value })} required />
          </div>
          <button type="submit" className="btn btn-primary btn-sm" style={{ marginTop: '0.75rem' }}>Submit Request</button>
        </form>
      )}

      <div className="card">
        <TableToolbar
          locale={locale}
          query={query}
          onQueryChange={(v) => { setQuery(v); setPage(1); }}
          sortBy={sortBy}
          onSortChange={setSortBy}
          sortOptions={[
            { value: 'urgency', label: locale === 'am' ? 'በአስቸኳይነት' : 'Sort: Urgency' },
            { value: 'neededBy', label: locale === 'am' ? 'በሚያስፈልግበት ቀን' : 'Sort: Needed By' },
          ]}
        />
        <div className="table-wrap">
          {paged.length === 0 ? <EmptyState title="No matching blood requests" /> : (
            <table>
              <thead><tr><th>Code</th><th>Urgency</th><th>Type</th><th>Patient Ref</th><th>Needed</th><th>Progress</th>{canMatch && <th>Action</th>}</tr></thead>
              <tbody>
                {paged.map((r) => (
                  <tr key={r.id}>
                    <td><strong>{r.requestCode}</strong></td>
                    <td><StatusBadge value={r.urgency} /></td>
                    <td>{r.bloodType} • {r.componentType}</td>
                    <td><code>{r.patientRefCode}</code></td>
                    <td>{formatDisplayDate(r.neededBy, locale, useEthiopian)}</td>
                    <td style={{ minWidth: 140 }}>
                      <small>{r.unitsReserved + r.unitsIssued}/{r.unitsRequested} ({r.progressPercent}%)</small>
                      <div className="progress-track"><div className="progress-fill" style={{ width: `${r.progressPercent}%` }} /></div>
                    </td>
                    {canMatch && (
                      <td><button type="button" className="btn btn-sm btn-outline-primary" onClick={() => runMatch(r.id)}>Match</button></td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
        <PaginationBar page={page} pageSize={PAGE_SIZE} total={filtered.length} onPageChange={setPage} locale={locale} />
      </div>

      {matchResult && (
        <div className="card" style={{ marginTop: '1rem' }}>
          <h3>Matching Result — Radius {matchResult.radiusKm} km ({matchResult.areaType})</h3>
          <p className="text-small text-muted">
            Anti-fatigue 72h applied: <strong>{String(matchResult.antiFatigueApplied)}</strong> • Compatible FEFO Units: <strong>{matchResult.availableUnitsFefo?.length ?? 0}</strong> • Waves: <strong>{matchResult.waves?.length ?? 0}</strong>
          </p>
          <p className="text-small">Privacy-safe preview: <em>{matchResult.notificationPreview?.title}</em> — {matchResult.notificationPreview?.body}</p>
        </div>
      )}
    </>
  );
};

// ============================================================================
// 3. INVENTORY FEFO & LAB TTI (Search, Sort, Pagination)
// ============================================================================
const InventoryModule: React.FC<{ role: string }> = ({ role }) => {
  const { locale, useEthiopian, t } = useApp();
  const { showToast } = useToast();
  const [units, setUnits] = useState<any[]>([]);
  const [alerts, setAlerts] = useState<any[]>([]);
  const [query, setQuery] = useState('');
  const [sortBy, setSortBy] = useState('expiry');
  const [page, setPage] = useState(1);
  const [bloodType, setBloodType] = useState('O-');
  const [componentType, setComponentType] = useState('RBC');
  const [error, setError] = useState<string | null>(null);
  const canCollect = ['SUPER_ADMIN', 'SYSTEM_ADMIN', 'BLOOD_BANK_ADMIN', 'BLOOD_BANK_STAFF', 'MEDICAL_STAFF'].includes(role);
  const canTti = ['SUPER_ADMIN', 'SYSTEM_ADMIN', 'MEDICAL_STAFF', 'LAB_TECH'].includes(role);

  const load = useCallback(() => {
    Promise.all([apiRequest('/inventory/units'), apiRequest('/inventory/alerts/expiring')])
      .then(([u, a]) => { setUnits(u.allUnits || []); setAlerts(a.alerts || []); })
      .catch((e) => setError(e.message));
  }, []);
  useEffect(() => { load(); }, [load]);

  const filtered = useMemo(() => (
    units
      .filter((u) => `${u.unitCode} ${u.bloodType} ${u.componentType} ${u.status}`.toLowerCase().includes(query.toLowerCase()))
      .sort((a, b) => sortBy === 'expiry'
        ? new Date(a.expiresAt).getTime() - new Date(b.expiresAt).getTime()
        : String(a.bloodType).localeCompare(String(b.bloodType)))
  ), [units, query, sortBy]);
  const paged = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const collect = async () => {
    setError(null);
    try {
      await apiRequest('/inventory/units', { method: 'POST', body: JSON.stringify({ bloodType, componentType }) });
      showToast({ type: 'success', message: 'Unit collected in COLLECTED status.' });
      load();
    } catch (e: any) { setError(e.message); showToast({ type: 'error', message: e.message }); }
  };

  const recordTti = async (id: string, reactive: boolean) => {
    setError(null);
    try {
      const res = await apiRequest(`/inventory/units/${id}/tti`, {
        method: 'POST',
        body: JSON.stringify({ hiv: reactive ? 'REACTIVE' : 'NEGATIVE', hbv: 'NEGATIVE', hcv: 'NEGATIVE', syphilis: 'NEGATIVE' }),
      });
      showToast({
        type: res.privateCounselingRequired ? 'warning' : 'success',
        message: res.privateCounselingRequired
          ? 'Unit discarded safely. Confidential counseling notice queued.'
          : 'All-negative TTI recorded — unit released to AVAILABLE.',
      });
      load();
    } catch (e: any) { setError(e.message); showToast({ type: 'error', message: e.message }); }
  };

  return (
    <>
      <div className="alert alert-warning">{t.ttiNotice}</div>
      {error && <ErrorState message={error} />}

      {canCollect && (
        <div className="card" style={{ marginBottom: '1.25rem', display: 'flex', gap: '0.75rem', flexWrap: 'wrap', alignItems: 'center' }}>
          <select className="select" style={{ width: 120 }} value={bloodType} onChange={(e) => setBloodType(e.target.value)}>
            {['O-', 'O+', 'A-', 'A+', 'B-', 'B+', 'AB-', 'AB+'].map((bt) => <option key={bt}>{bt}</option>)}
          </select>
          <select className="select" style={{ width: 160 }} value={componentType} onChange={(e) => setComponentType(e.target.value)}>
            {['RBC', 'WHOLE_BLOOD', 'PLATELETS', 'PLASMA'].map((ct) => <option key={ct}>{ct}</option>)}
          </select>
          <button type="button" className="btn btn-primary btn-sm" onClick={collect}>+ Collect Unit</button>
          <span className="text-small text-muted">Active Expiry Alerts: <strong>{alerts.length}</strong></span>
        </div>
      )}

      <div className="card">
        <TableToolbar
          locale={locale}
          query={query}
          onQueryChange={(v) => { setQuery(v); setPage(1); }}
          sortBy={sortBy}
          onSortChange={setSortBy}
          sortOptions={[
            { value: 'expiry', label: locale === 'am' ? 'FEFO (ቀድሞ የሚያልቅ)' : 'FEFO (Earliest Expiry)' },
            { value: 'type', label: locale === 'am' ? 'በደም አይነት' : 'Sort: Blood Type' },
          ]}
        />
        <div className="table-wrap">
          <table>
            <thead><tr><th>Unit</th><th>Type</th><th>Status</th><th>TTI</th><th>Expires</th>{canTti && <th>Lab TTI</th>}</tr></thead>
            <tbody>
              {paged.map((u) => (
                <tr key={u.id}>
                  <td><strong>{u.unitCode}</strong></td>
                  <td>{u.bloodType} • {u.componentType}</td>
                  <td><StatusBadge value={u.status} /></td>
                  <td><StatusBadge value={u.ttiOverallStatus} /></td>
                  <td>{formatDisplayDate(u.expiresAt, locale, useEthiopian)}</td>
                  {canTti && (
                    <td>
                      {u.status === 'QUARANTINE' && (
                        <div style={{ display: 'flex', gap: '0.35rem' }}>
                          <button type="button" className="btn btn-sm" onClick={() => recordTti(u.id, false)}>All NEG</button>
                          <button type="button" className="btn btn-sm btn-danger" onClick={() => recordTti(u.id, true)}>REACTIVE</button>
                        </div>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <PaginationBar page={page} pageSize={PAGE_SIZE} total={filtered.length} onPageChange={setPage} locale={locale} />
      </div>
    </>
  );
};

// ============================================================================
// 4. CAMPAIGNS / MOBILE DRIVES (Search + Pagination)
// ============================================================================
const CampaignsModule: React.FC<{ role: string }> = ({ role }) => {
  const { locale, useEthiopian } = useApp();
  const { showToast } = useToast();
  const [drives, setDrives] = useState<any[]>([]);
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [form, setForm] = useState({ title: '', venue: '', areaType: 'URBAN', capacity: 80 });
  const [error, setError] = useState<string | null>(null);
  const canCreate = ['SUPER_ADMIN', 'SYSTEM_ADMIN', 'ADMIN', 'BLOOD_BANK_ADMIN'].includes(role);

  const load = useCallback(() => {
    apiRequest('/drives').then((d) => setDrives(d.drives || [])).catch((e) => setError(e.message));
  }, []);
  useEffect(() => { load(); }, [load]);

  const filtered = drives.filter((d) => `${d.title} ${d.titleAm} ${d.venue} ${d.areaType}`.toLowerCase().includes(query.toLowerCase()));
  const paged = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const create = async (e: React.FormEvent) => {
    e.preventDefault(); setError(null);
    try {
      await apiRequest('/drives', { method: 'POST', body: JSON.stringify(form) });
      showToast({ type: 'success', message: 'Mobile drive created.' });
      setForm({ title: '', venue: '', areaType: 'URBAN', capacity: 80 });
      load();
    } catch (err: any) { setError(err.message); }
  };

  const volunteer = async (id: string) => {
    setError(null);
    try {
      await apiRequest(`/campaigns/${id}/volunteer`, { method: 'POST', body: JSON.stringify({ roleNote: 'Event Support' }) });
      showToast({ type: 'success', message: locale === 'am' ? 'በፈቃደኝነት ተመዝግበዋል!' : 'Registered for campaign!' });
      load();
    } catch (err: any) { setError(err.message); }
  };

  return (
    <>
      {error && <ErrorState message={error} />}
      {canCreate && (
        <form className="card" style={{ marginBottom: '1.25rem' }} onSubmit={create}>
          <h3>Create Mobile Drive / Campaign</h3>
          <div className="grid-4">
            <input className="input" placeholder="Title" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} required />
            <input className="input" placeholder="Venue" value={form.venue} onChange={(e) => setForm({ ...form, venue: e.target.value })} required />
            <select className="select" value={form.areaType} onChange={(e) => setForm({ ...form, areaType: e.target.value })}><option value="URBAN">URBAN (10 km)</option><option value="RURAL">RURAL (50 km)</option></select>
            <input className="input" type="number" min={10} value={form.capacity} onChange={(e) => setForm({ ...form, capacity: Number(e.target.value) })} />
          </div>
          <button type="submit" className="btn btn-primary btn-sm" style={{ marginTop: '0.75rem' }}>+ Create Drive</button>
        </form>
      )}
      <div className="card">
        <TableToolbar locale={locale} query={query} onQueryChange={(v) => { setQuery(v); setPage(1); }} />
        <div className="table-wrap">
          <table>
            <thead><tr><th>Title</th><th>Venue</th><th>Area</th><th>Start</th><th>Booked</th><th>Action</th></tr></thead>
            <tbody>
              {paged.map((d) => (
                <tr key={d.id}>
                  <td><strong>{locale === 'am' ? d.titleAm : d.title}</strong></td>
                  <td>{d.venue}</td>
                  <td>{d.areaType}</td>
                  <td>{formatDisplayDate(d.startsAt, locale, useEthiopian)}</td>
                  <td>{d.bookedCount}/{d.capacity}</td>
                  <td><button type="button" className="btn btn-sm btn-outline-primary" onClick={() => volunteer(d.id)}>Volunteer</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <PaginationBar page={page} pageSize={PAGE_SIZE} total={filtered.length} onPageChange={setPage} locale={locale} />
      </div>
    </>
  );
};

// ============================================================================
// 5. USERS & HIERARCHICAL RBAC (Create, Edit, Soft-Delete/Archive, Restore)
// ============================================================================
const UsersModule: React.FC<{ role: string }> = ({ role }) => {
  const { locale } = useApp();
  const { showToast } = useToast();
  const [users, setUsers] = useState<any[]>([]);
  const [includeArchived, setIncludeArchived] = useState(false);
  const [newUser, setNewUser] = useState({ fullName: '', email: '', phone: '+2519', role: 'VOLUNTEER' });
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const isSuper = role === 'SUPER_ADMIN' || role === 'SYSTEM_ADMIN';
  const canCreate = isSuper || role === 'ADMIN';
  const creatableRoles = isSuper
    ? ['SUPER_ADMIN', 'ADMIN', 'HOSPITAL_ADMIN', 'BLOOD_BANK_ADMIN', 'MEDICAL_STAFF', 'DONOR', 'REQUESTER', 'VOLUNTEER']
    : ['HOSPITAL_ADMIN', 'BLOOD_BANK_ADMIN', 'MEDICAL_STAFF', 'DONOR', 'REQUESTER', 'VOLUNTEER'];

  const load = useCallback(() => {
    const qs = includeArchived ? '?includeArchived=true' : '';
    apiRequest(`/admin/users${qs}`).then((d) => setUsers(d.users || [])).catch((e) => setError(e.message));
  }, [includeArchived]);
  useEffect(() => { load(); }, [load]);

  const filtered = users.filter((u) => `${u.fullName} ${u.email || ''} ${u.phone} ${u.role}`.toLowerCase().includes(query.toLowerCase()));
  const paged = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const createUser = async (e: React.FormEvent) => {
    e.preventDefault(); setError(null);
    try {
      await apiRequest('/admin/users', { method: 'POST', body: JSON.stringify(newUser) });
      showToast({ type: 'success', message: `User created (${newUser.role}).` });
      setNewUser({ fullName: '', email: '', phone: '+2519', role: 'VOLUNTEER' });
      load();
    } catch (e: any) { setError(e.message); showToast({ type: 'error', message: e.message }); }
  };

  const changeRole = async (id: string, newRole: string) => {
    setError(null);
    try {
      await apiRequest(`/admin/users/${id}/role`, { method: 'PATCH', body: JSON.stringify({ role: newRole }) });
      showToast({ type: 'success', message: `Role updated to ${newRole}.` });
      load();
    } catch (e: any) { setError(e.message); showToast({ type: 'error', message: e.message }); }
  };

  const toggleActive = async (id: string, current: boolean) => {
    setError(null);
    try {
      await apiRequest(`/admin/users/${id}/status`, { method: 'PATCH', body: JSON.stringify({ isActive: !current }) });
      showToast({ type: 'info', message: !current ? 'User activated.' : 'User deactivated.' });
      load();
    } catch (e: any) { setError(e.message); showToast({ type: 'error', message: e.message }); }
  };

  const archiveUser = async (id: string) => {
    setError(null);
    try {
      await apiRequest(`/admin/users/${id}`, { method: 'DELETE' });
      showToast({ type: 'warning', message: 'User soft-deleted (archived).' });
      load();
    } catch (e: any) { setError(e.message); showToast({ type: 'error', message: e.message }); }
  };

  const restoreUser = async (id: string) => {
    setError(null);
    try {
      await apiRequest(`/admin/users/${id}/restore`, { method: 'PATCH' });
      showToast({ type: 'success', message: 'User restored.' });
      load();
    } catch (e: any) { setError(e.message); showToast({ type: 'error', message: e.message }); }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
      {error && <ErrorState message={error} />}
      {canCreate && (
        <form className="card" onSubmit={createUser}>
          <h3 style={{ marginBottom: '0.75rem' }}>{isSuper ? 'Create User / Admin Account' : 'Create Operational User (Scoped)'}</h3>
          <div className="grid-4">
            <input className="input" placeholder="Full Name" value={newUser.fullName} onChange={(e) => setNewUser({ ...newUser, fullName: e.target.value })} required />
            <input className="input" type="email" placeholder="Email" value={newUser.email} onChange={(e) => setNewUser({ ...newUser, email: e.target.value })} required />
            <input className="input" placeholder="+2519..." value={newUser.phone} onChange={(e) => setNewUser({ ...newUser, phone: e.target.value })} required />
            <select className="select" value={newUser.role} onChange={(e) => setNewUser({ ...newUser, role: e.target.value })}>
              {creatableRoles.map((r) => <option key={r} value={r}>{r}</option>)}
            </select>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '0.75rem' }}>
            <button type="submit" className="btn btn-primary btn-sm">+ Create User</button>
            {isSuper && (
              <label className="text-small" style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                <input type="checkbox" checked={includeArchived} onChange={(e) => setIncludeArchived(e.target.checked)} /> Show Archived
              </label>
            )}
          </div>
        </form>
      )}
      <div className="card">
        <TableToolbar locale={locale} query={query} onQueryChange={(v) => { setQuery(v); setPage(1); }} />
        <div className="table-wrap">
          <table>
            <thead><tr><th>Name</th><th>Email / Phone</th><th>Role</th><th>Status</th><th>Action</th></tr></thead>
            <tbody>
              {paged.map((u) => (
                <tr key={u.id}>
                  <td>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                      <AvatarDisplay name={u.fullName} avatarUrl={u.avatarUrl} size={30} />
                      <strong>{u.fullName}</strong>
                    </div>
                  </td>
                  <td>{u.email || u.phone}</td>
                  <td>
                    {isSuper ? (
                      <select className="select" style={{ minHeight: 34 }} value={u.role} onChange={(e) => changeRole(u.id, e.target.value)}>
                        {creatableRoles.map((r) => <option key={r} value={r}>{r}</option>)}
                      </select>
                    ) : <StatusBadge value={u.role} />}
                  </td>
                  <td><StatusBadge value={u.deletedAt ? 'EXPIRED' : (u.isActive ? 'ACTIVE' : 'PENDING')} /></td>
                  <td>
                    <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                      {u.deletedAt && isSuper ? (
                        <button type="button" className="btn btn-sm btn-outline-primary" onClick={() => restoreUser(u.id)}>Restore</button>
                      ) : (
                        <>
                          <button type="button" className="btn btn-sm" onClick={() => toggleActive(u.id, u.isActive)}>{u.isActive ? 'Deactivate' : 'Activate'}</button>
                          <button type="button" className="btn btn-sm btn-danger" onClick={() => archiveUser(u.id)}>Archive</button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <PaginationBar page={page} pageSize={PAGE_SIZE} total={filtered.length} onPageChange={setPage} locale={locale} />
      </div>
    </div>
  );
};

// ============================================================================
// 6. FACILITIES, MESSAGES, SETTINGS, RULES, VOLUNTEER
// ============================================================================
const FacilitiesModule: React.FC<{ role: string }> = ({ role }) => {
  const [list, setList] = useState<any[]>([]);
  const [form, setForm] = useState({ code: '', name: '', facilityType: 'HOSPITAL', areaType: 'URBAN', city: 'Addis Ababa' });
  const [error, setError] = useState<string | null>(null);
  const isSuper = role === 'SUPER_ADMIN' || role === 'SYSTEM_ADMIN';

  const load = useCallback(() => {
    apiRequest('/facilities').then((d) => setList(d.facilities || [])).catch((e) => setError(e.message));
  }, []);
  useEffect(() => { load(); }, [load]);

  const add = async (e: React.FormEvent) => {
    e.preventDefault(); setError(null);
    try { await apiRequest('/facilities', { method: 'POST', body: JSON.stringify(form) }); setForm({ ...form, code: '', name: '' }); load(); }
    catch (err: any) { setError(err.message); }
  };

  return (
    <>
      {error && <ErrorState message={error} />}
      {isSuper && (
        <form className="card" style={{ marginBottom: '1rem' }} onSubmit={add}>
          <div className="grid-4">
            <input className="input" placeholder="Code" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} required />
            <input className="input" placeholder="Facility Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
            <select className="select" value={form.facilityType} onChange={(e) => setForm({ ...form, facilityType: e.target.value })}><option value="HOSPITAL">HOSPITAL</option><option value="BLOOD_BANK">BLOOD_BANK</option></select>
            <button type="submit" className="btn btn-primary">+ Add Facility</button>
          </div>
        </form>
      )}
      <div className="card table-wrap">
        <table>
          <thead><tr><th>Code</th><th>Name</th><th>Type</th><th>Area</th><th>City</th></tr></thead>
          <tbody>{list.map((f) => <tr key={f.id}><td><code>{f.code}</code></td><td>{f.name}</td><td>{f.facilityType}</td><td>{f.areaType}</td><td>{f.city}</td></tr>)}</tbody>
        </table>
      </div>
    </>
  );
};

const MessagesModule: React.FC = () => {
  const [msgs, setMsgs] = useState<any[]>([]);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    apiRequest('/admin/contact-messages').then((d) => setMsgs(d.messages || [])).catch((e) => setError(e.message));
  }, []);
  useEffect(() => { load(); }, [load]);

  const setStatus = async (id: string, status: string) => {
    await apiRequest(`/admin/contact-messages/${id}`, { method: 'PATCH', body: JSON.stringify({ status }) });
    load();
  };

  return (
    <div className="card">
      {error && <ErrorState message={error} />}
      {msgs.length === 0 ? <EmptyState title="No contact messages yet" /> : (
        <div className="table-wrap">
          <table>
            <thead><tr><th>Sender</th><th>Subject</th><th>Message</th><th>Status</th><th>Action</th></tr></thead>
            <tbody>{msgs.map((m) => (
              <tr key={m.id}>
                <td><strong>{m.name}</strong><div className="text-small text-muted">{m.email}</div></td>
                <td>{m.subject}</td>
                <td>{m.message}</td>
                <td><StatusBadge value={m.status} /></td>
                <td><button type="button" className="btn btn-sm" onClick={() => setStatus(m.id, 'RESOLVED')}>Resolve</button></td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </div>
  );
};

const SettingsModule: React.FC = () => {
  const { showToast } = useToast();
  const [settings, setSettings] = useState<any>(null);
  useEffect(() => { apiRequest('/admin/settings').then(setSettings).catch(() => setSettings(null)); }, []);
  if (!settings) return <LoadingState />;
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiRequest('/admin/settings', { method: 'PUT', body: JSON.stringify(settings) });
    showToast({ type: 'success', message: 'System settings saved.' });
  };
  return (
    <form className="card form-stack" onSubmit={save}>
      <div className="grid-2">
        <div className="field"><label>Contact Email</label><input className="input" value={settings.contactEmail || ''} onChange={(e) => setSettings({ ...settings, contactEmail: e.target.value })} /></div>
        <div className="field"><label>Contact Phone</label><input className="input" value={settings.contactPhone || ''} onChange={(e) => setSettings({ ...settings, contactPhone: e.target.value })} /></div>
        <div className="field"><label>Emergency Hotline</label><input className="input" value={settings.emergencyHotline || ''} onChange={(e) => setSettings({ ...settings, emergencyHotline: e.target.value })} /></div>
        <div className="field"><label>Support Hours</label><input className="input" value={settings.supportHours || ''} onChange={(e) => setSettings({ ...settings, supportHours: e.target.value })} /></div>
      </div>
      <button type="submit" className="btn btn-primary" style={{ alignSelf: 'flex-start' }}>Save Settings</button>
    </form>
  );
};

const RulesModule: React.FC<{ role: string }> = ({ role }) => {
  const { showToast } = useToast();
  const [rules, setRules] = useState<any>(null);
  const canEdit = ['SUPER_ADMIN', 'SYSTEM_ADMIN', 'BLOOD_BANK_ADMIN'].includes(role);
  useEffect(() => { apiRequest('/eligibility-rules').then(setRules).catch(() => setRules(null)); }, []);
  if (!rules) return <LoadingState />;
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const updated = await apiRequest('/eligibility-rules', { method: 'PUT', body: JSON.stringify(rules) });
    setRules(updated);
    showToast({ type: 'success', message: `Rules updated to version v${updated.version}.` });
  };
  return (
    <form className="card form-stack" onSubmit={save}>
      <h3>Configurable Rules (v{rules.version})</h3>
      <div className="grid-3">
        <div className="field"><label>Min Weight (kg)</label><input className="input" type="number" disabled={!canEdit} value={rules.minWeightKg} onChange={(e) => setRules({ ...rules, minWeightKg: Number(e.target.value) })} /></div>
        <div className="field"><label>Urban Radius (km)</label><input className="input" type="number" disabled={!canEdit} value={rules.urbanRadiusKm} onChange={(e) => setRules({ ...rules, urbanRadiusKm: Number(e.target.value) })} /></div>
        <div className="field"><label>Rural Radius (km)</label><input className="input" type="number" disabled={!canEdit} value={rules.ruralRadiusKm} onChange={(e) => setRules({ ...rules, ruralRadiusKm: Number(e.target.value) })} /></div>
        <div className="field"><label>Male Interval (days)</label><input className="input" type="number" disabled={!canEdit} value={rules.intervalDaysMale} onChange={(e) => setRules({ ...rules, intervalDaysMale: Number(e.target.value) })} /></div>
        <div className="field"><label>Female Interval (days)</label><input className="input" type="number" disabled={!canEdit} value={rules.intervalDaysFemale} onChange={(e) => setRules({ ...rules, intervalDaysFemale: Number(e.target.value) })} /></div>
        <div className="field"><label>Anti-fatigue (hours)</label><input className="input" type="number" disabled={!canEdit} value={rules.antiFatigueHours} onChange={(e) => setRules({ ...rules, antiFatigueHours: Number(e.target.value) })} /></div>
      </div>
      {canEdit && <button type="submit" className="btn btn-primary" style={{ alignSelf: 'flex-start' }}>Save New Version</button>}
    </form>
  );
};

const VolunteerModule: React.FC = () => {
  const [regs, setRegs] = useState<any[]>([]);
  useEffect(() => { apiRequest('/volunteer/my-registrations').then((d) => setRegs(d.registrations || [])).catch(() => setRegs([])); }, []);
  return (
    <div className="card">
      <h2>My Volunteer Registrations</h2>
      {regs.length === 0 ? <EmptyState title="No campaign registrations yet" description="Browse Drives to volunteer." /> : (
        <div className="table-wrap">
          <table>
            <thead><tr><th>Campaign</th><th>Venue</th><th>Role</th><th>Status</th></tr></thead>
            <tbody>{regs.map((r) => <tr key={r.id}><td>{r.driveTitle}</td><td>{r.venue}</td><td>{r.roleNote}</td><td><StatusBadge value={r.status} /></td></tr>)}</tbody>
          </table>
        </div>
      )}
    </div>
  );
};
