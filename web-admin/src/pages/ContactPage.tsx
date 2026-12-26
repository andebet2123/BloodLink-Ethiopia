import React, { useEffect, useState } from 'react';
import { useApp } from '../context/AppContext';
import { apiRequest } from '../api/client';
import { useToast } from '../components/ToastContext';

export const ContactPage: React.FC = () => {
  const { t, locale, navigate } = useApp();
  const { showToast } = useToast();
  const [settings, setSettings] = useState<any>(null);
  const [form, setForm] = useState({ name: '', email: '', subject: '', message: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [successId, setSuccessId] = useState<string | null>(null);
  const [apiError, setApiError] = useState<string | null>(null);

  useEffect(() => {
    apiRequest('/public/settings').then(setSettings).catch(() => setSettings(null));
  }, []);

  const validate = () => {
    const next: Record<string, string> = {};
    if (form.name.trim().length < 2) next.name = locale === 'am' ? 'እባክዎ ሙሉ ስምዎን ያስገቡ።' : 'Please enter your full name.';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) next.email = locale === 'am' ? 'ትክክለኛ ኢሜይል ያስገቡ።' : 'Please enter a valid email address.';
    if (form.subject.trim().length < 3) next.subject = locale === 'am' ? 'ርዕስ ቢያንስ 3 ፊደላት ይሁን።' : 'Subject must be at least 3 characters.';
    if (form.message.trim().length < 10) next.message = locale === 'am' ? 'መልእክት ቢያንስ 10 ፊደላት ይሁን።' : 'Message must be at least 10 characters.';
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSuccessId(null);
    setApiError(null);
    if (!validate()) return;
    setSubmitting(true);
    try {
      const res = await apiRequest('/contact', {
        method: 'POST',
        body: JSON.stringify(form),
      });
      setSuccessId(res.id);
      setForm({ name: '', email: '', subject: '', message: '' });
      showToast({ type: 'success', message: t.contactSuccess });
    } catch (err: any) {
      setApiError(err.message || 'Failed to submit message.');
      showToast({ type: 'error', message: err.message || 'Failed to submit message.' });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="section">
      <div className="container">
        <div style={{ marginBottom: '1.25rem' }}>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => navigate('/')}>← {t.backToHome}</button>
        </div>
        <h1>{t.contactTitle}</h1>
        <p className="text-muted">{t.contactDesc}</p>

        <div className="grid-2" style={{ marginTop: '1.5rem', alignItems: 'start' }}>
          <form className="card form-stack" onSubmit={handleSubmit} noValidate>
            {successId && (
              <div className="alert alert-success" role="status">
                {t.contactSuccess} (Ref: <code>{successId.slice(0, 8)}</code>)
              </div>
            )}
            {apiError && <div className="alert alert-danger" role="alert">{apiError}</div>}

            <div className="field">
              <label htmlFor="contact-name">{t.contactName}</label>
              <input
                id="contact-name"
                className="input"
                value={form.name}
                aria-invalid={Boolean(errors.name)}
                aria-describedby={errors.name ? 'err-name' : undefined}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
              {errors.name && <span id="err-name" className="field-error" role="alert">{errors.name}</span>}
            </div>

            <div className="field">
              <label htmlFor="contact-email">{t.contactEmail}</label>
              <input
                id="contact-email"
                type="email"
                className="input"
                value={form.email}
                aria-invalid={Boolean(errors.email)}
                aria-describedby={errors.email ? 'err-email' : undefined}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
              />
              {errors.email && <span id="err-email" className="field-error" role="alert">{errors.email}</span>}
            </div>

            <div className="field">
              <label htmlFor="contact-subject">{t.contactSubject}</label>
              <input
                id="contact-subject"
                className="input"
                value={form.subject}
                aria-invalid={Boolean(errors.subject)}
                aria-describedby={errors.subject ? 'err-subject' : undefined}
                onChange={(e) => setForm({ ...form, subject: e.target.value })}
              />
              {errors.subject && <span id="err-subject" className="field-error" role="alert">{errors.subject}</span>}
            </div>

            <div className="field">
              <label htmlFor="contact-message">{t.contactMessage}</label>
              <textarea
                id="contact-message"
                className="textarea"
                value={form.message}
                aria-invalid={Boolean(errors.message)}
                aria-describedby={errors.message ? 'err-message' : undefined}
                onChange={(e) => setForm({ ...form, message: e.target.value })}
              />
              {errors.message && <span id="err-message" className="field-error" role="alert">{errors.message}</span>}
            </div>

            <button type="submit" className="btn btn-primary" disabled={submitting}>
              {submitting ? t.loading : t.contactSend}
            </button>
          </form>

          <aside className="card">
            <h2>{locale === 'am' ? 'የመገኛ መረጃ' : 'Contact Information'}</h2>
            <p className="text-muted text-small">
              {locale === 'am' ? 'ከስርዓት ቅንብሮች (system_settings) በቀጥታ የሚነበብ።' : 'Loaded dynamically from configurable system settings.'}
            </p>
            <ul style={{ listStyle: 'none', padding: 0, display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              <li><strong>Email:</strong> {settings?.contactEmail || 'lovemory484@gmail.com'}</li>
              <li><strong>Phone:</strong> {settings?.contactPhone || '+251 933253406'}</li>
              <li><strong>Emergency Hotline:</strong> <span className="badge badge-critical">{settings?.emergencyHotline || '907'}</span></li>
              <li><strong>Address:</strong> {locale === 'am' ? (settings?.addressAm || 'አዲስ አበባ፣ ኢትዮጵያ') : (settings?.address || 'Addis Ababa, Ethiopia')}</li>
              <li><strong>Hours:</strong> {settings?.supportHours || '24/7 Emergency Blood Dispatch'}</li>
            </ul>
          </aside>
        </div>
      </div>
    </section>
  );
};
