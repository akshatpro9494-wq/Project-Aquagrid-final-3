import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  Clock,
  Info,
  MapPin,
  Pin,
  PinOff,
  Printer,
  ShieldAlert,
} from 'lucide-react';
import {
  selectForecastReport,
  selectIncidentStatuses,
  selectResilienceReport,
  useAppStore,
} from '../../app/store';
import { CloudSyncPill } from '../../components/ui/CloudSyncPill';
import { DataLoadingState } from '../../components/ui/DataLoadingState';
import { GlassButton } from '../../components/ui/GlassButton';
import { ProvenanceBadge } from '../../components/ui/ProvenanceBadge';
import { SourceCitation } from '../../components/ui/SourceCitation';
import { StatusPill } from '../../components/ui/StatusPill';
import { showToast } from '../../components/ui/Toast';
import {
  estimateZoneRecoveryWindow,
  type ConfidenceBand,
  type DisruptionRiskLevel,
} from '../../engine';
import { getDictionary } from '../../i18n';
import { formatDateTime, formatNumber } from '../../utils/format';
import { EmergencyCard } from '../emergency/EmergencyCard';

const RISK_STYLES: Record<DisruptionRiskLevel, string> = {
  low: 'bg-status-restored-bg text-status-restored border-status-restored/30',
  moderate: 'bg-status-no-report-bg text-status-no-report border-status-no-report/35',
  elevated: 'bg-status-unconfirmed-bg text-status-unconfirmed border-status-unconfirmed/35',
  high: 'bg-status-reported-bg text-status-reported border-status-reported/35',
};

const CONF_STYLES: Record<ConfidenceBand, string> = {
  high: 'text-status-restored bg-bg border-hairline',
  medium: 'text-status-unconfirmed bg-bg border-hairline',
  low: 'text-text-secondary bg-bg border-hairline',
};

export function AlertsPage() {
  const data = useAppStore((s) => s.data);
  const referenceNowIso = useAppStore((s) => s.referenceNowIso);
  const language = useAppStore((s) => s.language);
  const pinnedZoneId = useAppStore((s) => s.pinnedZoneId);
  const setPinnedZoneId = useAppStore((s) => s.setPinnedZoneId);
  const scenario = useAppStore((s) => s.scenario);
  const repairHoursOverride = useAppStore((s) => s.repairHoursOverride);

  const [expandedUncertaintyId, setExpandedUncertaintyId] = useState<string | null>(null);
  const [pinnedUncertaintyOpen, setPinnedUncertaintyOpen] = useState(false);
  const [emergencyOpen, setEmergencyOpen] = useState(false);

  const t = getDictionary(language);

  const incidentStatuses = useMemo(
    () => selectIncidentStatuses({ data, referenceNowIso }),
    [data, referenceNowIso],
  );
  const resilience = useMemo(
    () => selectResilienceReport({ data, referenceNowIso }),
    [data, referenceNowIso],
  );
  const forecast = useMemo(
    () => selectForecastReport({ data, referenceNowIso }),
    [data, referenceNowIso],
  );

  const sortedZones = useMemo(() => {
    if (!data) return [];
    return data.zones
      .slice()
      .sort((a, b) => a.name[language].localeCompare(b.name[language]));
  }, [data, language]);

  const tankMap = useMemo(() => {
    const map = new Map<string, NonNullable<typeof data>['tanks'][number]>();
    if (data) {
      for (const tank of data.tanks) map.set(tank.id, tank);
    }
    return map;
  }, [data]);

  const plantMap = useMemo(() => {
    const map = new Map<string, NonNullable<typeof data>['plants'][number]>();
    if (data) {
      for (const plant of data.plants) map.set(plant.id, plant);
    }
    return map;
  }, [data]);

  const { activeIncidents, archivedIncidents } = useMemo(() => {
    const sorted = incidentStatuses.slice().sort((a, b) => {
      return Date.parse(b.incident.lastReportedAt) - Date.parse(a.incident.lastReportedAt);
    });
    return {
      activeIncidents: sorted.filter(
        (item) => item.status === 'reported' || item.status === 'unconfirmed',
      ),
      archivedIncidents: sorted.filter(
        (item) => item.status === 'no_recent_report' || item.status === 'restored',
      ),
    };
  }, [incidentStatuses]);

  const pinnedDetails = useMemo(() => {
    if (!data || !pinnedZoneId) return null;
    const zone = data.zones.find((z) => z.id === pinnedZoneId);
    if (!zone) return null;
    const tank = tankMap.get(zone.tankId) ?? null;
    const plant = tank?.plantId ? (plantMap.get(tank.plantId) ?? null) : null;
    const zoneRes = resilience?.zoneById[zone.id] ?? null;
    const zoneForecast = forecast?.zoneById[zone.id] ?? null;
    return { zone, tank, plant, zoneRes, zoneForecast };
  }, [data, pinnedZoneId, tankMap, plantMap, resilience, forecast]);

  const recoveryEstimate = useMemo(() => {
    if (!data) return null;
    const targetZoneId =
      pinnedZoneId ??
      (() => {
        const firstActiveTank = activeIncidents[0]?.incident.affectedTankIds[0];
        if (firstActiveTank) {
          return data.zones.find((z) => z.tankId === firstActiveTank)?.id ?? null;
        }
        return null;
      })();
    if (!targetZoneId) return null;
    const nowIso = referenceNowIso ?? new Date().toISOString();
    return estimateZoneRecoveryWindow(
      data,
      targetZoneId,
      nowIso,
      repairHoursOverride,
      scenario,
    );
  }, [data, pinnedZoneId, activeIncidents, referenceNowIso, repairHoursOverride, scenario]);

  if (!data) {
    return <DataLoadingState />;
  }

  const getCauseLabel = (cause: string): string => {
    const map = t.alerts.causes as Record<string, string>;
    return map[cause] ?? cause.replace(/_/g, ' ');
  };

  return (
    <div className="space-y-8">
      {/* Header */}
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-2 max-w-3xl">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight text-text">
              {t.alerts.title}
            </h1>
            <CloudSyncPill />
          </div>
          <p className="text-sm sm:text-base text-text-secondary leading-relaxed">
            {t.alerts.subtitle}
          </p>
        </div>
        <GlassButton variant="subtle" size="md" onClick={() => setEmergencyOpen(true)}>
          <Printer className="h-4 w-4 text-accent" aria-hidden="true" />
          <span>{t.emergency.openBtn}</span>
        </GlassButton>
      </header>

      {/* Locality pin selector & pinned card */}
      <section className="rounded-[var(--radius-xl)] border border-hairline bg-surface p-5 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="flex-1 max-w-md space-y-1.5">
            <label
              htmlFor="alerts-locality-pin"
              className="flex items-center gap-1.5 text-xs font-semibold text-text"
            >
              <Pin className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
              <span>{t.alerts.pinLabel}</span>
            </label>
            <select
              id="alerts-locality-pin"
              value={pinnedZoneId ?? ''}
              onChange={(e) => {
                const next = e.target.value || null;
                setPinnedZoneId(next);
                showToast(
                  next ? t.toasts.localityPinned : t.toasts.localityUnpinned,
                  'info',
                );
              }}
              className="w-full h-10 rounded-[var(--radius-sm)] border border-hairline bg-bg px-3 text-sm text-text focus-visible:outline-2 focus-visible:outline-accent"
            >
              <option value="">{t.alerts.allAreas}</option>
              {sortedZones.map((zone) => (
                <option key={zone.id} value={zone.id}>
                  {zone.name[language]}
                </option>
              ))}
            </select>
          </div>

          {pinnedDetails && (
            <div className="flex items-center gap-2">
              <Link
                to={`/citizen/map?select=${encodeURIComponent(pinnedDetails.zone.id)}`}
                className="inline-flex h-9 items-center gap-1.5 rounded-[var(--radius-pill)] bg-accent px-3.5 text-xs font-medium text-white hover:bg-accent-hover transition-colors"
              >
                <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t.alerts.openOnMap}</span>
                <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
              <GlassButton
                variant="subtle"
                size="sm"
                onClick={() => {
                  setPinnedZoneId(null);
                  showToast(t.toasts.localityUnpinned, 'info');
                }}
              >
                <PinOff className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t.alerts.clearPin}</span>
              </GlassButton>
            </div>
          )}
        </div>

        {pinnedDetails && (
          <div className="rounded-[var(--radius-lg)] border border-hairline bg-bg p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-text-secondary">
                  {t.alerts.pinnedHeading}
                </p>
                <h2 className="text-xl font-semibold text-text">
                  {pinnedDetails.zone.name[language]}
                </h2>
                <p className="text-xs text-text-secondary">
                  {pinnedDetails.zone.name[language === 'en' ? 'hi' : 'en']}
                </p>
              </div>
              {pinnedDetails.zoneForecast && (
                <StatusPill
                  status={pinnedDetails.zoneForecast.currentStatus}
                  language={language}
                />
              )}
            </div>

            {/* Upstream chain */}
            <div className="flex flex-wrap items-center gap-1.5 text-xs text-text-secondary">
              <span className="font-medium text-text">{t.alerts.upstreamSource}:</span>
              <span className="rounded-md border border-hairline bg-surface px-2 py-0.5 text-text">
                {pinnedDetails.plant
                  ? pinnedDetails.plant.name[language]
                  : t.map.inspector.unmappedPlant}
              </span>
              <ChevronRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="rounded-md border border-hairline bg-surface px-2 py-0.5 text-text">
                {pinnedDetails.tank ? pinnedDetails.tank.name[language] : '—'}
              </span>
              <ChevronRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="rounded-md border border-accent/30 bg-accent/10 px-2 py-0.5 font-medium text-accent">
                {pinnedDetails.zone.name[language]}
              </span>
            </div>

            {/* Resilience & Forecast KPIs */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              {pinnedDetails.zoneRes && (
                <div className="rounded-[var(--radius-md)] border border-hairline bg-surface p-3.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs text-text-secondary">
                      {t.map.inspector.resilienceTitle}
                    </span>
                    <ProvenanceBadge provenance="MODEL_OUTPUT" language={language} />
                  </div>
                  <div className="flex items-baseline justify-between">
                    <span className="text-2xl font-semibold tabular-nums text-text">
                      {formatNumber(pinnedDetails.zoneRes.score, language)}
                      <span className="text-xs font-normal text-text-secondary"> / 100</span>
                    </span>
                    <span className="text-xs text-text-secondary tabular-nums">
                      {formatNumber(pinnedDetails.zoneRes.failureCount, language)}{' '}
                      {t.map.inspector.failures.toLowerCase()}
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-bg overflow-hidden">
                    <div
                      className="h-full rounded-full bg-accent transition-all"
                      style={{ width: `${Math.min(100, Math.max(0, pinnedDetails.zoneRes.score))}%` }}
                    />
                  </div>
                </div>
              )}

              {pinnedDetails.zoneForecast && (
                <div className="rounded-[var(--radius-md)] border border-hairline bg-surface p-3.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs text-text-secondary">
                      {t.map.inspector.forecastTitle}
                    </span>
                    <ProvenanceBadge provenance="MODEL_OUTPUT" language={language} />
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`inline-flex items-center rounded-[var(--radius-pill)] border px-2.5 py-0.5 text-xs font-medium ${
                        RISK_STYLES[pinnedDetails.zoneForecast.riskLevel]
                      }`}
                    >
                      {t.alerts.riskLevels[pinnedDetails.zoneForecast.riskLevel]} (
                      <span className="tabular-nums">
                        {formatNumber(pinnedDetails.zoneForecast.riskScore, language)}
                      </span>
                      )
                    </span>
                    <span
                      className={`inline-flex items-center rounded-[var(--radius-pill)] border px-2 py-0.5 text-xs ${
                        CONF_STYLES[pinnedDetails.zoneForecast.confidenceBand]
                      }`}
                    >
                      {t.alerts.confidenceLevels[pinnedDetails.zoneForecast.confidenceBand]}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPinnedUncertaintyOpen((v) => !v)}
                    aria-expanded={pinnedUncertaintyOpen}
                    className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline cursor-pointer"
                  >
                    <Info className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t.map.inspector.uncertaintyToggle}</span>
                    <ChevronDown
                      className={`h-3.5 w-3.5 transition-transform ${
                        pinnedUncertaintyOpen ? 'rotate-180' : ''
                      }`}
                      aria-hidden="true"
                    />
                  </button>
                </div>
              )}
            </div>

            {pinnedUncertaintyOpen && pinnedDetails.zoneForecast && (
              <div className="rounded-[var(--radius-md)] border border-hairline bg-surface p-3.5 space-y-2 text-xs">
                <div className="flex items-center justify-between text-text-secondary">
                  <span className="font-medium text-text">{t.alerts.uncertaintyReasons}</span>
                  <span className="tabular-nums">
                    {t.alerts.syntheticShare}:{' '}
                    {formatNumber(
                      pinnedDetails.zoneForecast.provenanceMix.syntheticRatio * 100,
                      language,
                    )}
                    %
                  </span>
                </div>
                <ul className="space-y-1.5 text-text-secondary list-disc pl-4">
                  {pinnedDetails.zoneForecast.uncertaintyReasons.map((reason) => (
                    <li key={reason.key}>{reason.message[language]}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Citizen Expected Recovery Window (SIMULATED / MODEL_OUTPUT) */}
      {recoveryEstimate && (
        <section className="rounded-[var(--radius-xl)] border border-dashed border-status-simulated/45 bg-surface p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <Clock className="h-4 w-4 text-status-simulated" aria-hidden="true" />
                <h2 className="text-base sm:text-lg font-semibold text-text">
                  {t.recovery.citizenHeading} · {recoveryEstimate.zoneName[language]}
                </h2>
                <span className="rounded-md border border-status-simulated/40 bg-status-simulated-bg px-1.5 py-0.5 text-[10px] font-semibold text-status-simulated">
                  {t.recovery.simulatedTag}
                </span>
              </div>
              <p className="text-xs text-text-secondary">
                {recoveryEstimate.sourceMode === 'active_incident'
                  ? t.recovery.citizenActiveNote
                  : recoveryEstimate.sourceMode === 'what_if_scenario'
                    ? t.recovery.citizenScenarioNote
                    : t.recovery.citizenBaselineNote}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <ProvenanceBadge provenance="MODEL_OUTPUT" language={language} />
              <span
                className={`inline-flex items-center rounded-[var(--radius-pill)] border px-2 py-0.5 text-[11px] ${
                  CONF_STYLES[recoveryEstimate.confidenceBand]
                }`}
              >
                {t.alerts.confidenceLevels[recoveryEstimate.confidenceBand]}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div className="rounded-[var(--radius-md)] border border-hairline bg-bg p-3">
              <p className="text-[11px] text-text-secondary">{t.recovery.citizenRepairLabel}</p>
              <p className="mt-1 text-lg font-semibold tabular-nums text-text">
                {formatNumber(recoveryEstimate.repairHours, language, 1)}
                <span className="text-xs font-normal ml-0.5">{t.recovery.hoursUnit}</span>
              </p>
            </div>
            <div className="rounded-[var(--radius-md)] border border-hairline bg-bg p-3">
              <p className="text-[11px] text-text-secondary">{t.recovery.colMin}</p>
              <p className="mt-1 text-lg font-semibold tabular-nums text-status-restored">
                {formatNumber(recoveryEstimate.minHours, language, 1)}
                <span className="text-xs font-normal ml-0.5">{t.recovery.hoursUnit}</span>
              </p>
            </div>
            <div className="rounded-[var(--radius-md)] border border-hairline bg-bg p-3">
              <p className="text-[11px] text-text-secondary">{t.recovery.colExpected}</p>
              <p className="mt-1 text-lg font-semibold tabular-nums text-accent">
                {formatNumber(recoveryEstimate.expectedHours, language, 1)}
                <span className="text-xs font-normal ml-0.5">{t.recovery.hoursUnit}</span>
              </p>
            </div>
            <div className="rounded-[var(--radius-md)] border border-hairline bg-bg p-3">
              <p className="text-[11px] text-text-secondary">{t.recovery.colMax}</p>
              <p className="mt-1 text-lg font-semibold tabular-nums text-status-unconfirmed">
                {formatNumber(recoveryEstimate.maxHours, language, 1)}
                <span className="text-xs font-normal ml-0.5">{t.recovery.hoursUnit}</span>
              </p>
            </div>
          </div>

          <p className="text-[11px] text-text-secondary leading-snug">
            {recoveryEstimate.disclaimer[language]}
          </p>
        </section>
      )}

      {/* Active & Unconfirmed Disruptions */}
      <section aria-labelledby="active-alerts-heading" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2
            id="active-alerts-heading"
            className="text-xl font-semibold tracking-tight text-text"
          >
            {t.alerts.activeHeading}{' '}
            <span className="text-sm font-normal text-text-secondary tabular-nums">
              ({formatNumber(activeIncidents.length, language)})
            </span>
          </h2>
          <ProvenanceBadge provenance="VERIFIED_PUBLIC" language={language} showIcon />
        </div>

        {activeIncidents.length === 0 ? (
          <div className="rounded-[var(--radius-lg)] border border-hairline bg-surface p-6 flex items-start gap-3">
            <ShieldAlert
              className="h-5 w-5 shrink-0 text-text-secondary mt-0.5"
              aria-hidden="true"
            />
            <p className="text-sm text-text-secondary leading-relaxed">
              {t.alerts.activeEmpty}
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {activeIncidents.map(({ incident, status }) => (
              <article
                key={incident.id}
                className="rounded-[var(--radius-xl)] border border-hairline bg-surface p-5 sm:p-6 space-y-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusPill status={status} language={language} />
                      <ProvenanceBadge
                        provenance={incident.provenance}
                        language={language}
                      />
                    </div>
                    <h3 className="text-lg font-semibold text-text pt-1">
                      {incident.title[language]}
                    </h3>
                  </div>
                </div>

                <p className="text-sm text-text-secondary leading-relaxed">
                  {incident.summary[language]}
                </p>

                <dl className="grid grid-cols-1 sm:grid-cols-3 gap-3 rounded-[var(--radius-md)] border border-hairline bg-bg p-3.5 text-xs">
                  <div>
                    <dt className="text-text-secondary">{t.alerts.cause}</dt>
                    <dd className="font-medium text-text mt-0.5">
                      {getCauseLabel(incident.cause)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-text-secondary">{t.alerts.started}</dt>
                    <dd className="font-medium text-text mt-0.5 tabular-nums">
                      {formatDateTime(incident.startedAt, language)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-text-secondary">{t.alerts.expectedRestore}</dt>
                    <dd className="font-medium text-text mt-0.5 tabular-nums">
                      {incident.expectedRestoreAt
                        ? formatDateTime(incident.expectedRestoreAt, language)
                        : t.alerts.notSpecified}
                    </dd>
                  </div>
                </dl>

                {incident.affectedTankIds.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-xs font-medium text-text-secondary tabular-nums">
                      {formatNumber(incident.affectedTankIds.length, language)}{' '}
                      {t.alerts.affectedTanksCount}:
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {incident.affectedTankIds.map((tankId) => {
                        const tank = tankMap.get(tankId);
                        return (
                          <Link
                            key={tankId}
                            to={`/citizen/map?select=${encodeURIComponent(tankId)}`}
                            className="inline-flex items-center gap-1 rounded-md border border-hairline bg-bg px-2 py-1 text-xs text-text hover:border-accent hover:text-accent transition-colors"
                          >
                            <span>{tank ? tank.name[language] : tankId}</span>
                            <ArrowUpRight className="h-3 w-3 opacity-60" aria-hidden="true" />
                          </Link>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className="space-y-2 pt-1">
                  {incident.sources.map((src) => (
                    <SourceCitation
                      key={src.url}
                      source={src}
                      language={language}
                      lastReportedAt={incident.lastReportedAt}
                    />
                  ))}
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      {/* Archived History (>72h old) */}
      <section aria-labelledby="archived-alerts-heading" className="space-y-4">
        <div className="space-y-1">
          <h2
            id="archived-alerts-heading"
            className="text-xl font-semibold tracking-tight text-text"
          >
            {t.alerts.archivedHeading}{' '}
            <span className="text-sm font-normal text-text-secondary tabular-nums">
              ({formatNumber(archivedIncidents.length, language)})
            </span>
          </h2>
          <p className="text-xs sm:text-sm text-text-secondary">
            {t.alerts.archivedSubtitle}
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {archivedIncidents.map(({ incident, status }) => (
            <article
              key={incident.id}
              className="rounded-[var(--radius-xl)] border border-hairline bg-surface p-5 flex flex-col justify-between gap-4"
            >
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <StatusPill status={status} language={language} compact />
                  <ProvenanceBadge
                    provenance={incident.provenance}
                    language={language}
                  />
                  <span className="ml-auto text-[11px] text-text-secondary tabular-nums">
                    {formatDateTime(incident.startedAt, language)}
                  </span>
                </div>

                <h3 className="text-base font-semibold text-text">
                  {incident.title[language]}
                </h3>
                <p className="text-xs sm:text-sm text-text-secondary leading-relaxed">
                  {incident.summary[language]}
                </p>

                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-text-secondary">
                  <span>
                    <strong className="font-medium text-text">{t.alerts.cause}:</strong>{' '}
                    {getCauseLabel(incident.cause)}
                  </span>
                  <span className="tabular-nums">
                    <strong className="font-medium text-text">
                      {formatNumber(incident.affectedTankIds.length, language)}
                    </strong>{' '}
                    {t.alerts.affectedTanksCount}
                  </span>
                </div>

                {incident.affectedTankIds.length > 0 && (
                  <div className="flex flex-wrap gap-1 pt-0.5">
                    {incident.affectedTankIds.slice(0, 8).map((tankId) => {
                      const tank = tankMap.get(tankId);
                      return (
                        <Link
                          key={tankId}
                          to={`/citizen/map?select=${encodeURIComponent(tankId)}`}
                          className="rounded border border-hairline bg-bg px-1.5 py-0.5 text-[11px] text-text-secondary hover:text-accent hover:border-accent transition-colors"
                        >
                          {tank ? tank.name[language] : tankId}
                        </Link>
                      );
                    })}
                    {incident.affectedTankIds.length > 8 && (
                      <span className="rounded border border-hairline bg-bg px-1.5 py-0.5 text-[11px] text-text-secondary tabular-nums">
                        +{formatNumber(incident.affectedTankIds.length - 8, language)}
                      </span>
                    )}
                  </div>
                )}
              </div>

              <div className="space-y-1.5 pt-2 border-t border-hairline">
                {incident.sources.map((src) => (
                  <SourceCitation
                    key={src.url}
                    source={src}
                    language={language}
                    compact
                  />
                ))}
              </div>
            </article>
          ))}
        </div>
      </section>

      {/* City-wide Confidence-Labelled Forecast & Uncertainty Inspector */}
      {forecast && (
        <section aria-labelledby="forecast-heading" className="space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <h2
                id="forecast-heading"
                className="text-xl font-semibold tracking-tight text-text"
              >
                {t.alerts.forecastHeading}
              </h2>
              <p className="text-xs sm:text-sm text-text-secondary">
                {t.alerts.forecastSubtitle}
              </p>
            </div>
            <ProvenanceBadge provenance="MODEL_OUTPUT" language={language} showIcon />
          </div>

          <div className="rounded-[var(--radius-xl)] border border-hairline bg-surface overflow-hidden">
            <div className="divide-y divide-hairline">
              {forecast.zones
                .slice()
                .sort((a, b) => b.riskScore - a.riskScore)
                .map((item) => {
                  const isOpen = expandedUncertaintyId === item.id;
                  const syntheticPct = Math.round(item.provenanceMix.syntheticRatio * 100);
                  return (
                    <div key={item.id} className="p-4 sm:px-5 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <Link
                              to={`/citizen/map?select=${encodeURIComponent(item.id)}`}
                              className="text-sm font-semibold text-text hover:text-accent transition-colors"
                            >
                              {item.name[language]}
                            </Link>
                            <StatusPill
                              status={item.currentStatus}
                              language={language}
                              compact
                            />
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`inline-flex items-center rounded-[var(--radius-pill)] border px-2 py-0.5 text-[11px] font-medium tabular-nums ${
                              RISK_STYLES[item.riskLevel]
                            }`}
                          >
                            {t.alerts.riskLevels[item.riskLevel]} ·{' '}
                            {formatNumber(item.riskScore, language)}
                          </span>
                          <span
                            className={`inline-flex items-center rounded-[var(--radius-pill)] border px-2 py-0.5 text-[11px] ${
                              CONF_STYLES[item.confidenceBand]
                            }`}
                          >
                            {t.alerts.confidenceLevels[item.confidenceBand]}
                          </span>
                          <button
                            type="button"
                            aria-expanded={isOpen}
                            onClick={() =>
                              setExpandedUncertaintyId(isOpen ? null : item.id)
                            }
                            className="inline-flex items-center gap-1 rounded-md border border-hairline bg-bg px-2 py-1 text-[11px] font-medium text-text-secondary hover:text-text cursor-pointer"
                          >
                            <span>{t.map.inspector.uncertaintyToggle}</span>
                            <ChevronDown
                              className={`h-3 w-3 transition-transform ${
                                isOpen ? 'rotate-180' : ''
                              }`}
                              aria-hidden="true"
                            />
                          </button>
                        </div>
                      </div>

                      {isOpen && (
                        <div className="rounded-[var(--radius-md)] border border-hairline bg-bg p-3.5 space-y-2 text-xs">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-medium text-text">
                              {t.alerts.uncertaintyReasons}
                            </span>
                            <span className="text-text-secondary tabular-nums">
                              {t.alerts.syntheticShare}: {formatNumber(syntheticPct, language)}%
                            </span>
                          </div>
                          <ul className="space-y-1 text-text-secondary list-disc pl-4">
                            {item.uncertaintyReasons.map((r) => (
                              <li key={r.key}>{r.message[language]}</li>
                            ))}
                          </ul>
                          <p className="text-[11px] text-text-secondary pt-1 border-t border-hairline">
                            {item.disclaimer[language]}
                          </p>
                        </div>
                      )}
                    </div>
                  );
                })}
            </div>
          </div>
        </section>
      )}
      <EmergencyCard open={emergencyOpen} onClose={() => setEmergencyOpen(false)} />
    </div>
  );
}
