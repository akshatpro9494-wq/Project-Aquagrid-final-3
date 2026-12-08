import { useRef, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  Activity,
  BarChart3,
  Bell,
  Calculator,
  Droplets,
  FileWarning,
  LogOut,
  Map as MapIcon,
  Monitor,
  Moon,
  SlidersHorizontal,
  Sun,
  Truck,
  User,
  X,
} from 'lucide-react';
import { useAppStore, type ThemeMode, type UserRole } from '../../app/store';
import { getUserInitials, signOutUser } from '../../features/auth/authService';
import { getDictionary, type Language } from '../../i18n';
import { backdropTransition, springSmooth, springSnappy } from '../../styles/motion';
import { formatDateTime } from '../../utils/format';
import { SegmentedControl } from './SegmentedControl';
import { showToast } from './Toast';
import { useFocusTrap } from './useFocusTrap';
import { useReactiveGlass } from './useReactiveGlass';

/**
 * Mobile (`<768px`) floating bottom liquid glass tab bar + compact top-right settings drawer
 * with `layoutId` active indicator, `AnimatePresence` transitions, and full keyboard focus trapping.
 */
export function GlassTabBar() {
  const {
    role,
    theme,
    language,
    setRole,
    setTheme,
    setLanguage,
    data,
    auth,
    authShell,
    openAuthModal,
    clearAuthToGuest,
  } = useAppStore();

  const isSignedIn = auth.status === 'authenticated' && auth.user !== null;

  const [menuOpen, setMenuOpen] = useState(false);
  const drawerRef = useRef<HTMLDivElement | null>(null);
  const t = getDictionary(language);
  const location = useLocation();
  const navigate = useNavigate();
  const { ref, glassHandlers } = useReactiveGlass<HTMLElement>(true);

  useFocusTrap(drawerRef, menuOpen, () => setMenuOpen(false));

  const effectiveRole: UserRole = location.pathname.startsWith('/admin')
    ? 'admin'
    : location.pathname.startsWith('/citizen')
      ? 'citizen'
      : role;

  const citizenLinks = [
    { to: '/citizen/map', label: t.nav.map, icon: MapIcon },
    { to: '/citizen/alerts', label: t.nav.alerts, icon: Bell },
    { to: '/citizen/report', label: t.nav.report, icon: FileWarning },
    { to: '/citizen/calculator', label: t.nav.calculator, icon: Calculator },
  ];

  const adminLinks = [
    { to: '/admin/map', label: t.nav.map, icon: MapIcon },
    { to: '/admin/simulator', label: t.nav.simulator, icon: Activity },
    { to: '/admin/allocation', label: t.nav.allocation, icon: Truck },
    { to: '/admin/analytics', label: t.nav.analytics, icon: BarChart3 },
  ];

  const navLinks = effectiveRole === 'admin' ? adminLinks : citizenLinks;

  const handleRoleChange = (nextRole: UserRole) => {
    setRole(nextRole);
    if (nextRole === 'admin' && !location.pathname.startsWith('/admin')) {
      navigate('/admin/map');
    } else if (nextRole === 'citizen' && !location.pathname.startsWith('/citizen')) {
      navigate('/citizen/map');
    }
    setMenuOpen(false);
  };

  return (
    <>
      {/* Mobile compact floating top-right menu button */}
      <div className="fixed right-3 top-3 z-40 md:hidden">
        <button
          type="button"
          onClick={() => setMenuOpen((o) => !o)}
          aria-label={menuOpen ? t.sidebar.closeMenu : t.sidebar.menu}
          aria-expanded={menuOpen}
          aria-controls="mobile-settings-drawer"
          className="liquid-glass liquid-glass-interactive flex h-10 w-10 items-center justify-center rounded-full text-text cursor-pointer"
        >
          {menuOpen ? (
            <X className="h-4 w-4" aria-hidden="true" />
          ) : (
            <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
          )}
        </button>
      </div>

      {/* Mobile slide-down settings drawer with AnimatePresence + focus trap */}
      <AnimatePresence>
        {menuOpen && (
          <motion.div
            key="mobile-menu-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={backdropTransition}
            className="fixed inset-0 z-50 bg-black/40 p-3 backdrop-blur-[2px] md:hidden"
            onClick={(e) => {
              if (e.target === e.currentTarget) setMenuOpen(false);
            }}
          >
            <motion.div
              id="mobile-settings-drawer"
              ref={drawerRef}
              role="dialog"
              aria-modal="true"
              aria-label={t.sidebar.menu}
              tabIndex={-1}
              initial={{ opacity: 0, y: -12, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -10, scale: 0.96 }}
              transition={springSmooth}
              style={{ transformOrigin: 'top right' }}
              className="liquid-glass ml-auto mt-12 w-full max-w-xs rounded-2xl p-4 space-y-3.5 text-text"
            >
              <div className="flex items-center justify-between">
                <Link
                  to="/"
                  onClick={() => setMenuOpen(false)}
                  className="flex items-center gap-2 font-semibold text-sm text-text"
                >
                  <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-accent text-white">
                    <Droplets className="h-3.5 w-3.5" aria-hidden="true" />
                  </span>
                  <span>{t.app.name}</span>
                </Link>
                <button
                  type="button"
                  onClick={() => setMenuOpen(false)}
                  aria-label={t.sidebar.closeMenu}
                  className="flex h-9 w-9 items-center justify-center rounded-full border border-hairline bg-bg text-text-secondary hover:text-text cursor-pointer"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              <div className="space-y-1.5">
                <span className="text-[11px] font-medium text-text-secondary">
                  {t.roles.switchWorkspace}
                </span>
                <SegmentedControl<UserRole>
                  value={effectiveRole}
                  onChange={handleRoleChange}
                  ariaLabel={t.roles.switchWorkspace}
                  fullWidth
                  glass={false}
                  options={[
                    { value: 'citizen', label: t.roles.citizen },
                    { value: 'admin', label: t.roles.admin, badge: t.app.demoBadge },
                  ]}
                />
              </div>

              <div className="space-y-1.5">
                <span className="text-[11px] font-medium text-text-secondary">
                  {t.theme.label}
                </span>
                <SegmentedControl<ThemeMode>
                  value={theme}
                  onChange={setTheme}
                  ariaLabel={t.theme.label}
                  fullWidth
                  glass={false}
                  options={[
                    {
                      value: 'light',
                      label: t.theme.light,
                      icon: <Sun className="h-3 w-3" aria-hidden="true" />,
                    },
                    {
                      value: 'dark',
                      label: t.theme.dark,
                      icon: <Moon className="h-3 w-3" aria-hidden="true" />,
                    },
                    {
                      value: 'system',
                      label: t.theme.system,
                      icon: <Monitor className="h-3 w-3" aria-hidden="true" />,
                    },
                  ]}
                />
              </div>

              <div className="space-y-1.5">
                <span className="text-[11px] font-medium text-text-secondary">
                  {t.language.label}
                </span>
                <SegmentedControl<Language>
                  value={language}
                  onChange={setLanguage}
                  ariaLabel={t.language.label}
                  fullWidth
                  glass={false}
                  options={[
                    { value: 'en', label: t.language.enFull },
                    { value: 'hi', label: t.language.hi },
                  ]}
                />
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    openAuthModal();
                  }}
                  className="flex h-10 flex-1 min-w-0 items-center justify-center gap-2 rounded-xl border border-hairline bg-bg px-3 text-xs font-medium text-text active:scale-[0.98] transition-transform cursor-pointer"
                >
                  {isSignedIn && auth.user ? (
                    auth.user.photoURL ? (
                      <img
                        src={auth.user.photoURL}
                        alt=""
                        referrerPolicy="no-referrer"
                        className="h-5 w-5 rounded-full object-cover shrink-0 border border-hairline"
                      />
                    ) : (
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-accent/15 text-[10px] font-semibold text-accent">
                        {getUserInitials(auth.user)}
                      </span>
                    )
                  ) : (
                    <User className="h-3.5 w-3.5 text-accent shrink-0" aria-hidden="true" />
                  )}
                  <span className="truncate">
                    {isSignedIn
                      ? auth.user?.displayName || auth.user?.email || t.auth.signedInAs
                      : authShell.mode === 'demo'
                        ? t.sidebar.demoActive
                        : t.sidebar.account}
                  </span>
                </button>

                {isSignedIn && (
                  <button
                    type="button"
                    onClick={() => {
                      void signOutUser().finally(() => {
                        clearAuthToGuest();
                        setMenuOpen(false);
                        showToast(t.toasts.signedOut, 'info');
                      });
                    }}
                    aria-label={t.auth.signOut}
                    title={t.auth.signOut}
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-hairline bg-bg text-text-secondary hover:text-text cursor-pointer"
                  >
                    <LogOut className="h-4 w-4" aria-hidden="true" />
                  </button>
                )}
              </div>

              {data?.meta.lastSuccessfulRefresh && (
                <p className="text-[10px] text-text-secondary tabular-nums">
                  {t.app.lastRefresh}:{' '}
                  {formatDateTime(data.meta.lastSuccessfulRefresh, language)}
                </p>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Mobile fixed floating bottom glass tab bar */}
      <nav
        ref={ref}
        onPointerMove={glassHandlers.onPointerMove}
        onPointerEnter={glassHandlers.onPointerEnter}
        onPointerLeave={glassHandlers.onPointerLeave}
        aria-label={t.a11y.mobileNav}
        className="liquid-glass fixed inset-x-3 bottom-3 z-40 grid grid-cols-4 gap-1 rounded-2xl p-1.5 md:hidden"
      >
        {navLinks.map(({ to, label, icon: Icon }) => {
          const isActive = location.pathname === to;
          return (
            <NavLink
              key={to}
              to={to}
              aria-current={isActive ? 'page' : undefined}
              className={`relative flex flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 px-1 text-[10px] font-medium transition-colors min-h-[44px] min-w-0 active:scale-[0.96] ${
                isActive ? 'text-accent' : 'text-text-secondary hover:text-text'
              }`}
            >
              {isActive && (
                <motion.span
                  layoutId="mobile-tab-active-pill"
                  transition={springSnappy}
                  aria-hidden="true"
                  className="absolute inset-0 rounded-xl bg-accent/16"
                />
              )}
              <Icon className="relative z-10 h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="relative z-10 truncate max-w-full leading-tight">
                {label}
              </span>
            </NavLink>
          );
        })}
      </nav>
    </>
  );
}
