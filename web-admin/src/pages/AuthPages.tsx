import React, { useState } from 'react';
import { getDashboardPathForRole, useApp } from '../context/AppContext';
import { apiRequest } from '../api/client';
import { useToast } from '../components/ToastContext';

export const LoginPage: React.FC = () => {
  const { t, locale, navigate, loginWithPassword, loginWithOtp } = useApp();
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
              <input id="login-pw" type="password" className="input" value={password} onChange={(e) => setPassword(e.target.value)} required />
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
        </div>
      </div>
    </div>
  );
};

export const RegisterPage: React.FC = () => {
  const { t, locale, navigate, registerAccount } = useApp();
  const { showToast } = useToast();
  const [form, setForm] = useState({
    fullName: '',
    email: '',
    phone: '+2519',
    password: '',
    role: 'DONOR',
    selfReportedBloodType: 'UNKNOWN',
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const user = await registerAccount(form);
      showToast({ type: 'success', message: locale === 'am' ? 'መለያዎ በተሳካ ሁኔታ ተፈጥሯል!' : 'Account created successfully!' });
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
            <label htmlFor="reg-phone">{locale === 'am' ? 'ስልክ ቁጥር' : 'Phone (+2519/7...)'}</label>
            <input id="reg-phone" className="input" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} required />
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
            <input id="reg-pw" type="password" className="input" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required minLength={8} />
          </div>
          <button type="submit" className="btn btn-primary" disabled={loading}>{loading ? t.loading : t.navRegister}</button>
        </form>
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
              <input id="rp-pw" type="password" className="input" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} required minLength={8} />
            </div>
            <button type="submit" className="btn btn-primary">{t.resetTitle}</button>
          </form>
        )}
      </div>
    </div>
  );
};
