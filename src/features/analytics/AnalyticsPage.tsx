import { lazy, Suspense, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  HelpCircle,
  Link2Off,
} from 'lucide-react';
import {
  selectForecastReport,
  selectResilienceReport,
  useAppStore,
} from '../../app/store';
import { SceneFallback } from '../../components/three/SceneFallback';
import { AnimatedNumber } from '../../components/ui/AnimatedNumber';
import { CloudSyncPill } from '../../components/ui/CloudSyncPill';
import { DataLoadingState } from '../../components/ui/DataLoadingState';
import { ErrorBoundary } from '../../components/ui/ErrorBoundary';
import { ProvenanceBadge } from '../../components/ui/ProvenanceBadge';
import { SegmentedControl } from '../../components/ui/SegmentedControl';
import { StatusPill } from '../../components/ui/StatusPill';
import type {
  ConfidenceBand,
  DisruptionRiskLevel,
  HeatmapIntensityTier,
} from '../../engine';
import { getDictionary } from '../../i18n';
import { formatDateOnly, formatNumber } from '../../utils/format';
import { ReportClustersPanel } from './ReportClustersPanel';

const Resilience3DGrid = lazy(() => import('../../components/three/Resilience3DGrid'));

type NodeKind = 'tanks' | 'zones';
type TierFilter = 'all' | HeatmapIntensityTier;

const TIER_BAR: Record<HeatmapIntensityTier, string> = {
  critical: 'bg-status-reported',
  high: 'bg-status-unconfirmed',
  moderate: 'bg-accent',
  low: 'bg-status-restored',
};

const TIER_BADGE: Record<HeatmapIntensityTier, string> = {
  critical: 'bg-status-reported-bg text-status-reported border-status-reported/35',
  high: 'bg-status-unconfirmed-bg text-status-unconfirmed border-status-unconfirmed/35',
  moderate: 'bg-accent/10 text-accent border-accent/30',
  low: 'bg-status-restored-bg text-status-restored border-status-restored/35',
};

const RISK_BAR: Record<DisruptionRiskLevel, string> = {
  high: 'bg-status-reported',
  elevated: 'bg-status-unconfirmed',
  moderate: 'bg-accent',
  low: 'bg-status-restored',
};

const CONF_BAR: Record<ConfidenceBand, string> = {
  high: 'bg-status-restored',
  medium: 'bg-status-unconfirmed',
  low: 'bg-status-no-report',
};

export function AnalyticsPage() {
  const data = useAppStore((s) => s.data);
  const referenceNowIso = useAppStore((s) => s.referenceNowIso);
  const citizenReports = useAppStore((s) => s.citizenReports);
  const waterDiary = useAppStore((s) => s.waterDiary);
  const language = useAppStore((s) => s.language);

  const [nodeKind, setNodeKind] = useState<NodeKind>('tanks');
  const [tierFilter, setTierFilter] = useState<TierFilter>('all');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const t = getDictionary(language);

  const resilience = useMemo(
    () => selectResilienceReport({ data, referenceNowIso }),
    [data, referenceNowIso],
  );
  const forecast = useMemo(
    () => selectForecastReport({ data, referenceNowIso }),
    [data, referenceNowIso],
  );

  const auditRows = useMemo(() => {
    if (!data) return [];
    const countProv = <T extends { provenance: string }>(
      items: readonly T[],
      unlocated: number,
      key: keyof typeof t.analytics.datasets,
    ) => ({
      key,
      label: t.analytics.datasets[key],
      total: items.length,
      verified: items.filter((i) => i.provenance === 'VERIFIED_PUBLIC').length,
      synthetic: items.filter((i) => i.provenance === 'SYNTHETIC').length,
      userEntered: items.filter((i) => i.provenance === 'USER_ENTERED').length,
      unlocated,
    });

    return [
      countProv(
        data.plants,
        data.plants.filter((p) => p.lat === null || p.lng === null).length,
        'plants',
      ),
      countProv(
        data.tanks,
        data.tanks.filter((tk) => tk.lat === null || tk.lng === null).length,
        'tanks',
      ),
      countProv(
        data.zones,
        data.zones.filter((z) => z.lat === null || z.lng === null).length,
        'zones',
      ),
      countProv(data.edges, 0, 'edges'),
      countProv(data.incidents, 0, 'incidents'),
      countProv(
        data.tankers,
        data.tankers.filter((tk) => tk.depotLat === null || tk.depotLng === null).length,
        'tankers',
      ),
      countProv(citizenReports, 0, 'reports'),
      countProv(waterDiary, 0, 'diary'),
    ];
  }, [data, citizenReports, waterDiary, t.analytics.datasets]);

  const totalUnlocated = useMemo(
    () => auditRows.reduce((sum, r) => sum + r.unlocated, 0),
    [auditRows],
  );

  if (!data || !resilience || !forecast) {
    return <DataLoadingState variant="analytics" />;
  }

  const activeItems = nodeKind === 'tanks' ? resilience.tanks : resilience.zones;
  const filteredItems = activeItems
    .filter((item) => (tierFilter === 'all' ? true : item.heatmapTier === tierFilter))
    .slice()
    .sort((a, b) => a.score - b.score || b.failureCount - a.failureCount);

  const mostAffectedTank = resilience.summary.mostAffectedTankId
    ? resilience.tankById[resilience.summary.mostAffectedTankId]
    : null;

  const totalZones = Math.max(1, forecast.zones.length);

  return (
    <div className="space-y-8">
      <header className="space-y-2">
        <div className="flex flex-wrap items-center gap-2.5">
          <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight text-text">
            {t.analytics.title}
          </h1>
          <ProvenanceBadge provenance="MODEL_OUTPUT" language={language} showIcon />
          <CloudSyncPill />
        </div>
        <p className="text-sm sm:text-base text-text-secondary max-w-3xl leading-relaxed">
          {t.analytics.subtitle}
        </p>
      </header>

      {/* Top 4 KPIs */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="rounded-[var(--radius-lg)] border border-hairline bg-surface p-4 sm:p-5 space-y-2">
          <p className="text-xs text-text-secondary">{t.analytics.avgTankScore}</p>
          <p className="text-2xl sm:text-3xl font-semibold tabular-nums text-text">
            <AnimatedNumber
              value={resilience.summary.averageTankScore}
              language={language}
              maxDecimals={1}
            />
            <span className="text-xs font-normal text-text-secondary"> / 100</span>
          </p>
          <ProvenanceBadge provenance="MODEL_OUTPUT" language={language} />
        </div>

        <div className="rounded-[var(--radius-lg)] border border-hairline bg-surface p-4 sm:p-5 space-y-2">
          <p className="text-xs text-text-secondary">{t.analytics.avgZoneScore}</p>
          <p className="text-2xl sm:text-3xl font-semibold tabular-nums text-text">
            <AnimatedNumber
              value={resilience.summary.averageZoneScore}
              language={language}
              maxDecimals={1}
            />
            <span className="text-xs font-normal text-text-secondary"> / 100</span>
          </p>
          <ProvenanceBadge provenance="MODEL_OUTPUT" language={language} />
        </div>

        <div className="rounded-[var(--radius-lg)] border border-hairline bg-surface p-4 sm:p-5 space-y-2">
          <p className="text-xs text-text-secondary">{t.analytics.mostAffected}</p>
          <p className="text-base sm:text-lg font-semibold text-text truncate">
            {mostAffectedTank ? mostAffectedTank.name[language] : '—'}
          </p>
          <div className="flex items-center gap-2">
            <span className="text-xs text-text-secondary tabular-nums">
              <AnimatedNumber
                value={resilience.summary.maxFailureCount}
                language={language}
              />{' '}
              {t.analytics.failures.toLowerCase()}
            </span>
            <ProvenanceBadge provenance="VERIFIED_PUBLIC" language={language} />
          </div>
        </div>

        <div className="rounded-[var(--radius-lg)] border border-hairline bg-surface p-4 sm:p-5 space-y-2">
          <p className="text-xs text-text-secondary">{t.analytics.unlocatedTotal}</p>
          <p className="text-2xl sm:text-3xl font-semibold tabular-nums text-text">
            <AnimatedNumber value={totalUnlocated} language={language} />
          </p>
          <ProvenanceBadge provenance="SYNTHETIC" language={language} />
        </div>
      </section>

      {/* Repeated-Failure Heatmap & Resilience Grid */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-xl font-semibold tracking-tight text-text">
            {t.analytics.heatmapHeading}
          </h2>
          <SegmentedControl
            value={nodeKind}
            options={[
              { value: 'tanks', label: t.analytics.nodeSwitch.tanks },
              { value: 'zones', label: t.analytics.nodeSwitch.zones },
            ]}
            onChange={(next) => {
              setNodeKind(next);
              setExpandedId(null);
            }}
            ariaLabel={t.analytics.heatmapHeading}
            size="sm"
          />
        </div>

        {/* Tier filter buttons */}
        <div className="flex flex-wrap items-center gap-1.5">
          {(['all', 'critical', 'high', 'moderate', 'low'] as const).map((tier) => {
            const count =
              tier === 'all'
                ? activeItems.length
                : activeItems.filter((i) => i.heatmapTier === tier).length;
            const isSelected = tierFilter === tier;
            return (
              <button
                key={tier}
                type="button"
                aria-pressed={isSelected}
                onClick={() => setTierFilter(tier)}
                className={`rounded-[var(--radius-pill)] border px-3 py-1 text-xs font-medium tabular-nums cursor-pointer transition-colors ${
                  isSelected
                    ? 'border-accent bg-accent text-white'
                    : 'border-hairline bg-surface text-text-secondary hover:text-text'
                }`}
              >
                {t.analytics.tierFilter[tier]} ({formatNumber(count, language)})
              </button>
            );
          })}
        </div>

        {/* Interactive 3D Resilience & Repeated-Failure Relief Matrix */}
        {filteredItems.length > 0 && (
          <div className="rounded-[var(--radius-xl)] border border-hairline bg-surface p-4 sm:p-5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-text">{t.three.resilienceTitle}</h3>
                <p className="text-[11px] text-text-secondary">{t.three.resilienceSubtitle}</p>
              </div>
              <ProvenanceBadge provenance="MODEL_OUTPUT" language={language} />
            </div>
            <ErrorBoundary>
              <Suspense fallback={<SceneFallback className="h-[310px] sm:h-[350px]" />}>
                <Resilience3DGrid
                  nodes={filteredItems}
                  selectedNodeId={expandedId}
                  onSelectNode={(id) => {
                    setExpandedId((prev) => (prev === id ? null : id));
                    const card = document.getElementById(`resilience-card-${id}`);
                    card?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                  }}
                  className="h-[310px] sm:h-[350px] w-full"
                />
              </Suspense>
            </ErrorBoundary>
          </div>
        )}

        {filteredItems.length === 0 ? (
          <div className="rounded-[var(--radius-lg)] border border-dashed border-hairline bg-surface p-8 text-center space-y-3">
            <p className="text-sm text-text-secondary">{t.analytics.noMatches}</p>
            {tierFilter !== 'all' && (
              <button
                type="button"
                onClick={() => setTierFilter('all')}
                className="rounded-[var(--radius-pill)] border border-hairline bg-bg px-3.5 py-1.5 text-xs font-medium text-text hover:border-accent cursor-pointer"
              >
                {t.analytics.tierFilter.all}
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
            {filteredItems.map((item) => {
              const isOpen = expandedId === item.id;
              return (
                <article
                  id={`resilience-card-${item.id}`}
                  key={item.id}
                  className={`rounded-[var(--radius-lg)] border bg-surface p-4 space-y-3 flex flex-col justify-between transition-colors ${
                    isOpen ? 'border-accent ring-1 ring-accent/40' : 'border-hairline'
                  }`}
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="text-sm font-semibold text-text truncate">
                          {item.name[language]}
                        </h3>
                        <p className="text-[11px] text-text-secondary truncate">
                          {item.name[language === 'en' ? 'hi' : 'en']}
                        </p>
                      </div>
                      <span
                        className={`rounded-[var(--radius-pill)] border px-2 py-0.5 text-[10px] font-semibold uppercase shrink-0 ${
                          TIER_BADGE[item.heatmapTier]
                        }`}
                      >
                        {t.analytics.tierFilter[item.heatmapTier]}
                      </span>
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-baseline justify-between text-xs">
                        <span className="text-text-secondary">
                          {t.analytics.scoreLabel}
                        </span>
                        <span className="text-lg font-semibold tabular-nums text-text">
                          {formatNumber(item.score, language)}
                          <span className="text-[11px] font-normal text-text-secondary">
                            /100
                          </span>
                        </span>
                      </div>
                      <div className="h-2 w-full rounded-full bg-bg overflow-hidden">
                        <div
                          className={`h-full rounded-full ${TIER_BAR[item.heatmapTier]}`}
                          style={{ width: `${Math.min(100, Math.max(0, item.score))}%` }}
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-text-secondary tabular-nums">
                      <span>
                        {t.analytics.failures}:{' '}
                        <strong className="text-text font-medium">
                          {formatNumber(item.failureCount, language)}
                        </strong>
                      </span>
                      <span>
                        {t.analytics.lastAffected}:{' '}
                        <strong className="text-text font-medium">
                          {item.lastAffectedAt
                            ? formatDateOnly(item.lastAffectedAt, language)
                            : t.analytics.never}
                        </strong>
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <StatusPill
                        status={item.currentStatus}
                        language={language}
                        compact
                      />
                      {item.plantId === null ? (
                        <span className="inline-flex items-center gap-1 rounded-md border border-hairline bg-bg px-1.5 py-0.5 text-[10px] text-text-secondary">
                          <Link2Off className="h-2.5 w-2.5" aria-hidden="true" />
                          {t.analytics.unmappedSource}
                        </span>
                      ) : item.isSinglePointOfFailure ? (
                        <span className="inline-flex items-center gap-1 rounded-md border border-status-unconfirmed/30 bg-status-unconfirmed-bg/50 px-1.5 py-0.5 text-[10px] text-status-unconfirmed">
                          <AlertTriangle className="h-2.5 w-2.5" aria-hidden="true" />
                          {t.analytics.spofWarning}
                        </span>
                      ) : null}
                    </div>
                  </div>

                  {item.factors.length > 0 && (
                    <div className="pt-2 border-t border-hairline space-y-2">
                      <button
                        type="button"
                        aria-expanded={isOpen}
                        onClick={() => setExpandedId(isOpen ? null : item.id)}
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-accent hover:underline cursor-pointer"
                      >
                        <HelpCircle className="h-3 w-3" aria-hidden="true" />
                        <span>
                          {isOpen ? t.analytics.hideFactors : t.analytics.showFactors} (
                          {formatNumber(item.factors.length, language)})
                        </span>
                        <ChevronDown
                          className={`h-3 w-3 transition-transform ${
                            isOpen ? 'rotate-180' : ''
                          }`}
                          aria-hidden="true"
                        />
                      </button>

                      {isOpen && (
                        <ul className="space-y-1.5 text-[11px] text-text-secondary">
                          {item.factors.map((f) => (
                            <li
                              key={f.key}
                              className="rounded border border-hairline bg-bg p-2 space-y-1"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-semibold tabular-nums text-status-reported">
                                  −{formatNumber(f.penaltyPoints, language, 1)} pts
                                </span>
                                <ProvenanceBadge
                                  provenance={f.sourceProvenance}
                                  language={language}
                                />
                              </div>
                              <p className="leading-snug">{f.detail[language]}</p>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Forecast Risk & Confidence Distribution */}
      <section className="rounded-[var(--radius-xl)] border border-hairline bg-surface p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-text">
            {t.analytics.riskSummaryHeading}
          </h2>
          <ProvenanceBadge provenance="MODEL_OUTPUT" language={language} />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="space-y-2.5">
            <p className="text-xs font-semibold text-text-secondary uppercase tracking-wide">
              {t.map.inspector.riskLabel}
            </p>
            {(['high', 'elevated', 'moderate', 'low'] as const).map((level) => {
              const count = forecast.riskCounts[level];
              const pct = (count / totalZones) * 100;
              return (
                <div key={level} className="space-y-1">
                  <div className="flex items-center justify-between text-xs tabular-nums">
                    <span className="text-text">{t.alerts.riskLevels[level]}</span>
                    <span className="text-text-secondary">
                      {formatNumber(count, language)} ({formatNumber(pct, language)}%)
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-bg overflow-hidden">
                    <div
                      className={`h-full rounded-full ${RISK_BAR[level]}`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          <div className="space-y-2.5">
            <p className="text-xs font-semibold text-text-secondary uppercase tracking-wide">
              {t.map.inspector.confidenceLabel}
            </p>
            {(['high', 'medium', 'low'] as const).map((band) => {
              const count = forecast.confidenceCounts[band];
              const pct = (count / totalZones) * 100;
              return (
                <div key={band} className="space-y-1">
                  <div className="flex items-center justify-between text-xs tabular-nums">
                    <span className="text-text">{t.alerts.confidenceLevels[band]}</span>
                    <span className="text-text-secondary">
                      {formatNumber(count, language)} ({formatNumber(pct, language)}%)
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-bg overflow-hidden">
                    <div
                      className={`h-full rounded-full ${CONF_BAR[band]}`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Deduplicated Citizen Report Clusters (rolling window + optional synthetic demo toggle) */}
      <ReportClustersPanel />

      {/* Data Provenance & Uncertainty Audit Table */}
      <section className="rounded-[var(--radius-xl)] border border-hairline bg-surface p-5 sm:p-6 space-y-4">
        <div className="space-y-1">
          <h2 className="text-lg font-semibold text-text">
            {t.analytics.auditHeading}
          </h2>
          <p className="text-xs text-text-secondary">{t.analytics.auditSubtitle}</p>
        </div>

        <div className="overflow-x-auto -mx-5 sm:mx-0 px-5 sm:px-0">
          <table className="w-full min-w-[600px] border-collapse text-xs sm:text-sm">
            <thead>
              <tr className="border-b border-hairline text-left text-xs text-text-secondary">
                <th className="py-2.5 pr-4 font-medium">
                  {t.analytics.auditCols.dataset}
                </th>
                <th className="py-2.5 px-3 text-right font-medium">
                  {t.analytics.auditCols.total}
                </th>
                <th className="py-2.5 px-3 text-right font-medium">
                  {t.analytics.auditCols.verified}
                </th>
                <th className="py-2.5 px-3 text-right font-medium">
                  {t.analytics.auditCols.synthetic}
                </th>
                <th className="py-2.5 px-3 text-right font-medium">
                  {t.analytics.auditCols.userEntered}
                </th>
                <th className="py-2.5 pl-3 text-right font-medium">
                  {t.analytics.auditCols.unlocated}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hairline">
              {auditRows.map((row) => (
                <tr key={row.key}>
                  <td className="py-2.5 pr-4 font-medium text-text">{row.label}</td>
                  <td className="py-2.5 px-3 text-right font-semibold tabular-nums text-text">
                    {formatNumber(row.total, language)}
                  </td>
                  <td className="py-2.5 px-3 text-right tabular-nums text-status-restored">
                    {formatNumber(row.verified, language)}
                  </td>
                  <td className="py-2.5 px-3 text-right tabular-nums text-status-unconfirmed">
                    {formatNumber(row.synthetic, language)}
                  </td>
                  <td className="py-2.5 px-3 text-right tabular-nums text-accent">
                    {formatNumber(row.userEntered, language)}
                  </td>
                  <td className="py-2.5 pl-3 text-right tabular-nums text-text-secondary">
                    {formatNumber(row.unlocated, language)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
