import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { motion } from 'motion/react';
import {
  Activity,
  BarChart3,
  Bell,
  Calculator,
  ChevronLeft,
  ChevronRight,
  Droplets,
  FileWarning,
  LogOut,
  Map as MapIcon,
  Monitor,
  Moon,
  Sun,
  Truck,
  User,
} from 'lucide-react';
import { useAppStore, type ThemeMode, type UserRole } from '../../app/store';
import { getUserInitials, signOutUser } from '../../features/auth/authService';
import { getDictionary, type Language } from '../../i18n';
import { springSmooth, springSnappy } from '../../styles/motion';
import { formatDateTime } from '../../utils/format';
import { SegmentedControl } from './SegmentedControl';
import { showToast } from './Toast';
import { useReactiveGlass } from './useReactiveGlass';

/**
 * Floating reactive liquid glass sidebar for tablet (`>=768px`, collapsed rail default)
 * and desktop (`>=1024px`, 260px expanded default).
 * Features smooth spring width transition synced with MapLibre's camera padding,
 * `layoutId` shared-element active indicator, and hover/focus tooltips in icon-rail mode.
 */
interface GlassSidebarProps {
  /** True on full-bleed 100dvh map routes where the sidebar floats over the canvas. */
  floating?: boolean;
}

export function GlassSidebar({ floating = false }: GlassSidebarProps) {
  const {
    role,
    theme,
    language,
    setRole,
    setTheme,
    setLanguage,
    sidebarExpanded,
    toggleSidebar,
    data,
    auth,
    authShell,
    openAuthModal,
    clearAuthToGuest,
  } = useAppStore();

  const t = getDictionary(language);
  const location = useLocation();
  const navigate = useNavigate();
  const { ref, glassHandlers } = useReactiveGlass<HTMLElement>(true);

  const isSignedIn = auth.status === 'authenticated' && auth.user !== null;
  const accountLabel = isSignedIn
    ? auth.user?.displayName || auth.user?.email || t.auth.signedInAs
    : authShell.mode === 'demo'
      ? t.sidebar.demoActive
      : t.sidebar.account;

  const handleQuickSignOut = async () => {
    try {
      await signOutUser();
      clearAuthToGuest();
      showToast(t.toasts.signedOut, 'info');
    } catch {
      openAuthModal();
    }
  };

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
  };

  const cycleTheme = () => {
    const order: ThemeMode[] = ['light', 'dark', 'system'];
    const idx = order.indexOf(theme);
    setTheme(order[(idx + 1) % order.length]);
  };

  const ThemeIcon = theme === 'light' ? Sun : theme === 'dark' ? Moon : Monitor;

  return (
    <motion.aside
      ref={ref}
      initial={false}
      animate={{ width: sidebarExpanded ? 260 : 76 }}
      transition={springSmooth}
      onPointerMove={glassHandlers.onPointerMove}
      onPointerEnter={glassHandlers.onPointerEnter}
      onPointerLeave={glassHandlers.onPointerLeave}
      aria-label={t.a11y.primaryNav}
      className={`liquid-glass no-print hidden md:flex flex-col justify-between rounded-2xl shrink-0 h-[calc(100dvh-1.5rem)] ${
        floating
          ? 'fixed left-3 top-3 z-40'
          : 'sticky top-3 self-start z-30 ml-3 my-3'
      } ${sidebarExpanded ? 'p-3.5' : 'p-2.5 items-center'}`}
    >
      {/* Top section */}
      <div
        className={`flex flex-col gap-3.5 ${
          sidebarExpanded ? 'w-full' : 'items-center w-full'
        }`}
      >
        {/* Header: Brand + Collapse toggle */}
        <div
          className={`flex items-center ${
            sidebarExpanded ? 'justify-between px-1' : 'flex-col gap-2'
          }`}
        >
          <Link
            to="/"
            title={`${t.app.name} · ${t.app.city}`}
            aria-label={`${t.app.name} — ${t.nav.home}`}
            className="group relative flex items-center gap-2 font-semibold tracking-tight text-text hover:opacity-85 transition-opacity min-w-0 rounded-xl"
          >
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-accent text-white shadow-xs">
              <Droplets className="h-4 w-4" aria-hidden="true" />
            </span>
            {sidebarExpanded && (
              <span className="truncate text-base leading-none whitespace-nowrap">
                {t.app.name}
              </span>
            )}
            {!sidebarExpanded && (
              <span
                role="tooltip"
                className="pointer-events-none absolute left-full ml-3 whitespace-nowrap rounded-lg border border-hairline bg-surface-elevated px-2.5 py-1 text-xs font-medium text-text shadow-md opacity-0 translate-x-[-4px] transition-all duration-150 group-hover:opacity-100 group-hover:translate-x-0 group-focus-visible:opacity-100 group-focus-visible:translate-x-0 z-50"
              >
                {t.app.name} · {t.nav.home}
              </span>
            )}
          </Link>

          <button
            type="button"
            onClick={toggleSidebar}
            title={sidebarExpanded ? t.sidebar.collapse : t.sidebar.expand}
            aria-label={sidebarExpanded ? t.sidebar.collapse : t.sidebar.expand}
            aria-expanded={sidebarExpanded}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-hairline bg-bg/65 text-text-secondary hover:text-text hover:bg-bg active:scale-[0.95] transition-all cursor-pointer"
          >
            {sidebarExpanded ? (
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            ) : (
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </div>

        {/* Mode Switch */}
        {sidebarExpanded ? (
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
        ) : (
          <button
            type="button"
            onClick={() =>
              handleRoleChange(effectiveRole === 'admin' ? 'citizen' : 'admin')
            }
            aria-label={`${t.roles.switchWorkspace}: ${
              effectiveRole === 'admin' ? t.roles.adminDemo : t.roles.citizen
            }`}
            className="group relative flex h-9 w-12 items-center justify-center rounded-xl border border-hairline bg-bg/65 text-[10px] font-semibold text-accent hover:bg-bg active:scale-[0.96] transition-all cursor-pointer"
          >
            <span>{effectiveRole === 'admin' ? 'ADM' : 'CTZ'}</span>
            <span
              role="tooltip"
              className="pointer-events-none absolute left-full ml-3 whitespace-nowrap rounded-lg border border-hairline bg-surface-elevated px-2.5 py-1 text-xs font-medium text-text shadow-md opacity-0 translate-x-[-4px] transition-all duration-150 group-hover:opacity-100 group-hover:translate-x-0 group-focus-visible:opacity-100 group-focus-visible:translate-x-0 z-50"
            >
              {effectiveRole === 'admin' ? t.roles.adminDemo : t.roles.citizen}
            </span>
          </button>
        )}

        {/* Primary Nav Links with shared-element layoutId pill */}
        <nav className="flex flex-col gap-1 w-full" aria-label={t.a11y.primaryNav}>
          {navLinks.map(({ to, label, icon: Icon }) => {
            const isActive = location.pathname === to;
            return (
              <NavLink
                key={to}
                to={to}
                aria-label={label}
                aria-current={isActive ? 'page' : undefined}
                className={`group relative flex items-center rounded-xl font-medium transition-colors duration-150 active:scale-[0.97] ${
                  sidebarExpanded
                    ? 'gap-3 px-3 py-2.5 text-sm'
                    : 'h-11 w-11 mx-auto justify-center'
                } ${
                  isActive
                    ? 'text-accent'
                    : 'text-text-secondary hover:bg-text/6 hover:text-text'
                }`}
              >
                {isActive && (
                  <motion.span
                    layoutId="sidebar-active-pill"
                    transition={springSnappy}
                    aria-hidden="true"
                    className="absolute inset-0 rounded-xl bg-accent/14 border border-accent/28 shadow-[inset_0_1px_0_var(--glass-highlight)]"
                  />
                )}
                <Icon
                  className="relative z-10 h-[18px] w-[18px] shrink-0"
                  aria-hidden="true"
                />
                {sidebarExpanded && (
                  <span className="relative z-10 truncate whitespace-nowrap">
                    {label}
                  </span>
                )}
                {!sidebarExpanded && (
                  <span
                    role="tooltip"
                    className="pointer-events-none absolute left-full ml-3 whitespace-nowrap rounded-lg border border-hairline bg-surface-elevated px-2.5 py-1 text-xs font-medium text-text shadow-md opacity-0 translate-x-[-4px] transition-all duration-150 group-hover:opacity-100 group-hover:translate-x-0 group-focus-visible:opacity-100 group-focus-visible:translate-x-0 z-50"
                  >
                    {label}
                  </span>
                )}
              </NavLink>
            );
          })}
        </nav>
      </div>

      {/* Footer: Account, Theme, Language, Last Refresh */}
      <div
        className={`flex flex-col gap-2.5 border-t border-hairline pt-3 w-full ${
          sidebarExpanded ? '' : 'items-center'
        }`}
      >
        {/* Account / Live Auth footer slot */}
        <div className={sidebarExpanded ? 'flex items-center gap-1.5 w-full' : 'flex flex-col items-center gap-1.5'}>
          <button
            type="button"
            onClick={openAuthModal}
            aria-label={accountLabel}
            className={`group relative flex items-center rounded-xl border border-hairline bg-bg/65 text-text hover:bg-bg active:scale-[0.97] transition-all cursor-pointer min-w-0 ${
              sidebarExpanded
                ? 'flex-1 gap-2 px-2.5 py-2 text-xs font-medium justify-between'
                : 'h-10 w-10 justify-center'
            }`}
          >
            <span className="flex items-center gap-2 min-w-0">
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
                <User className="h-4 w-4 text-accent shrink-0" aria-hidden="true" />
              )}
              {sidebarExpanded && (
                <span className="flex flex-col items-start min-w-0 text-left">
                  <span className="truncate max-w-full whitespace-nowrap leading-tight">
                    {accountLabel}
                  </span>
                  {isSignedIn && (
                    <span className="text-[9px] font-medium text-status-restored leading-tight">
                      {t.auth.signedInBadge}
                    </span>
                  )}
                </span>
              )}
            </span>
            {!sidebarExpanded && (
              <span
                role="tooltip"
                className="pointer-events-none absolute left-full ml-3 whitespace-nowrap rounded-lg border border-hairline bg-surface-elevated px-2.5 py-1 text-xs font-medium text-text shadow-md opacity-0 translate-x-[-4px] transition-all duration-150 group-hover:opacity-100 group-hover:translate-x-0 group-focus-visible:opacity-100 group-focus-visible:translate-x-0 z-50"
              >
                {accountLabel}
              </span>
            )}
          </button>

          {isSignedIn && sidebarExpanded && (
            <button
              type="button"
              onClick={() => void handleQuickSignOut()}
              title={t.auth.signOut}
              aria-label={t.auth.signOut}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-hairline bg-bg/65 text-text-secondary hover:text-text hover:bg-bg active:scale-[0.95] transition-all cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>

        {sidebarExpanded ? (
          <>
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
                  icon: <Sun className="h-3 w-3 shrink-0" aria-hidden="true" />,
                },
                {
                  value: 'dark',
                  label: t.theme.dark,
                  icon: <Moon className="h-3 w-3 shrink-0" aria-hidden="true" />,
                },
                {
                  value: 'system',
                  label: t.theme.system,
                  icon: <Monitor className="h-3 w-3 shrink-0" aria-hidden="true" />,
                },
              ]}
            />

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

            {data?.meta.lastSuccessfulRefresh && (
              <p className="px-1 pt-0.5 text-[10px] leading-tight text-text-secondary tabular-nums truncate">
                {t.app.lastRefresh}:{' '}
                {formatDateTime(data.meta.lastSuccessfulRefresh, language)}
              </p>
            )}
          </>
        ) : (
          <>
            <button
              type="button"
              onClick={cycleTheme}
              aria-label={`${t.theme.label}: ${t.theme[theme]}`}
              className="group relative flex h-10 w-10 items-center justify-center rounded-xl border border-hairline bg-bg/65 text-text-secondary hover:text-text hover:bg-bg active:scale-[0.96] transition-all cursor-pointer"
            >
              <ThemeIcon className="h-4 w-4" aria-hidden="true" />
              <span
                role="tooltip"
                className="pointer-events-none absolute left-full ml-3 whitespace-nowrap rounded-lg border border-hairline bg-surface-elevated px-2.5 py-1 text-xs font-medium text-text shadow-md opacity-0 translate-x-[-4px] transition-all duration-150 group-hover:opacity-100 group-hover:translate-x-0 group-focus-visible:opacity-100 group-focus-visible:translate-x-0 z-50"
              >
                {t.theme.label}: {t.theme[theme]}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setLanguage(language === 'en' ? 'hi' : 'en')}
              aria-label={`${t.language.label}: ${language === 'en' ? t.language.hi : t.language.enFull}`}
              className="group relative flex h-10 w-10 items-center justify-center rounded-xl border border-hairline bg-bg/65 text-[11px] font-semibold text-text-secondary hover:text-text hover:bg-bg active:scale-[0.96] transition-all cursor-pointer"
            >
              <span>{language === 'en' ? 'हि' : 'EN'}</span>
              <span
                role="tooltip"
                className="pointer-events-none absolute left-full ml-3 whitespace-nowrap rounded-lg border border-hairline bg-surface-elevated px-2.5 py-1 text-xs font-medium text-text shadow-md opacity-0 translate-x-[-4px] transition-all duration-150 group-hover:opacity-100 group-hover:translate-x-0 group-focus-visible:opacity-100 group-focus-visible:translate-x-0 z-50"
              >
                {t.language.label}: {language === 'en' ? t.language.hi : t.language.enFull}
              </span>
            </button>
          </>
        )}
      </div>
    </motion.aside>
  );
}
