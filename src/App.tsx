import React, { useState, useEffect, useCallback } from 'react';
import { Navbar } from './components/layout/Navbar.tsx';
import { PartnerActivityStrip } from './components/layout/PartnerActivityStrip.tsx';
import { Footer } from './components/layout/Footer.tsx';
import { MobileBottomNav } from './components/layout/MobileBottomNav.tsx';
import { WhatsAppButton } from './components/ui/WhatsAppButton.tsx';
import { CampaignDetailModal } from './components/ui/CampaignDetailModal.tsx';
import { HomePage } from './pages/HomePage.tsx';
import { AboutPage } from './pages/AboutPage.tsx';
import { FounderPage } from './pages/FounderPage.tsx';
import { AdminPage } from './pages/AdminPage.tsx';
import { NotificationsPage } from './pages/NotificationsPage.tsx';
import { CampaignsPage } from './pages/CampaignsPage.tsx';
import { SupportPage } from './pages/SupportPage.tsx';
import { RegisterPage } from './pages/RegisterPage.tsx';
import { LoginPage } from './pages/LoginPage.tsx';
import { PasswordRecoveryPage } from './pages/PasswordRecoveryPage.tsx';
import { ProfilePage } from './pages/ProfilePage.tsx';
import { DashboardPage } from './pages/DashboardPage.tsx';
import { PartnerLeadsPage } from './pages/PartnerLeadsPage.tsx';
import { PartnerWalletPage } from './pages/PartnerWalletPage.tsx';
import { PartnerEarningsPage } from './pages/PartnerEarningsPage.tsx';
import { PartnerReferralsPage } from './pages/PartnerReferralsPage.tsx';
import { LegalPage } from './pages/LegalPage.tsx';
import { NotFoundPage } from './pages/NotFoundPage.tsx';
import { fetchCampaigns } from './services/api.ts';
import { Campaign } from './types/campaign.ts';
import { AuthProvider, useAuth } from './context/AuthContext.tsx';
import { SiteSettingsProvider } from './context/SiteSettingsContext.tsx';
import { campaignCaptureUrl, campaignSlugFromPath } from './lib/campaignTracking.ts';
import { VedAiAssistant } from './components/aiAssistant/VedAiAssistant.tsx';
import { AccessibilityWidget } from './components/accessibility/AccessibilityWidget.tsx';
import { ScrollProgressButton } from './components/ui/ScrollProgressButton.tsx';
import { WhatsAppCommunityButton } from './components/ui/WhatsAppCommunityButton.tsx';

const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '');
const AI_ASSISTANT_ENABLED = import.meta.env.VITE_VED_AI_ASSISTANT_ENABLED === 'true';

function MainApp() {
  const { isAuthenticated, isLoading: authLoading, partner, logout } = useAuth();
  const [currentRoute, setCurrentRoute] = useState<string>('home');
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [isLoadingCampaigns, setIsLoadingCampaigns] = useState<boolean>(true);
  const [campaignsError, setCampaignsError] = useState<string | null>(null);
  const [selectedCampaign, setSelectedCampaign] = useState<Campaign | null>(null);
  const [isModalOpen, setIsModalOpen] = useState<boolean>(false);
  const [continueUrl, setContinueUrl] = useState<string | undefined>(undefined);
  const [isTrackingLanding, setIsTrackingLanding] = useState(false);
  const [aiOpenRequest, setAiOpenRequest] = useState(0);
  const [captureUrl] = useState(() => campaignCaptureUrl(window.location.pathname, window.location.search, API_BASE));

  useEffect(() => {
    if (captureUrl) window.location.replace(captureUrl);
  }, [captureUrl]);

  // Sync route with URL path or hash
  const parseRouteFromLocation = useCallback(() => {
    const rawPath = window.location.pathname.replace(/^\//, '').replace(/\/$/, '').toLowerCase();
    // Partner tracking links look like /campaigns/<slug>?ref=...; render them on the campaigns page
    if (/^campaigns\/[^/]+$/.test(rawPath)) return 'campaigns';
    // Normalize aliases
    const path = rawPath === 'contact' ? 'support' : rawPath;
    const validRoutes = [
      'home',
      'about',
      'founder',
      'admin',
      'admin/login',
      'campaigns',
      'support',
      'login',
      'forgot-password',
      'reset-password',
      'register',
      'profile',
      'dashboard',
      'leads',
      'wallet',
      'earnings',
      'referrals',
      'notifications',
      'privacy',
      'terms',
    ];
    if (path && validRoutes.includes(path)) {
      return path;
    }
    // Also check hash
    const rawHash = window.location.hash.replace(/^#\/?/, '').toLowerCase();
    const hash = rawHash === 'contact' ? 'support' : rawHash;
    if (hash && validRoutes.includes(hash)) {
      return hash;
    }
    if (!rawPath && !rawHash) {
      return 'home';
    }
    return rawPath ? 'notfound' : 'home';
  }, []);

  useEffect(() => {
    const initialRoute = parseRouteFromLocation();
    setCurrentRoute(initialRoute);

    const handlePopState = () => {
      setCurrentRoute(parseRouteFromLocation());
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [parseRouteFromLocation]);

  const navigateTo = (route: string) => {
    setCurrentRoute(route.split('?')[0]);
    window.history.pushState({}, '', route === 'home' ? '/' : `/${route}`);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Route protection
  useEffect(() => {
    if (!authLoading) {
      const protectedRoutes = ['dashboard', 'leads', 'wallet', 'earnings', 'referrals', 'profile', 'notifications'];
      if (protectedRoutes.includes(currentRoute) && !isAuthenticated) {
        navigateTo('login');
      } else if ((currentRoute === 'login' || currentRoute === 'register') && isAuthenticated) {
        navigateTo('dashboard');
      }
    }
  }, [currentRoute, isAuthenticated, authLoading]);

  // Load campaigns from backend API
  const loadCampaigns = async () => {
    try {
      setIsLoadingCampaigns(true);
      setCampaignsError(null);
      const res = await fetchCampaigns();
      if (res && res.data) {
        setCampaigns(res.data);
      }
    } catch (err: any) {
      console.warn('[VED API] Could not load live campaigns from API:', err.message);
      setCampaignsError(err.message || 'Unable to connect to the campaigns service.');
    } finally {
      setIsLoadingCampaigns(false);
    }
  };

  useEffect(() => {
    if (!captureUrl) loadCampaigns();
  }, [captureUrl]);

  // Keep the partner referral code from a tracking link so registration can pre-fill it
  useEffect(() => {
    const ref = new URLSearchParams(window.location.search).get('ref');
    if (ref) sessionStorage.setItem('ved_ref', ref.toUpperCase().trim());
  }, []);

  // Open the campaign details when arriving via /campaigns/<slug>
  useEffect(() => {
    const slug = campaignSlugFromPath(window.location.pathname);
    if (captureUrl || !slug || campaigns.length === 0) return;
    const found = campaigns.find((c) => c.slug.toLowerCase() === slug);
    if (found) {
      const params = new URLSearchParams(window.location.search);
      const query = new URLSearchParams();
      if (params.get('ref')) query.set('ref', params.get('ref')!);
      if (params.get('pid')) query.set('pid', params.get('pid')!);
      if (params.get('subteam')) query.set('subteam', params.get('subteam')!);
      const hasPartnerAttribution = Boolean(params.get('ref') && params.get('pid'));
      setIsTrackingLanding(hasPartnerAttribution);
      setContinueUrl(hasPartnerAttribution ? `${API_BASE}/api/public/campaigns/${encodeURIComponent(found.slug)}/go?${query}` : undefined);
      setSelectedCampaign(found);
      setIsModalOpen(true);
    }
  }, [campaigns, captureUrl]);

  const handleOpenDetailModal = (campaign: Campaign) => {
    setContinueUrl(undefined);
    setIsTrackingLanding(false);
    setSelectedCampaign(campaign);
    setIsModalOpen(true);
  };

  const handleCloseDetailModal = () => {
    setIsModalOpen(false);
    setSelectedCampaign(null);
    setIsTrackingLanding(false);
    setContinueUrl(undefined);
  };
  const isAdminRoute = currentRoute === 'admin' || currentRoute.startsWith('admin/');

  if (captureUrl) return <main className="flex min-h-screen items-center justify-center bg-[#070B14] px-6 text-center text-[#F8FAFC]">
    <div><p role="status" className="mb-4">Opening your application form…</p>
      <a className="text-[#D4AF37] underline" href={captureUrl}>Continue to the form</a>
    </div>
  </main>;

  const aiRestrictedRoute = ['login', 'register', 'forgot-password', 'reset-password'].includes(currentRoute);
  const aiAvailable = AI_ASSISTANT_ENABLED && !authLoading && !isAdminRoute && !aiRestrictedRoute;

  return (
    <div className={`min-h-screen flex flex-col ${isAdminRoute ? 'ved-admin-app bg-[#070B14] text-[#F8FAFC]' : 'ved-public-app'}`}>
      {/* Top Navigation */}
      {!isAdminRoute && <Navbar currentTab={currentRoute} onNavigate={navigateTo} />}
      {!isAdminRoute && <PartnerActivityStrip />}

      {/* Main Page Content */}
      <main className="ved-public-content flex-1 pb-24 md:pb-0">
        {currentRoute === 'home' && (
          <HomePage
            campaigns={campaigns}
            isLoadingCampaigns={isLoadingCampaigns}
            onSelectCampaign={handleOpenDetailModal}
            onNavigate={navigateTo}
          />
        )}

        {currentRoute === 'dashboard' && (
          <DashboardPage onNavigate={navigateTo} />
        )}

        {currentRoute === 'leads' && (
          <PartnerLeadsPage onNavigate={navigateTo} />
        )}

        {currentRoute === 'wallet' && (
          <PartnerWalletPage onNavigate={navigateTo} />
        )}

        {currentRoute === 'earnings' && (
          <PartnerEarningsPage onNavigate={navigateTo} />
        )}

        {currentRoute === 'referrals' && (
          <PartnerReferralsPage onNavigate={navigateTo} />
        )}

        {currentRoute === 'about' && (
          <AboutPage onNavigate={navigateTo} />
        )}

        {currentRoute === 'founder' && (
          <FounderPage onNavigate={navigateTo} />
        )}

        {isAdminRoute && <AdminPage route={currentRoute} onNavigate={navigateTo} />}

        {currentRoute === 'notifications' && <NotificationsPage />}

        {currentRoute === 'campaigns' && (
          <CampaignsPage
            campaigns={campaigns}
            isLoading={isLoadingCampaigns}
            error={campaignsError}
            onRetry={loadCampaigns}
            onSelectCampaign={handleOpenDetailModal}
            onNavigate={navigateTo}
          />
        )}

        {currentRoute === 'support' && (
          <SupportPage />
        )}

        {currentRoute === 'register' && (
          <RegisterPage onNavigate={navigateTo} />
        )}

        {currentRoute === 'login' && (
          <LoginPage onNavigate={navigateTo} />
        )}
        {currentRoute === 'forgot-password' && <PasswordRecoveryPage key="forgot" onNavigate={navigateTo} />}
        {currentRoute === 'reset-password' && <PasswordRecoveryPage key="reset" reset onNavigate={navigateTo} />}

        {currentRoute === 'profile' && (
          <ProfilePage onNavigate={navigateTo} />
        )}

        {currentRoute === 'privacy' && (
          <LegalPage initialTab="privacy" />
        )}

        {currentRoute === 'terms' && (
          <LegalPage initialTab="terms" />
        )}

        {![
          'home',
          'dashboard',
          'leads',
          'wallet',
          'earnings',
          'referrals',
          'about',
          'founder',
          'admin',
          'admin/login',
          'campaigns',
          'support',
          'login',
          'register',
          'profile',
          'notifications',
          'privacy',
          'terms',
        ].includes(currentRoute) && (
          <NotFoundPage onNavigate={navigateTo} />
        )}
      </main>

      {/* Campaign Detail Modal */}
      <CampaignDetailModal
        campaign={selectedCampaign}
        isOpen={isModalOpen}
        onClose={handleCloseDetailModal}
        onSelectRegister={() => navigateTo(isAuthenticated ? 'leads' : 'register')}
        continueUrl={continueUrl}
        isPartner={isAuthenticated}
        isTrackingLanding={isTrackingLanding}
      />

      {/* Floating Direct WhatsApp Action (bottom right) */}
      {!isAdminRoute && <WhatsAppButton
        phoneNumber="7064866056"
        defaultMessage="Hello VED Affiliate Team, I would like more information about your partner marketing opportunities."
        variant="floating"
      />}
      {!isAdminRoute && <WhatsAppCommunityButton />}
      {!isAdminRoute && <ScrollProgressButton routeKey={currentRoute} />}

      {/* Mobile Bottom Navigation (for Android / mobile users) */}
      {!isAdminRoute && <MobileBottomNav currentTab={currentRoute} onNavigate={navigateTo} />}

      {aiAvailable
        && <VedAiAssistant
          authenticatedPartner={isAuthenticated}
          partnerKey={isAuthenticated ? String(partner?.partnerId || '') : 'public'}
          openRequest={aiOpenRequest}
          onNavigate={navigateTo}
          onSessionExpired={() => { void logout(); navigateTo('login'); }}
        />}

      {!isAdminRoute && <AccessibilityWidget canStartChat={aiAvailable} onStartChat={() => setAiOpenRequest(value => value + 1)} />}

      {/* Global Footer */}
      {!isAdminRoute && <Footer onNavigate={navigateTo} />}
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <SiteSettingsProvider><MainApp /></SiteSettingsProvider>
    </AuthProvider>
  );
}
