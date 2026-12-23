import React from 'react';

function getInitials(name: string): string {
  const parts = String(name || 'BL').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export const AvatarDisplay: React.FC<{
  name: string;
  avatarUrl?: string | null;
  size?: number;
}> = ({ name, avatarUrl, size = 40 }) => {
  const style: React.CSSProperties = {
    width: size,
    height: size,
    borderRadius: '999px',
    flexShrink: 0,
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    fontWeight: 800,
    fontSize: Math.max(12, Math.round(size * 0.36)),
    overflow: 'hidden',
    border: '2px solid var(--color-primary-border)',
    background: 'var(--color-primary)',
    color: '#fff',
  };

  if (avatarUrl) {
    return (
      <img
        src={avatarUrl}
        alt={name}
        width={size}
        height={size}
        style={{ ...style, objectFit: 'cover', background: 'var(--bg-subtle)' }}
      />
    );
  }
  return (
    <span style={style} aria-hidden="true" title={name}>
      {getInitials(name)}
    </span>
  );
};
