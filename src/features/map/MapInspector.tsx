import { useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { useNavigate } from 'react-router-dom';
import {
  Activity,
  ArrowRight,
  Bell,
  ChevronDown,
  ChevronUp,
  Layers,
  MapPin,
  Pin,
  ShieldAlert,
  X,
} from 'lucide-react';
import { useAppStore } from '../../app/store';
import type { DatasetBundle, Incident } from '../../data/types';
import {
  getSyntheticDemoReports,
  groupCitizenReports,
  type CascadeResult,
  type ClusterableReport,
  type ForecastReport,
  type ResilienceReport,
  type SimulatedDisplayStatus,
} from '../../engine';
import { GlassButton } from '../../components/ui/GlassButton';
import { ProvenanceBadge } from '../../components/ui/ProvenanceBadge';
import { SourceCitation } from '../../components/ui/SourceCitation';
import { StatusPill } from '../../components/ui/StatusPill';
import { showToast } from '../../components/ui/Toast';
import { getDictionary, type Language } from '../../i18n';
import { springSmooth } from '../../styles/motion';
import { formatDateTime, formatNumber } from '../../utils/format';

interface MapInspectorProps {
  selectedId: string;
  mode: 'citizen' | 'admin';
  data: DatasetBundle;
  language: Language;
  nodeStatuses: Record<string, SimulatedDisplayStatus>;
  resilience: ResilienceReport;
  forecast: ForecastReport;
  activeCascade: CascadeResult | null;
  onSelectNode: (id: string) => void;
  onClose: () => void;
}

function getLatestIncident(
  incidents: readonly Incident[],
  predicate: (i: Incident) => boolean,
): Incident | null {
  const matches = incidents.filter(predicate);
  if (matches.length === 0) return null;
  matches.sort((a, b) => Date.parse(b.lastReportedAt) - Date.parse(a.lastReportedAt));
  return matches[0];
}

export function MapInspector({
  selectedId,
  mode,
  data,
  language,
  nodeStatuses,
  resilience,
  forecast,
  activeCascade,
  onSelectNode,
  onClose,
}: MapInspectorProps) {
  const t = getDictionary(language);
  const navigate = useNavigate();
  const {
    pinnedZoneId,
    setPinnedZoneId,
    updateScenario,
    setRole,
    citizenReports,
    includeSyntheticReports,
    referenceNowIso,
  } = useAppStore();
  const [uncertaintyOpen, setUncertaintyOpen] = useState(false);

  const clustersByZone = useMemo(() => {
    if (mode !== 'admin') return {};
    const nowIso = referenceNowIso ?? new Date().toISOString();
    const combined: ClusterableReport[] = [
      ...citizenReports,
      ...(includeSyntheticReports ? getSyntheticDemoReports(nowIso, data.zones) : []),
    ];
    if (combined.length === 0) return {};
    return groupCitizenReports(combined, data.zones, 24).clustersByZone;
  }, [mode, citizenReports, includeSyntheticReports, referenceNowIso, data.zones]);
  const [isDesktop, setIsDesktop] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 768 : true,
  );

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(min-width: 768px)');
    const onChange = (e: MediaQueryListEvent) => setIsDesktop(e.matches);
    setIsDesktop(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const plant = data.plants.find((p) => p.id === selectedId) ?? null;
  const directZone = data.zones.find((z) => z.id === selectedId) ?? null;
  const tank =
    data.tanks.find((tk) => tk.id === selectedId) ??
    (directZone ? data.tanks.find((tk) => tk.id === directZone.tankId) ?? null : null);
  const zone =
    directZone ?? (tank ? data.zones.find((z) => z.tankId === tank.id) ?? null : null);
  const upstreamPlant =
    tank?.plantId ? data.plants.find((p) => p.id === tank.plantId) ?? null : null;

  if (!plant && !tank && !zone) {
    return null;
  }

  const nodeType = plant ? 'plant' : directZone ? 'zone' : 'tank';
  const displayName = plant
    ? plant.name
    : directZone
      ? directZone.name
      : tank!.name;
  const primaryProvenance = plant
    ? plant.provenance
    : directZone
      ? directZone.provenance
      : tank!.provenance;
  const status = nodeStatuses[selectedId] ?? (tank ? nodeStatuses[tank.id] : 'no_recent_report') ?? 'no_recent_report';

  const coords = plant
    ? { lat: plant.lat, lng: plant.lng }
    : tank
      ? { lat: tank.lat, lng: tank.lng }
      : { lat: zone?.lat ?? null, lng: zone?.lng ?? null };
  const hasCoords = coords.lat !== null && coords.lng !== null;

  const latestIncident = plant
    ? getLatestIncident(data.incidents, (i) => i.affectedPlantIds.includes(plant.id))
    : tank
      ? getLatestIncident(data.incidents, (i) => i.affectedTankIds.includes(tank.id))
      : null;

  const resScore = zone
    ? resilience.zoneById[zone.id]
    : tank
      ? resilience.tankById[tank.id]
      : null;
  const fcNode = zone
    ? forecast.zoneById[zone.id]
    : tank
      ? forecast.tankById[tank.id]
      : null;

  const downstreamTanks = plant
    ? data.tanks.filter((tk) => tk.plantId === plant.id)
    : [];

  const cascadeExplanation =
    (zone ? activeCascade?.zoneById[zone.id]?.explanationPaths : undefined) ??
    (tank ? activeCascade?.tankById[tank.id]?.explanationPaths : undefined) ??
    [];

  const isPinned = Boolean(zone && pinnedZoneId === zone.id);

  const handleSimulateFromHere = () => {
    setRole('admin');
    if (plant) {
      updateScenario({
        failedPlantIds: [plant.id],
        failedTankIds: [],
        cutEdgeIds: [],
        plantCapacityFactors: {},
      });
    } else if (tank) {
      updateScenario({
        failedPlantIds: [],
        failedTankIds: [tank.id],
        cutEdgeIds: [],
        plantCapacityFactors: {},
      });
    }
    navigate('/admin/simulator');
  };

  return (
    <motion.aside
      key="map-inspector-sheet"
      initial={isDesktop ? { opacity: 0, x: 32 } : { opacity: 0, y: 32 }}
      animate={{ opacity: 1, x: 0, y: 0 }}
      exit={isDesktop ? { opacity: 0, x: 32 } : { opacity: 0, y: 32 }}
      transition={springSmooth}
      aria-label={displayName[language]}
      className="fixed inset-x-3 bottom-[82px] z-30 flex max-h-[62dvh] flex-col overflow-hidden rounded-2xl border border-hairline bg-surface shadow-2xl md:inset-x-auto md:bottom-4 md:right-4 md:top-4 md:max-h-none md:w-[372px]"
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-3 border-b border-hairline bg-surface-elevated px-4 py-3.5">
        <div className="min-w-0 space-y-1.5">
          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-text-secondary">
            <span>{t.map.nodeTypes[nodeType]}</span>
            <span aria-hidden="true">·</span>
            <ProvenanceBadge provenance={primaryProvenance} language={language} />
          </div>
          <h2 className="text-lg font-semibold tracking-tight text-text leading-snug">
            {displayName[language]}
          </h2>
          <p className="text-xs text-text-secondary">
            {displayName[language === 'en' ? 'hi' : 'en']}
          </p>
          <div className="pt-0.5">
            <StatusPill status={status} language={language} />
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={t.map.inspector.close}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-hairline bg-surface text-text-secondary hover:text-text cursor-pointer"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
        {/* Coordinate note */}
        <div className="flex items-center gap-2 text-xs text-text-secondary">
          <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          {hasCoords ? (
            <span className="tabular-nums">
              {coords.lat!.toFixed(4)}, {coords.lng!.toFixed(4)} · {t.map.inspector.coordsApprox}
            </span>
          ) : (
            <span>{t.map.inspector.coordsUnknown}</span>
          )}
        </div>

        {/* Upstream Supply Chain Path */}
        {!plant && tank && (
          <section className="rounded-[var(--radius-md)] border border-hairline bg-bg p-3 space-y-2">
            <h3 className="text-xs font-semibold text-text">
              {t.map.inspector.supplyChain}
            </h3>
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              {upstreamPlant ? (
                <button
                  type="button"
                  onClick={() => onSelectNode(upstreamPlant.id)}
                  className="rounded-md border border-hairline bg-surface px-2 py-1 font-medium text-text hover:border-accent cursor-pointer"
                >
                  {upstreamPlant.name[language]}
                </button>
              ) : (
                <span className="rounded-md border border-dashed border-hairline px-2 py-1 text-text-secondary">
                  {t.map.inspector.unmappedPlant}
                </span>
              )}
              <ArrowRight className="h-3 w-3 text-text-secondary shrink-0" aria-hidden="true" />
              <button
                type="button"
                onClick={() => onSelectNode(tank.id)}
                className="rounded-md border border-hairline bg-surface px-2 py-1 font-medium text-text hover:border-accent cursor-pointer"
              >
                {tank.name[language]}
              </button>
              {zone && (
                <>
                  <ArrowRight className="h-3 w-3 text-text-secondary shrink-0" aria-hidden="true" />
                  <span className="rounded-md bg-accent/12 px-2 py-1 font-medium text-accent">
                    {zone.name[language]}
                  </span>
                </>
              )}
            </div>

            {cascadeExplanation.length > 0 && (
              <div className="mt-2 pt-2 border-t border-hairline space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-medium text-text">
                    {t.map.inspector.whyAffected}
                  </span>
                  <ProvenanceBadge provenance="MODEL_OUTPUT" language={language} />
                </div>
                {cascadeExplanation.slice(0, 2).map((path) => (
                  <p
                    key={`${path.rootCauseId}-${path.edgeIds.join(',')}`}
                    className="text-xs leading-relaxed text-text-secondary"
                  >
                    {path.explanation[language]}
                  </p>
                ))}
              </div>
            )}
          </section>
        )}

        {/* Key metrics */}
        <section className="grid grid-cols-2 gap-2.5">
          {plant && (
            <>
              <div className="rounded-[var(--radius-md)] border border-hairline bg-bg p-3">
                <span className="text-[11px] text-text-secondary block">
                  {t.map.inspector.capacity}
                </span>
                <p className="mt-1 text-lg font-semibold tabular-nums text-text">
                  {formatNumber(plant.capacityMld, language)} {t.landing.mldUnit}
                </p>
                <ProvenanceBadge provenance={plant.provenance} language={language} className="mt-1" />
              </div>
              <div className="rounded-[var(--radius-md)] border border-hairline bg-bg p-3">
                <span className="text-[11px] text-text-secondary block">
                  {t.map.inspector.downstreamTanks}
                </span>
                <p className="mt-1 text-lg font-semibold tabular-nums text-text">
                  {formatNumber(downstreamTanks.length, language)}
                </p>
                <ProvenanceBadge provenance="SYNTHETIC" language={language} className="mt-1" />
              </div>
            </>
          )}

          {tank && (
            <div className="rounded-[var(--radius-md)] border border-hairline bg-bg p-3">
              <span className="text-[11px] text-text-secondary block">
                {t.map.inspector.syntheticCapacity}
              </span>
              <p className="mt-1 text-base font-semibold tabular-nums text-text">
                {formatNumber(tank.syntheticCapacityMl, language, 1)} ML
              </p>
              <ProvenanceBadge provenance={tank.provenance} language={language} className="mt-1" />
            </div>
          )}

          {zone && (
            <>
              <div className="rounded-[var(--radius-md)] border border-hairline bg-bg p-3">
                <span className="text-[11px] text-text-secondary block">
                  {t.map.inspector.population}
                </span>
                <p className="mt-1 text-base font-semibold tabular-nums text-text">
                  {formatNumber(zone.estimatedPopulation, language)}
                </p>
                <ProvenanceBadge provenance={zone.provenance} language={language} className="mt-1" />
              </div>
              <div className="rounded-[var(--radius-md)] border border-hairline bg-bg p-3">
                <span className="text-[11px] text-text-secondary block">
                  {t.map.inspector.vulnerability}
                </span>
                <p className="mt-1 text-base font-semibold tabular-nums text-text">
                  {formatNumber(zone.vulnerability, language, 1)}×
                </p>
                <ProvenanceBadge provenance={zone.provenance} language={language} className="mt-1" />
              </div>
              <div className="rounded-[var(--radius-md)] border border-hairline bg-bg p-3">
                <span className="text-[11px] text-text-secondary block">
                  {t.map.inspector.essentialService}
                </span>
                <p className="mt-1 text-base font-semibold tabular-nums text-text">
                  {formatNumber(zone.essentialService, language, 1)}×
                </p>
                <ProvenanceBadge provenance={zone.provenance} language={language} className="mt-1" />
              </div>
            </>
          )}
        </section>

        {/* Downstream tanks list for Plant */}
        {plant && downstreamTanks.length > 0 && (
          <section className="rounded-[var(--radius-md)] border border-hairline bg-bg p-3 space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-text">
                {t.map.inspector.downstreamTanks} ({downstreamTanks.length})
              </h3>
              <ProvenanceBadge provenance="SYNTHETIC" language={language} />
            </div>
            <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto">
              {downstreamTanks.map((tk) => (
                <button
                  key={tk.id}
                  type="button"
                  onClick={() => onSelectNode(tk.id)}
                  className="rounded-md border border-hairline bg-surface px-2 py-1 text-[11px] text-text hover:border-accent cursor-pointer"
                >
                  {tk.name[language]}
                </button>
              ))}
            </div>
          </section>
        )}

        {/* Latest Incident */}
        <section className="rounded-[var(--radius-md)] border border-hairline bg-bg p-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-semibold text-text">
              {t.map.inspector.latestIncident}
            </h3>
            {latestIncident && (
              <ProvenanceBadge provenance={latestIncident.provenance} language={language} />
            )}
          </div>
          {latestIncident ? (
            <div className="space-y-2">
              <p className="text-xs font-semibold text-text">
                {latestIncident.title[language]}
              </p>
              <p className="text-xs leading-relaxed text-text-secondary">
                {latestIncident.summary[language]}
              </p>
              {latestIncident.expectedRestoreAt && (
                <p className="text-[11px] text-text-secondary tabular-nums">
                  <span className="font-medium text-text">
                    {t.map.inspector.expectedRestore}:
                  </span>{' '}
                  {formatDateTime(latestIncident.expectedRestoreAt, language)}
                </p>
              )}
              <div className="space-y-1.5">
                {latestIncident.sources.map((src) => (
                  <SourceCitation
                    key={src.url}
                    source={src}
                    language={language}
                    lastReportedAt={latestIncident.lastReportedAt}
                  />
                ))}
              </div>
            </div>
          ) : (
            <p className="text-xs text-text-secondary">{t.map.inspector.noIncident}</p>
          )}
        </section>

        {/* Admin Deduplicated Local Report Clusters summary */}
        {mode === 'admin' && zone && (clustersByZone[zone.id]?.length ?? 0) > 0 && (
          <section className="rounded-[var(--radius-md)] border border-accent/30 bg-accent/8 p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-text">
                <Layers className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
                <span>{t.clusters.inspectorHeading}</span>
              </span>
              <ProvenanceBadge provenance="MODEL_OUTPUT" language={language} />
            </div>
            <div className="flex flex-wrap gap-1.5">
              {clustersByZone[zone.id].map((cl) => (
                <span
                  key={cl.clusterId}
                  className="inline-flex items-center gap-1 rounded-md border border-hairline bg-bg px-2 py-0.5 text-[11px] font-medium text-text tabular-nums"
                >
                  <span>{t.report.categories[cl.category]}</span>
                  <span className="text-accent font-semibold">×{cl.reportCount}</span>
                </span>
              ))}
            </div>
            <button
              type="button"
              onClick={() => navigate('/admin/analytics')}
              className="text-[11px] font-medium text-accent hover:underline cursor-pointer"
            >
              {t.clusters.inspectorOpenAnalytics} →
            </button>
          </section>
        )}

        {/* Resilience Score */}
        {resScore && (
          <section className="rounded-[var(--radius-md)] border border-hairline bg-bg p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-text">
                {t.map.inspector.resilienceTitle}
              </h3>
              <ProvenanceBadge provenance="MODEL_OUTPUT" language={language} />
            </div>
            <div className="flex items-baseline justify-between">
              <span className="text-2xl font-semibold tabular-nums text-text">
                {formatNumber(resScore.score, language)}
                <span className="text-xs font-normal text-text-secondary"> / 100</span>
              </span>
              <span className="text-xs text-text-secondary tabular-nums">
                {t.map.inspector.failures}: {formatNumber(resScore.failureCount, language)}
              </span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-surface">
              <div
                className="h-full rounded-full transition-all duration-300"
                style={{
                  width: `${resScore.score}%`,
                  backgroundColor:
                    resScore.heatmapTier === 'critical'
                      ? 'var(--status-reported)'
                      : resScore.heatmapTier === 'high'
                        ? 'var(--status-unconfirmed)'
                        : resScore.heatmapTier === 'moderate'
                          ? 'var(--accent)'
                          : 'var(--status-restored)',
                }}
              />
            </div>
          </section>
        )}

        {/* Forecast & Collapsible Uncertainty Inspector */}
        {fcNode && (
          <section className="rounded-[var(--radius-md)] border border-hairline bg-bg p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-text">
                {t.map.inspector.forecastTitle}
              </h3>
              <ProvenanceBadge provenance="MODEL_OUTPUT" language={language} />
            </div>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="rounded-lg bg-surface px-2.5 py-2">
                <span className="text-[10px] text-text-secondary block">
                  {t.map.inspector.riskLabel}
                </span>
                <span className="font-semibold text-text">
                  {t.alerts.riskLevels[fcNode.riskLevel]}
                </span>
              </div>
              <div className="rounded-lg bg-surface px-2.5 py-2">
                <span className="text-[10px] text-text-secondary block">
                  {t.map.inspector.confidenceLabel}
                </span>
                <span className="font-semibold text-text">
                  {t.alerts.confidenceLevels[fcNode.confidenceBand]}
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setUncertaintyOpen((o) => !o)}
              aria-expanded={uncertaintyOpen}
              className="flex w-full items-center justify-between rounded-lg border border-hairline px-2.5 py-1.5 text-xs font-medium text-text hover:bg-surface cursor-pointer"
            >
              <span className="flex items-center gap-1.5">
                <ShieldAlert className="h-3.5 w-3.5 text-status-unconfirmed" aria-hidden="true" />
                {t.map.inspector.uncertaintyToggle} ({fcNode.uncertaintyReasons.length})
              </span>
              {uncertaintyOpen ? (
                <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
              )}
            </button>

            {uncertaintyOpen && (
              <ul className="space-y-1.5 pt-1 text-[11px] leading-relaxed text-text-secondary">
                {fcNode.uncertaintyReasons.map((r) => (
                  <li key={r.key} className="rounded-md bg-surface px-2.5 py-1.5">
                    {r.message[language]}
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        <p className="text-[11px] leading-snug text-text-secondary">
          {t.app.safetyDisclaimer}
        </p>
      </div>

      {/* Action Footer */}
      <div className="flex flex-wrap gap-2 border-t border-hairline bg-surface-elevated px-4 py-3">
        {mode === 'admin' ? (
          <GlassButton
            variant="primary"
            size="sm"
            onClick={handleSimulateFromHere}
            className="w-full justify-center"
          >
            <Activity className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t.map.inspector.simulateFromHere}</span>
          </GlassButton>
        ) : (
          <>
            {zone && (
              <GlassButton
                variant={isPinned ? 'subtle' : 'primary'}
                size="sm"
                onClick={() => {
                  const nextPinned = isPinned ? null : zone.id;
                  setPinnedZoneId(nextPinned);
                  showToast(
                    nextPinned ? t.toasts.localityPinned : t.toasts.localityUnpinned,
                    'info',
                  );
                }}
                className="flex-1 justify-center"
              >
                <Pin className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  {isPinned
                    ? t.map.inspector.pinnedLocality
                    : t.map.inspector.pinLocality}
                </span>
              </GlassButton>
            )}
            <GlassButton
              variant="subtle"
              size="sm"
              onClick={() => navigate('/citizen/alerts')}
              className={zone ? 'justify-center' : 'w-full justify-center'}
            >
              <Bell className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t.map.inspector.viewAlerts}</span>
            </GlassButton>
          </>
        )}
      </div>
    </motion.aside>
  );
}
