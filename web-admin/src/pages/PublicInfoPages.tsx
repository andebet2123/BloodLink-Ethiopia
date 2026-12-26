import React, { useEffect, useState } from 'react';
import { useApp } from '../context/AppContext';
import { apiRequest } from '../api/client';
import { formatDisplayDate } from '../utils/ethiopianCalendar';
import { ErrorState, LoadingState, StatusBadge } from '../components/UiPrimitives';
import { useToast } from '../components/ToastContext';

const BackHome: React.FC = () => {
  const { navigate, t } = useApp();
  return (
    <div style={{ marginBottom: '1.25rem' }}>
      <button type="button" className="btn btn-ghost btn-sm" onClick={() => navigate('/')}>
        ← {t.backToHome}
      </button>
    </div>
  );
};

export const AboutPage: React.FC = () => {
  const { locale, t } = useApp();
  const [stats, setStats] = useState<any>(null);

  useEffect(() => {
    apiRequest('/public/overview').then((d) => setStats(d.stats)).catch(() => setStats(null));
  }, []);

  return (
    <section className="section">
      <div className="container">
        <BackHome />
        <h1>{t.aboutTitle}</h1>
        <img
          src="/images/about-trust.svg"
          alt={locale === 'am' ? 'ታማኝነት እና ግላዊነት — ብለድሊንክ ኢትዮጵያ' : 'Trust, safety, and privacy — BloodLink Ethiopia'}
          className="media-img"
          style={{ maxWidth: 640, marginBottom: '1.25rem' }}
          loading="lazy"
        />
        <p className="text-muted" style={{ maxWidth: '72ch' }}>
          {locale === 'am'
            ? 'ብለድሊንክ ኢትዮጵያ (BloodLink Ethiopia) ፈቃደኛ የደም ልገሳን ለማሳደግ፣ የደም ባንክ ክምችትን በFEFO ለማስተዳደር እና ሆስፒታሎች በፍጥነት እና በግላዊነት ደም እንዲያገኙ የተገነባ የ4ኛ ዓመት የሶፍትዌር ልማት (4th Year Software Development) ፕሮጀክት ነው።'
            : 'BloodLink Ethiopia is a 4th Year Software Development capstone project — a privacy-first blood donation management platform connecting voluntary donors, blood banks, hospitals, and medical staff across Ethiopia.'}
        </p>

        <div className="grid-3" style={{ marginTop: '1.5rem' }}>
          <div className="card">
            <h3>{locale === 'am' ? 'ራዕይ (Vision)' : 'Vision'}</h3>
            <p className="text-muted text-small">
              {locale === 'am' ? 'በኢትዮጵያ ማንም ሰው በደም እጥረት ምክንያት ሕይወቱ እንዳያልፍ።' : 'An Ethiopia where safe, compatible blood is timely accessible to every patient in need.'}
            </p>
          </div>
          <div className="card">
            <h3>{locale === 'am' ? 'ተልዕኮ (Mission)' : 'Mission'}</h3>
            <p className="text-muted text-small">
              {locale === 'am' ? 'በዲጂታል ቴክኖሎጂ፣ በPostGIS ጂኦ-ፍለጋ እና በPDPP የግላዊነት ጥበቃ የደም አቅርቦትን ማቀላጠፍ።' : 'Streamline safe voluntary donations through configurable eligibility, PostGIS matching, FEFO inventory, and strict privacy controls.'}
            </p>
          </div>
          <div className="card">
            <h3>{locale === 'am' ? 'ዋና እሴቶች' : 'Core Values'}</h3>
            <p className="text-muted text-small">
              {locale === 'am' ? 'ደህንነት፣ ግላዊነት (አዋጅ 1321/2024)፣ ተደራሽነት፣ እና ግልጽነት።' : 'Patient Safety, Privacy-by-Design (PDPP Proc. 1321/2024), Inclusion, and Transparency.'}
            </p>
          </div>
        </div>

        {stats && (
          <div className="card" style={{ marginTop: '1.5rem' }}>
            <h2>{locale === 'am' ? 'የቀጥታ ተጽዕኖ መረጃ' : 'Verified Live Platform Impact'}</h2>
            <div className="grid-4">
              <div><div className="kpi-label">{t.statFacilities}</div><div className="kpi-value">{stats.facilitiesCount}</div></div>
              <div><div className="kpi-label">{t.statCampaigns}</div><div className="kpi-value">{stats.activeCampaignsCount}</div></div>
              <div><div className="kpi-label">{t.statUnits}</div><div className="kpi-value">{stats.availableUnitsCount}</div></div>
              <div><div className="kpi-label">{t.statDonations}</div><div className="kpi-value">{stats.totalVerifiedDonations}</div></div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
};

export const HowItWorksPage: React.FC = () => {
  const { t, navigate } = useApp();
  return (
    <section className="section">
      <div className="container">
        <BackHome />
        <h1>{t.howTitle}</h1>
        <div className="grid-2" style={{ marginTop: '1.5rem' }}>
          <div className="card"><img src="/images/how-step-1.svg" alt={t.how1Title} className="step-icon-img" loading="lazy" /><h3>{t.how1Title}</h3><p className="text-muted">{t.how1Desc}</p></div>
          <div className="card"><img src="/images/how-step-2.svg" alt={t.how2Title} className="step-icon-img" loading="lazy" /><h3>{t.how2Title}</h3><p className="text-muted">{t.how2Desc}</p></div>
          <div className="card"><img src="/images/how-step-3.svg" alt={t.how3Title} className="step-icon-img" loading="lazy" /><h3>{t.how3Title}</h3><p className="text-muted">{t.how3Desc}</p></div>
          <div className="card"><img src="/images/how-step-4.svg" alt={t.how4Title} className="step-icon-img" loading="lazy" /><h3>{t.how4Title}</h3><p className="text-muted">{t.how4Desc}</p></div>
        </div>
        <div style={{ marginTop: '1.5rem' }}>
          <button type="button" className="btn btn-primary" onClick={() => navigate('/register')}>{t.ctaDonate}</button>
        </div>
      </div>
    </section>
  );
};

export const DonateInfoPage: React.FC = () => {
  const { t, locale, navigate } = useApp();
  return (
    <section className="section">
      <div className="container">
        <BackHome />
        <h1>{t.navDonate}</h1>
        <p className="text-muted">{t.eligDesc}</p>
        <div className="card" style={{ marginTop: '1rem' }}>
          <ul>
            <li>{locale === 'am' ? 'ዕድሜ፡ 18 – 65 ዓመት' : 'Age: 18 – 65 years'}</li>
            <li>{locale === 'am' ? 'ዝቅተኛ ክብደት፡ 45 kg (ወይም 50 kg በተዋቀረ ፖሊሲ)' : 'Minimum weight: 45 kg (configurable up to 50 kg)'}</li>
            <li>{locale === 'am' ? 'ሄሞግሎቢን፡ ወንድ ≥ 13.0 g/dL • ሴት ≥ 12.0 g/dL' : 'Hemoglobin: Male ≥ 13.0 g/dL • Female ≥ 12.0 g/dL'}</li>
            <li>{locale === 'am' ? 'የልገሳ ክፍተት፡ ወንድ 90 ቀናት (12 ሳምንት) • ሴት 120 ቀናት (16 ሳምንት)' : 'Donation interval: Male 90 days (12 wks) • Female 120 days (16 wks)'}</li>
            <li>{locale === 'am' ? 'በራስ የተገለጸ የደም ዓይነት በላብራቶሪ እስኪረጋገጥ UNVERIFIED ይሆናል።' : 'Self-reported blood type remains UNVERIFIED until confirmed by lab testing.'}</li>
          </ul>
          <button type="button" className="btn btn-primary" onClick={() => navigate('/register')}>{t.ctaDonate}</button>
        </div>
      </div>
    </section>
  );
};

export const FindBloodPage: React.FC = () => {
  const { t, locale, navigate } = useApp();
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiRequest('/public/overview').then(setData).catch((e) => setError(e.message));
  }, []);

  return (
    <section className="section">
      <div className="container">
        <BackHome />
        <h1>{t.navFind}</h1>
        <div className="alert alert-info">{t.privacyBanner}</div>
        {error && <ErrorState message={error} />}
        {!data && !error && <LoadingState label={t.loading} />}
        {data && (
          <div className="grid-4" style={{ marginBottom: '1.5rem' }}>
            {Object.entries(data.stockByType).map(([bt, count]) => (
              <div key={bt} className="card">
                <div className="kpi-label">{bt}</div>
                <div className="kpi-value">{String(count)}</div>
                <span className="text-small text-muted">{locale === 'am' ? 'ዝግጁ ዩኒቶች' : 'Available units'}</span>
              </div>
            ))}
          </div>
        )}
        <button type="button" className="btn btn-primary" onClick={() => navigate('/login')}>
          {locale === 'am' ? 'የደም ጥያቄ ለማቅረብ ይግቡ' : 'Sign in to Submit a Blood Request'}
        </button>
      </div>
    </section>
  );
};

export const CampaignsPage: React.FC = () => {
  const { t, locale, useEthiopian, user, navigate } = useApp();
  const { showToast } = useToast();
  const [campaigns, setCampaigns] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = () => {
    setLoading(true);
    apiRequest('/public/campaigns')
      .then((d) => setCampaigns(d.campaigns || []))
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, []);

  const joinVolunteer = async (driveId: string) => {
    if (!user) {
      navigate('/login');
      return;
    }
    setFeedback(null);
    setError(null);
    try {
      await apiRequest(`/campaigns/${driveId}/volunteer`, {
        method: 'POST',
        body: JSON.stringify({ roleNote: 'Campaign Support' }),
      });
      const okMsg = locale === 'am' ? 'በፈቃደኝነት በተሳካ ሁኔታ ተመዝግበዋል!' : 'Successfully registered as a volunteer!';
      setFeedback(okMsg);
      showToast({ type: 'success', message: okMsg });
      load();
    } catch (e: any) {
      setError(e.message);
      showToast({ type: 'error', message: e.message });
    }
  };

  return (
    <section className="section">
      <div className="container">
        <BackHome />
        <h1>{t.navCampaigns}</h1>
        {feedback && <div className="alert alert-success" role="status">{feedback}</div>}
        {error && <ErrorState message={error} />}
        {loading ? (
          <LoadingState label={t.loading} />
        ) : (
          <div className="grid-2">
            {campaigns.map((c) => (
              <article key={c.id} className="card">
                <img
                  src="/images/campaign-drive.svg"
                  alt={locale === 'am' ? `${c.titleAm} — የደም ልገሳ ዘመቻ` : `${c.title} — blood donation drive`}
                  className="card-cover-img"
                  loading="lazy"
                />
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.5rem' }}>
                  <StatusBadge value={c.status} />
                  <span className="text-small text-muted">{c.areaType}</span>
                </div>
                <h3>{locale === 'am' ? c.titleAm : c.title}</h3>
                <p className="text-muted text-small">
                  {c.venue} • {formatDisplayDate(c.startsAt, locale, useEthiopian)}
                </p>
                <p className="text-small">
                  {locale === 'am' ? 'ቦታ' : 'Capacity'}: {c.bookedCount}/{c.capacity} • {locale === 'am' ? 'በጎ ፈቃደኞች' : 'Volunteers'}: {c.volunteersRegistered ?? 0}
                </p>
                <button type="button" className="btn btn-primary btn-sm" onClick={() => joinVolunteer(c.id)}>
                  {t.ctaJoinVolunteer}
                </button>
              </article>
            ))}
          </div>
        )}
      </div>
    </section>
  );
};

export const LegalPage: React.FC<{ kind: 'privacy' | 'terms' | 'accessibility' }> = ({ kind }) => {
  const { t } = useApp();
  const titles = { privacy: t.privacyPolicy, terms: t.terms, accessibility: t.accessibility };
  return (
    <section className="section">
      <div className="container">
        <BackHome />
        <div className="card">
          <h1>{titles[kind]}</h1>
          {kind === 'privacy' && (
            <p className="text-muted">
              BloodLink Ethiopia complies with Ethiopian Personal Data Protection Proclamation No. 1321/2024. Donors can export their personal data (JSON) or request anonymization-based erasure directly inside their dashboard while preserving mandatory anonymized transfusion safety audit records. Patient names are never collected or displayed in blood requests.
            </p>
          )}
          {kind === 'terms' && (
            <p className="text-muted">
              Self-reported donor blood types remain UNVERIFIED until confirmed by authorized laboratory personnel. Online blood requests assist hospital and blood bank coordination and do not replace emergency medical care. Misuse, unauthorized access attempts, or false submissions are logged in the immutable audit trail.
            </p>
          )}
          {kind === 'accessibility' && (
            <p className="text-muted">
              BloodLink Ethiopia targets WCAG 2.2 AA standards: semantic HTML landmarks, skip-to-content navigation, visible keyboard focus indicators, accessible form labels and errors, color-independent status badges (icon + text + color), Amharic/English Ethiopic Unicode typography, light/dark themes, and reduced-motion support.
            </p>
          )}
        </div>
      </div>
    </section>
  );
};

export const UnauthorizedPage: React.FC = () => {
  const { t, navigate } = useApp();
  return (
    <section className="section">
      <div className="container" style={{ maxWidth: 620 }}>
        <div className="card" style={{ textAlign: 'center' }}>
          <h1 style={{ color: 'var(--color-danger)' }}>403 — {t.unauthorizedTitle}</h1>
          <p className="text-muted">{t.unauthorizedDesc}</p>
          <button type="button" className="btn btn-primary" onClick={() => navigate('/')}>{t.backToHome}</button>
        </div>
      </div>
    </section>
  );
};

export const NotFoundPage: React.FC = () => {
  const { t, navigate } = useApp();
  return (
    <section className="section">
      <div className="container" style={{ maxWidth: 620 }}>
        <div className="card" style={{ textAlign: 'center' }}>
          <h1>{t.notFoundTitle}</h1>
          <p className="text-muted">{t.notFoundDesc}</p>
          <button type="button" className="btn btn-primary" onClick={() => navigate('/')}>{t.backToHome}</button>
        </div>
      </div>
    </section>
  );
};
