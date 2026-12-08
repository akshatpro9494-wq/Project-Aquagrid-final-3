import { lazy, Suspense, useEffect, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { motion } from 'motion/react';
import { Monitor, Moon, Sun, User } from 'lucide-react';
import { useAppStore, type ThemeMode } from '../../app/store';
import { AuthModal } from '../../features/auth/AuthModal';
import { getUserInitials } from '../../features/auth/authService';
import { ChatDrawer } from '../../features/chat';
import { getDictionary, type Language } from '../../i18n';
import { pageTransition } from '../../styles/motion';
import { ErrorBoundary } from './ErrorBoundary';
import { GlassSidebar } from './GlassSidebar';
import { GlassTabBar } from './GlassTabBar';
import { LiquidGlassFilters } from './LiquidGlassFilters';
import { OfflineBanner } from './OfflineBanner';
import { StaleDataBanner } from './StaleDataBanner';
import { ToastViewport } from './Toast';
import {
  ReactiveGlassSurface,
  useGlobalLiquidGlassTracker,
} from './useReactiveGlass';

const AmbientCausticsBg = lazy(() => import('../three/AmbientCausticsBg'));

interface AppShellProps {
  children: ReactNode;
}

/**
 * Pure helper mapping current route path + language to localized browser `<title>`.
 */
export function resolveRouteTitle(pathname: string, language: Language): string {
  const t = getDictionary(language);
  const base = `${t.app.name} — ${t.app.city}`;
  switch (pathname) {
    case '/':
      return `${t.app.name} — ${t.app.tagline}`;
    case '/citizen/map':
      return `${t.pages.citizenMap.title} · ${base}`;
    case '/citizen/alerts':
      return `${t.pages.citizenAlerts.title} · ${base}`;
    case '/citizen/report':
      return `${t.pages.citizenReport.title} · ${base}`;
    case '/citizen/calculator':
      return `${t.pages.citizenCalculator.title} · ${base}`;
    case '/admin/map':
      return `${t.pages.adminMap.title} · ${base}`;
    case '/admin/simulator':
      return `${t.pages.adminSimulator.title} · ${base}`;
    case '/admin/allocation':
      return `${t.pages.adminAllocation.title} · ${base}`;
    case '/admin/analytics':
      return `${t.pages.adminAnalytics.title} · ${base}`;
    default:
      return base;
  }
}

export function AppShell({ children }: AppShellProps) {
  const {
    theme,
    language,
    setTheme,
    setLanguage,
    openAuthModal,
    authShell,
    auth,
  } = useAppStore();
  const location = useLocation();
  const navigate = useNavigate();
  const t = getDictionary(language);

  useGlobalLiquidGlassTracker();

  useEffect(() => {
    document.title = resolveRouteTitle(location.pathname, language);
  }, [location.pathname, language]);

  const isLanding = location.pathname === '/';
  const isFullBleedMap =
    location.pathname === '/citizen/map' || location.pathname === '/admin/map';

  if (isLanding) {
    const cycleTheme = () => {
      const order: ThemeMode[] = ['light', 'dark', 'system'];
      setTheme(order[(order.indexOf(theme) + 1) % order.length]);
    };
    const ThemeIcon = theme === 'light' ? Sun : theme === 'dark' ? Moon : Monitor;

    const isAuthed = auth.status === 'authenticated' && auth.user !== null;
    const accountText = isAuthed
      ? auth.user?.displayName || auth.user?.email || t.auth.signedInAs
      : authShell.mode === 'demo'
        ? t.sidebar.demoActive
        : t.auth.signIn;
    const initials = isAuthed ? getUserInitials(auth.user) : '';

    return (
      <div className="relative min-h-dvh w-full text-text">
        <LiquidGlassFilters />
        <Suspense fallback={null}>
          <AmbientCausticsBg />
        </Suspense>

        <div className="relative z-10 min-h-dvh w-full">
          <a href="#main-content" className="skip-link">
            {t.a11y.skipToContent}
          </a>

          {/* Floating offline indicator when disconnected on landing */}
          <div className="no-print pointer-events-none fixed left-1/2 top-3 z-40 -translate-x-1/2 sm:top-5">
            <OfflineBanner compact />
          </div>

          {/* Minimal floating glass theme / language / account pill in top-right */}
          <div className="no-print fixed right-3 top-3 z-40 sm:right-5 sm:top-5">
            <ReactiveGlassSurface className="flex items-center gap-1 rounded-[var(--radius-pill)] p-1">
              <button
                type="button"
                onClick={cycleTheme}
                title={`${t.theme.label}: ${t.theme[theme]}`}
                aria-label={`${t.theme.label}: ${t.theme[theme]}`}
                className="inline-flex h-8 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium text-text hover:bg-text/8 active:scale-[0.97] transition-all cursor-pointer"
              >
                <ThemeIcon className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">{t.theme[theme]}</span>
              </button>

              <span className="h-4 w-px bg-hairline" aria-hidden="true" />

              <div
                className="inline-flex items-center"
                role="group"
                aria-label={t.language.label}
              >
                {(['en', 'hi'] as Language[]).map((lang) => (
                  <button
                    key={lang}
                    type="button"
                    onClick={() => setLanguage(lang)}
                    aria-pressed={language === lang}
                    className={`h-8 rounded-full px-2.5 text-xs font-medium transition-colors cursor-pointer ${
                      language === lang
                        ? 'bg-accent text-white'
                        : 'text-text-secondary hover:text-text'
                    }`}
                  >
                    {lang === 'en' ? 'EN' : 'हिन्दी'}
                  </button>
                ))}
              </div>

              <span className="h-4 w-px bg-hairline" aria-hidden="true" />

              <button
                type="button"
                onClick={openAuthModal}
                aria-label={accountText}
                title={accountText}
                className="inline-flex h-8 max-w-[160px] items-center gap-1.5 rounded-full px-2.5 text-xs font-medium text-text hover:bg-text/8 active:scale-[0.97] transition-all cursor-pointer"
              >
                {isAuthed && auth.user?.photoURL ? (
                  <img
                    src={auth.user.photoURL}
                    alt=""
                    width={18}
                    height={18}
                    decoding="async"
                    referrerPolicy="no-referrer"
                    className="h-[18px] w-[18px] shrink-0 rounded-full object-cover"
                  />
                ) : isAuthed ? (
                  <span
                    aria-hidden="true"
                    className="inline-flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full bg-accent text-[10px] font-semibold text-white"
                  >
                    {initials}
                  </span>
                ) : (
                  <User className="h-3.5 w-3.5 shrink-0 text-accent" aria-hidden="true" />
                )}
                <span className="hidden truncate sm:inline">{accountText}</span>
              </button>
            </ReactiveGlassSurface>
          </div>

          <main id="main-content" tabIndex={-1} className="focus:outline-none">
            <ErrorBoundary resetKey={location.pathname} onGoHome={() => navigate('/')}>
              <motion.div
                key={location.pathname}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={pageTransition}
              >
                {children}
              </motion.div>
            </ErrorBoundary>
          </main>
          <AuthModal />
          <ChatDrawer />
          <ToastViewport />
        </div>
      </div>
    );
  }

  return (
    <div className="relative min-h-dvh w-full text-text">
      <LiquidGlassFilters />

      {/* Live WebGL water-caustic backdrop behind all non-map pages (zero layout flow) */}
      {!isFullBleedMap && (
        <Suspense fallback={null}>
          <AmbientCausticsBg />
        </Suspense>
      )}

      {/* Explicit horizontal side-by-side shell on tablet/desktop (>= 768px) */}
      <div
        className={`relative z-10 min-h-dvh w-full ${
          isFullBleedMap ? '' : 'md:flex md:flex-row md:items-start'
        }`}
      >
        <a href="#main-content" className="skip-link">
          {t.a11y.skipToContent}
        </a>

        <GlassSidebar floating={isFullBleedMap} />
        <GlassTabBar />

        {isFullBleedMap ? (
          <main
            id="main-content"
            tabIndex={-1}
            className="relative h-dvh w-full overflow-hidden p-0 focus:outline-none"
          >
            <div className="no-print pointer-events-none fixed left-1/2 top-16 z-40 -translate-x-1/2 md:top-4">
              <OfflineBanner compact />
            </div>
            <ErrorBoundary resetKey={location.pathname} onGoHome={() => navigate('/')}>
              {children}
            </ErrorBoundary>
          </main>
        ) : (
          <main
            id="main-content"
            tabIndex={-1}
            className="flex-1 min-w-0 w-full px-4 pt-16 pb-28 md:px-8 md:pt-6 md:pb-12 focus:outline-none"
          >
            <div className="mx-auto w-full max-w-6xl space-y-6">
              <OfflineBanner />
              <StaleDataBanner />
              <ErrorBoundary resetKey={location.pathname} onGoHome={() => navigate('/')}>
                <motion.div
                  key={location.pathname}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={pageTransition}
                >
                  {children}
                </motion.div>
              </ErrorBoundary>
            </div>
          </main>
        )}

        <AuthModal />
        <ChatDrawer />
        <ToastViewport />
      </div>
    </div>
  );
}
