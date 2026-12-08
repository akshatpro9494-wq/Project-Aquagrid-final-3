import { lazy, Suspense, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, useReducedMotion } from 'motion/react';
import {
  ArrowRight,
  Check,
  Database,
  Droplets,
  FileCheck2,
  ShieldAlert,
  SlidersHorizontal,
  Users,
  Waves,
} from 'lucide-react';
import { useAppStore } from './store';
import { AnimatedNumber } from '../components/ui/AnimatedNumber';
import { CloudSyncPill } from '../components/ui/CloudSyncPill';
import { ErrorBoundary } from '../components/ui/ErrorBoundary';
import { GlassButton } from '../components/ui/GlassButton';
import { ProvenanceBadge } from '../components/ui/ProvenanceBadge';
import { StaleDataBanner } from '../components/ui/StaleDataBanner';
import { ReactiveGlassSurface } from '../components/ui/useReactiveGlass';
import { getDictionary } from '../i18n';
import { springGentle } from '../styles/motion';
import { formatDateTime } from '../utils/format';

const HeroHydroCanvas = lazy(() => import('../components/three/HeroHydroCanvas'));

const HERO_PHOTO_URL =
  'https://commons.wikimedia.org/wiki/Special:FilePath/Sunrise_gwarighat.jpg?width=1600';
const INFRA_PHOTO_URL =
  'https://commons.wikimedia.org/wiki/Special:FilePath/Bargi_Dam_Image.JPG?width=1400';

export function LandingPage() {
  const navigate = useNavigate();
  const language = useAppStore((s) => s.language);
  const data = useAppStore((s) => s.data);
  const setRole = useAppStore((s) => s.setRole);
  const reducedMotion = useReducedMotion();
  const t = getDictionary(language);

  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [infraImgFailed, setInfraImgFailed] = useState(false);

  const stats = useMemo(() => {
    if (!data) return null;
    const totalCapacityMld = data.plants.reduce((acc, p) => acc + p.capacityMld, 0);
    return {
      plantCount: data.plants.length,
      totalCapacityMld,
      tankCount: data.tanks.length,
      zoneCount: data.zones.length,
      incidentCount: data.incidents.length,
      tankerCount: data.tankers.length,
      lastRefresh: data.meta.lastSuccessfulRefresh,
    };
  }, [data]);

  const enterCitizen = () => {
    setRole('citizen');
    navigate('/citizen/map');
  };

  const enterAdmin = () => {
    setRole('admin');
    navigate('/admin/map');
  };

  const scopeIcons = [FileCheck2, Database, ShieldAlert] as const;

  return (
    <div className="min-h-dvh bg-bg text-text">
      {/* Interactive Three.js Narmada Hydro-Surface hero */}
      <section className="relative min-h-[78dvh] w-full overflow-hidden flex flex-col justify-end border-b border-hairline">
        <div className="absolute inset-0">
          <ErrorBoundary>
            <Suspense
              fallback={
                <div className="h-full w-full bg-gradient-to-br from-accent/12 via-surface/70 to-sky-400/12" />
              }
            >
              <HeroHydroCanvas plants={data?.plants} className="h-full w-full" />
            </Suspense>
          </ErrorBoundary>
        </div>

        {/* Calibrated adaptive readability scrim preserving live 3D water speculars */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-gradient-to-t from-bg/92 via-bg/42 to-bg/10"
        />

        {/* Brand mark & cloud status top bar */}
        <div className="absolute top-4 left-4 right-4 sm:top-6 sm:left-8 sm:right-8 z-10 flex items-center justify-between gap-3 pointer-events-none">
          <div className="pointer-events-auto liquid-glass inline-flex items-center gap-2.5 rounded-2xl px-3 py-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-accent text-white shadow-sm">
              <Droplets className="h-4 w-4" aria-hidden="true" />
            </div>
            <div className="leading-tight">
              <p className="text-sm font-semibold tracking-tight text-text">{t.app.name}</p>
              <p className="text-[11px] text-text-secondary">{t.app.city}</p>
            </div>
          </div>
          <div className="pointer-events-auto hidden sm:block">
            <CloudSyncPill />
          </div>
        </div>

        {/* Hero copy */}
        <div className="relative z-10 mx-auto w-full max-w-6xl px-5 sm:px-8 pt-32 pb-12 sm:pb-16">
          <p className="text-xs font-semibold tracking-wide uppercase mb-4 text-accent">
            {t.landing.kicker}
          </p>
          <h1 className="max-w-3xl text-balance text-4xl sm:text-5xl lg:text-6xl font-semibold tracking-tight leading-[1.06] text-text drop-shadow-xs">
            {t.landing.heroTitle}
          </h1>
          <p className="mt-5 max-w-2xl text-base sm:text-lg leading-relaxed text-text-secondary">
            {t.landing.heroSubtitle}
          </p>

          <div className="mt-8 flex flex-wrap items-center gap-3">
            <GlassButton variant="primary" size="md" onClick={enterCitizen}>
              <span>{t.landing.enterCitizen}</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </GlassButton>
            <GlassButton variant="glass" size="md" onClick={enterAdmin}>
              <span>{t.landing.enterAdmin}</span>
              <span className="rounded bg-accent/15 px-1.5 py-0.5 text-[10px] font-semibold text-accent">
                {t.app.demoBadge}
              </span>
            </GlassButton>
          </div>

          <div className="mt-8 flex flex-col sm:flex-row sm:items-end justify-between gap-3 pt-6 border-t border-hairline/70">
            <p className="text-xs max-w-xl text-text-secondary">{t.app.safetyDisclaimer}</p>
            <p className="inline-flex items-center gap-1.5 text-[11px] shrink-0 text-text-secondary">
              <Waves className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
              <span>{t.three.heroHint}</span>
            </p>
          </div>
        </div>
      </section>

      {/* Main content body */}
      <div className="mx-auto w-full max-w-6xl px-5 sm:px-8 py-14 sm:py-20 space-y-16 sm:space-y-24">
        <StaleDataBanner />

        {/* Dual workspace cards */}
        <motion.section
          aria-labelledby="workspace-heading"
          initial={reducedMotion ? false : { opacity: 0, y: 18 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.2 }}
          transition={springGentle}
          className="space-y-8"
        >
          <div className="max-w-2xl space-y-2">
            <h2
              id="workspace-heading"
              className="text-2xl sm:text-3xl font-semibold tracking-tight text-text text-balance"
            >
              {t.landing.title}
            </h2>
            <p className="text-sm sm:text-base text-text-secondary leading-relaxed">
              {t.landing.subtitle}
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-stretch">
            {/* Citizen card */}
            <ReactiveGlassSurface
              as="article"
              tilt
              className="flex flex-col justify-between rounded-[var(--radius-xl)] p-7 sm:p-8"
            >
              <div className="space-y-5">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-accent/10 text-accent border border-accent/20">
                    <Users className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <ProvenanceBadge provenance="VERIFIED_PUBLIC" language={language} />
                </div>

                <div className="space-y-2">
                  <h3 className="text-xl font-semibold tracking-tight text-text">
                    {t.landing.citizenTitle}
                  </h3>
                  <p className="text-sm text-text-secondary leading-relaxed">
                    {t.landing.citizenDesc}
                  </p>
                </div>

                <ul className="space-y-2.5 pt-2">
                  {t.landing.citizenPoints.map((point) => (
                    <li
                      key={point}
                      className="flex items-start gap-2.5 text-sm text-text"
                    >
                      <Check
                        className="h-4 w-4 shrink-0 text-accent mt-0.5"
                        aria-hidden="true"
                      />
                      <span>{point}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="mt-8 pt-6 border-t border-hairline">
                <GlassButton
                  variant="primary"
                  size="md"
                  onClick={enterCitizen}
                  className="w-full justify-center"
                >
                  <span>{t.landing.enterCitizen}</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </GlassButton>
              </div>
            </ReactiveGlassSurface>

            {/* Admin Demo card */}
            <ReactiveGlassSurface
              as="article"
              tilt
              className="flex flex-col justify-between rounded-[var(--radius-xl)] p-7 sm:p-8"
            >
              <div className="space-y-5">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-status-simulated-bg text-status-simulated border border-status-simulated/30">
                    <SlidersHorizontal className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="rounded-md border border-hairline bg-bg px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-text-secondary">
                      {t.app.demoBadge}
                    </span>
                    <ProvenanceBadge provenance="MODEL_OUTPUT" language={language} />
                  </div>
                </div>

                <div className="space-y-2">
                  <h3 className="text-xl font-semibold tracking-tight text-text">
                    {t.landing.adminTitle}
                  </h3>
                  <p className="text-sm text-text-secondary leading-relaxed">
                    {t.landing.adminDesc}
                  </p>
                </div>

                <ul className="space-y-2.5 pt-2">
                  {t.landing.adminPoints.map((point) => (
                    <li
                      key={point}
                      className="flex items-start gap-2.5 text-sm text-text"
                    >
                      <Check
                        className="h-4 w-4 shrink-0 text-status-simulated mt-0.5"
                        aria-hidden="true"
                      />
                      <span>{point}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="mt-8 pt-6 border-t border-hairline">
                <GlassButton
                  variant="subtle"
                  size="md"
                  onClick={enterAdmin}
                  className="w-full justify-center"
                >
                  <span>{t.landing.enterAdmin}</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </GlassButton>
              </div>
            </ReactiveGlassSurface>
          </div>
        </motion.section>

        {/* Live dataset snapshot strip */}
        <motion.section
          aria-labelledby="stats-heading"
          initial={reducedMotion ? false : { opacity: 0, y: 16 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.25 }}
          transition={springGentle}
          className="space-y-5"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2
              id="stats-heading"
              className="text-lg font-semibold tracking-tight text-text"
            >
              {t.landing.statsHeading}
            </h2>
            {stats && (
              <p className="text-xs text-text-secondary tabular-nums">
                {t.app.lastRefresh}: {formatDateTime(stats.lastRefresh, language)}
              </p>
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 sm:gap-4">
            <div className="rounded-[var(--radius-lg)] border border-hairline bg-surface p-4 sm:p-5 flex flex-col justify-between gap-3">
              <span className="text-xs text-text-secondary">{t.landing.statPlants}</span>
              <div className="space-y-2">
                <p className="text-2xl sm:text-3xl font-semibold tracking-tight tabular-nums text-text">
                  {stats ? (
                    <AnimatedNumber value={stats.plantCount} language={language} />
                  ) : (
                    '—'
                  )}
                </p>
                <ProvenanceBadge provenance="VERIFIED_PUBLIC" language={language} />
              </div>
            </div>

            <div className="rounded-[var(--radius-lg)] border border-hairline bg-surface p-4 sm:p-5 flex flex-col justify-between gap-3">
              <span className="text-xs text-text-secondary">{t.landing.statCapacity}</span>
              <div className="space-y-2">
                <p className="text-2xl sm:text-3xl font-semibold tracking-tight tabular-nums text-text">
                  {stats ? (
                    <AnimatedNumber
                      value={stats.totalCapacityMld}
                      language={language}
                      suffix={` ${t.landing.mldUnit}`}
                    />
                  ) : (
                    '—'
                  )}
                </p>
                <ProvenanceBadge provenance="VERIFIED_PUBLIC" language={language} />
              </div>
            </div>

            <div className="rounded-[var(--radius-lg)] border border-hairline bg-surface p-4 sm:p-5 flex flex-col justify-between gap-3">
              <span className="text-xs text-text-secondary">
                {t.landing.statTanksZones}
              </span>
              <div className="space-y-2">
                <p className="text-2xl sm:text-3xl font-semibold tracking-tight tabular-nums text-text">
                  {stats ? (
                    <>
                      <AnimatedNumber value={stats.tankCount} language={language} />
                      {' / '}
                      <AnimatedNumber value={stats.zoneCount} language={language} />
                    </>
                  ) : (
                    '—'
                  )}
                </p>
                <ProvenanceBadge provenance="SYNTHETIC" language={language} />
              </div>
            </div>

            <div className="rounded-[var(--radius-lg)] border border-hairline bg-surface p-4 sm:p-5 flex flex-col justify-between gap-3">
              <span className="text-xs text-text-secondary">
                {t.landing.statIncidents}
              </span>
              <div className="space-y-2">
                <p className="text-2xl sm:text-3xl font-semibold tracking-tight tabular-nums text-text">
                  {stats ? (
                    <AnimatedNumber value={stats.incidentCount} language={language} />
                  ) : (
                    '—'
                  )}
                </p>
                <ProvenanceBadge provenance="VERIFIED_PUBLIC" language={language} />
              </div>
            </div>

            <div className="col-span-2 sm:col-span-1 rounded-[var(--radius-lg)] border border-hairline bg-surface p-4 sm:p-5 flex flex-col justify-between gap-3">
              <span className="text-xs text-text-secondary">{t.landing.statTankers}</span>
              <div className="space-y-2">
                <p className="text-2xl sm:text-3xl font-semibold tracking-tight tabular-nums text-text">
                  {stats ? (
                    <AnimatedNumber value={stats.tankerCount} language={language} />
                  ) : (
                    '—'
                  )}
                </p>
                <ProvenanceBadge provenance="SYNTHETIC" language={language} />
              </div>
            </div>
          </div>
        </motion.section>

        {/* Credited Jabalpur landmark showcase — both Wikimedia photos in interactive-tilt Liquid Glass frames */}
        <motion.section
          initial={reducedMotion ? false : { opacity: 0, y: 18 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.18 }}
          transition={springGentle}
          className="space-y-6"
        >
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="space-y-1.5 max-w-2xl">
              <ProvenanceBadge provenance="VERIFIED_PUBLIC" language={language} showIcon />
              <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight text-text leading-snug text-balance">
                {t.three.heroLandmarkHeading}
              </h2>
              <p className="text-sm text-text-secondary leading-relaxed">
                {t.three.heroLandmarkSub}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <ReactiveGlassSurface
              as="figure"
              tilt
              className="overflow-hidden rounded-[var(--radius-xl)] flex flex-col"
            >
              <div className="relative h-64 sm:h-72 w-full bg-bg overflow-hidden">
                {!heroImgFailed ? (
                  <img
                    src={HERO_PHOTO_URL}
                    alt={t.landing.heroPhotoAlt}
                    width={1600}
                    height={1067}
                    loading="lazy"
                    decoding="async"
                    referrerPolicy="no-referrer"
                    onError={() => setHeroImgFailed(true)}
                    className="h-full w-full object-cover object-center transition-transform duration-500 hover:scale-[1.03]"
                  />
                ) : (
                  <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-surface text-text-secondary p-6 text-center">
                    <Waves className="h-10 w-10 opacity-35" aria-hidden="true" />
                    <span className="text-xs">{t.landing.heroPhotoAlt}</span>
                  </div>
                )}
              </div>
              <figcaption className="p-4 sm:p-5 space-y-1">
                <p className="text-sm font-semibold text-text">{t.landing.heroPhotoAlt}</p>
                <p className="text-[11px] text-text-secondary leading-snug">
                  {t.landing.heroPhotoCredit}
                </p>
              </figcaption>
            </ReactiveGlassSurface>

            <ReactiveGlassSurface
              as="figure"
              tilt
              className="overflow-hidden rounded-[var(--radius-xl)] flex flex-col"
            >
              <div className="relative h-64 sm:h-72 w-full bg-bg overflow-hidden">
                {!infraImgFailed ? (
                  <img
                    src={INFRA_PHOTO_URL}
                    alt={t.landing.infraPhotoAlt}
                    width={1400}
                    height={933}
                    loading="lazy"
                    decoding="async"
                    referrerPolicy="no-referrer"
                    onError={() => setInfraImgFailed(true)}
                    className="h-full w-full object-cover object-center transition-transform duration-500 hover:scale-[1.03]"
                  />
                ) : (
                  <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-surface text-text-secondary p-6 text-center">
                    <Waves className="h-10 w-10 opacity-35" aria-hidden="true" />
                    <span className="text-xs">{t.landing.infraPhotoAlt}</span>
                  </div>
                )}
              </div>
              <figcaption className="p-4 sm:p-5 space-y-1">
                <p className="text-sm font-semibold text-text">{t.landing.infraHeading}</p>
                <p className="text-[11px] text-text-secondary leading-snug">
                  {t.landing.infraPhotoCredit}
                </p>
              </figcaption>
            </ReactiveGlassSurface>
          </div>

          <div className="rounded-[var(--radius-xl)] border border-hairline bg-surface p-6 sm:p-7 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <p className="text-sm text-text-secondary leading-relaxed max-w-3xl">
              {t.landing.infraBody}
            </p>
            <p className="text-xs text-text-secondary shrink-0 sm:max-w-xs sm:text-right">
              {t.app.noTelemetryNotice}
            </p>
          </div>
        </motion.section>

        {/* Transparent scope & provenance */}
        <motion.section
          aria-labelledby="scope-heading"
          initial={reducedMotion ? false : { opacity: 0, y: 18 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.2 }}
          transition={springGentle}
          className="space-y-6 pb-6"
        >
          <h2
            id="scope-heading"
            className="text-xl sm:text-2xl font-semibold tracking-tight text-text"
          >
            {t.landing.scopeHeading}
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {t.landing.scopeItems.map((item, idx) => {
              const Icon = scopeIcons[idx] ?? FileCheck2;
              return (
                <motion.div
                  key={item.title}
                  initial={reducedMotion ? false : { opacity: 0, y: 14 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, amount: 0.3 }}
                  transition={{ ...springGentle, delay: reducedMotion ? 0 : idx * 0.05 }}
                  className="rounded-[var(--radius-lg)] border border-hairline bg-surface p-6 space-y-3"
                >
                  <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-bg border border-hairline text-text">
                    <Icon className="h-4.5 w-4.5" aria-hidden="true" />
                  </div>
                  <h3 className="text-base font-semibold text-text">{item.title}</h3>
                  <p className="text-sm text-text-secondary leading-relaxed">{item.body}</p>
                </motion.div>
              );
            })}
          </div>
        </motion.section>
      </div>
    </div>
  );
}
