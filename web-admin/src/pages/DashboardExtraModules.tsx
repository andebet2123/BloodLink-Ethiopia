import React, { useCallback, useEffect, useState } from 'react';
import { API_BASE_URL, apiRequest, getStoredTokens } from '../api/client';
import { useApp } from '../context/AppContext';
import { formatDisplayDate } from '../utils/ethiopianCalendar';
import { AvatarDisplay } from '../components/AvatarDisplay';
import { BrandLogo, EmptyState, ErrorState, LoadingState, StatusBadge } from '../components/UiPrimitives';
import { useToast } from '../components/ToastContext';

// ============================================================================
// REPORTS & EXPORT (CSV + Printable PDF via @media print, PDPP Safe)
// ============================================================================
export const ReportsModule: React.FC<{ role: string }> = () => {
  const { locale, useEthiopian, t } = useApp();
  const { showToast } = useToast();
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [facilityId, setFacilityId] = useState('');
  const [facilities, setFacilities] = useState<any[]>([]);
  const [report, setReport] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiRequest('/facilities').then((d) => setFacilities(d.facilities || [])).catch(() => setFacilities([]));
  }, []);

  const loadReport = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (from) qs.set('from', from);
      if (to) qs.set('to', to);
      if (facilityId) qs.set('facilityId', facilityId);
      const data = await apiRequest(`/reports/summary?${qs.toString()}`);
      setReport(data);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [from, to, facilityId]);

  useEffect(() => { loadReport(); }, [loadReport]);

  const downloadCsv = async (type: 'requests' | 'inventory' | 'audit') => {
    try {
      const { accessToken } = getStoredTokens();
      const qs = new URLSearchParams({ type, format: 'csv' });
      if (facilityId) qs.set('facilityId', facilityId);
      const res = await fetch(`${API_BASE_URL}/reports/export?${qs.toString()}`, {
        credentials: 'include',
        headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {},
      });
      if (!res.ok) throw new Error(`Export failed (${res.status})`);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `bloodlink-${type}-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showToast({
        type: 'success',
        message: locale === 'am' ? `${type} CSV ሪፖርት ወርዷል።` : `${type} CSV report downloaded.`,
      });
    } catch (e: any) {
      showToast({ type: 'error', message: e.message });
    }
  };

  return (
    <>
      <div className="print-only">
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
          <BrandLogo />
          <div>
            <h1 style={{ margin: 0 }}>{t.brand} — {locale === 'am' ? 'ይፋዊ ሪፖርት' : 'Official Operational Report'}</h1>
            <p className="text-small" style={{ margin: 0 }}>
              {formatDisplayDate(new Date().toISOString(), locale, useEthiopian)} • {t.privacyBanner}
            </p>
          </div>
        </div>
      </div>

      <div className="alert alert-info no-print">{t.privacyBanner}</div>
      {error && <ErrorState message={error} onRetry={loadReport} />}

      <div className="card no-print" style={{ marginBottom: '1.25rem' }}>
        <h2>{locale === 'am' ? 'ሪፖርቶች እና ማውረጃ (CSV / PDF)' : 'Reports & Export (CSV / Printable PDF)'}</h2>
        <div className="grid-4" style={{ alignItems: 'end' }}>
          <div className="field">
            <label htmlFor="rep-from">{locale === 'am' ? 'ከቀን' : 'From Date'}</label>
            <input id="rep-from" type="date" className="input" value={from} onChange={(e) => setFrom(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="rep-to">{locale === 'am' ? 'እስከ ቀን' : 'To Date'}</label>
            <input id="rep-to" type="date" className="input" value={to} onChange={(e) => setTo(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="rep-fac">{locale === 'am' ? 'ተቋም' : 'Facility'}</label>
            <select id="rep-fac" className="select" value={facilityId} onChange={(e) => setFacilityId(e.target.value)}>
              <option value="">{locale === 'am' ? 'ሁሉም ተቋማት' : 'All Facilities'}</option>
              {facilities.map((f) => <option key={f.id} value={f.id}>{locale === 'am' ? f.nameAm : f.name}</option>)}
            </select>
          </div>
          <button type="button" className="btn btn-primary" onClick={loadReport}>
            {locale === 'am' ? 'አጣራ' : 'Apply Filter'}
          </button>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.6rem', marginTop: '1rem' }}>
          <button type="button" className="btn btn-sm btn-outline-primary" onClick={() => downloadCsv('requests')}>
            ↓ {locale === 'am' ? 'የጥያቄዎች CSV' : 'Requests CSV'}
          </button>
          <button type="button" className="btn btn-sm btn-outline-primary" onClick={() => downloadCsv('inventory')}>
            ↓ {locale === 'am' ? 'የክምችት CSV' : 'Inventory CSV'}
          </button>
          <button type="button" className="btn btn-sm btn-outline-primary" onClick={() => downloadCsv('audit')}>
            ↓ {locale === 'am' ? 'የኦዲት CSV' : 'Audit CSV'}
          </button>
          <button type="button" className="btn btn-sm btn-primary" onClick={() => window.print()}>
            🖨 {locale === 'am' ? 'PDF አትም / አውርድ' : 'Print / Save as PDF'}
          </button>
        </div>
      </div>

      {loading && <LoadingState label={t.loading} />}
      {report && (
        <>
          <div className="grid-4" style={{ marginBottom: '1.25rem' }}>
            <div className="card"><div className="kpi-label">{locale === 'am' ? 'ጠቅላላ ጥያቄዎች' : 'Total Requests'}</div><div className="kpi-value">{report.totals.requestsCount}</div></div>
            <div className="card"><div className="kpi-label">{locale === 'am' ? 'የተጠየቁ ዩኒቶች' : 'Units Requested'}</div><div className="kpi-value">{report.totals.unitsRequestedTotal}</div></div>
            <div className="card"><div className="kpi-label">{locale === 'am' ? 'ጠቅላላ የደም ከረጢቶች' : 'Total Units'}</div><div className="kpi-value">{report.totals.unitsCount}</div></div>
            <div className="card"><div className="kpi-label">{locale === 'am' ? 'ዝግጁ ዩኒቶች' : 'Available Units'}</div><div className="kpi-value">{report.totals.availableUnitsCount}</div></div>
          </div>

          <div className="card table-wrap" style={{ marginBottom: '1.25rem' }}>
            <h3>{locale === 'am' ? 'የደም ጥያቄዎች ማጠቃለያ (ያለ ታካሚ ስም)' : 'Blood Requests Summary (Anonymized)'}</h3>
            <table>
              <thead><tr><th>Code</th><th>Urgency</th><th>Type</th><th>Patient Ref</th><th>Requested</th><th>Status</th><th>Needed</th></tr></thead>
              <tbody>
                {(report.requests || []).map((r: any) => (
                  <tr key={r.requestCode}>
                    <td><strong>{r.requestCode}</strong></td>
                    <td><StatusBadge value={r.urgency} /></td>
                    <td>{r.bloodType} • {r.componentType}</td>
                    <td><code>{r.patientRefCode}</code></td>
                    <td>{r.unitsRequested}</td>
                    <td><StatusBadge value={r.status} /></td>
                    <td>{formatDisplayDate(r.neededBy, locale, useEthiopian)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </>
  );
};

// ============================================================================
// AUDIT LOG SEARCH & FILTER (Super Admin / Admin / Blood Bank Admin)
// ============================================================================
export const AuditModule: React.FC = () => {
  const { locale, useEthiopian } = useApp();
  const [logs, setLogs] = useState<any[]>([]);
  const [q, setQ] = useState('');
  const [action, setAction] = useState('');
  const [actorRole, setActorRole] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    const qs = new URLSearchParams();
    if (q.trim()) qs.set('q', q.trim());
    if (action) qs.set('action', action);
    if (actorRole) qs.set('actorRole', actorRole);
    if (from) qs.set('from', from);
    if (to) qs.set('to', to);
    apiRequest(`/admin/audit-logs?${qs.toString()}`)
      .then((d) => setLogs(d.auditLogs || []))
      .catch((e) => setError(e.message));
  }, [q, action, actorRole, from, to]);

  useEffect(() => { load(); }, [load]);

  return (
    <div className="card">
      <h2>{locale === 'am' ? 'የኦዲት መዝገብ ፍለጋ እና ማጣሪያ' : 'Audit Log Search & Filter'}</h2>
      {error && <ErrorState message={error} />}
      <div className="grid-4" style={{ marginBottom: '1rem' }}>
        <input className="input" placeholder={locale === 'am' ? 'በተጠቃሚ/ድርጊት ፈልግ…' : 'Search user, action, resource…'} value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="select" value={action} onChange={(e) => setAction(e.target.value)}>
          <option value="">{locale === 'am' ? 'ሁሉም ድርጊቶች' : 'All Actions'}</option>
          {['USER_LOGIN', 'USER_REGISTERED', 'PASSWORD_CHANGED', 'PROFILE_AVATAR_UPDATED', 'BLOOD_REQUEST_CREATED', 'UNIT_COLLECTED', 'UNIT_TTI_RECORDED', 'REPORT_EXPORTED_CSV'].map((a) => (
            <option key={a} value={a}>{a}</option>
          ))}
        </select>
        <select className="select" value={actorRole} onChange={(e) => setActorRole(e.target.value)}>
          <option value="">{locale === 'am' ? 'ሁሉም ሚናዎች' : 'All Roles'}</option>
          {['SUPER_ADMIN', 'ADMIN', 'BLOOD_BANK_ADMIN', 'HOSPITAL_ADMIN', 'MEDICAL_STAFF', 'DONOR', 'REQUESTER', 'VOLUNTEER'].map((r) => (
            <option key={r} value={r}>{r}</option>
          ))}
        </select>
        <div style={{ display: 'flex', gap: '0.4rem' }}>
          <input type="date" className="input" aria-label="From date" value={from} onChange={(e) => setFrom(e.target.value)} />
          <input type="date" className="input" aria-label="To date" value={to} onChange={(e) => setTo(e.target.value)} />
        </div>
      </div>

      <div className="table-wrap">
        {logs.length === 0 ? <EmptyState title={locale === 'am' ? 'ምንም የኦዲት መዝገብ አልተገኘም' : 'No matching audit events'} /> : (
          <table>
            <thead><tr><th>Time</th><th>Actor Role</th><th>Action</th><th>Resource</th></tr></thead>
            <tbody>
              {logs.map((l) => (
                <tr key={l.id}>
                  <td>{formatDisplayDate(l.createdAt, locale, useEthiopian)}</td>
                  <td><StatusBadge value={l.actorRole || 'SYSTEM'} /></td>
                  <td><code>{l.action}</code></td>
                  <td>{l.resourceType} {l.resourceId ? `(${String(l.resourceId).slice(0, 8)})` : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
};

// ============================================================================
// DONOR PORTAL (QR Card + Next Eligible Countdown + Printable Certificate)
// ============================================================================
export const DonorModule: React.FC = () => {
  const { user, locale, useEthiopian } = useApp();
  const { showToast } = useToast();
  const [data, setData] = useState<any>(null);
  const [screenMsg, setScreenMsg] = useState<string | null>(null);
  const [exportJson, setExportJson] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    apiRequest('/donor/me').then(setData).catch((e) => setError(e.message));
  }, []);
  useEffect(() => { load(); }, [load]);

  const runScreening = async () => {
    if (!user) return;
    setError(null);
    const res = await apiRequest(`/donors/${user.id}/screenings`, { method: 'POST', body: JSON.stringify({ screening: {} }) });
    const msg = locale === 'am' ? `የብቁነት ውጤት፡ ${res.status} (v${res.rulesVersion})` : `Eligibility verdict: ${res.status} (rules v${res.rulesVersion})`;
    setScreenMsg(msg);
    showToast({ type: res.status === 'ELIGIBLE' ? 'success' : 'warning', message: msg });
    load();
  };

  const exportPdpp = async () => {
    const res = await apiRequest('/pdpp/me/export');
    setExportJson(JSON.stringify(res, null, 2));
    showToast({ type: 'info', message: locale === 'am' ? 'የPDPP መረጃዎ ተዘጋጅቷል።' : 'PDPP JSON export generated.' });
  };

  if (error) return <ErrorState message={error} />;
  if (!data) return <LoadingState />;

  const nextEligibleIso = data.donor.deferredUntil || null;
  const daysRemaining = nextEligibleIso
    ? Math.max(0, Math.ceil((new Date(nextEligibleIso).getTime() - Date.now()) / 86400000))
    : 0;
  const topBadge = (data.badges || []).at(-1);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
      <div className="grid-2 no-print">
        <div className="card">
          <h2>{data.donor.fullName} ({data.donor.donorCode})</h2>
          <p><StatusBadge value={data.donor.deferralStatus} /> • {locale === 'am' ? 'የደም ዓይነት' : 'Blood Type'}: <strong>{data.donor.bloodTypeVerified ? data.donor.verifiedBloodType : `${data.donor.selfReportedBloodType} (UNVERIFIED)`}</strong></p>

          <div className="alert alert-info">
            <strong>{locale === 'am' ? 'ቀጣይ ብቁ ቀን ቆጣሪ' : 'Next Eligible Countdown'}:</strong>{' '}
            {data.donor.deferralStatus === 'ELIGIBLE' || daysRemaining === 0
              ? (locale === 'am' ? 'አሁን ለመለገስ ብቁ ነዎት!' : 'Eligible to donate now!')
              : (locale === 'am' ? `${daysRemaining} ቀናት ይቀራሉ (${formatDisplayDate(nextEligibleIso, locale, useEthiopian)})` : `${daysRemaining} day(s) remaining (${formatDisplayDate(nextEligibleIso, locale, useEthiopian)})`)}
          </div>

          {screenMsg && <div className="alert alert-success">{screenMsg}</div>}
          <button type="button" className="btn btn-primary btn-sm" onClick={runScreening}>
            {locale === 'am' ? 'የራስ ብቁነት ምርመራ አስኪድ' : 'Run Self-Screening Check'}
          </button>

          <h3 style={{ marginTop: '1.25rem' }}>{locale === 'am' ? 'ከመስመር ውጭ የQR ካርድ' : 'Offline Signed QR Card'}</h3>
          <div className="qr-box">{data.qrCard.qrString}</div>
        </div>

        <div className="card">
          <h3>{locale === 'am' ? `የልገሳ ባጆች (${data.donor.totalVerifiedDonations} ልገሳ)` : `Milestone Badges (${data.donor.totalVerifiedDonations} donations)`}</h3>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '1.25rem' }}>
            {[1, 5, 10, 25, 50].map((m) => {
              const earned = (data.badges || []).some((b: any) => b.milestoneCount === m);
              return (
                <span key={m} className={`badge ${earned ? 'badge-routine' : 'badge-neutral'}`}>
                  {earned ? '★' : '○'} {m}
                </span>
              );
            })}
          </div>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => window.print()} disabled={!topBadge}>
            🖨 {locale === 'am' ? 'ሰርተፊኬት አትም / PDF' : 'Print Certificate (PDF)'}
          </button>

          <h3 style={{ marginTop: '1.25rem' }}>PDPP Data Rights (Proc. 1321/2024)</h3>
          <button type="button" className="btn btn-outline-primary btn-sm" onClick={exportPdpp}>
            {locale === 'am' ? 'መረጃዬን አውጣ (JSON)' : 'Export My Data (JSON)'}
          </button>
          {exportJson && <pre style={{ marginTop: '0.75rem', maxHeight: 180, overflow: 'auto', fontSize: '0.75rem', background: 'var(--bg-subtle)', padding: '0.75rem', borderRadius: 8 }}>{exportJson}</pre>}
        </div>
      </div>

      {topBadge && (
        <div className="certificate-frame">
          <div style={{ display: 'flex', justifyContent: 'center', marginBottom: '0.75rem' }}><BrandLogo /></div>
          <h2 style={{ color: 'var(--color-primary)', letterSpacing: '0.06em', marginBottom: '0.25rem' }}>BLOODLINK ETHIOPIA</h2>
          <p className="text-muted">{locale === 'am' ? 'የበጎ ፈቃድ ደም ልገሳ የምስክር ወረቀት' : 'Certificate of Appreciation for Voluntary Blood Donation'}</p>
          <h1 style={{ margin: '1rem 0', fontSize: '2rem' }}>{data.donor.fullName}</h1>
          <p>
            <strong>{data.donor.donorCode}</strong> • {locale === 'am' ? topBadge.titleAm : topBadge.titleEn} ({data.donor.totalVerifiedDonations})
          </p>
          <p className="text-small text-muted">Certificate Code: <code>{topBadge.certificateCode}</code> • {formatDisplayDate(new Date().toISOString(), locale, useEthiopian)}</p>
        </div>
      )}
    </div>
  );
};

// ============================================================================
// PROFILE (Avatar Upload / Preview / Remove + Change Password w/ Strength Meter)
// ============================================================================
function getPasswordStrength(pw: string) {
  let score = 0;
  if (pw.length >= 8) score += 1;
  if (/\d/.test(pw)) score += 1;
  if (/[^A-Za-z0-9\s]/.test(pw)) score += 1;
  if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) score += 1;
  const color = score <= 1 ? '#b91c1c' : score === 2 ? '#b45309' : score === 3 ? '#2563eb' : '#047857';
  const label = score <= 1 ? 'Weak' : score === 2 ? 'Fair' : score === 3 ? 'Good' : 'Strong';
  return { score, percent: (score / 4) * 100, color, label };
}

export const ProfileModule: React.FC<{ onUpdated: () => Promise<void> }> = ({ onUpdated }) => {
  const { user, locale } = useApp();
  const { showToast } = useToast();
  const [fullName, setFullName] = useState(user?.fullName || '');
  const [preferredLocale, setPreferredLocale] = useState(user?.preferredLocale || 'am');
  const [avatarBusy, setAvatarBusy] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [pwBusy, setPwBusy] = useState(false);
  const strength = getPasswordStrength(newPassword);

  const isAdminMfaEligible = ['SUPER_ADMIN', 'SYSTEM_ADMIN', 'ADMIN'].includes(user?.role || '');
  const [mfaSetup, setMfaSetup] = useState<{ secret: string; otpauthUri: string; recoveryCodes: string[] } | null>(null);
  const [mfaConfirmCode, setMfaConfirmCode] = useState('');
  const [mfaDisablePassword, setMfaDisablePassword] = useState('');
  const [mfaDisableCode, setMfaDisableCode] = useState('');
  const [mfaBusy, setMfaBusy] = useState(false);

  const startMfaEnroll = async () => {
    setMfaBusy(true);
    try {
      const res = await apiRequest('/auth/mfa/enroll', { method: 'POST', body: JSON.stringify({}) });
      setMfaSetup(res);
      showToast({ type: 'info', message: locale === 'am' ? 'ሚስጥር ቁልፉን በAuthenticator App ውስጥ ያስገቡና 6 አሃዝ ኮዱን ያረጋግጡ።' : 'Add the secret to your authenticator app and confirm the 6-digit code.' });
    } catch (err: any) {
      showToast({ type: 'error', message: err.message });
    } finally {
      setMfaBusy(false);
    }
  };

  const confirmMfaEnroll = async (e: React.FormEvent) => {
    e.preventDefault();
    setMfaBusy(true);
    try {
      await apiRequest('/auth/mfa/verify-enroll', { method: 'POST', body: JSON.stringify({ code: mfaConfirmCode.trim() }) });
      setMfaSetup(null);
      setMfaConfirmCode('');
      showToast({ type: 'success', message: locale === 'am' ? 'TOTP MFA በተሳካ ሁኔታ ነቅቷል።' : 'TOTP MFA enabled on your account.' });
    } catch (err: any) {
      showToast({ type: 'error', message: err.message });
    } finally {
      setMfaBusy(false);
    }
  };

  const disableMfa = async (e: React.FormEvent) => {
    e.preventDefault();
    setMfaBusy(true);
    try {
      await apiRequest('/auth/mfa/disable', {
        method: 'POST',
        body: JSON.stringify({ password: mfaDisablePassword, code: mfaDisableCode.trim() }),
      });
      setMfaDisablePassword('');
      setMfaDisableCode('');
      showToast({ type: 'info', message: locale === 'am' ? 'TOTP MFA ተሰናክሏል።' : 'TOTP MFA disabled.' });
    } catch (err: any) {
      showToast({ type: 'error', message: err.message });
    } finally {
      setMfaBusy(false);
    }
  };

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/profile', { method: 'PATCH', body: JSON.stringify({ fullName, preferredLocale }) });
      await onUpdated();
      showToast({ type: 'success', message: locale === 'am' ? 'መገለጫዎ ተዘምኗል።' : 'Profile updated.' });
    } catch (err: any) {
      showToast({ type: 'error', message: err.message });
    }
  };

  const handleAvatarFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      showToast({ type: 'error', message: locale === 'am' ? 'PNG, JPG ወይም WEBP ምስል ብቻ ይፈቀዳል።' : 'Only PNG, JPG, or WEBP images are allowed.' });
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      showToast({ type: 'error', message: locale === 'am' ? 'የምስል መጠን ≤ 2MB መሆን አለበት።' : 'Image size must be 2 MB or less.' });
      return;
    }
    setAvatarBusy(true);
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        await apiRequest('/profile/avatar', {
          method: 'PATCH',
          body: JSON.stringify({ avatarDataUrl: reader.result }),
        });
        await onUpdated();
        showToast({ type: 'success', message: locale === 'am' ? 'የፕሮፋይል ፎቶዎ ተቀምጧል።' : 'Profile photo updated.' });
      } catch (err: any) {
        showToast({ type: 'error', message: err.message });
      } finally {
        setAvatarBusy(false);
      }
    };
    reader.readAsDataURL(file);
  };

  const removeAvatar = async () => {
    setAvatarBusy(true);
    try {
      await apiRequest('/profile/avatar', { method: 'DELETE' });
      await onUpdated();
      showToast({ type: 'info', message: locale === 'am' ? 'የፕሮፋይል ፎቶዎ ተወግዷል።' : 'Profile photo removed.' });
    } catch (err: any) {
      showToast({ type: 'error', message: err.message });
    } finally {
      setAvatarBusy(false);
    }
  };

  const changePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword !== confirmPassword) {
      showToast({ type: 'error', message: locale === 'am' ? 'አዲሶቹ የይለፍ ቃላት አይመሳሰሉም።' : 'New passwords do not match.' });
      return;
    }
    setPwBusy(true);
    try {
      await apiRequest('/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      showToast({
        type: 'success',
        message: locale === 'am' ? 'የይለፍ ቃልዎ ተቀይሯል (የድሮ refresh tokens ተሰርዘዋል)።' : 'Password changed and old refresh tokens revoked.',
      });
    } catch (err: any) {
      showToast({ type: 'error', message: err.message });
    } finally {
      setPwBusy(false);
    }
  };

  return (
    <div className="grid-2" style={{ alignItems: 'start' }}>
      <div className="card form-stack">
        <h2>{locale === 'am' ? 'የፕሮፋይል ፎቶ እና መረጃ' : 'Profile Photo & Details'}</h2>
        <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', flexWrap: 'wrap' }}>
          <AvatarDisplay name={user?.fullName || 'User'} avatarUrl={user?.avatarUrl} size={76} />
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
            <label className="btn btn-sm btn-outline-primary" style={{ cursor: 'pointer' }}>
              {avatarBusy ? '…' : (locale === 'am' ? 'ፎቶ ጫን (≤ 2MB)' : 'Upload Photo (≤ 2MB)')}
              <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={handleAvatarFile} disabled={avatarBusy} />
            </label>
            {user?.avatarUrl && (
              <button type="button" className="btn btn-sm btn-danger" onClick={removeAvatar} disabled={avatarBusy}>
                {locale === 'am' ? 'ፎቶ አጥፋ' : 'Remove Photo'}
              </button>
            )}
          </div>
        </div>

        <form className="form-stack" onSubmit={saveProfile}>
          <div className="field"><label htmlFor="pf-name">{locale === 'am' ? 'ሙሉ ስም' : 'Full Name'}</label><input id="pf-name" className="input" value={fullName} onChange={(e) => setFullName(e.target.value)} /></div>
          <div className="field"><label htmlFor="pf-role">{locale === 'am' ? 'ሚና (በSuper Admin የሚተዳደር)' : 'Role (Managed by Super Admin)'}</label><input id="pf-role" className="input" value={user?.role || ''} disabled /></div>
          <div className="field">
            <label htmlFor="pf-lang">{locale === 'am' ? 'ቋንቋ' : 'Preferred Language'}</label>
            <select id="pf-lang" className="select" value={preferredLocale} onChange={(e) => setPreferredLocale(e.target.value)}>
              <option value="am">አማርኛ (Amharic)</option>
              <option value="en">English</option>
            </select>
          </div>
          <button type="submit" className="btn btn-primary" style={{ alignSelf: 'flex-start' }}>{locale === 'am' ? 'መገለጫ አስቀምጥ' : 'Save Profile'}</button>
        </form>
      </div>

      <form className="card form-stack" onSubmit={changePassword}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h2 style={{ margin: 0 }}>{locale === 'am' ? 'የይለፍ ቃል ቀይር' : 'Change Password'}</h2>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShowPw((v) => !v)}>
            {showPw ? (locale === 'am' ? 'ደብቅ' : 'Hide') : (locale === 'am' ? 'አሳይ' : 'Show')}
          </button>
        </div>
        <div className="field">
          <label htmlFor="cp-cur">{locale === 'am' ? 'የአሁኑ የይለፍ ቃል' : 'Current Password'}</label>
          <input id="cp-cur" type={showPw ? 'text' : 'password'} className="input" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} required />
        </div>
        <div className="field">
          <label htmlFor="cp-new">{locale === 'am' ? 'አዲስ የይለፍ ቃል (8+ ፊደል፣ ቁጥር እና ምልክት)' : 'New Password (8+ chars, digit & symbol)'}</label>
          <input id="cp-new" type={showPw ? 'text' : 'password'} className="input" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} required minLength={8} />
          {newPassword && (
            <div>
              <div className="pw-meter"><div className="pw-meter-fill" style={{ width: `${strength.percent}%`, background: strength.color }} /></div>
              <span className="text-small" style={{ color: strength.color, fontWeight: 700 }}>{strength.label}</span>
            </div>
          )}
        </div>
        <div className="field">
          <label htmlFor="cp-conf">{locale === 'am' ? 'አዲሱን የይለፍ ቃል አረጋግጥ' : 'Confirm New Password'}</label>
          <input id="cp-conf" type={showPw ? 'text' : 'password'} className="input" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} required />
        </div>
        <button type="submit" className="btn btn-primary" disabled={pwBusy} style={{ alignSelf: 'flex-start' }}>
          {pwBusy ? '…' : (locale === 'am' ? 'የይለፍ ቃል ቀይር' : 'Update Password')}
        </button>
      </form>

      {isAdminMfaEligible && (
        <div className="card form-stack" style={{ gridColumn: '1 / -1' }}>
          <h2 style={{ margin: 0 }}>{locale === 'am' ? 'ባለሁለት ደረጃ ማረጋገጫ (TOTP MFA — Admin)' : 'Two-Factor Authentication (TOTP MFA — Admin)'}</h2>
          <p className="text-muted text-small" style={{ margin: 0 }}>
            {locale === 'am'
              ? 'ለAdmin እና Super Admin መለያዎች ተጨማሪ ደህንነት (RFC 6238 Authenticator App + ነጠላ-አጠቃቀም መመለሻ ኮዶች)።'
              : 'Adds RFC 6238 authenticator app protection and single-use recovery codes for privileged accounts.'}
          </p>
          {!mfaSetup ? (
            <button type="button" className="btn btn-primary" style={{ alignSelf: 'flex-start' }} disabled={mfaBusy} onClick={startMfaEnroll}>
              {mfaBusy ? '…' : (locale === 'am' ? 'MFA ማዋቀር ጀምር' : 'Start MFA Setup')}
            </button>
          ) : (
            <div className="form-stack">
              <div className="alert alert-info">
                <div>
                  <strong>{locale === 'am' ? 'ሚስጥር ቁልፍ (Base32):' : 'Secret Key (Base32):'}</strong>{' '}
                  <code>{mfaSetup.secret}</code>
                  <div className="text-small" style={{ marginTop: '0.35rem', wordBreak: 'break-all' }}>
                    {mfaSetup.otpauthUri}
                  </div>
                </div>
              </div>
              <div className="alert alert-warning">
                <div>
                  <strong>{locale === 'am' ? 'የመመለሻ ኮዶች (አንድ ጊዜ ብቻ የሚታዩ — በደህንነት ያስቀምጡ):' : 'One-Time Recovery Codes (save safely):'}</strong>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem', marginTop: '0.4rem' }}>
                    {mfaSetup.recoveryCodes.map((rc) => (
                      <code key={rc}>{rc}</code>
                    ))}
                  </div>
                </div>
              </div>
              <form className="form-stack" onSubmit={confirmMfaEnroll}>
                <div className="field" style={{ maxWidth: 260 }}>
                  <label htmlFor="mfa-confirm">{locale === 'am' ? '6 አሃዝ TOTP ኮድ' : '6-Digit TOTP Code'}</label>
                  <input id="mfa-confirm" className="input" value={mfaConfirmCode} onChange={(e) => setMfaConfirmCode(e.target.value)} required placeholder="123456" />
                </div>
                <button type="submit" className="btn btn-primary" style={{ alignSelf: 'flex-start' }} disabled={mfaBusy}>
                  {locale === 'am' ? 'MFA አረጋግጥና አንቃ' : 'Confirm & Enable MFA'}
                </button>
              </form>
            </div>
          )}
          <form className="form-stack" onSubmit={disableMfa} style={{ borderTop: '1px solid var(--border-color)', paddingTop: '1rem' }}>
            <h3 style={{ margin: 0, fontSize: '0.98rem' }}>{locale === 'am' ? 'MFA አሰናክል' : 'Disable MFA'}</h3>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem' }}>
              <input type="password" className="input" style={{ maxWidth: 240 }} placeholder={locale === 'am' ? 'የይለፍ ቃል' : 'Current password'} value={mfaDisablePassword} onChange={(e) => setMfaDisablePassword(e.target.value)} required />
              <input className="input" style={{ maxWidth: 220 }} placeholder={locale === 'am' ? 'TOTP ወይም የመመለሻ ኮድ' : 'TOTP or recovery code'} value={mfaDisableCode} onChange={(e) => setMfaDisableCode(e.target.value)} required />
              <button type="submit" className="btn btn-danger btn-sm" disabled={mfaBusy}>{locale === 'am' ? 'አሰናክል' : 'Disable'}</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
