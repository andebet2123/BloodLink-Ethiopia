import React, { useState } from 'react';

export interface PasswordInputProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'> {
  locale?: string;
}

/**
 * Accessible password input with an independent show/hide eye toggle.
 * Hidden by default (`type="password"`) and never submits its parent form.
 */
export const PasswordInput: React.FC<PasswordInputProps> = ({
  locale = 'en',
  className = '',
  ...rest
}) => {
  const [visible, setVisible] = useState(false);
  const label = visible
    ? (locale === 'am' ? 'Hide password / የይለፍ ቃል ደብቅ' : 'Hide password')
    : (locale === 'am' ? 'Show password / የይለፍ ቃል አሳይ' : 'Show password');

  return (
    <div className="password-input-wrap">
      <input
        {...rest}
        type={visible ? 'text' : 'password'}
        className={`input password-input${className ? ` ${className}` : ''}`}
      />
      <button
        type="button"
        className="password-toggle-btn"
        aria-label={label}
        aria-pressed={visible}
        title={label}
        onClick={() => setVisible((prev) => !prev)}
      >
        {visible ? (
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" />
            <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" />
            <path d="M14.12 14.12a3 3 0 1 1-4.24-4.24" />
            <line x1="1" y1="1" x2="23" y2="23" />
          </svg>
        ) : (
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
            <circle cx="12" cy="12" r="3" />
          </svg>
        )}
      </button>
    </div>
  );
};
