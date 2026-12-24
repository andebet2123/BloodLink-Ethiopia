import React, { useMemo, useState } from 'react';
import { useApp } from '../context/AppContext';
import { formatDisplayDate } from '../utils/ethiopianCalendar';

const BLOOD_TYPES = ['O-', 'O+', 'A-', 'A+', 'B-', 'B+', 'AB-', 'AB+'] as const;

const RBC_COMPAT: Record<string, { donateTo: string[]; receiveFrom: string[] }> = {
  'O-': { donateTo: ['O-', 'O+', 'A-', 'A+', 'B-', 'B+', 'AB-', 'AB+'], receiveFrom: ['O-'] },
  'O+': { donateTo: ['O+', 'A+', 'B+', 'AB+'], receiveFrom: ['O-', 'O+'] },
  'A-': { donateTo: ['A-', 'A+', 'AB-', 'AB+'], receiveFrom: ['O-', 'A-'] },
  'A+': { donateTo: ['A+', 'AB+'], receiveFrom: ['O-', 'O+', 'A-', 'A+'] },
  'B-': { donateTo: ['B-', 'B+', 'AB-', 'AB+'], receiveFrom: ['O-', 'B-'] },
  'B+': { donateTo: ['B+', 'AB+'], receiveFrom: ['O-', 'O+', 'B-', 'B+'] },
  'AB-': { donateTo: ['AB-', 'AB+'], receiveFrom: ['O-', 'A-', 'B-', 'AB-'] },
  'AB+': { donateTo: ['AB+'], receiveFrom: ['O-', 'O+', 'A-', 'A+', 'B-', 'B+', 'AB-', 'AB+'] },
};

const ETHIOPIAN_BLOOD_BANKS = [
  { nameEn: 'Ethiopian National Blood Bank Service', nameAm: 'የኢትዮጵያ ብሔራዊ የደም ባንክ አገልግሎት', cityEn: 'Addis Ababa', cityAm: 'አዲስ አበባ', phone: '+251115513140', hotline: false, query: 'Ethiopian National Blood Bank Service, Addis Ababa, Ethiopia' },
  { nameEn: 'Bahir Dar Regional Blood Bank', nameAm: 'ባህር ዳር ክልላዊ የደም ባንክ', cityEn: 'Bahir Dar', cityAm: 'ባህር ዳር', phone: '907', hotline: true, query: 'Bahir Dar Blood Bank, Bahir Dar, Ethiopia' },
  { nameEn: 'Gondar Regional Blood Bank', nameAm: 'ጎንደር ክልላዊ የደም ባንክ', cityEn: 'Gondar', cityAm: 'ጎንደር', phone: '907', hotline: true, query: 'Gondar Blood Bank, Gondar, Ethiopia' },
  { nameEn: 'Dessie Regional Blood Bank', nameAm: 'ደሴ ክልላዊ የደም ባንክ', cityEn: 'Dessie', cityAm: 'ደሴ', phone: '907', hotline: true, query: 'Dessie Blood Bank, Dessie, Ethiopia' },
  { nameEn: 'Jimma Regional Blood Bank', nameAm: 'ጅማ ክልላዊ የደም ባንክ', cityEn: 'Jimma', cityAm: 'ጅማ', phone: '907', hotline: true, query: 'Jimma Blood Bank, Jimma, Ethiopia' },
  { nameEn: 'Hawassa Regional Blood Bank', nameAm: 'ሀዋሳ ክልላዊ የደም ባንክ', cityEn: 'Hawassa', cityAm: 'ሀዋሳ', phone: '907', hotline: true, query: 'Hawassa Blood Bank, Hawassa, Ethiopia' },
  { nameEn: 'Mekelle Regional Blood Bank', nameAm: 'መቐለ ክልላዊ የደም ባንክ', cityEn: 'Mekelle', cityAm: 'መቐለ', phone: '907', hotline: true, query: 'Mekelle Blood Bank, Mekelle, Ethiopia' },
  { nameEn: 'Dire Dawa Regional Blood Bank', nameAm: 'ድሬዳዋ ክልላዊ የደም ባንክ', cityEn: 'Dire Dawa', cityAm: 'ድሬዳዋ', phone: '907', hotline: true, query: 'Dire Dawa Blood Bank, Dire Dawa, Ethiopia' },
];

export const DonorToolsSection: React.FC = () => {
  const { locale, useEthiopian } = useApp();
  const isAm = locale === 'am';

  const [answers, setAnswers] = useState<boolean[]>([true, true, true, true, true]);
  const [lastDonation, setLastDonation] = useState('');
  const [selectedType, setSelectedType] = useState<(typeof BLOOD_TYPES)[number]>('O-');

  const isEligible = answers.every(Boolean);
  const questions = [
    isAm ? 'ዕድሜዎ በ18 እና 65 መካከል ነው?' : 'Are you between 18 and 65 years old?',
    isAm ? 'ክብደትዎ ≥ 50 ኪ.ግ ነው?' : 'Is your weight at least 50 kg?',
    isAm ? 'ዛሬ ጤነኛ ይሰማዎታል (ትኩሳት/ጉንፋን የለም)?' : 'Do you feel healthy today (no fever or cold)?',
    isAm ? 'የመጨረሻ ልገሳዎ ከ90 ቀን በላይ ነው (ወይም የመጀመሪያዎ)?' : 'Was your last donation over 90 days ago (or first time)?',
    isAm ? 'ባለፉት 6 ወራት ቀዶ ጥገና ወይም ንቅሳት አላደረጉም?' : 'No surgery, tattoo, or piercing in the last 6 months?',
  ];

  const countdown = useMemo(() => {
    if (!lastDonation) return null;
    const parsed = new Date(`${lastDonation}T00:00:00Z`);
    if (Number.isNaN(parsed.getTime())) return null;
    const elapsedDays = Math.floor((Date.now() - parsed.getTime()) / 86_400_000);
    const daysLeft = Math.max(0, 90 - elapsedDays);
    const nextDate = new Date(parsed.getTime() + 90 * 86_400_000).toISOString();
    return { daysLeft, nextDate };
  }, [lastDonation]);

  const compat = RBC_COMPAT[selectedType];

  return (
    <section className="home-section home-section-alt" id="donor-tools">
      <div className="container">
        <div className="home-section-header centered">
          <span className="home-eyebrow">{isAm ? 'በይነተገናኝ መሣሪያዎች' : 'Interactive Donor Tools'}</span>
          <h2 className="home-section-title">
            {isAm ? 'ብቁነት መፈተሻ፣ ተስማሚነት እና የደም ባንኮች' : 'Eligibility Quiz, Compatibility & Blood Banks'}
          </h2>
          <p className="home-section-desc">
            {isAm
              ? 'ሳይገቡም ብቁነትዎን ይፈትሹ፣ የደም አይነት ተስማሚነትን ይመልከቱ እና በአቅራቢያዎ ያሉ የኢትዮጵያ ደም ባንኮችን ያግኙ።'
              : 'No login required — check your eligibility, explore ABO/Rh compatibility, and reach major Ethiopian blood banks in one tap.'}
          </p>
        </div>

        {/* 1. Eligibility Quiz + 90-Day Countdown */}
        <div className="grid-2" style={{ alignItems: 'start', marginBottom: '2rem' }}>
          <div className="card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', marginBottom: '1rem', flexWrap: 'wrap' }}>
              <h3 style={{ margin: 0 }}>{isAm ? 'ባለ 5 ጥያቄ የብቁነት መፈተሻ' : '5-Question Eligibility Quiz'}</h3>
              <span className={`badge ${isEligible ? 'badge-routine' : 'badge-urgent'}`}>
                <span aria-hidden="true">{isEligible ? '✓' : '◆'}</span>
                <span>{isEligible ? (isAm ? 'ብቁ' : 'ELIGIBLE') : (isAm ? 'ጊዜያዊ ዕገዳ' : 'DEFERRED')}</span>
              </span>
            </div>

            <div className="form-stack">
              {questions.map((q, idx) => (
                <label key={q} className="tools-quiz-row">
                  <span>{idx + 1}. {q}</span>
                  <input
                    type="checkbox"
                    checked={answers[idx]}
                    onChange={(e) => {
                      const next = [...answers];
                      next[idx] = e.target.checked;
                      setAnswers(next);
                    }}
                  />
                </label>
              ))}
            </div>

            <div className={`alert ${isEligible ? 'alert-info' : 'alert-warning'}`} style={{ marginTop: '1rem' }} role="status">
              {isEligible
                ? (isAm ? 'ውጤት፡ ለቀዳሚ ብቁነት ዝግጁ ነዎት! (የመጨረሻ ምርመራ በደም ባንክ ይረጋገጣል።)' : 'Result: Preliminarily eligible! Final clinical screening is done at the blood bank.')
                : (isAm ? 'ውጤት፡ ጊዜያዊ ዕገዳ — እባክዎ የደም ባንክ ባለሙያ ያማክሩ።' : 'Result: Temporarily deferred — please consult a blood bank clinician.')}
            </div>
          </div>

          <div className="card form-stack">
            <h3 style={{ margin: 0 }}>{isAm ? 'የ90 ቀን ቆጣሪ (Countdown)' : '90-Day Donation Countdown'}</h3>
            <p className="text-muted text-small" style={{ margin: 0 }}>
              {isAm ? 'የመጨረሻ ልገሳ ቀንዎን ያስገቡ እና የሚቀጥለውን ብቁ ቀን ይመልከቱ።' : 'Enter your last donation date to see how many days remain until you can donate again.'}
            </p>
            <div className="field">
              <label htmlFor="last-donation-date">{isAm ? 'የመጨረሻ ልገሳ ቀን' : 'Last Donation Date'}</label>
              <input
                id="last-donation-date"
                type="date"
                className="input"
                max={new Date().toISOString().split('T')[0]}
                value={lastDonation}
                onChange={(e) => setLastDonation(e.target.value)}
              />
            </div>

            {countdown && (
              <div className={`alert ${countdown.daysLeft === 0 ? 'alert-info' : 'alert-warning'}`} role="status">
                <div>
                  <strong>
                    {countdown.daysLeft === 0
                      ? (isAm ? '✓ አሁን መለገስ ይችላሉ!' : '✓ You can donate now!')
                      : (isAm ? `◆ ለቀጣዩ ልገሳ ${countdown.daysLeft} ቀናት ቀሩዎት` : `◆ ${countdown.daysLeft} days left until next donation`)}
                  </strong>
                  <div className="text-small" style={{ marginTop: '0.25rem' }}>
                    {isAm ? 'ቀጣይ ብቁ ቀን፡' : 'Next eligible date:'}{' '}
                    {formatDisplayDate(countdown.nextDate, locale, useEthiopian)}
                  </div>
                </div>
              </div>
            )}

            {/* 2. Interactive Blood Compatibility Chart */}
            <hr style={{ border: 0, borderTop: '1px solid var(--border-color)', margin: '0.5rem 0' }} />
            <h3 style={{ margin: 0 }}>{isAm ? 'የደም አይነት ተስማሚነት መመሪያ' : 'Blood Compatibility Chart (RBC)'}</h3>
            <div className="tools-chip-row" role="group" aria-label={isAm ? 'የደም አይነት ምረጥ' : 'Select blood type'}>
              {BLOOD_TYPES.map((bt) => (
                <button
                  key={bt}
                  type="button"
                  className={`btn btn-sm ${selectedType === bt ? 'btn-primary' : ''}`}
                  aria-pressed={selectedType === bt}
                  onClick={() => setSelectedType(bt)}
                >
                  {bt}
                </button>
              ))}
            </div>
            <div>
              <div className="text-small" style={{ fontWeight: 700, marginBottom: '0.35rem' }}>
                {isAm ? 'ለማን መለገስ ይችላል? (Can Donate To)' : 'Can Donate To'}
              </div>
              <div className="tools-chip-row">
                {compat.donateTo.map((bt) => (
                  <span key={bt} className="badge badge-routine">✓ {bt}</span>
                ))}
              </div>
            </div>
            <div>
              <div className="text-small" style={{ fontWeight: 700, marginBottom: '0.35rem' }}>
                {isAm ? 'ከማን መቀበል ይችላል? (Can Receive From)' : 'Can Receive From'}
              </div>
              <div className="tools-chip-row">
                {compat.receiveFrom.map((bt) => (
                  <span key={bt} className="badge badge-info">● {bt}</span>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* 3. Nearby Ethiopian Blood Banks Directory */}
        <div>
          <h3 style={{ marginBottom: '1rem' }}>
            {isAm ? 'ዋና ዋና የኢትዮጵያ የደም ባንኮች (8 ከተሞች)' : 'Major Ethiopian Blood Banks (8 Cities)'}
          </h3>
          <div className="tools-banks-grid">
            {ETHIOPIAN_BLOOD_BANKS.map((bank) => (
              <article key={bank.cityEn} className="card tools-bank-card">
                <div>
                  <h4 style={{ margin: '0 0 0.25rem', fontSize: '0.98rem' }}>{isAm ? bank.nameAm : bank.nameEn}</h4>
                  <p className="text-small text-muted" style={{ marginBottom: '0.75rem' }}>
                    {isAm ? bank.cityAm : bank.cityEn} • {bank.phone}
                    {bank.hotline ? (isAm ? ' (ብሔራዊ መስመር)' : ' (National Hotline)') : ''}
                  </p>
                </div>
                <div className="tools-bank-actions">
                  <a
                    className="btn btn-sm"
                    href={`https://maps.google.com/?q=${encodeURIComponent(bank.query)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {isAm ? 'ካርታ (Maps)' : 'Directions'}
                  </a>
                  <a className="btn btn-primary btn-sm" href={`tel:${bank.phone}`}>
                    {isAm ? 'ደውል' : 'Call'}
                  </a>
                </div>
              </article>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
};

export const DonorToolsPage: React.FC = () => <DonorToolsSection />;
