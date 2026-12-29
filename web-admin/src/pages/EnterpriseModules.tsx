import React, { useCallback, useEffect, useState } from 'react';
import { API_BASE_URL, apiRequest, getStoredTokens } from '../api/client';
import { useApp } from '../context/AppContext';
import { formatDisplayDate } from '../utils/ethiopianCalendar';
import { EmptyState, ErrorState, LoadingState, StatusBadge } from '../components/UiPrimitives';
import { useToast } from '../components/ToastContext';
import { useLiveEvents } from '../hooks/useLiveEvents';

const RingGauge: React.FC<{ percent: number; color: string; title: string; subtitle: string }> = ({
  percent, color, title, subtitle,
}) => {
  const safePct = Math.max(0, Math.min(100, Math.round(percent)));
  const r = 34;
  const circ = 2 * Math.PI * r;
  const dash = (safePct / 100) * circ;
  return (
    <div className="ring-card">
      <svg width="86" height="86" viewBox="0 0 86 86" role="img" aria-label={`${title}: ${safePct}%`}>
        <circle cx="43" cy="43" r={r} fill="none" stroke="var(--bg-subtle)" strokeWidth="8" />
        <circle
          cx="43"
          cy="43"
          r={r}
          fill="none"
          stroke={color}
          strokeWidth="8"
          strokeDasharray={`${dash} ${circ - dash}`}
          strokeLinecap="round"
          transform="rotate(-90 43 43)"
        />
        <text x="43" y="47" textAnchor="middle" fontSize="16" fontWeight="800" fill="currentColor">{safePct}%</text>
      </svg>
      <div>
        <div style={{ fontWeight: 700, fontSize: '0.9rem' }}>{title}</div>
        <div className="text-small text-muted">{subtitle}</div>
      </div>
    </div>
  );
};

// ============================================================================
// 1. ENTERPRISE ANALYTICS OVERVIEW (Matches uploaded reference visual language)
// ============================================================================
export const EnterpriseOverviewModule: React.FC = () => {
  const { locale, t } = useApp();
  const [granularity, setGranularity] = useState<'daily' | 'weekly' | 'monthly' | 'yearly'>('monthly');
  const [facilityId, setFacilityId] = useState('');
  const [facilities, setFacilities] = useState<any[]>([]);
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiRequest('/facilities').then((d) => setFacilities(d.facilities || [])).catch(() => setFacilities([]));
  }, []);

  const load = useCallback(() => {
    const qs = new URLSearchParams({ granularity });
    if (facilityId) qs.set('facilityId', facilityId);
    apiRequest(`/analytics/summary?${qs.toString()}`)
      .then(setData)
      .catch((e) => setError(e.message));
  }, [granularity, facilityId]);

  useEffect(() => { load(); }, [load]);
  useLiveEvents(useCallback(() => { load(); }, [load]));

  if (error) return <ErrorState message={error} onRetry={load} />;
  if (!data) return <LoadingState label={t.loading} />;

  const invList = (data.inventoryAnalytics?.byType || []) as any[];
  const totalInvAll = Math.max(1, invList.reduce((s, x) => s + x.available + x.reserved + x.quarantined + x.expired + x.used, 0));
  const readyPct = (data.availableUnits / totalInvAll) * 100;

  const reqA = data.requestAnalytics || {};
  const totalReq = Math.max(1, (reqA.pending || 0) + (reqA.approved || 0) + (reqA.fulfilled || 0) + (reqA.rejected || 0));
  const fulfilledPct = ((reqA.fulfilled || 0) / totalReq) * 100;

  const expA = data.expirationAnalytics || {};
  const totalExpPool = Math.max(1, (expA.healthyUnits || 0) + (expA.warning3dRbc || 0) + (expA.critical1dPlatelets || 0) + (expA.expired || 0));
  const healthyPct = ((expA.healthyUnits || 0) / totalExpPool) * 100;

  const finA = data.financialAnalytics || {};
  const finPct = ((finA.success || 0) / Math.max(1, finA.total || 0)) * 100;

  const trend = (data.donationAnalytics?.trend || []) as Array<{ period: string; donations: number; requests: number }>;
  const safeTrend = trend.length >= 2 ? trend : [{ period: 'Start', donations: 0, requests: 0 }, ...(trend.length ? trend : [{ period: 'Now', donations: 0, requests: 0 }])];
  const maxTrend = Math.max(2, ...safeTrend.flatMap((d) => [d.donations, d.requests]));
  const tw = 520;
  const th = 165;
  const toX = (i: number) => 28 + (i / (safeTrend.length - 1)) * (tw - 56);
  const toY = (v: number) => 136 - (v / maxTrend) * 106;
  const donLine = safeTrend.map((d, i) => `${toX(i)},${toY(d.donations)}`).join(' ');
  const donArea = `M${toX(0)},136 L${safeTrend.map((d, i) => `${toX(i)},${toY(d.donations)}`).join(' L')} L${toX(safeTrend.length - 1)},136 Z`;
  const reqLine = safeTrend.map((d, i) => `${toX(i)},${toY(d.requests)}`).join(' ');

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
      {(data.rareBloodAlerts || []).length > 0 && (
        <div className="alert alert-danger" role="alert" style={{ marginBottom: 0 }}>
          <div>
            <strong>▲ {locale === 'am' ? 'የብርቅዬ ደም እና አስቸኳይ ማንቂያ' : 'Rare Blood & Critical Shortage Alert'}:</strong>{' '}
            {data.rareBloodAlerts.map((a: any) =>
              `${a.bloodType} (${a.availableUnits} avail${a.criticalOpenRequests > 0 ? `, ${a.criticalOpenRequests} CRITICAL req` : ''})`,
            ).join(' • ')}
          </div>
        </div>
      )}

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.6rem', justifyContent: 'space-between', alignItems: 'center' }}>
        <div className="text-small text-muted">{t.privacyBanner}</div>
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          <select className="select" style={{ width: 'auto', minHeight: 36 }} aria-label="Facility filter" value={facilityId} onChange={(e) => setFacilityId(e.target.value)}>
            <option value="">{locale === 'am' ? 'ሁሉም ተቋማት' : 'All Facilities'}</option>
            {facilities.map((f) => <option key={f.id} value={f.id}>{locale === 'am' ? f.nameAm : f.name}</option>)}
          </select>
          <select className="select" style={{ width: 'auto', minHeight: 36 }} aria-label="Trend granularity" value={granularity} onChange={(e) => setGranularity(e.target.value as any)}>
            <option value="daily">{locale === 'am' ? 'ዕለታዊ' : 'Daily'}</option>
            <option value="weekly">{locale === 'am' ? 'ሳምንታዊ' : 'Weekly'}</option>
            <option value="monthly">{locale === 'am' ? 'ወርሃዊ' : 'Monthly'}</option>
            <option value="yearly">{locale === 'am' ? 'ዓመታዊ' : 'Yearly'}</option>
          </select>
        </div>
      </div>

      {/* Main Split Grid matching reference layout */}
      <div className="ent-main-grid">
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
          {/* Summary KPI Card */}
          <div className="card">
            <h3 style={{ fontSize: '0.95rem', marginBottom: '1rem' }}>{locale === 'am' ? 'ማጠቃለያ' : 'Summary'}</h3>
            <div className="grid-4">
              <div><div className="kpi-value">{data.totalFacilities}</div><div className="kpi-label">{locale === 'am' ? 'ተቋማት' : 'Facilities'}</div></div>
              <div><div className="kpi-value">{data.activeDonors}</div><div className="kpi-label">{locale === 'am' ? 'ንቁ ለጋሾች' : 'Eligible Donors'}</div></div>
              <div><div className="kpi-value">{data.availableUnits}</div><div className="kpi-label">{locale === 'am' ? 'ዝግጁ ዩኒቶች' : 'Available Units'}</div></div>
              <div><div className="kpi-value">{data.openRequests}</div><div className="kpi-label">{locale === 'am' ? 'ክፍት ጥያቄዎች' : 'Open Requests'}</div></div>
            </div>
          </div>

          {/* 4 Ring / Donut Percentage Cards */}
          <div className="card">
            <h3 style={{ fontSize: '0.95rem', marginBottom: '1rem' }}>{locale === 'am' ? 'የአፈጻጸም መቶኛ (Ring Analytics)' : 'Protection & Readiness Metrics'}</h3>
            <div className="ring-grid">
              <RingGauge percent={readyPct} color="#0d9488" title={locale === 'am' ? 'ዝግጁ ክምችት' : 'Inventory Ready'} subtitle={`${data.availableUnits} / ${totalInvAll}`} />
              <RingGauge percent={fulfilledPct} color="#2563eb" title={locale === 'am' ? 'የተሟሉ ጥያቄዎች' : 'Requests Fulfilled'} subtitle={`${reqA.fulfilled || 0} done • ${reqA.pending || 0} open`} />
              <RingGauge percent={healthyPct} color="#047857" title={locale === 'am' ? 'FEFO ጤናማ' : 'FEFO Healthy'} subtitle={`${expA.warning3dRbc || 0} RBC 3d • ${expA.critical1dPlatelets || 0} PLT 1d`} />
              <RingGauge percent={finPct} color="#b91c1c" title={locale === 'am' ? 'የክፍያ ስኬት' : 'Payments Success'} subtitle={`${finA.success || 0}/${finA.total || 0} (${finA.totalRevenueEtb || 0} ETB)`} />
            </div>
          </div>

          {/* Smooth Area / Line Trend Chart */}
          <div className="card">
            <h3 style={{ fontSize: '0.95rem', marginBottom: '1rem' }}>
              {locale === 'am' ? `የልገሳ እና የጥያቄ ሂደት (${granularity})` : `Donations vs Requests Trend (${granularity})`}
            </h3>
            <div className="job-layout">
              <div>
                <div className="job-stat-box" style={{ borderLeft: '4px solid #0d9488' }}>
                  <div style={{ fontSize: '1.5rem', fontWeight: 800 }}>{data.donationAnalytics?.totalSuccessfulDonations ?? 0}</div>
                  <div className="text-small text-muted">{locale === 'am' ? 'የተሳኩ ልገሳዎች' : 'Donations'}</div>
                </div>
                <div className="job-stat-box" style={{ borderLeft: '4px solid #b91c1c' }}>
                  <div style={{ fontSize: '1.5rem', fontWeight: 800 }}>{reqA.critical ?? 0}</div>
                  <div className="text-small text-muted">{locale === 'am' ? 'አስቸኳይ' : 'Critical Req.'}</div>
                </div>
              </div>
              <svg viewBox={`0 0 ${tw} ${th}`} className="chart-svg" role="img" aria-label="Donations vs Requests Trend">
                <defs>
                  <linearGradient id="tealArea" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#0d9488" stopOpacity="0.28" />
                    <stop offset="100%" stopColor="#0d9488" stopOpacity="0.02" />
                  </linearGradient>
                </defs>
                <path d={donArea} fill="url(#tealArea)" />
                <polyline fill="none" stroke="#0d9488" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" points={donLine} />
                <polyline fill="none" stroke="#b91c1c" strokeWidth="2.5" strokeDasharray="5 4" points={reqLine} />
                {safeTrend.map((d, i) => (
                  <text key={d.period} x={toX(i)} y="156" textAnchor="middle" fontSize="10" fill="currentColor">{d.period}</text>
                ))}
              </svg>
            </div>
          </div>

          {/* Bottom Split Cards: Hospital Requests & FEFO Expiration */}
          <div className="grid-2">
            <div className="card">
              <h3 style={{ fontSize: '0.95rem' }}>{locale === 'am' ? 'የሆስፒታል ጥያቄ ትንታኔ' : 'Hospital Request Analytics'}</h3>
              <p className="text-small text-muted">
                Pending: <strong>{reqA.pending}</strong> • Approved: <strong>{reqA.approved}</strong> • Fulfilled: <strong>{reqA.fulfilled}</strong> • Rejected: <strong>{reqA.rejected}</strong>
              </p>
              <div className="text-small">Avg fulfillment time: <strong>{reqA.avgFulfillmentHours ?? 0} hrs</strong></div>
            </div>
            <div className="card">
              <h3 style={{ fontSize: '0.95rem' }}>{locale === 'am' ? 'የፋይናንስ ትንታኔ (Sandbox)' : 'Financial Analytics (Sandbox)'}</h3>
              <p className="text-small text-muted">
                Total: <strong>{finA.total}</strong> • Success: <strong>{finA.success}</strong> • Pending: <strong>{finA.pending}</strong> • Failed: <strong>{finA.failed}</strong> • Refunded: <strong>{finA.refunded}</strong>
              </p>
              <div className="text-small">Revenue: <strong>{finA.totalRevenueEtb ?? 0} ETB</strong></div>
            </div>
          </div>
        </div>

        {/* Right Sidebar Analytics Column: Horizontal Progress Bars */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
          <div className="card">
            <h3 style={{ fontSize: '0.95rem', marginBottom: '1rem' }}>{locale === 'am' ? 'ክምችት በደም አይነት' : 'Blood Inventory Units'}</h3>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.7rem' }}>
              {invList.map((row) => {
                const max = Math.max(2, ...invList.map((x) => x.available + x.reserved));
                const pct = ((row.available + row.reserved) / max) * 100;
                return (
                  <div key={row.bloodType} style={{ display: 'grid', gridTemplateColumns: '42px 1fr 28px', gap: '0.5rem', alignItems: 'center' }}>
                    <strong style={{ color: row.lowStock ? '#b91c1c' : 'inherit' }}>{row.bloodType}{row.lowStock ? '!' : ''}</strong>
                    <div className="bar-track">
                      <div className="bar-fill" style={{ width: `${pct}%`, background: row.lowStock ? '#b91c1c' : '#0d9488' }} />
                    </div>
                    <span className="text-small" style={{ textAlign: 'right' }}>{row.available}</span>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="card">
            <h3 style={{ fontSize: '0.95rem', marginBottom: '0.75rem' }}>{locale === 'am' ? 'የማብቂያ ቀን አደጋ (FEFO)' : 'Expiration Risk (FEFO)'}</h3>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }} className="text-small">
              <div>≤ 1d Platelets: <strong style={{ color: '#b91c1c' }}>{expA.critical1dPlatelets ?? 0}</strong></div>
              <div>≤ 3d RBC: <strong style={{ color: '#b45309' }}>{expA.warning3dRbc ?? 0}</strong></div>
              <div>Expired: <strong>{expA.expired ?? 0}</strong></div>
              <div>Healthy (&gt; 3d): <strong style={{ color: '#047857' }}>{expA.healthyUnits ?? 0}</strong></div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// 2. ALERT MONITORING CENTER (Left Filter Criteria Panel + Right Table + Modal)
// ============================================================================
export const AlertCenterModule: React.FC<{ role: string }> = ({ role }) => {
  const { locale, useEthiopian } = useApp();
  const { showToast } = useToast();
  const [level, setLevel] = useState('ALL');
  const [status, setStatus] = useState('ALL');
  const [range, setRange] = useState('all');
  const [q, setQ] = useState('');
  const [alerts, setAlerts] = useState<any[]>([]);
  const [summary, setSummary] = useState<any>({ total: 0, pending: 0, confirmed: 0, resolved: 0 });
  const [selected, setSelected] = useState<any>(null);
  const canUpdate = ['SUPER_ADMIN', 'SYSTEM_ADMIN', 'ADMIN', 'BLOOD_BANK_ADMIN', 'HOSPITAL_ADMIN'].includes(role);

  const load = useCallback(() => {
    const qs = new URLSearchParams({ level, status, range });
    if (q.trim()) qs.set('q', q.trim());
    apiRequest(`/alerts?${qs.toString()}`)
      .then((d) => { setAlerts(d.alerts || []); setSummary(d.summary || summary); })
      .catch(() => {});
  }, [level, status, range, q]);

  useEffect(() => { load(); }, [load]);

  const updateStatus = async (id: string, nextStatus: string) => {
    try {
      await apiRequest(`/alerts/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status: nextStatus }) });
      showToast({ type: 'success', message: `Alert marked ${nextStatus}.` });
      setSelected(null);
      load();
    } catch (e: any) { showToast({ type: 'error', message: e.message }); }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
      <div className="grid-4">
        <div className="card"><div className="kpi-label">{locale === 'am' ? 'ጠቅላላ ማንቂያዎች' : 'Total Alerts'}</div><div className="kpi-value">{summary.total}</div></div>
        <div className="card"><div className="kpi-label">{locale === 'am' ? 'በመጠባበቅ ላይ' : 'Pending'}</div><div className="kpi-value" style={{ color: '#b91c1c' }}>{summary.pending}</div></div>
        <div className="card"><div className="kpi-label">{locale === 'am' ? 'የተረጋገጡ' : 'Confirmed'}</div><div className="kpi-value" style={{ color: '#b45309' }}>{summary.confirmed}</div></div>
        <div className="card"><div className="kpi-label">{locale === 'am' ? 'የተፈቱ' : 'Resolved'}</div><div className="kpi-value" style={{ color: '#047857' }}>{summary.resolved}</div></div>
      </div>

      <div className="alert-center-grid">
        <aside className="card form-stack">
          <h3 style={{ margin: 0 }}>{locale === 'am' ? 'የማጣሪያ መስፈርቶች' : 'Filter Criteria'}</h3>
          <div className="field">
            <label>{locale === 'am' ? 'የማንቂያ ደረጃ' : 'Alert Level'}</label>
            <div className="pill-group">
              {['ALL', 'WARNING', 'CRITICAL'].map((lv) => (
                <button key={lv} type="button" className={`pill-btn${level === lv ? ' active' : ''}`} onClick={() => setLevel(lv)}>{lv}</button>
              ))}
            </div>
          </div>
          <div className="field">
            <label>{locale === 'am' ? 'ሁኔታ' : 'Status'}</label>
            <div className="pill-group">
              {['ALL', 'PENDING', 'CONFIRMED', 'RESOLVED'].map((st) => (
                <button key={st} type="button" className={`pill-btn${status === st ? ' active' : ''}`} onClick={() => setStatus(st)}>{st}</button>
              ))}
            </div>
          </div>
          <div className="field">
            <label htmlFor="al-range">{locale === 'am' ? 'የጊዜ ክልል' : 'Time Range'}</label>
            <select id="al-range" className="select" value={range} onChange={(e) => setRange(e.target.value)}>
              <option value="all">All Time</option>
              <option value="24h">Last 24 Hours</option>
              <option value="7d">Last 7 Days</option>
              <option value="30d">Last 30 Days</option>
            </select>
          </div>
          <input className="input" placeholder="Search alerts…" value={q} onChange={(e) => setQ(e.target.value)} />
        </aside>

        <div className="card table-wrap">
          {alerts.length === 0 ? <EmptyState title={locale === 'am' ? 'ምንም ማንቂያ አልተገኘም' : 'No matching alerts'} /> : (
            <table>
              <thead><tr><th>Level</th><th>Title</th><th>Category</th><th>Status</th><th>Time</th><th>Action</th></tr></thead>
              <tbody>
                {alerts.map((a) => (
                  <tr key={a.id}>
                    <td><StatusBadge value={a.level} /></td>
                    <td><strong>{locale === 'am' ? a.titleAm : a.title}</strong></td>
                    <td><code>{a.category}</code></td>
                    <td><StatusBadge value={a.status} /></td>
                    <td>{formatDisplayDate(a.createdAt, locale, useEthiopian)}</td>
                    <td><button type="button" className="btn btn-sm btn-outline-primary" onClick={() => setSelected(a)}>Details</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {selected && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Alert details">
          <div className="card modal-card form-stack">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0 }}>{locale === 'am' ? selected.titleAm : selected.title}</h3>
              <button type="button" className="btn btn-sm" onClick={() => setSelected(null)}>✕</button>
            </div>
            <div><StatusBadge value={selected.level} /> <StatusBadge value={selected.status} /></div>
            <p>{locale === 'am' ? selected.messageAm : selected.message}</p>
            {canUpdate && (
              <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                {selected.status === 'PENDING' && <button type="button" className="btn btn-sm btn-primary" onClick={() => updateStatus(selected.id, 'CONFIRMED')}>Confirm</button>}
                {selected.status !== 'RESOLVED' && <button type="button" className="btn btn-sm btn-outline-primary" onClick={() => updateStatus(selected.id, 'RESOLVED')}>Mark Resolved</button>}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

// ============================================================================
// 3. PLUGGABLE SANDBOX PAYMENTS MODULE (NEVER charges donors for blood donation)
// ============================================================================
export const PaymentsModule: React.FC<{ role: string }> = ({ role }) => {
  const { locale, useEthiopian } = useApp();
  const { showToast } = useToast();
  const [providers, setProviders] = useState<any[]>([]);
  const [payments, setPayments] = useState<any[]>([]);
  const [summary, setSummary] = useState<any>({ total: 0, success: 0, pending: 0, refunded: 0, totalRevenueEtb: 0 });
  const [form, setForm] = useState({ provider: 'TELEBIRR', purpose: 'CAMPAIGN_SUPPORT', amountEtb: 500, description: '' });
  const [receipt, setReceipt] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const isAdmin = ['SUPER_ADMIN', 'SYSTEM_ADMIN', 'ADMIN'].includes(role);

  const load = useCallback(() => {
    Promise.all([apiRequest('/payments/providers'), apiRequest('/payments')])
      .then(([p, list]) => {
        setProviders(p.providers || []);
        setPayments(list.payments || []);
        setSummary(list.summary || summary);
      })
      .catch((e) => setError(e.message));
  }, []);

  useEffect(() => { load(); }, [load]);

  const initiate = async (e: React.FormEvent) => {
    e.preventDefault(); setError(null);
    try {
      const idemKey = `ui-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const res = await apiRequest('/payments/initiate', {
        method: 'POST',
        headers: { 'Idempotency-Key': idemKey },
        body: JSON.stringify({ ...form, idempotencyKey: idemKey }),
      });
      showToast({ type: 'success', message: `Sandbox payment ${res.payment.txRef} initiated.` });
      setForm({ ...form, description: '' });
      load();
    } catch (e: any) { setError(e.message); showToast({ type: 'error', message: e.message }); }
  };

  const sandboxVerify = async (id: string, outcome: 'SUCCESS' | 'FAILED') => {
    try {
      await apiRequest(`/payments/${id}/sandbox-verify`, { method: 'POST', body: JSON.stringify({ outcome }) });
      showToast({ type: outcome === 'SUCCESS' ? 'success' : 'warning', message: `Server verified sandbox ${outcome}.` });
      load();
    } catch (e: any) { showToast({ type: 'error', message: e.message }); }
  };

  const refund = async (id: string) => {
    try {
      await apiRequest(`/payments/${id}/refund`, { method: 'POST', body: JSON.stringify({ reason: 'Admin refund' }) });
      showToast({ type: 'info', message: 'Payment refunded.' });
      load();
    } catch (e: any) { showToast({ type: 'error', message: e.message }); }
  };

  const openReceipt = async (id: string) => {
    const res = await apiRequest(`/payments/${id}/receipt`);
    setReceipt(res.receipt);
  };

  const exportCsv = async () => {
    try {
      const { accessToken } = getStoredTokens();
      const res = await fetch(`${API_BASE_URL}/reports/export?type=payments&format=csv`, {
        credentials: 'include',
        headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {},
      });
      if (!res.ok) throw new Error(`Export failed (${res.status})`);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `bloodlink-payments-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (e: any) {
      showToast({ type: 'error', message: e.message });
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
      <div className="alert alert-info" style={{ marginBottom: 0 }}>
        {locale === 'am'
          ? 'ደም በነፃና በፈቃደኝነት የሚለገስ ነው — ለጋሾች ለደም ልገሳ በፍጹም አይከፍሉም። ይህ ክፍያ (Sandbox Mode) ለፈቃደኛ የዘመቻ ድጋፍና የስራ አገልግሎት ብቻ ነው። የካርድ ቁጥር/CVV በፍጹም አይቀመጥም።'
          : 'Blood donation is always 100% free & voluntary. This Sandbox module is strictly for voluntary campaign support & operational sponsorships — zero card numbers or CVV are ever stored.'}
      </div>
      {error && <ErrorState message={error} />}

      <div className="grid-4">
        <div className="card"><div className="kpi-label">Total Transactions</div><div className="kpi-value">{summary.total}</div></div>
        <div className="card"><div className="kpi-label">Success</div><div className="kpi-value" style={{ color: '#047857' }}>{summary.success}</div></div>
        <div className="card"><div className="kpi-label">Pending</div><div className="kpi-value" style={{ color: '#b45309' }}>{summary.pending}</div></div>
        <div className="card"><div className="kpi-label">Revenue (ETB)</div><div className="kpi-value">{summary.totalRevenueEtb}</div></div>
      </div>

      <form className="card" onSubmit={initiate}>
        <h3>{locale === 'am' ? 'አዲስ ክፍያ ጀምር (Sandbox)' : 'Initiate Voluntary Support Payment (Sandbox)'}</h3>
        <div className="grid-4">
          <select className="select" value={form.provider} onChange={(e) => setForm({ ...form, provider: e.target.value })}>
            {providers.map((p) => <option key={p.code} value={p.code}>{locale === 'am' ? p.labelAm : p.label}</option>)}
          </select>
          <select className="select" value={form.purpose} onChange={(e) => setForm({ ...form, purpose: e.target.value })}>
            <option value="CAMPAIGN_SUPPORT">Campaign Support</option>
            <option value="EQUIPMENT_SPONSORSHIP">Equipment Sponsorship</option>
            <option value="OPERATIONAL_SERVICE">Operational Service</option>
          </select>
          <input className="input" type="number" min={10} step="10" value={form.amountEtb} onChange={(e) => setForm({ ...form, amountEtb: Number(e.target.value) })} required />
          <input className="input" placeholder="Description (optional)" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
        </div>
        <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.75rem' }}>
          <button type="submit" className="btn btn-primary btn-sm">Initiate Sandbox Payment</button>
          {isAdmin && <button type="button" className="btn btn-outline-primary btn-sm" onClick={exportCsv}>↓ Export CSV</button>}
        </div>
      </form>

      <div className="card table-wrap">
        <table>
          <thead><tr><th>Tx Ref</th><th>Provider</th><th>Purpose</th><th>Amount (ETB)</th><th>Status</th><th>Date</th><th>Actions</th></tr></thead>
          <tbody>
            {payments.map((p) => (
              <tr key={p.id}>
                <td><code>{p.txRef}</code></td>
                <td>{p.provider}</td>
                <td>{p.purpose}</td>
                <td><strong>{p.amountEtb}</strong></td>
                <td><StatusBadge value={p.status} /></td>
                <td>{formatDisplayDate(p.createdAt, locale, useEthiopian)}</td>
                <td>
                  <div style={{ display: 'flex', gap: '0.3rem', flexWrap: 'wrap' }}>
                    {p.status === 'PENDING' && (
                      <>
                        <button type="button" className="btn btn-sm" onClick={() => sandboxVerify(p.id, 'SUCCESS')}>Verify ✓</button>
                        <button type="button" className="btn btn-sm btn-danger" onClick={() => sandboxVerify(p.id, 'FAILED')}>Fail</button>
                      </>
                    )}
                    {isAdmin && p.status === 'SUCCESS' && <button type="button" className="btn btn-sm btn-danger" onClick={() => refund(p.id)}>Refund</button>}
                    <button type="button" className="btn btn-sm btn-outline-primary" onClick={() => openReceipt(p.id)}>Receipt</button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {receipt && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Payment receipt">
          <div className="card modal-card form-stack">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0 }}>Payment Receipt (Sandbox)</h3>
              <button type="button" className="btn btn-sm no-print" onClick={() => setReceipt(null)}>✕</button>
            </div>
            <p><strong>Ref:</strong> <code>{receipt.txRef}</code><br /><strong>Provider:</strong> {receipt.provider}<br /><strong>Amount:</strong> {receipt.amountEtb} {receipt.currency}<br /><strong>Status:</strong> {receipt.status}</p>
            <p className="text-small text-muted">{receipt.policyNotice}</p>
            <button type="button" className="btn btn-primary btn-sm no-print" onClick={() => window.print()}>🖨 Print Receipt</button>
          </div>
        </div>
      )}
    </div>
  );
};
