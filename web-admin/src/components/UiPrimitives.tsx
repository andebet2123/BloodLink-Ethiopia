import React from 'react';

export const BrandLogo: React.FC = () => (
  <span className="brand-mark" aria-hidden="true">
    <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M12 2.2c-.4 0-.8.2-1 .6C8.8 6.4 5 10.6 5 14.5 5 18.6 8.1 22 12 22s7-3.4 7-7.5c0-3.9-3.8-8.1-6-11.7-.2-.4-.6-.6-1-.6z" />
    </svg>
  </span>
);

export const StatusBadge: React.FC<{ value: string }> = ({ value }) => {
  const upper = String(value || '').toUpperCase();
  let cls = 'badge-neutral';
  let symbol = '•';
  if (['CRITICAL', 'CRITICAL_1D', 'DISCARDED', 'REACTIVE', 'EXPIRED', 'PERMANENTLY_DEFERRED'].includes(upper)) {
    cls = 'badge-critical';
    symbol = '▲';
  } else if (['URGENT', 'WARNING_3D', 'QUARANTINE', 'TEMPORARILY_DEFERRED', 'PENDING', 'OPEN'].includes(upper)) {
    cls = 'badge-urgent';
    symbol = '◆';
  } else if (['ROUTINE', 'AVAILABLE', 'ELIGIBLE', 'NEGATIVE', 'FULFILLED', 'RESOLVED', 'OK', 'REGISTERED', 'ACTIVE'].includes(upper)) {
    cls = 'badge-routine';
    symbol = '✓';
  } else if (['RESERVED', 'ISSUED', 'PARTIALLY_FULFILLED', 'IN_REVIEW', 'BOOKED'].includes(upper)) {
    cls = 'badge-info';
    symbol = '●';
  }
  return (
    <span className={`badge ${cls}`}>
      <span aria-hidden="true">{symbol}</span>
      <span>{upper.replace(/_/g, ' ')}</span>
    </span>
  );
};

export const LoadingState: React.FC<{ label?: string }> = ({ label = 'Loading…' }) => (
  <div className="card skeleton-card" role="status" aria-live="polite" aria-label={label}>
    <div className="skeleton-line" style={{ width: '38%', height: 18 }} />
    <div className="skeleton-line" style={{ width: '92%' }} />
    <div className="skeleton-line" style={{ width: '78%' }} />
    <div className="skeleton-line" style={{ width: '64%' }} />
    <span className="sr-only">{label}</span>
  </div>
);

export const PageHeader: React.FC<{
  title: string;
  description?: string;
  actions?: React.ReactNode;
}> = ({ title, description, actions }) => (
  <div
    style={{
      display: 'flex',
      flexWrap: 'wrap',
      justifyContent: 'space-between',
      alignItems: 'flex-start',
      gap: '0.75rem',
      marginBottom: '1.25rem',
    }}
  >
    <div>
      <h1 style={{ fontSize: '1.45rem', marginBottom: description ? '0.2rem' : 0 }}>{title}</h1>
      {description && <p className="text-muted text-small" style={{ marginBottom: 0 }}>{description}</p>}
    </div>
    {actions && <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>{actions}</div>}
  </div>
);

export const ErrorState: React.FC<{ message: string; onRetry?: () => void }> = ({ message, onRetry }) => (
  <div className="alert alert-danger" role="alert">
    <div style={{ flex: 1 }}>
      <strong>Error:</strong> {message}
    </div>
    {onRetry && (
      <button type="button" className="btn btn-sm" onClick={onRetry}>
        Retry
      </button>
    )}
  </div>
);

export const EmptyState: React.FC<{ title: string; description?: string; action?: React.ReactNode }> = ({
  title,
  description,
  action,
}) => (
  <div className="empty-state">
    <h3>{title}</h3>
    {description && <p className="text-muted">{description}</p>}
    {action}
  </div>
);
