import React, { useEffect, useState, useCallback } from 'react';
import { useApp } from '../context/AppContext';
import { apiRequest } from '../api/client';
import { formatDisplayDate } from '../utils/ethiopianCalendar';
import { EmptyState, LoadingState, StatusBadge } from '../components/UiPrimitives';
import { DonorToolsSection } from '../components/DonorToolsSection';

const FALLBACK_PHOTO = '/images/photos/fallback-photo.svg';

const onImgError = (e: React.SyntheticEvent<HTMLImageElement>) => {
  const img = e.currentTarget;
  if (!img.src.endsWith(FALLBACK_PHOTO)) {
    img.src = FALLBACK_PHOTO;
  }
};

const BLOOD_GROUPS = ['O-', 'O+', 'A-', 'A+', 'B-', 'B+', 'AB-', 'AB+'] as const;

const BLOOD_GROUP_NOTES: Record<string, { en: string; am: string; tagEn?: string; tagAm?: string }> = {
  'O-': { en: 'Can donate RBC to all blood groups.', am: 'ለሁሉም የደም ዓይነቶች RBC መለገስ ይችላል።', tagEn: 'Universal Donor', tagAm: 'ዓለም አቀፍ ለጋሽ' },
  'O+': { en: 'Most common; vital for everyday care.', am: 'በብዛት የሚገኝ እና ለዕለት ተዕለት ሕክምና አስፈላጊ።' },
  'A-': { en: 'Helps A and AB recipients safely.', am: 'ለA እና AB ተቀባዮች በደህንነት ይሰጣል።' },
  'A+': { en: 'High hospital demand across Ethiopia.', am: 'በሆስፒታሎች ከፍተኛ ፍላጎት ያለው የደም ዓይነት።' },
  'B-': { en: 'Rare group; supports B and AB patients.', am: 'ብርቅዬ፤ ለB እና AB ታካሚዎች ይረዳል።', tagEn: 'Rare Type', tagAm: 'ብርቅዬ ዓይነት' },
  'B+': { en: 'Supports B+ and AB+ hospital requests.', am: 'ለB+ እና AB+ የሆስፒታል ጥያቄዎች ያገለግላል።' },
  'AB-': { en: 'Rarest type; universal plasma donor.', am: 'በጣም ብርቅዬ፤ ዓለም አቀፍ የፕላዝማ ለጋሽ።', tagEn: 'Rare Type', tagAm: 'ብርቅዬ ዓይነት' },
  'AB+': { en: 'Can receive RBC from all blood groups.', am: 'ከሁሉም የደም ዓይነቶች RBC መቀበል ይችላል።', tagEn: 'Universal Recipient', tagAm: 'ዓለም አቀፍ ተቀባይ' },
};

interface GalleryPhoto {
  src: string;
  width: number;
  height: number;
  altEn: string;
  altAm: string;
  captionEn: string;
  captionAm: string;
}

const GALLERY_PHOTOS: GalleryPhoto[] = [
  {
    src: '/images/photos/hero-donor-nurse.webp',
    width: 1344,
    height: 756,
    altEn: 'Smiling Ethiopian female nurse beside a relaxed young Ethiopian male donor in a sunlit Addis Ababa blood center',
    altAm: 'በአዲስ አበባ ብሩህ የደም ልገሳ ማዕከል ከፈቃደኛ ወጣት ኢትዮጵያዊ ለጋሽ ጎን የቆመች ፈገግ ያለች ነርስ',
    captionEn: 'Welcoming care at an Addis Ababa blood donation center',
    captionAm: 'በአዲስ አበባ የደም ልገሳ ማዕከል እንግዳ ተቀባይ እና ደህንነቱ የተጠበቀ አገልግሎት',
  },
  {
    src: '/images/photos/about-donor-reception.webp',
    width: 1280,
    height: 720,
    altEn: 'Ethiopian healthcare workers welcoming young Ethiopian volunteer blood donors at a modern reception desk',
    altAm: 'የኢትዮጵያ የጤና ባለሙያዎች ወጣት ፈቃደኛ ለጋሾችን በዘመናዊ የመቀበያ ጠረጴዛ ሲቀበሉ',
    captionEn: 'Guided donor registration and friendly screening check-in',
    captionAm: 'በባለሙያዎች የሚመራ የለጋሽ ምዝገባ እና የብቁነት አቀባበል',
  },
  {
    src: '/images/photos/donor-care-process.webp',
    width: 1280,
    height: 720,
    altEn: 'Middle-aged Ethiopian volunteer donor holding a stress ball while an Ethiopian healthcare worker checks blood pressure',
    altAm: 'ኢትዮጵያዊ ፈቃደኛ ለጋሽ የጭንቀት ኳስ ይዞ የጤና ባለሙያ የደም ግፊቱን ስትለካ',
    captionEn: 'Pre-donation vitals screening by Ethiopian clinicians',
    captionAm: 'ከልገሳ በፊት በኢትዮጵያውያን የሕክምና ባለሙያዎች የሚደረግ የጤና ምርመራ',
  },
  {
    src: '/images/photos/why-hospital-team.webp',
    width: 1280,
    height: 720,
    altEn: 'Two Ethiopian and East African medical professionals reviewing blood bank inventory on a tablet inside a hospital lab',
    altAm: 'ሁለት የሕክምና ባለሙያዎች በሆስፒታል ላብራቶሪ ውስጥ የደም ባንክ ክምችትን በታብሌት ሲገመግሙ',
    captionEn: 'Hospital and blood bank coordination powered by live inventory',
    captionAm: 'በቀጥታ ክምችት መረጃ የሚመራ የሆስፒታልና የደም ባንክ ትብብር',
  },
  {
    src: '/images/photos/donor-clinic-smile.webp',
    width: 1280,
    height: 720,
    altEn: 'Smiling Ethiopian woman seated comfortably in a blue donation chair while an Ethiopian nurse reviews her clipboard',
    altAm: 'በሰማያዊ የልገሳ ወንበር ላይ በፈገግታ የተቀመጠች ኢትዮጵያዊት ለጋሽ እና ነርስ',
    captionEn: 'Respectful, comfortable care for women and first-time donors',
    captionAm: 'ለሴቶች እና ለመጀመሪያ ጊዜ ለጋሾች ምቹ እና አክብሮት የተሞላበት አገልግሎት',
  },
  {
    src: '/images/photos/community-drive-tent.webp',
    width: 1280,
    height: 720,
    altEn: 'Ethiopian university campus outdoor blood donation drive under white tents shaded by acacia trees with diverse student volunteers',
    altAm: 'በኢትዮጵያ ዩኒቨርሲቲ ግቢ ውስጥ በግራር ዛፎች ጥላ ስር በተተከሉ ነጭ ድንኳኖች የሚካሄድ የደም ልገሳ ዘመቻ',
    captionEn: 'Ethiopian university & community mobile outreach drives',
    captionAm: 'በኢትዮጵያ ዩኒቨርሲቲዎች እና ማህበረሰቦች የሚካሄዱ የሞባይል ዘመቻዎች',
  },
  {
    src: '/images/photos/awareness-counseling.webp',
    width: 1280,
    height: 720,
    altEn: 'Ethiopian doctor explaining voluntary blood donation awareness brochure to two attentive young Ethiopian adults',
    altAm: 'ኢትዮጵያዊት ሐኪም ለሁለት ወጣቶች ስለ ደም ልገሳ ግንዛቤ ስትሰጥ',
    captionEn: 'Youth blood donation awareness and confidential guidance',
    captionAm: 'ለወጣቶች የደም ልገሳ ግንዛቤ እና የግል ምክር አገልግሎት',
  },
  {
    src: '/images/photos/cta-community-volunteers.webp',
    width: 1344,
    height: 756,
    altEn: 'Smiling Ethiopian community volunteers and healthcare worker standing together outdoors after a voluntary blood drive',
    altAm: 'ከደም ልገሳ ዘመቻ በኋላ በአንድነት የቆሙ ፈገግ ያሉ ኢትዮጵያውያን በጎ ፈቃደኞች',
    captionEn: 'Ethiopian volunteer community standing together for life',
    captionAm: 'ሕይወትን ለማዳን በአንድነት የቆመ የኢትዮጵያ በጎ ፈቃደኞች ማህበረሰብ',
  },
];

const ShieldIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
    <path d="m9 12 2 2 4-4" />
  </svg>
);

const UsersIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
    <circle cx="9" cy="7" r="4" />
    <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
    <path d="M16 3.13a4 4 0 0 1 0 7.75" />
  </svg>
);

const HospitalIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M3 21h18" />
    <path d="M5 21V7l7-4 7 4v14" />
    <path d="M12 9v6" />
    <path d="M9 12h6" />
  </svg>
);

const DropletIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 2.7S5 10 5 14.5a7 7 0 0 0 14 0C19 10 12 2.7 12 2.7z" />
  </svg>
);

const CalendarIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="3" y="4" width="18" height="18" rx="2" />
    <path d="M16 2v4M8 2v4M3 10h18" />
  </svg>
);

const ActivityIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
  </svg>
);

const GlobeIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="12" cy="12" r="10" />
    <path d="M2 12h20" />
    <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
  </svg>
);

const CheckCircleIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="12" cy="12" r="10" />
    <path d="m9 12 2 2 4-4" />
  </svg>
);

export const HomePage: React.FC = () => {
  const { navigate, locale, t, useEthiopian } = useApp();
  const isAm = locale === 'am';

  const [overview, setOverview] = useState<any>(null);
  const [compat, setCompat] = useState<any[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [showMatrix, setShowMatrix] = useState<boolean>(false);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);

  const loadData = useCallback(() => {
    setLoading(true);
    Promise.all([apiRequest('/public/overview'), apiRequest('/public/compatibility')])
      .then(([ov, cm]) => {
        setOverview(ov);
        setCompat(cm.matrix || []);
      })
      .catch(() => {
        setOverview(null);
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Accessible keyboard handling for Lightbox
  useEffect(() => {
    if (lightboxIndex === null) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightboxIndex(null);
      if (e.key === 'ArrowRight') setLightboxIndex((i) => (i === null ? null : (i + 1) % GALLERY_PHOTOS.length));
      if (e.key === 'ArrowLeft') setLightboxIndex((i) => (i === null ? null : (i - 1 + GALLERY_PHOTOS.length) % GALLERY_PHOTOS.length));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lightboxIndex]);

  const stats = overview?.stats;
  const settings = overview?.settings;
  const stockByType: Record<string, number> = overview?.stockByType || {};
  const campaigns: any[] = overview?.campaigns || [];
  const facilities: any[] = overview?.facilities || [];
  const compatMap = new Map<string, any>(compat.map((row) => [row.recipientBloodType, row]));
  const activePhoto = lightboxIndex !== null ? GALLERY_PHOTOS[lightboxIndex] : null;

  return (
    <>
      {/* 1. Hero Section */}
      <section className="home-hero">
        <div className="container home-hero-grid">
          <div>
            <span className="home-pill">
              <span className="home-pill-dot" aria-hidden="true" />
              {isAm ? 'ፈቃደኝነት • ደህንነት • ቀጥታ ትብብር' : 'Voluntary • Safe • Connected'}
            </span>
            <h1 className="home-hero-title">
              {isAm ? (
                <>
                  ሕይወትን በ<span>ደም ልገሳ</span> እናገናኛለን።
                </>
              ) : (
                <>
                  Connecting Lives Through <span>Blood Donation.</span>
                </>
              )}
            </h1>
            <p className="home-hero-desc">
              {isAm
                ? 'ብለድሊንክ ኢትዮጵያ ፈቃደኛ ለጋሾችን፣ የደም ባንኮችን እና ሆስፒታሎችን በአንድ ደህንነቱ የተጠበቀ፣ ግላዊነትን የሚያስቀድም እና በአማርኛና እንግሊዝኛ የሚሰራ ብሔራዊ መድረክ ያገናኛል።'
                : 'BloodLink Ethiopia unites voluntary donors, regional blood banks, and hospitals on one secure, privacy-first, bilingual platform built for fast, dignified care.'}
            </p>

            <div className="home-hero-actions">
              <button type="button" className="btn btn-primary home-btn-lg" onClick={() => navigate('/register')}>
                {isAm ? 'ለጋሽ ይሁኑ' : 'Become a Donor'}
              </button>
              <button type="button" className="btn home-btn-secondary home-btn-lg" onClick={() => navigate('/find-blood')}>
                {isAm ? 'ደም ይፈልጉ' : 'Find Blood'}
              </button>
            </div>

            <div className="home-trust-row">
              <span className="home-trust-item">
                <span className="home-trust-icon"><CheckCircleIcon /></span>
                {isAm ? '100% ፈቃደኛ እና ነፃ ልገሳ' : '100% Voluntary & Unpaid'}
              </span>
              <span className="home-trust-item">
                <span className="home-trust-icon"><CheckCircleIcon /></span>
                {isAm ? 'PDPP ግላዊነት ጥበቃ' : 'PDPP Privacy-First'}
              </span>
              <span className="home-trust-item">
                <span className="home-trust-icon"><CheckCircleIcon /></span>
                {isAm ? 'አማርኛ / English ድጋፍ' : 'Amharic / English Ready'}
              </span>
            </div>
          </div>

          <div className="home-hero-media">
            <div className="home-hero-frame">
              <img
                src="/images/photos/hero-donor-nurse.webp"
                alt={isAm
                  ? 'በአዲስ አበባ የደም ልገሳ ማዕከል ከፈቃደኛ ኢትዮጵያዊ ለጋሽ ጎን የቆመች ፈገግ ያለች ነርስ'
                  : 'Smiling Ethiopian female nurse standing beside a relaxed young Ethiopian male donor in an Addis Ababa clinic'}
                className="home-hero-img"
                width={1344}
                height={756}
                loading="eager"
                decoding="sync"
                fetchPriority="high"
                onError={onImgError}
              />
              <div className="home-hero-caption">
                <div>
                  <strong>{isAm ? 'አንድ ልገሳ እስከ ሦስት ሕይወት ያድናል' : 'One safe donation saves up to three lives'}</strong>
                  <span>{isAm ? 'የተረጋገጠ ክሊኒካዊ አቀባበልና የላብራቶሪ ምርመራ' : 'Verified clinical screening & lab safety protocols'}</span>
                </div>
                <span className="home-hero-badge">
                  <span aria-hidden="true">●</span>
                  {stats
                    ? (isAm ? `${stats.availableUnitsCount} ዝግጁ ዩኒት` : `${stats.availableUnitsCount} Units Available`)
                    : (isAm ? 'ቀጥታ መረጃ' : 'Live Network')}
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 2. Live Statistics Section (100% real API data only) */}
      <section className="home-stats-band" aria-label={isAm ? 'የቀጥታ መድረክ ስታቲስቲክስ' : 'Live platform statistics'}>
        <div className="container">
          {loading ? (
            <div className="home-stats-grid">
              {[0, 1, 2, 3].map((idx) => (
                <div key={idx} className="home-stat-card skeleton-card" aria-busy="true">
                  <div className="skeleton-line" style={{ width: '40%', height: 16 }} />
                  <div className="skeleton-line" style={{ width: '55%', height: 32 }} />
                  <div className="skeleton-line" style={{ width: '75%' }} />
                </div>
              ))}
            </div>
          ) : stats ? (
            <>
              <div className="home-stats-grid">
                <article className="home-stat-card">
                  <div className="home-stat-head">
                    <span className="home-stat-label">{isAm ? 'የተረጋገጡ ለጋሾች' : 'Verified Donors'}</span>
                    <span className="home-stat-icon"><UsersIcon /></span>
                  </div>
                  <div className="home-stat-value">{stats.verifiedDonorsCount}</div>
                </article>

                <article className="home-stat-card">
                  <div className="home-stat-head">
                    <span className="home-stat-label">{isAm ? 'የተሳኩ ልገሳዎች' : 'Successful Donations'}</span>
                    <span className="home-stat-icon success"><DropletIcon /></span>
                  </div>
                  <div className="home-stat-value">{stats.totalVerifiedDonations}</div>
                </article>

                <article className="home-stat-card">
                  <div className="home-stat-head">
                    <span className="home-stat-label">{isAm ? 'አጋር ሆስፒታሎችና ባንኮች' : 'Partner Facilities'}</span>
                    <span className="home-stat-icon navy"><HospitalIcon /></span>
                  </div>
                  <div className="home-stat-value">{stats.facilitiesCount}</div>
                </article>

                <article className="home-stat-card">
                  <div className="home-stat-head">
                    <span className="home-stat-label">{isAm ? 'ዝግጁ የደም ዩኒቶች' : 'Available Blood Units'}</span>
                    <span className="home-stat-icon"><ActivityIcon /></span>
                  </div>
                  <div className="home-stat-value">{stats.availableUnitsCount}</div>
                </article>
              </div>
              <p className="home-stats-note">
                <span aria-hidden="true">●</span>
                {isAm
                  ? 'ሁሉም አሃዞች በቀጥታ ከBloodLink backend API የተወሰዱ ናቸው።'
                  : 'All figures are fetched live from the BloodLink Ethiopia backend API — never estimated or fabricated.'}
              </p>
            </>
          ) : (
            <div className="home-stats-offline" role="status">
              <div>
                <strong>{isAm ? 'ቀጥታ መረጃ በአሁኑ ጊዜ አልተገኘም' : 'Live Platform Statistics Offline'}</strong>
                <p className="text-small text-muted" style={{ margin: '0.2rem 0 0' }}>
                  {isAm
                    ? 'የbackend API ሲገናኝ የተረጋገጡ አሃዞች ይታያሉ — ምንም ግምታዊ ቁጥር አናሳይም።'
                    : 'Connect the BloodLink backend API to view real verified counts. No fabricated figures are ever displayed.'}
                </p>
              </div>
              <button type="button" className="btn btn-outline-primary btn-sm" onClick={loadData}>
                {isAm ? 'እንደገና ሞክር' : 'Retry'}
              </button>
            </div>
          )}
        </div>
      </section>

      {/* 3. About Snapshot (Photo-rich editorial introduction) */}
      <section className="home-section">
        <div className="container home-split">
          <div className="home-split-media">
            <div className="home-photo-card">
              <img
                src="/images/photos/about-donor-reception.webp"
                alt={isAm
                  ? 'የኢትዮጵያ የጤና ባለሙያዎች ወጣት ፈቃደኛ ለጋሾችን በዘመናዊ የመቀበያ ጠረጴዛ ሲቀበሉ'
                  : 'Ethiopian healthcare professionals welcoming young volunteer blood donors at a sunlit hospital reception'}
                width={1280}
                height={720}
                loading="lazy"
                onError={onImgError}
              />
              <span className="home-photo-tag">
                {isAm ? 'ደህንነት እና አክብሮት ያለው አቀባበል' : 'Trusted National Donor Network'}
              </span>
            </div>
          </div>

          <div>
            <span className="home-eyebrow">{isAm ? 'ስለ ብለድሊንክ' : 'About BloodLink Ethiopia'}</span>
            <h2 className="home-section-title">
              {isAm ? 'ለሆስፒታሎችና ለጋሾች የተገነባ አስተማማኝ የደም አቅርቦት ስርዓት' : 'Built for Dignity, Clinical Safety, and Rapid Coordination'}
            </h2>
            <p className="home-section-desc">
              {isAm
                ? 'ብለድሊንክ ኢትዮጵያ በእጅ የሚከናወኑ መዝገቦችን በዘመናዊ ዲጂታል ሥርዓት በመተካት ሆስፒታሎች ትክክለኛውን የደም ዓይነት በፍጥነት እንዲያገኙ እና ለጋሾች የራሳቸውን የልገሳ ታሪክ በቀላሉ እንዲከታተሉ ያግዛል።'
                : 'BloodLink replaces fragmented manual records with transparent scheduling, laboratory quarantine gates, and First-Expired, First-Out (FEFO) inventory visibility — keeping every patient identity strictly anonymized.'}
            </p>
            <div className="home-hero-actions" style={{ marginTop: '1.5rem', marginBottom: 0 }}>
              <button type="button" className="btn btn-outline-primary" onClick={() => navigate('/about')}>
                {isAm ? 'ስለ እኛ የበለጠ ያንብቡ' : 'Learn More About Us'}
              </button>
              <button type="button" className="btn btn-ghost" onClick={() => navigate('/how-it-works')}>
                {isAm ? 'ሂደቱን ይመልከቱ →' : 'See How It Works →'}
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* 4. How It Works */}
      <section className="home-section home-section-alt">
        <div className="container">
          <div className="home-section-header centered">
            <span className="home-eyebrow">{isAm ? 'ቀላል ሂደት' : 'How It Works'}</span>
            <h2 className="home-section-title">{isAm ? 'በ4 ቀላል ደረጃዎች ሕይወት ያድኑ' : 'Four Simple Steps to Save a Life'}</h2>
            <p className="home-section-desc">
              {isAm
                ? 'ከምዝገባ እስከ የልገሳ ታሪክ ክትትል ድረስ ግልጽ እና ደህንነቱ የተጠበቀ ተሞክሮ።'
                : 'From initial registration to verified donation tracking, every step is guided and safe.'}
            </p>
          </div>

          <div className="home-steps-grid">
            {[
              {
                num: '1',
                icon: <UsersIcon />,
                title: isAm ? 'ይመዝገቡ' : 'Register',
                desc: isAm
                  ? 'በስልክ ወይም በኢሜይል መለያ ይፍጠሩ እና ቀላል የራስ ብቁነት ማረጋገጫ ይሙሉ።'
                  : 'Create your voluntary donor profile by phone or email and review basic eligibility criteria.',
              },
              {
                num: '2',
                icon: <CalendarIcon />,
                title: isAm ? 'የልገሳ ዕድል ያግኙ' : 'Find Opportunities',
                desc: isAm
                  ? 'በአቅራቢያዎ ያሉ የደም ባንኮችን እና የሞባይል ዘመቻዎችን አግኝተው ቀጠሮ ይያዙ።'
                  : 'Discover verified blood banks and upcoming mobile drives near you and book a time slot.',
              },
              {
                num: '3',
                icon: <DropletIcon />,
                title: isAm ? 'በደህንነት ይለግሱ' : 'Donate Safely',
                desc: isAm
                  ? 'በብቁ የሕክምና ባለሙያዎች ቁጥጥር እና በQR መለያ ካርድዎ በደህንነት ይለግሱ።'
                  : 'Donate under licensed clinical care with fast QR check-in and sterile single-use equipment.',
              },
              {
                num: '4',
                icon: <ActivityIcon />,
                title: isAm ? 'ታሪክዎን ይከታተሉ' : 'Track History',
                desc: isAm
                  ? 'የልገሳ ብዛትዎን፣ ቀጣይ ብቁ ቀንዎን እና የምስክር ወረቀቶችዎን በአንድ ቦታ ይከታተሉ።'
                  : 'View verified donations, next eligible date countdowns, milestone badges, and certificates.',
              },
            ].map((step) => (
              <article key={step.num} className="home-step-card">
                <div className="home-step-top">
                  <span className="home-step-num" aria-hidden="true">{step.num}</span>
                  <span className="home-step-icon">{step.icon}</span>
                </div>
                <h3>{step.title}</h3>
                <p>{step.desc}</p>
              </article>
            ))}
          </div>

          <div className="home-process-banner">
            <img
              src="/images/photos/donor-care-process.webp"
              alt={isAm
                ? 'ኢትዮጵያዊ ፈቃደኛ ለጋሽ የጭንቀት ኳስ ይዞ የጤና ባለሙያ የደም ግፊቱን ስትለካ'
                : 'Middle-aged Ethiopian donor holding a stress ball while an Ethiopian healthcare worker checks blood pressure'}
              className="home-process-photo"
              width={1280}
              height={720}
              loading="lazy"
              onError={onImgError}
            />
            <div className="home-process-body">
              <span className="home-eyebrow">{isAm ? 'የብቁነት መስፈርት' : 'Safety & Eligibility'}</span>
              <h3 className="home-section-title" style={{ fontSize: '1.45rem' }}>
                {isAm ? 'እያንዳንዱ ልገሳ በባለሙያ ይረጋገጣል' : 'Screened Before Every Donation'}
              </h3>
              <p className="home-section-desc">
                {isAm
                  ? 'ዕድሜ 18–65 ዓመት • ክብደት 45–50 ኪ.ግ • ሄሞግሎቢን ≥ 12.0/13.0 g/dL • የTTI ውጤት በግልና በሚስጥር ብቻ ይነገራል።'
                  : 'Standard ENBBS baseline: ages 18–65, weight 45–50 kg, Hb ≥ 12.0 g/dL (female) / 13.0 g/dL (male). All screening results remain strictly confidential.'}
              </p>
              <div className="home-hero-actions" style={{ marginTop: '1.25rem', marginBottom: 0 }}>
                <button type="button" className="btn btn-primary btn-sm" onClick={() => navigate('/donate')}>
                  {isAm ? 'የልገሳ መመሪያ ይመልከቱ' : 'View Donation Guide'}
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 5. Blood Group Section (All 8 Blood Groups) */}
      <section className="home-section">
        <div className="container">
          <div className="home-section-header centered">
            <span className="home-eyebrow">ABO / Rh</span>
            <h2 className="home-section-title">{isAm ? 'ሁሉም ስምንት የደም ዓይነቶች' : 'All Eight Blood Groups'}</h2>
            <p className="home-section-desc">
              {isAm
                ? 'የእያንዳንዱ የደም ዓይነት ሚና እና በAPI የተረጋገጠ የአሁኑ ዝግጁ ክምችት።'
                : 'Understand how every blood type helps patients — with live available stock loaded directly from the BloodLink API.'}
            </p>
          </div>

          <div className="home-process-banner" style={{ marginTop: 0, marginBottom: '2rem' }}>
            <img
              src="/images/photos/awareness-counseling.webp"
              alt={isAm
                ? 'ኢትዮጵያዊት ሐኪም ለሁለት ወጣቶች ስለ ደም ልገሳ ግንዛቤ ስትሰጥ'
                : 'Ethiopian doctor explaining voluntary blood donation awareness to two young Ethiopian adults'}
              className="home-process-photo"
              width={1280}
              height={720}
              loading="lazy"
              onError={onImgError}
            />
            <div className="home-process-body">
              <span className="home-eyebrow">{isAm ? 'የደም ልገሳ ግንዛቤ' : 'Blood Donation Awareness'}</span>
              <h3 className="home-section-title" style={{ fontSize: '1.38rem' }}>
                {isAm ? 'እያንዳንዱ የደም ዓይነት ለታካሚዎች ወሳኝ ነው' : 'Know Your Type, Protect a Neighbor'}
              </h3>
              <p className="home-section-desc">
                {isAm
                  ? 'O- ለሁሉም የRBC ተቀባዮች ይረዳል፤ AB+ ደግሞ ዓለም አቀፍ ተቀባይ ነው። መደበኛ እና ፈቃደኛ ልገሳ የኢትዮጵያን ሆስፒታሎች ሁልጊዜ ዝግጁ ያደርጋል።'
                  : 'O- supports urgent transfusions across every blood type, while AB+ plasma helps patients nationwide. Regular voluntary donation keeps Ethiopian hospitals ready every day.'}
              </p>
            </div>
          </div>

          <div className="home-blood-grid">
            {BLOOD_GROUPS.map((group) => {
              const note = BLOOD_GROUP_NOTES[group];
              const row = compatMap.get(group);
              const stockCount = stats ? Number(stockByType[group] ?? 0) : null;
              return (
                <article key={group} className="home-blood-card">
                  <div className="home-blood-top">
                    <span className="home-blood-drop" aria-label={`Blood group ${group}`}>{group}</span>
                    {stockCount !== null && (
                      <StatusBadge value={stockCount > 0 ? `${stockCount} ${isAm ? 'ዩኒት' : 'UNITS'}` : isAm ? 'አልቋል' : 'LOW'} />
                    )}
                  </div>
                  <p className="home-blood-meta">{isAm ? note.am : note.en}</p>
                  {row && (
                    <p className="home-blood-meta">
                      <strong>{isAm ? 'ተቀባይ ከ፡' : 'Receives from:'}</strong> {row.rbcDonors.join(', ')}
                    </p>
                  )}
                  {(note.tagEn || note.tagAm) && (
                    <span className="home-blood-tag">{isAm ? note.tagAm : note.tagEn}</span>
                  )}
                </article>
              );
            })}
          </div>

          <div className="home-matrix-toggle">
            <button
              type="button"
              className="btn btn-outline-primary btn-sm"
              aria-expanded={showMatrix}
              onClick={() => setShowMatrix((v) => !v)}
            >
              {showMatrix
                ? (isAm ? 'ዝርዝር የተኳሃኝነት ሰንጠረዥ ደብቅ' : 'Hide Full Compatibility Matrix')
                : (isAm ? 'ዝርዝር የABO/Rh ተኳሃኝነት ሰንጠረዥ አሳይ' : 'Show Full Compatibility Matrix')}
            </button>
          </div>

          {showMatrix && (
            <div style={{ marginTop: '1.5rem' }}>
              {loading ? (
                <LoadingState label={t.loading} />
              ) : compat.length > 0 ? (
                <div className="card table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>{isAm ? 'ተቀባይ የደም ዓይነት' : 'Recipient Type'}</th>
                        <th>{isAm ? 'ተኳሃኝ የRBC ለጋሾች' : 'Compatible RBC Donors'}</th>
                        <th>{isAm ? 'ተኳሃኝ የፕላዝማ ለጋሾች' : 'Compatible Plasma Donors'}</th>
                        <th>{isAm ? 'ዝግጁ ዩኒቶች' : 'Available Stock'}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {compat.map((row) => (
                        <tr key={row.recipientBloodType}>
                          <td><strong>{row.recipientBloodType}</strong></td>
                          <td>{row.rbcDonors.join(', ')}</td>
                          <td>{row.plasmaDonors.join(', ')}</td>
                          <td><StatusBadge value={String(stockByType[row.recipientBloodType] ?? 0)} /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <EmptyState
                  title={isAm ? 'የተኳሃኝነት መረጃ አልተገኘም' : 'Compatibility matrix unavailable'}
                  description={isAm ? 'እባክዎ backend API ግንኙነትን ያረጋግጡ።' : 'Connect the backend API to view the live compatibility lookup table.'}
                />
              )}
            </div>
          )}
        </div>
      </section>

      {/* 6. Why BloodLink */}
      <section className="home-section home-section-alt">
        <div className="container home-split reverse">
          <div className="home-split-media">
            <div className="home-photo-card">
              <img
                src="/images/photos/why-hospital-team.webp"
                alt={isAm
                  ? 'ሁለት የሕክምና ባለሙያዎች በሆስፒታል ደም ባንክ ውስጥ ክምችትን በታብሌት ሲያስተባብሩ'
                  : 'Two African medical professionals coordinating hospital blood bank inventory on a tablet'}
                width={1280}
                height={720}
                loading="lazy"
                onError={onImgError}
              />
              <span className="home-photo-tag">
                {isAm ? 'የላብራቶሪ እና የሆስፒታል ትብብር' : 'Hospital-Connected Operations'}
              </span>
            </div>
          </div>

          <div>
            <span className="home-eyebrow">{isAm ? 'ለምን ብለድሊንክ?' : 'Why BloodLink'}</span>
            <h2 className="home-section-title">
              {isAm ? 'ለእምነት፣ ለፍጥነት እና ለግላዊነት የተነደፈ' : 'Engineered for Trust, Accuracy, and Access'}
            </h2>
            <p className="home-section-desc">
              {isAm
                ? 'እያንዳንዱ መረጃ ከለጋሽ ምዝገባ እስከ ሆስፒታል አቅርቦት ድረስ በጥብቅ የደህንነትና የግላዊነት ደረጃ ይጠበቃል።'
                : 'Every workflow protects donor privacy, verifies laboratory safety before release, and supports reliable access across Ethiopia.'}
            </p>

            <div className="home-feature-list">
              <article className="home-feature-item">
                <span className="home-feature-icon"><ShieldIcon /></span>
                <h3>{isAm ? 'ደህንነቱ የተጠበቀ መድረክ' : 'Secure Platform'}</h3>
                <p>{isAm ? 'በሚና የተከፈለ ፈቃድ፣ የማይቀየር የኦዲት መዝገብ እና የPDPP ግላዊነት ጥበቃ።' : 'Role-based access, immutable audit trails, and anonymized patient reference codes.'}</p>
              </article>

              <article className="home-feature-item">
                <span className="home-feature-icon"><ActivityIcon /></span>
                <h3>{isAm ? 'አስተማማኝ መረጃ' : 'Reliable Information'}</h3>
                <p>{isAm ? 'በቀጥታ ከዳታቤዝ የሚመጣ የክምችት፣ የማብቂያ ቀን (FEFO) እና የተኳሃኝነት መረጃ።' : 'Real-time availability, quarantine gates, and First-Expired, First-Out tracking.'}</p>
              </article>

              <article className="home-feature-item">
                <span className="home-feature-icon"><HospitalIcon /></span>
                <h3>{isAm ? 'የሆስፒታል ትስስር' : 'Hospital Connectivity'}</h3>
                <p>{isAm ? 'ሆስፒታሎችንና ክልላዊ የደም ባንኮችን ለፈጣን የድንገተኛ ምላሽ ያገናኛል።' : 'Coordinates emergency, urgent, and routine blood requests across partner facilities.'}</p>
              </article>

              <article className="home-feature-item">
                <span className="home-feature-icon"><GlobeIcon /></span>
                <h3>{isAm ? 'ተደራሽ የለጋሽ አገልግሎት' : 'Accessible Donor Services'}</h3>
                <p>{isAm ? 'አማርኛና እንግሊዝኛ፣ የኢትዮጵያ ቀን መቁጠሪያ እና ከመስመር ውጭ የሚሰራ QR ካርድ።' : 'Bilingual Amharic/English UX, Ethiopian Calendar dates, and offline-ready QR cards.'}</p>
              </article>
            </div>
          </div>
        </div>
      </section>

      {/* 7. Active Campaigns & Partner Facilities (Real API Data) */}
      {(campaigns.length > 0 || facilities.length > 0) && (
        <section className="home-section">
          <div className="container">
            <div className="home-section-header">
              <span className="home-eyebrow">{isAm ? 'ንቁ ዘመቻዎችና ተቋማት' : 'Community Drives'}</span>
              <h2 className="home-section-title">{t.campaignsTitle}</h2>
            </div>

            {campaigns.length > 0 && (
              <div className="home-campaigns-grid">
                {campaigns.slice(0, 4).map((c: any, idx: number) => (
                  <article key={c.id} className="home-campaign-card">
                    <img
                      src={idx % 2 === 0 ? '/images/photos/donor-clinic-smile.webp' : '/images/photos/community-drive-tent.webp'}
                      alt={isAm ? `${c.titleAm} — የደም ልገሳ ዘመቻ` : `${c.title} — Ethiopian community blood donation drive`}
                      className="home-campaign-img"
                      width={1280}
                      height={720}
                      loading="lazy"
                      onError={onImgError}
                    />
                    <div className="home-campaign-body">
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                        <StatusBadge value={c.status} />
                        <span className="text-small text-muted">{c.areaType}</span>
                      </div>
                      <h3>{isAm ? c.titleAm : c.title}</h3>
                      <p className="text-muted text-small" style={{ marginBottom: 0 }}>
                        {c.venue} • {formatDisplayDate(c.startsAt, locale, useEthiopian)}
                      </p>
                      <div className="home-campaign-footer">
                        <button type="button" className="btn btn-outline-primary btn-sm" onClick={() => navigate('/campaigns')}>
                          {t.ctaJoinVolunteer}
                        </button>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            )}

            {facilities.length > 0 && (
              <div className="grid-3" style={{ marginTop: campaigns.length > 0 ? '1.75rem' : 0 }}>
                {facilities.slice(0, 6).map((f: any) => (
                  <article key={f.id} className="card">
                    <h3 style={{ fontSize: '1rem', marginBottom: '0.25rem' }}>{isAm ? f.nameAm : f.name}</h3>
                    <p className="text-small text-muted" style={{ marginBottom: 0 }}>
                      {f.facilityType} • {f.city}
                    </p>
                  </article>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      {/* 8. Photo Gallery with Accessible Lightbox */}
      <section className={`home-section${campaigns.length > 0 || facilities.length > 0 ? ' home-section-alt' : ''}`}>
        <div className="container">
          <div className="home-section-header centered">
            <span className="home-eyebrow">{isAm ? 'የማህበረሰብ ጋለሪ' : 'Photo Gallery'}</span>
            <h2 className="home-section-title">
              {isAm ? 'ለጋሾች፣ ባለሙያዎች እና የማህበረሰብ ዘመቻዎች' : 'People Behind Every Safe Donation'}
            </h2>
            <p className="home-section-desc">
              {isAm
                ? 'ምስሎቹን በትልቁ ለመመልከት በማንኛውም ፎቶ ላይ ይጫኑ።'
                : 'Select any photograph to open a full-size view. Use arrow keys or Escape to navigate.'}
            </p>
          </div>

          <div className="home-gallery-grid">
            {GALLERY_PHOTOS.map((photo, idx) => (
              <button
                key={photo.src}
                type="button"
                className="home-gallery-item"
                onClick={() => setLightboxIndex(idx)}
                aria-label={isAm ? `ምስል ክፈት፡ ${photo.captionAm}` : `Open image: ${photo.captionEn}`}
              >
                <img
                  src={photo.src}
                  alt={isAm ? photo.altAm : photo.altEn}
                  width={photo.width}
                  height={photo.height}
                  loading="lazy"
                  onError={onImgError}
                />
                <span className="home-gallery-caption">{isAm ? photo.captionAm : photo.captionEn}</span>
              </button>
            ))}
          </div>

          <p className="home-photo-attr">
            {isAm
              ? 'ፎቶዎች፡ ለBloodLink Ethiopia የተዘጋጁ ኢትዮጵያዊ የአርትኦት ዲሞ ምስሎች (በአካባቢው WebP ተመቻችተው የተቀመጡ)። ዝርዝር ምንጭ እና ፈቃድ በdocs/ETHIOPIAN_DEMO_PHOTOS_REPORT.md ውስጥ ይገኛል።'
              : 'Photography: Original Ethiopian-themed editorial demo assets created for BloodLink Ethiopia (locally hosted WebP). See docs/ETHIOPIAN_DEMO_PHOTOS_REPORT.md for provenance and license notes.'}
          </p>
        </div>
      </section>

      {/* 8.5 Interactive Donor Tools (Quiz, Compatibility & Ethiopian Blood Banks) */}
      <DonorToolsSection />

      {/* 9. Final Voluntary Call To Action + Emergency Hotline + FAQ */}
      <section className="home-section">
        <div className="container">
          <div className="alert alert-danger home-emergency-box" role="region" aria-label={t.emergencyTitle}>
            <div>
              <strong>{t.emergencyTitle}</strong>
              <p style={{ margin: '0.3rem 0 0' }}>
                {t.emergencyDesc} ({isAm ? 'የአስቸኳይ መስመር' : 'Emergency Hotline'}: <strong>{settings?.emergencyHotline || '907'}</strong>)
              </p>
            </div>
          </div>

          <div className="home-cta-banner">
            <img
              src="/images/photos/cta-community-volunteers.webp"
              alt={isAm
                ? 'ከደም ልገሳ ዘመቻ በኋላ በአንድነት የቆሙ ፈገግ ያሉ ኢትዮጵያውያን በጎ ፈቃደኞች'
                : 'Smiling Ethiopian community volunteers and healthcare worker together after a voluntary blood donation drive'}
              className="home-cta-bg"
              width={1344}
              height={756}
              loading="lazy"
              onError={onImgError}
            />
            <div className="home-cta-overlay" aria-hidden="true" />
            <div className="home-cta-content">
              <span className="home-pill on-dark">
                {isAm ? 'ፈቃደኛ • ነፃ • ሰብአዊ ተሳትፎ' : 'Voluntary • Unpaid • Life-Saving'}
              </span>
              <h2>
                {isAm ? 'በፈቃደኝነት ይመዝገቡ እና ለማህበረሰብዎ ድጋፍ ይሁኑ' : 'Join Voluntarily and Strengthen Ethiopia’s Blood Supply'}
              </h2>
              <p>
                {isAm
                  ? 'ደም ልገሳ ሙሉ በሙሉ በፈቃደኝነት እና ያለምንም ክፍያ የሚሰጥ ሰብአዊ አገልግሎት ነው። መቼና የት መለገስ እንደሚፈልጉ ሁልጊዜ እርስዎ ይወስናሉ።'
                  : 'Blood donation on BloodLink Ethiopia is strictly voluntary and unpaid. Participation is always your choice — register to stay informed about safe local drives whenever you are ready to help.'}
              </p>
              <div className="home-cta-actions">
                <button type="button" className="btn home-btn-lg home-cta-light-btn" onClick={() => navigate('/register')}>
                  {isAm ? 'በፈቃደኝነት ይመዝገቡ' : 'Become a Donor'}
                </button>
                <button type="button" className="btn home-btn-lg home-cta-outline-btn" onClick={() => navigate('/campaigns')}>
                  {isAm ? 'ዘመቻዎችን ይመልከቱ' : 'Explore Campaigns'}
                </button>
              </div>
            </div>
          </div>

          <div className="home-faq-list" style={{ marginTop: '3rem' }}>
            <div className="section-header" style={{ marginBottom: '1.25rem' }}>
              <h2 className="home-section-title" style={{ fontSize: '1.5rem' }}>{t.faqTitle}</h2>
            </div>
            <details className="faq-item">
              <summary>{isAm ? 'የታካሚ ስም ለለጋሾች ይታያል?' : 'Are patient names ever shown to donors?'}</summary>
              <p className="text-muted text-small">
                {isAm
                  ? 'በፍጹም። በPDPP አዋጅ 1321/2024 መሠረት የታካሚ ስም አይከማችም ወይም አይጋለጥም፤ patient_ref_code ብቻ ይጠቀማል።'
                  : 'Never. Under PDPP Proclamation No. 1321/2024, BloodLink stores and exposes only anonymized patient_ref_code values.'}
              </p>
            </details>
            <details className="faq-item">
              <summary>{isAm ? 'ደም ልገሳ ክፍያ አለው ወይስ ግዴታ ነው?' : 'Is blood donation paid or compulsory?'}</summary>
              <p className="text-muted text-small">
                {isAm
                  ? 'አይደለም። ደም ልገሳ ሙሉ በሙሉ በፈቃደኝነት እና ያለምንም ክፍያ የሚሰጥ ሰብአዊ አገልግሎት ነው።'
                  : 'No. Blood donation is strictly voluntary and unpaid. Donors choose freely whether and when to participate.'}
              </p>
            </details>
            <details className="faq-item">
              <summary>{isAm ? 'የTTI ምርመራ ውጤት እንዴት ይነገራል?' : 'How are TTI screening results communicated?'}</summary>
              <p className="text-muted text-small">
                {isAm
                  ? 'በSMS ወይም በPush notification ምንም ዝርዝር የምርመራ ውጤት አይላክም፤ ለግል ምክር ወደ ደም ባንክ እንዲመጡ ብቻ በጥንቃቄ ይጠየቃሉ።'
                  : 'Raw screening markers are never sent via SMS or push notification. Donors receive only a confidential invitation for private clinical counseling.'}
              </p>
            </details>
          </div>
        </div>
      </section>

      {/* Accessible Lightbox Modal */}
      {activePhoto && lightboxIndex !== null && (
        <div
          className="home-lightbox"
          role="dialog"
          aria-modal="true"
          aria-label={isAm ? activePhoto.captionAm : activePhoto.captionEn}
          onClick={() => setLightboxIndex(null)}
        >
          <div className="home-lightbox-dialog" onClick={(e) => e.stopPropagation()}>
            <img
              src={activePhoto.src}
              alt={isAm ? activePhoto.altAm : activePhoto.altEn}
              className="home-lightbox-img"
              onError={onImgError}
            />
            <div className="home-lightbox-bar">
              <div>
                <strong>{isAm ? activePhoto.captionAm : activePhoto.captionEn}</strong>
                <div className="text-small text-muted">
                  {lightboxIndex + 1} / {GALLERY_PHOTOS.length}
                </div>
              </div>
              <div className="home-lightbox-controls">
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setLightboxIndex((lightboxIndex - 1 + GALLERY_PHOTOS.length) % GALLERY_PHOTOS.length)}
                  aria-label={isAm ? 'ቀዳሚ ምስል' : 'Previous photo'}
                >
                  ←
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setLightboxIndex((lightboxIndex + 1) % GALLERY_PHOTOS.length)}
                  aria-label={isAm ? 'ቀጣይ ምስል' : 'Next photo'}
                >
                  →
                </button>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => setLightboxIndex(null)}
                >
                  {isAm ? 'ዝጋ' : 'Close'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
