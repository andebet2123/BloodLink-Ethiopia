import React from 'react';
import { Locale } from '../utils/ethiopianCalendar';

export const TableToolbar: React.FC<{
  query: string;
  onQueryChange: (val: string) => void;
  sortBy?: string;
  onSortChange?: (val: string) => void;
  sortOptions?: Array<{ value: string; label: string }>;
  placeholder?: string;
  locale: Locale;
}> = ({ query, onQueryChange, sortBy, onSortChange, sortOptions, placeholder, locale }) => (
  <div className="table-toolbar">
    <input
      type="search"
      className="input"
      style={{ maxWidth: 320, minHeight: 38 }}
      aria-label={placeholder || (locale === 'am' ? 'ፈልግ' : 'Search table')}
      placeholder={placeholder || (locale === 'am' ? 'ፈልግ…' : 'Search…')}
      value={query}
      onChange={(e) => onQueryChange(e.target.value)}
    />
    {sortOptions && onSortChange && (
      <select
        className="select"
        style={{ width: 'auto', minWidth: 160, minHeight: 38 }}
        aria-label={locale === 'am' ? 'ደርድር' : 'Sort by'}
        value={sortBy}
        onChange={(e) => onSortChange(e.target.value)}
      >
        {sortOptions.map((o) => (
          <option key={o.value} value={o.value}>{o.label}</option>
        ))}
      </select>
    )}
  </div>
);

export const PaginationBar: React.FC<{
  page: number;
  pageSize: number;
  total: number;
  onPageChange: (nextPage: number) => void;
  locale: Locale;
}> = ({ page, pageSize, total, onPageChange, locale }) => {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  if (total <= pageSize) return null;
  return (
    <div className="pagination-bar">
      <span className="text-small text-muted">
        {locale === 'am'
          ? `ገጽ ${page} ከ ${totalPages} (ጠቅላላ ${total})`
          : `Page ${page} of ${totalPages} (${total} total)`}
      </span>
      <div style={{ display: 'flex', gap: '0.4rem' }}>
        <button type="button" className="btn btn-sm" disabled={page <= 1} onClick={() => onPageChange(page - 1)}>
          {locale === 'am' ? 'ቀዳሚ' : 'Prev'}
        </button>
        <button type="button" className="btn btn-sm" disabled={page >= totalPages} onClick={() => onPageChange(page + 1)}>
          {locale === 'am' ? 'ቀጣይ' : 'Next'}
        </button>
      </div>
    </div>
  );
};
