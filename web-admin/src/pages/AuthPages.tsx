import React, { useEffect, useState } from 'react';
import { getDashboardPathForRole, useApp } from '../context/AppContext';
import { apiRequest } from '../api/client';
import { useToast } from '../components/ToastContext';
import { PasswordInput } from '../components/PasswordInput';
import { GoogleSignInButton } from '../components/GoogleSignInButton';

export const LoginPage: React.FC = () => {
  const { t, locale, navigate, loginWithPassword, loginWithOtp, loginWithGoogle } = useApp();
  const { showToast } = useToast();
  const [mode, setMode] = useState<'password' | 'otp'>('password');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [mfaCode, setMfaCode] = useState('');
  const [showMfa, setShowMfa] = useState(false);
  const [phone, setPhone] = useState('+2519');
  const [otp, setOtp] = useState('');
  const [otpHint, setOtpHint] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const onPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const user = await loginWithPassword(identifier, password, mfaCode.trim() || undefined);
      showToast({
        type: 'success',
        title: locale === 'am' ? 'እንኳን ደህና መጡ!' : 'Welcome back!',
        message: `${user.fullName} (${user.role.replace(/_/g, ' ')})`,
      });
      navigate(getDashboardPathForRole(user.role));
    } catch (err: any) {
      if (/mfa/i.test(String(err.message || ''))) setShowMfa(true);
      setError(err.message);
      showToast({ type: 'error', message: err.message });
    } finally {
      setLoading(false);
    }
  };

  const requestOtp = async () => {
    setError(null);
    setOtpHint(null);
    try {
      const res = await apiRequest('/auth/otp/request', {
        method: 'POST',
        body: JSON.stringify({ phone, purpose: 'LOGIN' }),
      });
      if (res.devOtp) {
        const msg = `Mock SMS OTP (dev mode): ${res.devOtp}`;
        setOtpHint(msg);
        showToast({ type: 'info', title: 'Dev SMS OTP', message: res.devOtp }, 12000);
      }
    } catch (err: any) {
      setError(err.message);
      showToast({ type: 'error', message: err.message });
    }
  };

  const onOtpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const user = await loginWithOtp(phone, otp);
      showToast({ type: 'success', message: locale === 'am' ? 'በOTP በተሳካ ሁኔታ ገብተዋል!' : 'Signed in with OTP!' });
      navigate(getDashboardPathForRole(user.role));
    } catch (err: any) {
      setError(err.message);
      showToast({ type: 'error', message: err.message });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-page">
      <div className="auth-split">
        <div className="auth-visual">
          <img
            src="/images/auth-welcome.svg"
            alt={locale === 'am' ? 'ደህንነቱ የተጠበቀ መግቢያ — ብለድሊንክ ኢትዮጵያ' : 'Secure authentication — BloodLink Ethiopia'}
            className="media-img"
            loading="lazy"
          />
        </div>
        <div className="card auth-card">
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => navigate('/')}>← {t.backToHome}</button>
        <h1 style={{ marginTop: '0.75rem' }}>{t.loginTitle}</h1>

        <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '1rem' }}>
          <button type="button" className={`btn btn-sm ${mode === 'password' ? 'btn-primary' : ''}`} onClick={() => setMode('password')}>
            Email / Password
          </button>
          <button type="button" className={`btn btn-sm ${mode === 'otp' ? 'btn-primary' : ''}`} onClick={() => setMode('otp')}>
            Phone + SMS OTP
          </button>
        </div>

        {error && <div className="alert alert-danger" role="alert">{error}</div>}
        {otpHint && <div className="alert alert-info" role="status">{otpHint}</div>}

        {mode === 'password' ? (
          <form className="form-stack" onSubmit={onPasswordSubmit}>
            <div className="field">
              <label htmlFor="login-id">{locale === 'am' ? 'ኢሜይል ወይም ስልክ' : 'Email or Phone'}</label>
              <input id="login-id" className="input" value={identifier} onChange={(e) => setIdentifier(e.target.value)} required placeholder="donor@bloodlink.et" />
            </div>
            <div className="field">
              <label htmlFor="login-pw">{locale === 'am' ? 'የይለፍ ቃል' : 'Password'}</label>
              <PasswordInput id="login-pw" locale={locale} value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="current-password" />
            </div>
            {showMfa ? (
              <div className="field">
                <label htmlFor="login-mfa">{locale === 'am' ? 'TOTP MFA / የመመለሻ ኮድ' : 'Authenticator (TOTP) or Recovery Code'}</label>
                <input id="login-mfa" className="input" value={mfaCode} onChange={(e) => setMfaCode(e.target.value)} placeholder="123456" autoComplete="one-time-code" />
              </div>
            ) : (
              <button type="button" className="btn btn-ghost btn-sm" style={{ alignSelf: 'flex-start' }} onClick={() => setShowMfa(true)}>
                {locale === 'am' ? 'MFA ኮድ አለዎት?' : 'Have an authenticator (MFA) code?'}
              </button>
            )}
            <button type="submit" className="btn btn-primary" disabled={loading}>{loading ? t.loading : t.navLogin}</button>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.88rem' }}>
              <a href="/forgot-password" onClick={(e) => { e.preventDefault(); navigate('/forgot-password'); }}>{t.forgotTitle}</a>
              <a href="/register" onClick={(e) => { e.preventDefault(); navigate('/register'); }}>{t.navRegister}</a>
            </div>
          </form>
        ) : (
          <form className="form-stack" onSubmit={onOtpSubmit}>
            <div className="field">
              <label htmlFor="otp-phone">{locale === 'am' ? 'ስልክ ቁጥር (+251)' : 'Ethiopian Phone (+251)'}</label>
              <div style={{ display: 'flex', gap: '0.5rem' }}>
                <input id="otp-phone" className="input" value={phone} onChange={(e) => setPhone(e.target.value)} required placeholder="+251911100001" />
                <button type="button" className="btn btn-outline-primary" onClick={requestOtp}>OTP</button>
              </div>
            </div>
            <div className="field">
              <label htmlFor="otp-code">OTP Code</label>
              <input id="otp-code" className="input" value={otp} onChange={(e) => setOtp(e.target.value)} required placeholder="123456" />
            </div>
            <button type="submit" className="btn btn-primary" disabled={loading}>{loading ? t.loading : t.navLogin}</button>
          </form>
        )}
        <GoogleSignInButton
          locale={locale}
          text="continue_with"
          disabled={loading}
          onCredential={async (idToken) => {
            setError(null);
            setLoading(true);
            try {
              const user = await loginWithGoogle(idToken, {
                mfaCode: mfaCode.trim() || undefined,
                preferredLocale: locale,
              });
              showToast({
                type: 'success',
                title: locale === 'am' ? 'እንኳን ደህና መጡ!' : 'Welcome back!',
                message: `${user.fullName} (${user.role.replace(/_/g, ' ')})`,
              });
              navigate(getDashboardPathForRole(user.role));
            } catch (err: any) {
              if (/mfa/i.test(String(err.message || ''))) setShowMfa(true);
              setError(err.message);
              showToast({ type: 'error', message: err.message });
            } finally {
              setLoading(false);
            }
          }}
          onError={(msg) => setError(msg)}
        />
        </div>
      </div>
    </div>
  );
};

export const RegisterPage: React.FC = () => {
  const { t, locale, navigate, registerAccount, loginWithGoogle } = useApp();
  const { showToast } = useToast();
  const [form, setForm] = useState({
    fullName: '',
    email: '',
    phone: '+2519',
    password: '',
    role: 'DONOR',
    selfReportedBloodType: 'UNKNOWN',
  });
  const [confirmPassword, setConfirmPassword] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [resendSeconds, setResendSeconds] = useState(0);
  const [verifiedPhone, setVerifiedPhone] = useState<string | null>(null);
  const [verificationToken, setVerificationToken] = useState<string | null>(null);
  const [otpSending, setOtpSending] = useState(false);
  const [otpVerifying, setOtpVerifying] = useState(false);
  const [otpError, setOtpError] = useState<string | null>(null);
  const [otpInfo, setOtpInfo] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isPhoneVerified = Boolean(verificationToken && verifiedPhone && verifiedPhone === form.phone.trim());

  useEffect(() => {
    if (resendSeconds <= 0) return undefined;
    const timer = window.setInterval(() => {
      setResendSeconds((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendSeconds]);

  const resetPhoneVerification = () => {
    setOtpCode('');
    setOtpSent(false);
    setVerifiedPhone(null);
    setVerificationToken(null);
    setOtpError(null);
    setOtpInfo(null);
  };

  const handlePhoneChange = (nextPhone: string) => {
    setForm((prev) => ({ ...prev, phone: nextPhone }));
    if (verificationToken || otpSent || otpCode) {
      resetPhoneVerification();
    }
  };

  const handleSendOtp = async () => {
    setOtpError(null);
    setOtpInfo(null);
    setError(null);
    const cleaned = form.phone.trim();
    if (!cleaned || cleaned === '+2519' || cleaned === '+2517') {
      setOtpError(
        locale === 'am'
          ? 'ትክክለኛ የኢትዮጵያ ስልክ ቁጥር (+2519XXXXXXXX ወይም +2517XXXXXXXX) ያስገቡ።'
          : 'Enter a valid Ethiopian phone number (+2519XXXXXXXX or +2517XXXXXXXX).',
      );
      return;
    }
    setOtpSending(true);
    try {
      const res = await apiRequest('/auth/otp/request', {
        method: 'POST',
        body: JSON.stringify({ phone: cleaned, purpose: 'REGISTER', locale }),
      });
      if (res.phone && res.phone !== form.phone) {
        setForm((prev) => ({ ...prev, phone: String(res.phone) }));
      }
      setOtpSent(true);
      setVerifiedPhone(null);
      setVerificationToken(null);
      setOtpCode('');
      setResendSeconds(Number(res.resendAfterSeconds || 60));
      if (res.deliveryStatus === 'MOCK_NOT_SENT' && res.devOtp) {
        setOtpInfo(
          locale === 'am'
            ? `የልማት ሁነታ (SMS ወደ እውነተኛ ስልክ አልተላከም)። የሙከራ ኮድ፡ ${res.devOtp}`
            : `Development mode (no real SMS sent). Test code: ${res.devOtp}`,
        );
      } else {
        setOtpInfo(
          locale === 'am'
            ? 'ባለ 6 አሃዝ የማረጋገጫ ኮድ በSMS ተልኳል። እስከ 5 ደቂቃ ያገለግላል።'
            : 'A 6-digit verification code has been sent via SMS. It expires in 5 minutes.',
        );
      }
    } catch (err: any) {
      const msg = err?.message || (locale === 'am' ? 'ኮድ መላክ አልተቻለም።' : 'Unable to send verification code.');
      setOtpError(msg);
      const retryMatch = /wait (\d+)s/i.exec(String(msg));
      if (retryMatch) {
        setResendSeconds(Number(retryMatch[1]));
      }
      showToast({ type: 'error', message: msg });
    } finally {
      setOtpSending(false);
    }
  };

  const handleVerifyOtp = async () => {
    setOtpError(null);
    setOtpInfo(null);
    const cleanedOtp = otpCode.trim();
    if (!/^\d{6}$/.test(cleanedOtp)) {
      setOtpError(locale === 'am' ? 'ባለ 6 አሃዝ ኮድ ያስገቡ።' : 'Enter the 6-digit numeric verification code.');
      return;
    }
    setOtpVerifying(true);
    try {
      const res = await apiRequest('/auth/register/otp/verify', {
        method: 'POST',
        body: JSON.stringify({ phone: form.phone.trim(), otp: cleanedOtp }),
      });
      setVerifiedPhone(String(res.phone || form.phone.trim()));
      if (res.phone && res.phone !== form.phone) {
        setForm((prev) => ({ ...prev, phone: String(res.phone) }));
      }
      setVerificationToken(String(res.verificationToken));
      setOtpInfo(
        locale === 'am'
          ? 'ስልክ ቁጥርዎ በተሳካ ሁኔታ ተረጋግጧል። አሁን መለያዎን መፍጠር ይችላሉ።'
          : 'Phone number verified. You can now create your account.',
      );
      showToast({
        type: 'success',
        message: locale === 'am' ? 'ስልክ ቁጥርዎ ተረጋግጧል!' : 'Phone number verified!',
      });
    } catch (err: any) {
      const msg = err?.message || (locale === 'am' ? 'ኮዱ ትክክል አይደለም።' : 'Invalid verification code.');
      setOtpError(msg);
      setVerificationToken(null);
      setVerifiedPhone(null);
      showToast({ type: 'error', message: msg });
    } finally {
      setOtpVerifying(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!isPhoneVerified || !verificationToken) {
      const msg = locale === 'am'
        ? 'መለያ ከመፍጠርዎ በፊት ስልክ ቁጥርዎን በSMS OTP ያረጋግጡ።'
        : 'Please verify your phone number via SMS OTP before creating an account.';
      setError(msg);
      showToast({ type: 'error', message: msg });
      return;
    }
    if (form.password !== confirmPassword) {
      const msg = locale === 'am' ? 'የይለፍ ቃሎቹ አይመሳሰሉም።' : 'Passwords do not match.';
      setError(msg);
      showToast({ type: 'error', message: msg });
      return;
    }
    setLoading(true);
    try {
      const user = await registerAccount({ ...form, phoneVerificationToken: verificationToken });
      showToast({ type: 'success', message: locale === 'am' ? 'መለያዎ በተሳካ ሁኔታ ተፈጥሯል!' : 'Account created successfully!' });
      navigate(getDashboardPathForRole(user.role));
    } catch (err: any) {
      setError(err.message);
      if (/phone verification|otp/i.test(String(err.message || ''))) {
        resetPhoneVerification();
      }
      showToast({ type: 'error', message: err.message });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-page">
      <div className="auth-split">
        <div className="auth-visual">
          <img
            src="/images/auth-welcome.svg"
            alt={locale === 'am' ? 'አዲስ መለያ ይፍጠሩ — ብለድሊንክ ኢትዮጵያ' : 'Create account — BloodLink Ethiopia'}
            className="media-img"
            loading="lazy"
          />
        </div>
        <div className="card auth-card">
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => navigate('/')}>← {t.backToHome}</button>
        <h1 style={{ marginTop: '0.75rem' }}>{t.registerTitle}</h1>
        <p className="text-muted text-small">
          {locale === 'am'
            ? 'የህዝብ ምዝገባ ለለጋሽ፣ ለደም ጠያቂ እና ለበጎ ፈቃደኛ ብቻ ነው። የአስተዳዳሪ መለያዎች በSuper Admin ብቻ ይፈጠራሉ።'
            : 'Public registration is for Donor, Patient/Requester, and Volunteer roles only. Admin and staff accounts are provisioned by Super Admin.'}
        </p>
        {error && <div className="alert alert-danger" role="alert">{error}</div>}
        <form className="form-stack" onSubmit={handleSubmit}>
          <div className="field">
            <label htmlFor="reg-name">{t.contactName}</label>
            <input id="reg-name" className="input" value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} required />
          </div>
          <div className="field">
            <label htmlFor="reg-email">{t.contactEmail}</label>
            <input id="reg-email" type="email" className="input" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required />
          </div>
          <div className="field">
            <label htmlFor="reg-phone">{locale === 'am' ? 'ስልክ ቁጥር (+251)' : 'Ethiopian Phone (+2519 / +2517)'}</label>
            <div className="otp-verify-row">
              <input
                id="reg-phone"
                className="input"
                type="tel"
                inputMode="tel"
                value={form.phone}
                onChange={(e) => handlePhoneChange(e.target.value)}
                readOnly={isPhoneVerified}
                placeholder="+251911234567"
                required
              />
              {isPhoneVerified ? (
                <button type="button" className="btn btn-sm" onClick={resetPhoneVerification}>
                  {locale === 'am' ? 'ስልክ ቀይር' : 'Change phone'}
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn-outline-primary btn-sm"
                  disabled={otpSending || resendSeconds > 0}
                  onClick={handleSendOtp}
                >
                  {otpSending
                    ? (locale === 'am' ? 'በመላክ ላይ...' : 'Sending...')
                    : resendSeconds > 0
                      ? (locale === 'am' ? `እንደገና ላክ (${resendSeconds}ሰ)` : `Resend (${resendSeconds}s)`)
                      : otpSent
                        ? (locale === 'am' ? 'ኮድ እንደገና ላክ' : 'Resend OTP')
                        : (locale === 'am' ? 'ኮድ ላክ (SMS)' : 'Send OTP')}
                </button>
              )}
            </div>
            <div className="otp-verify-box" aria-live="polite">
              {isPhoneVerified && (
                <span className="otp-verified-badge" role="status">
                  {locale === 'am' ? `✓ ተረጋግጧል፡ ${verifiedPhone}` : `✓ Phone verified: ${verifiedPhone}`}
                </span>
              )}
              {otpError && <div className="alert alert-danger" role="alert">{otpError}</div>}
              {otpInfo && !isPhoneVerified && <div className="alert alert-info" role="status">{otpInfo}</div>}
              {otpSent && !isPhoneVerified && (
                <div className="otp-verify-row" style={{ marginTop: '0.5rem' }}>
                  <input
                    id="reg-otp"
                    className="input otp-input"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder={locale === 'am' ? 'ባለ 6 አሃዝ ኮድ' : '6-digit code'}
                    aria-label={locale === 'am' ? 'የSMS ማረጋገጫ ኮድ' : 'SMS verification code'}
                  />
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={otpVerifying || otpCode.length !== 6}
                    onClick={handleVerifyOtp}
                  >
                    {otpVerifying
                      ? (locale === 'am' ? 'በማረጋገጥ ላይ...' : 'Verifying...')
                      : (locale === 'am' ? 'ኮድ አረጋግጥ' : 'Verify Code')}
                  </button>
                </div>
              )}
            </div>
          </div>
          <div className="field">
            <label htmlFor="reg-role">{t.roleLabel}</label>
            <select id="reg-role" className="select" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
              <option value="DONOR">Donor / ለጋሽ</option>
              <option value="REQUESTER">Patient / Blood Requester / ደም ጠያቂ</option>
              <option value="VOLUNTEER">Volunteer / በጎ ፈቃደኛ</option>
            </select>
          </div>
          {form.role === 'DONOR' && (
            <div className="field">
              <label htmlFor="reg-bt">{locale === 'am' ? 'በራስ የተገለጸ የደም ዓይነት (ያልተረጋገጠ)' : 'Self-Reported Blood Type (Unverified)'}</label>
              <select id="reg-bt" className="select" value={form.selfReportedBloodType} onChange={(e) => setForm({ ...form, selfReportedBloodType: e.target.value })}>
                {['UNKNOWN', 'O-', 'O+', 'A-', 'A+', 'B-', 'B+', 'AB-', 'AB+'].map((bt) => (
                  <option key={bt} value={bt}>{bt}</option>
                ))}
              </select>
            </div>
          )}
          <div className="field">
            <label htmlFor="reg-pw">{locale === 'am' ? 'የይለፍ ቃል (ቢያንስ 8 ፊደላት)' : 'Password (min 8 chars)'}</label>
            <PasswordInput id="reg-pw" locale={locale} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required minLength={8} autoComplete="new-password" />
          </div>
          <div className="field">
            <label htmlFor="reg-pw-confirm">{locale === 'am' ? 'የይለፍ ቃል ያረጋግጡ' : 'Confirm Password'}</label>
            <PasswordInput id="reg-pw-confirm" locale={locale} value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} required minLength={8} autoComplete="new-password" />
            {confirmPassword && form.password !== confirmPassword && (
              <span className="text-small" style={{ color: 'var(--color-danger)' }} role="alert">
                {locale === 'am' ? 'የይለፍ ቃሎቹ አይመሳሰሉም።' : 'Passwords do not match.'}
              </span>
            )}
          </div>
          <button type="submit" className="btn btn-primary" disabled={loading || !isPhoneVerified}>
            {loading ? t.loading : t.navRegister}
          </button>
        </form>
        <GoogleSignInButton
          locale={locale}
          text="continue_with"
          disabled={loading}
          onCredential={async (idToken) => {
            setError(null);
            setLoading(true);
            try {
              const user = await loginWithGoogle(idToken, {
                role: form.role,
                preferredLocale: locale,
              });
              showToast({
                type: 'success',
                message: locale === 'am' ? 'በGoogle በተሳካ ሁኔታ ገብተዋል!' : 'Signed in with Google!',
              });
              navigate(getDashboardPathForRole(user.role));
            } catch (err: any) {
              setError(err.message);
              showToast({ type: 'error', message: err.message });
            } finally {
              setLoading(false);
            }
          }}
          onError={(msg) => setError(msg)}
        />
        </div>
      </div>
    </div>
  );
};

export const ForgotPasswordPage: React.FC = () => {
  const { t, navigate } = useApp();
  const [email, setEmail] = useState('');
  const [result, setResult] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const res = await apiRequest('/auth/forgot-password', { method: 'POST', body: JSON.stringify({ email }) });
      setResult(res);
    } catch (err: any) {
      setError(err.message);
    }
  };

  return (
    <div className="auth-page">
      <div className="card auth-card">
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => navigate('/login')}>← {t.navLogin}</button>
        <h1 style={{ marginTop: '0.75rem' }}>{t.forgotTitle}</h1>
        {error && <div className="alert alert-danger" role="alert">{error}</div>}
        {result && (
          <div className="alert alert-success" role="status">
            <div>
              {result.message}
              {result.devResetToken && (
                <div style={{ marginTop: '0.5rem' }}>
                  Dev Token: <code>{result.devResetToken}</code>{' '}
                  <a href={`/reset-password?token=${result.devResetToken}`} onClick={(e) => { e.preventDefault(); navigate(`/reset-password?token=${result.devResetToken}`); }}>
                    Reset Now →
                  </a>
                </div>
              )}
            </div>
          </div>
        )}
        <form className="form-stack" onSubmit={handleSubmit}>
          <div className="field">
            <label htmlFor="fp-email">{t.contactEmail}</label>
            <input id="fp-email" type="email" className="input" value={email} onChange={(e) => setEmail(e.target.value)} required />
          </div>
          <button type="submit" className="btn btn-primary">{t.forgotTitle}</button>
        </form>
      </div>
    </div>
  );
};

export const ResetPasswordPage: React.FC = () => {
  const { t, navigate } = useApp();
  const initialToken = new URLSearchParams(window.location.search).get('token') || '';
  const [token, setToken] = useState(initialToken);
  const [newPassword, setNewPassword] = useState('');
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiRequest('/auth/reset-password', { method: 'POST', body: JSON.stringify({ token, newPassword }) });
      setDone(true);
    } catch (err: any) {
      setError(err.message);
    }
  };

  return (
    <div className="auth-page">
      <div className="card auth-card">
        <h1>{t.resetTitle}</h1>
        {error && <div className="alert alert-danger" role="alert">{error}</div>}
        {done ? (
          <div className="alert alert-success" role="status">
            Password updated. <button type="button" className="btn btn-sm" onClick={() => navigate('/login')}>{t.navLogin}</button>
          </div>
        ) : (
          <form className="form-stack" onSubmit={handleSubmit}>
            <div className="field">
              <label htmlFor="rp-token">Reset Token</label>
              <input id="rp-token" className="input" value={token} onChange={(e) => setToken(e.target.value)} required />
            </div>
            <div className="field">
              <label htmlFor="rp-pw">New Password</label>
              <PasswordInput id="rp-pw" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} required minLength={8} autoComplete="new-password" />
            </div>
            <button type="submit" className="btn btn-primary">{t.resetTitle}</button>
          </form>
        )}
      </div>
    </div>
  );
};
