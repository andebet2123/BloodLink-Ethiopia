import React from 'react';
import { Locale } from '../utils/ethiopianCalendar';

interface StockBarChartProps {
  stockByType: Record<string, number>;
  locale: Locale;
}

export const StockBarChart: React.FC<StockBarChartProps> = ({ stockByType, locale }) => {
  const entries = Object.entries(stockByType || {});
  const maxVal = Math.max(2, ...entries.map(([, v]) => v));
  const w = 440;
  const h = 190;
  const barW = 36;
  const gap = 16;

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="chart-svg" role="img" aria-label={locale === 'am' ? 'የደም ክምችት በደም አይነት' : 'Available blood stock by type'}>
      <title>{locale === 'am' ? 'የደም ክምችት በደም አይነት' : 'Available Blood Stock by Type'}</title>
      {entries.map(([bt, count], i) => {
        const isLow = count <= 1;
        const barH = Math.max(count > 0 ? 12 : 4, Math.round((count / maxVal) * 120));
        const x = 18 + i * (barW + gap);
        const y = 148 - barH;
        return (
          <g key={bt}>
            <rect x={x} y={y} width={barW} height={barH} rx={6} fill={isLow ? '#b91c1c' : '#047857'} />
            <text x={x + barW / 2} y={y - 6} textAnchor="middle" fontSize="11" fontWeight="700" fill="currentColor">
              {count}{isLow ? '!' : ''}
            </text>
            <text x={x + barW / 2} y={168} textAnchor="middle" fontSize="11" fontWeight="700" fill="currentColor">
              {bt}
            </text>
          </g>
        );
      })}
      <line x1="10" y1="149" x2={w - 10} y2="149" stroke="currentColor" strokeOpacity="0.2" strokeWidth="1" />
    </svg>
  );
};

interface TrendChartProps {
  trend: Array<{ month: string; donations: number; requests: number }>;
  locale: Locale;
}

export const MonthlyTrendChart: React.FC<TrendChartProps> = ({ trend, locale }) => {
  const safeTrend = trend.length >= 2
    ? trend
    : trend.length === 1
      ? [{ month: 'Prev', donations: 0, requests: 0 }, trend[0]]
      : [{ month: 'N/A', donations: 0, requests: 0 }, { month: 'Now', donations: 0, requests: 0 }];

  const w = 440;
  const h = 190;
  const padX = 36;
  const maxVal = Math.max(2, ...safeTrend.flatMap((d) => [d.donations, d.requests]));
  const toX = (i: number) => padX + (i / (safeTrend.length - 1)) * (w - padX * 2);
  const toY = (v: number) => 146 - (v / maxVal) * 112;

  const donPts = safeTrend.map((d, i) => `${toX(i)},${toY(d.donations)}`).join(' ');
  const reqPts = safeTrend.map((d, i) => `${toX(i)},${toY(d.requests)}`).join(' ');

  return (
    <div>
      <svg viewBox={`0 0 ${w} ${h}`} className="chart-svg" role="img" aria-label={locale === 'am' ? 'ወርሃዊ የልገሳ እና የጥያቄ ሂደት' : 'Monthly donations versus hospital requests'}>
        <title>{locale === 'am' ? 'ወርሃዊ የልገሳ እና የጥያቄ ሂደት' : 'Monthly Donations vs Requests'}</title>
        <line x1={padX} y1="146" x2={w - padX} y2="146" stroke="currentColor" strokeOpacity="0.2" />
        <polyline fill="none" stroke="#047857" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" points={donPts} />
        <polyline fill="none" stroke="#b91c1c" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" strokeDasharray="6 4" points={reqPts} />
        {safeTrend.map((d, i) => (
          <g key={d.month}>
            <circle cx={toX(i)} cy={toY(d.donations)} r="5" fill="#047857" />
            <circle cx={toX(i)} cy={toY(d.requests)} r="5" fill="#b91c1c" />
            <text x={toX(i)} y="170" textAnchor="middle" fontSize="10" fill="currentColor">{d.month}</text>
          </g>
        ))}
      </svg>
      <div className="chart-legend text-small">
        <span><i className="legend-dot" style={{ background: '#047857' }} /> {locale === 'am' ? 'ልገሳዎች' : 'Donations'}</span>
        <span><i className="legend-dot" style={{ background: '#b91c1c' }} /> {locale === 'am' ? 'ጥያቄዎች' : 'Requests'}</span>
      </div>
    </div>
  );
};

interface DonutChartProps {
  urgency: { CRITICAL: number; URGENT: number; ROUTINE: number };
  locale: Locale;
}

export const UrgencyDonutChart: React.FC<DonutChartProps> = ({ urgency, locale }) => {
  const c = urgency?.CRITICAL ?? 0;
  const u = urgency?.URGENT ?? 0;
  const r = urgency?.ROUTINE ?? 0;
  const total = Math.max(1, c + u + r);
  const radius = 56;
  const circ = 2 * Math.PI * radius;

  const segments = [
    { key: 'CRITICAL', label: 'CRITICAL', val: c, color: '#b91c1c' },
    { key: 'URGENT', label: 'URGENT', val: u, color: '#b45309' },
    { key: 'ROUTINE', label: 'ROUTINE', val: r, color: '#047857' },
  ];

  let offset = 0;
  return (
    <div className="donut-wrap">
      <svg viewBox="0 0 150 150" width="150" height="150" role="img" aria-label={locale === 'am' ? 'የጥያቄ አስቸኳይነት ስርጭት' : 'Blood request urgency distribution'}>
        <circle cx="75" cy="75" r={radius} fill="none" stroke="currentColor" strokeOpacity="0.12" strokeWidth="18" />
        {segments.map((seg) => {
          const dash = (seg.val / total) * circ;
          const node = (
            <circle
              key={seg.key}
              cx="75"
              cy="75"
              r={radius}
              fill="none"
              stroke={seg.color}
              strokeWidth="18"
              strokeDasharray={`${dash} ${circ - dash}`}
              strokeDashoffset={-offset}
              transform="rotate(-90 75 75)"
            />
          );
          offset += dash;
          return node;
        })}
        <text x="75" y="72" textAnchor="middle" fontSize="22" fontWeight="800" fill="currentColor">{c + u + r}</text>
        <text x="75" y="90" textAnchor="middle" fontSize="10" fill="currentColor" fillOpacity="0.7">
          {locale === 'am' ? 'ጥያቄዎች' : 'Requests'}
        </text>
      </svg>
      <div className="donut-legend text-small">
        {segments.map((s) => (
          <div key={s.key} style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem' }}>
            <span><i className="legend-dot" style={{ background: s.color }} /> {s.label}</span>
            <strong>{s.val}</strong>
          </div>
        ))}
      </div>
    </div>
  );
};

interface ExpiryChartProps {
  buckets: { critical1dPlatelets: number; warning3dRbc: number; healthyUnits: number };
  locale: Locale;
}

export const FefoExpiryChart: React.FC<ExpiryChartProps> = ({ buckets, locale }) => {
  const rows = [
    { label: locale === 'am' ? '≤ 1 ቀን (Platelets)' : '≤ 1 day (Platelets)', val: buckets?.critical1dPlatelets ?? 0, color: '#b91c1c' },
    { label: locale === 'am' ? '≤ 3 ቀን (RBC)' : '≤ 3 days (RBC)', val: buckets?.warning3dRbc ?? 0, color: '#b45309' },
    { label: locale === 'am' ? 'ጤናማ (> 3 ቀን)' : 'Healthy (> 3 days)', val: buckets?.healthyUnits ?? 0, color: '#047857' },
  ];
  const maxVal = Math.max(1, ...rows.map((r) => r.val));
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
      {rows.map((row) => (
        <div key={row.label}>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.86rem', marginBottom: '0.25rem' }}>
            <span>{row.label}</span>
            <strong>{row.val}</strong>
          </div>
          <div className="bar-track">
            <div className="bar-fill" style={{ width: `${(row.val / maxVal) * 100}%`, background: row.color }} />
          </div>
        </div>
      ))}
    </div>
  );
};
