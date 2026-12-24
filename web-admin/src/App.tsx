import React, { useEffect } from 'react';
import { AppProvider, getDashboardPathForRole, useApp } from './context/AppContext';
import { ToastProvider } from './components/ToastContext';
import { PublicLayout } from './components/PublicLayout';
import { LoadingState } from './components/UiPrimitives';
import { HomePage } from './pages/HomePage';
import { DonorToolsPage } from './components/DonorToolsSection';
import {
  AboutPage,
  CampaignsPage,
  DonateInfoPage,
  FindBloodPage,
  HowItWorksPage,
  LegalPage,
  NotFoundPage,
  UnauthorizedPage,
} from './pages/PublicInfoPages';
import { ContactPage } from './pages/ContactPage';
import { ForgotPasswordPage, LoginPage, RegisterPage, ResetPasswordPage } from './pages/AuthPages';
import { RoleDashboard } from './pages/RoleDashboard';

const DASHBOARD_ALLOWED_ROLES: Record<string, string[]> = {
  '/dashboard/super-admin': ['SUPER_ADMIN', 'SYSTEM_ADMIN'],
  '/dashboard/admin': ['SUPER_ADMIN', 'SYSTEM_ADMIN', 'ADMIN'],
  '/dashboard/hospital': ['SUPER_ADMIN', 'SYSTEM_ADMIN', 'HOSPITAL_ADMIN', 'HOSPITAL_STAFF'],
  '/dashboard/blood-bank': ['SUPER_ADMIN', 'SYSTEM_ADMIN', 'BLOOD_BANK_ADMIN', 'BLOOD_BANK_STAFF'],
  '/dashboard/medical': ['SUPER_ADMIN', 'SYSTEM_ADMIN', 'MEDICAL_STAFF', 'LAB_TECH'],
  '/dashboard/donor': ['DONOR', 'SUPER_ADMIN', 'SYSTEM_ADMIN'],
  '/dashboard/requester': ['REQUESTER', 'SUPER_ADMIN', 'SYSTEM_ADMIN'],
  '/dashboard/volunteer': ['VOLUNTEER', 'SUPER_ADMIN', 'SYSTEM_ADMIN'],
};

const RouterView: React.FC = () => {
  const { path, user, authLoading, navigate } = useApp();
  const cleanPath = path.split('?')[0].replace(/\/+$/, '') || '/';

  useEffect(() => {
    if (cleanPath.startsWith('/dashboard') && !authLoading) {
      if (!user) {
        navigate('/login');
      } else if (cleanPath === '/dashboard') {
        navigate(getDashboardPathForRole(user.role));
      }
    }
  }, [cleanPath, authLoading, user, navigate]);

  if (cleanPath.startsWith('/dashboard')) {
    if (authLoading || !user || cleanPath === '/dashboard') {
      return <LoadingState label="Checking session…" />;
    }
    const allowed = DASHBOARD_ALLOWED_ROLES[cleanPath];
    if (!allowed || !allowed.includes(user.role)) {
      return <PublicLayout><UnauthorizedPage /></PublicLayout>;
    }
    return <RoleDashboard />;
  }

  let page: React.ReactNode;
  switch (cleanPath) {
    case '/':
      page = <HomePage />;
      break;
    case '/about':
      page = <AboutPage />;
      break;
    case '/how-it-works':
      page = <HowItWorksPage />;
      break;
    case '/donate':
      page = <DonateInfoPage />;
      break;
    case '/find-blood':
      page = <FindBloodPage />;
      break;
    case '/campaigns':
      page = <CampaignsPage />;
      break;
    case '/tools':
      page = <DonorToolsPage />;
      break;
    case '/contact':
      page = <ContactPage />;
      break;
    case '/privacy':
      page = <LegalPage kind="privacy" />;
      break;
    case '/terms':
      page = <LegalPage kind="terms" />;
      break;
    case '/accessibility':
      page = <LegalPage kind="accessibility" />;
      break;
    case '/login':
      page = <LoginPage />;
      break;
    case '/register':
      page = <RegisterPage />;
      break;
    case '/forgot-password':
      page = <ForgotPasswordPage />;
      break;
    case '/reset-password':
      page = <ResetPasswordPage />;
      break;
    case '/unauthorized':
      page = <UnauthorizedPage />;
      break;
    default:
      page = <NotFoundPage />;
  }

  return <PublicLayout>{page}</PublicLayout>;
};

export default function App() {
  return (
    <ToastProvider>
      <AppProvider>
        <RouterView />
      </AppProvider>
    </ToastProvider>
  );
}
