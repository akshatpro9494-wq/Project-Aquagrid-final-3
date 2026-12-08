import { lazy, Suspense, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  Info,
  RotateCcw,
  Scale,
} from 'lucide-react';
import { selectAllocationComparison, useAppStore } from '../../app/store';
import { SceneFallback } from '../../components/three/SceneFallback';
import { AnimatedNumber } from '../../components/ui/AnimatedNumber';
import { CloudSyncPill } from '../../components/ui/CloudSyncPill';
import { DataLoadingState } from '../../components/ui/DataLoadingState';
import { ErrorBoundary } from '../../components/ui/ErrorBoundary';
import { GlassButton } from '../../components/ui/GlassButton';
import { ProvenanceBadge } from '../../components/ui/ProvenanceBadge';
import { SegmentedControl } from '../../components/ui/SegmentedControl';
import { showToast } from '../../components/ui/Toast';
import type { AllocationStrategy } from '../../engine';
import { getDictionary } from '../../i18n';
import { formatLitres, formatNumber } from '../../utils/format';
import { SavedScenariosBar } from '../simulator/SavedScenariosBar';

const Equity3DChart = lazy(() => import('../../components/three/Equity3DChart'));

type ViewMode = 'both' | AllocationStrategy;

const JMC_DEMO_DEPOT = { lat: 23.1686, lng: 79.9339 } as const;

export function AllocationPage() {
  const data = useAppStore((s) => s.data);
  const language = useAppStore((s) => s.language);
  const scenario = useAppStore((s) => s.scenario);
  const allocationParams = useAppStore((s) => s.allocationParams);
  const updateAllocationParams = useAppStore((s) => s.updateAllocationParams);
  const setZonePreviousRelief = useAppStore((s) => s.setZonePreviousRelief);
  const resetAllocationParams = useAppStore((s) => s.resetAllocationParams);

  const [viewMode, setViewMode] = useState<ViewMode>('both');
  const [selectedZoneId, setSelectedZoneId] = useState<string | null>(null);
  const [logOpen, setLogOpen] = useState(false);
  const [logStrategy, setLogStrategy] = useState<AllocationStrategy>('need_weighted');

  const t = getDictionary(language);

  const comparison = useMemo(
    () => selectAllocationComparison({ data, allocationParams, scenario }),
    [data, allocationParams, scenario],
  );

  const hasActiveScenario = useMemo(() => {
    const hasFactorCut = Object.values(scenario.plantCapacityFactors ?? {}).some(
      (f) => f < 1,
    );
    const hasTankCut = Object.values(scenario.tankCapacityFactors ?? {}).some(
      (f) => f < 1,
    );
    return (
      scenario.failedPlantIds.length > 0 ||
      scenario.failedTankIds.length > 0 ||
      scenario.cutEdgeIds.length > 0 ||
      hasFactorCut ||
      hasTankCut
    );
  }, [scenario]);

  if (!data || !comparison) {
    return <DataLoadingState />;
  }

  const { needWeighted, nearestFirst, fairness } = comparison;
  const isDemoDepot =
    allocationParams.depotCoords?.lat !== null &&
    allocationParams.depotCoords?.lat !== undefined;

  const conservationOk =
    needWeighted.totalAllocatedL <= needWeighted.totalAvailableSupplyL &&
    nearestFirst.totalAllocatedL <= nearestFirst.totalAvailableSupplyL;

  const nearestByZoneId = new Map(
    nearestFirst.allocations.map((row) => [row.zoneId, row]),
  );

  const activeLog =
    viewMode === 'nearest_first' || (viewMode === 'both' && logStrategy === 'nearest_first')
      ? nearestFirst.dispatchLog
      : needWeighted.dispatchLog;

  const formatDelta = (
    val: number,
    decimals: number,
    suffix = '',
    lowerIsBetter = false,
  ) => {
    if (Math.abs(val) < 10 ** -(decimals + 1)) {
      return { text: `0${suffix}`, tone: 'text-text-secondary' };
    }
    const sign = val > 0 ? '+' : '−';
    const text = `${sign}${formatNumber(Math.abs(val), language, decimals)}${suffix}`;
    const isGood = lowerIsBetter ? val < 0 : val > 0;
    return {
      text,
      tone: isGood ? 'text-status-restored font-semibold' : 'text-status-reported font-semibold',
    };
  };

  const equityRows = [
    {
      label: t.allocation.metrics.gini,
      nwVal: fairness.needWeighted.giniCoefficient,
      nfVal: fairness.nearestFirst.giniCoefficient,
      decimals: 3,
      suffix: '',
      delta: formatDelta(fairness.deltas.giniDelta, 3, '', true),
    },
    {
      label: t.allocation.metrics.minLpp,
      nwVal: fairness.needWeighted.minLitresPerPerson,
      nfVal: fairness.nearestFirst.minLitresPerPerson,
      decimals: 2,
      suffix: '',
      delta: formatDelta(fairness.deltas.minLitresPerPersonDelta, 2),
    },
    {
      label: t.allocation.metrics.medianLpp,
      nwVal: fairness.needWeighted.medianLitresPerPerson,
      nfVal: fairness.nearestFirst.medianLitresPerPerson,
      decimals: 2,
      suffix: '',
      delta: formatDelta(fairness.deltas.medianLitresPerPersonDelta, 2),
    },
    {
      label: t.allocation.metrics.meanLpp,
      nwVal: fairness.needWeighted.meanLitresPerPerson,
      nfVal: fairness.nearestFirst.meanLitresPerPerson,
      decimals: 2,
      suffix: '',
      delta: formatDelta(fairness.deltas.meanLitresPerPersonDelta, 2),
    },
    {
      label: t.allocation.metrics.maxLpp,
      nwVal: fairness.needWeighted.maxLitresPerPerson,
      nfVal: fairness.nearestFirst.maxLitresPerPerson,
      decimals: 2,
      suffix: '',
      delta: formatDelta(fairness.deltas.maxLitresPerPersonDelta, 2),
    },
    {
      label: t.allocation.metrics.zoneCoverage,
      nwVal: fairness.needWeighted.zoneCoverageRate,
      nfVal: fairness.nearestFirst.zoneCoverageRate,
      decimals: 1,
      suffix: '%',
      delta: formatDelta(fairness.deltas.zoneCoverageRateDelta, 1, '%'),
    },
    {
      label: t.allocation.metrics.highVulnCoverage,
      nwVal: fairness.needWeighted.highVulnerabilityCoverageRate,
      nfVal: fairness.nearestFirst.highVulnerabilityCoverageRate,
      decimals: 1,
      suffix: '%',
      delta: formatDelta(fairness.deltas.highVulnerabilityCoverageRateDelta, 1, '%'),
    },
    {
      label: t.allocation.metrics.essentialCoverage,
      nwVal: fairness.needWeighted.essentialServiceCoverageRate,
      nfVal: fairness.nearestFirst.essentialServiceCoverageRate,
      decimals: 1,
      suffix: '%',
      delta: formatDelta(fairness.deltas.essentialServiceCoverageRateDelta, 1, '%'),
    },
    {
      label: t.allocation.metrics.unservedPop,
      nwVal: fairness.needWeighted.unservedAffectedPopulation,
      nfVal: fairness.nearestFirst.unservedAffectedPopulation,
      decimals: 0,
      suffix: '',
      delta: formatDelta(fairness.deltas.unservedPopulationDelta, 0, '', true),
    },
  ];

  const viewOptions = [
    { value: 'both' as const, label: t.allocation.viewToggle.both },
    { value: 'need_weighted' as const, label: t.allocation.viewToggle.need_weighted },
    { value: 'nearest_first' as const, label: t.allocation.viewToggle.nearest_first },
  ];

  const depotOptions = [
    { value: 'seed' as const, label: t.allocation.depotSeed },
    { value: 'demo' as const, label: t.allocation.depotSample },
  ];

  return (
    <div className="space-y-8">
      {/* Header */}
      <header className="space-y-2">
        <div className="flex flex-wrap items-center gap-2.5">
          <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight text-text">
            {t.allocation.title}
          </h1>
          <ProvenanceBadge provenance="MODEL_OUTPUT" language={language} showIcon />
          <CloudSyncPill />
        </div>
        <p className="text-sm sm:text-base text-text-secondary max-w-3xl leading-relaxed">
          {t.allocation.subtitle}
        </p>
      </header>

      {/* Cloud-synced named scenarios save/load bar */}
      <SavedScenariosBar kind="allocation" />

      {/* Formula bar */}
      <div className="rounded-[var(--radius-lg)] border border-hairline bg-surface px-4 py-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-text">
            <Scale className="h-4 w-4 text-accent" aria-hidden="true" />
            <span>{t.allocation.formulaLabel}:</span>
          </span>
          <code className="rounded-md border border-hairline bg-bg px-2.5 py-1 text-xs sm:text-sm font-mono text-text">
            Priority_i = (P_i × S_i × D_i × V_i × E_i) / (1 + R_i / R_ref)
          </code>
        </div>
        <ProvenanceBadge provenance="MODEL_OUTPUT" language={language} />
      </div>

      {/* Controls panel */}
      <section className="rounded-[var(--radius-xl)] border border-hairline bg-surface p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <h2 className="text-base font-semibold text-text">
              {t.allocation.controlsHeading}
            </h2>
            <ProvenanceBadge provenance="SYNTHETIC" language={language} />
          </div>
          <GlassButton
            variant="subtle"
            size="sm"
            onClick={() => {
              resetAllocationParams();
              showToast(t.toasts.allocationReset, 'info');
            }}
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t.calculator.reset}</span>
          </GlassButton>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
          <label className="space-y-1 text-xs">
            <span className="text-text-secondary block">{t.allocation.tankers}</span>
            <input
              type="number"
              min={0}
              max={50}
              value={allocationParams.availableTankerCount}
              onChange={(e) =>
                updateAllocationParams({
                  availableTankerCount: Math.max(
                    0,
                    Math.min(50, Math.floor(Number(e.target.value) || 0)),
                  ),
                })
              }
              className="h-10 w-full rounded-[var(--radius-sm)] border border-hairline bg-bg px-3 text-sm font-semibold tabular-nums text-text focus-visible:outline-2 focus-visible:outline-accent"
            />
          </label>

          <label className="space-y-1 text-xs">
            <span className="text-text-secondary block">
              {t.allocation.tripsPerTanker}
            </span>
            <input
              type="number"
              min={0}
              max={20}
              value={allocationParams.tripsPerTanker}
              onChange={(e) =>
                updateAllocationParams({
                  tripsPerTanker: Math.max(
                    0,
                    Math.min(20, Math.floor(Number(e.target.value) || 0)),
                  ),
                })
              }
              className="h-10 w-full rounded-[var(--radius-sm)] border border-hairline bg-bg px-3 text-sm font-semibold tabular-nums text-text focus-visible:outline-2 focus-visible:outline-accent"
            />
          </label>

          <label className="space-y-1 text-xs">
            <span className="text-text-secondary block">{t.allocation.outageHours}</span>
            <input
              type="number"
              min={1}
              max={336}
              value={allocationParams.outageHours}
              onChange={(e) =>
                updateAllocationParams({
                  outageHours: Math.max(1, Math.min(336, Number(e.target.value) || 1)),
                })
              }
              className="h-10 w-full rounded-[var(--radius-sm)] border border-hairline bg-bg px-3 text-sm font-semibold tabular-nums text-text focus-visible:outline-2 focus-visible:outline-accent"
            />
          </label>

          <label className="space-y-1 text-xs">
            <span className="text-text-secondary block">{t.allocation.targetRref}</span>
            <input
              type="number"
              min={1}
              max={100}
              value={allocationParams.targetLitresPerPerson}
              onChange={(e) =>
                updateAllocationParams({
                  targetLitresPerPerson: Math.max(
                    1,
                    Math.min(100, Number(e.target.value) || 15),
                  ),
                })
              }
              className="h-10 w-full rounded-[var(--radius-sm)] border border-hairline bg-bg px-3 text-sm font-semibold tabular-nums text-text focus-visible:outline-2 focus-visible:outline-accent"
            />
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-hairline">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="text-xs font-medium text-text-secondary">
              {t.allocation.depotToggle}:
            </span>
            <SegmentedControl
              value={isDemoDepot ? 'demo' : 'seed'}
              options={depotOptions}
              onChange={(val) =>
                updateAllocationParams({
                  depotCoords: val === 'demo' ? { ...JMC_DEMO_DEPOT } : undefined,
                })
              }
              ariaLabel={t.allocation.depotToggle}
              size="xs"
            />
            {isDemoDepot && (
              <ProvenanceBadge provenance="USER_ENTERED" language={language} />
            )}
          </div>

          <label className="inline-flex items-center gap-2 text-xs font-medium text-text cursor-pointer">
            <input
              type="checkbox"
              checked={allocationParams.capAtTargetDemand}
              onChange={(e) =>
                updateAllocationParams({ capAtTargetDemand: e.target.checked })
              }
              className="h-4 w-4 accent-accent cursor-pointer"
            />
            <span>{t.allocation.capDemand}</span>
          </label>
        </div>

        {/* Pool summary & conservation check */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
          <div className="rounded-[var(--radius-md)] border border-hairline bg-bg p-3.5">
            <p className="text-[11px] text-text-secondary">{t.allocation.totalPool}</p>
            <p className="text-xl font-semibold tabular-nums text-text mt-0.5">
              <AnimatedNumber
                value={needWeighted.totalAvailableSupplyL}
                language={language}
                format={(v) => formatLitres(v, language)}
              />
            </p>
          </div>
          <div className="rounded-[var(--radius-md)] border border-hairline bg-bg p-3.5">
            <p className="text-[11px] text-text-secondary">{t.allocation.allocated}</p>
            <p className="text-xl font-semibold tabular-nums text-text mt-0.5">
              <AnimatedNumber
                value={needWeighted.totalAllocatedL}
                language={language}
                format={(v) => formatLitres(v, language)}
              />
            </p>
          </div>
          <div className="rounded-[var(--radius-md)] border border-hairline bg-bg p-3.5">
            <p className="text-[11px] text-text-secondary">{t.allocation.unmet}</p>
            <p className="text-xl font-semibold tabular-nums text-text mt-0.5">
              <AnimatedNumber
                value={needWeighted.totalUnmetDemandL}
                language={language}
                format={(v) => formatLitres(v, language)}
              />
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="inline-flex items-center gap-1.5 text-text-secondary">
            <Info className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>
              {hasActiveScenario ? t.allocation.scopeNote : t.allocation.scopeFallback}
            </span>
          </span>
          {conservationOk && (
            <span className="inline-flex items-center gap-1.5 font-medium text-status-restored">
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{t.allocation.conservationOk}</span>
            </span>
          )}
        </div>
      </section>

      {/* Strategy segmented toggle */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedControl
          value={viewMode}
          options={viewOptions}
          onChange={setViewMode}
          ariaLabel={t.allocation.equityHeading}
          size="sm"
        />
        <ProvenanceBadge provenance="MODEL_OUTPUT" language={language} showIcon />
      </div>

      {/* Equity Lens Scorecard */}
      <section className="rounded-[var(--radius-xl)] border border-hairline bg-surface p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold text-text">
            {t.allocation.equityHeading}
          </h2>
          <ProvenanceBadge provenance="MODEL_OUTPUT" language={language} />
        </div>

        <div className="overflow-x-auto -mx-5 sm:mx-0 px-5 sm:px-0">
          <table className="w-full min-w-[520px] border-collapse text-sm">
            <thead>
              <tr className="border-b border-hairline text-left text-xs text-text-secondary">
                <th className="py-2.5 pr-4 font-medium">{t.allocation.equityHeading}</th>
                {(viewMode === 'both' || viewMode === 'need_weighted') && (
                  <th className="py-2.5 px-3 font-semibold text-right text-accent">
                    {t.allocation.needWeighted}
                  </th>
                )}
                {(viewMode === 'both' || viewMode === 'nearest_first') && (
                  <th className="py-2.5 px-3 font-medium text-right text-text">
                    {t.allocation.nearestFirst}
                  </th>
                )}
                {viewMode === 'both' && (
                  <th className="py-2.5 pl-3 font-medium text-right">
                    {t.allocation.delta}
                  </th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-hairline">
              {equityRows.map((row) => (
                <tr key={row.label}>
                  <td className="py-2.5 pr-4 text-xs sm:text-sm text-text-secondary">
                    {row.label}
                  </td>
                  {(viewMode === 'both' || viewMode === 'need_weighted') && (
                    <td className="py-2.5 px-3 text-right font-semibold tabular-nums text-text">
                      <AnimatedNumber
                        value={row.nwVal}
                        language={language}
                        maxDecimals={row.decimals}
                        suffix={row.suffix}
                      />
                    </td>
                  )}
                  {(viewMode === 'both' || viewMode === 'nearest_first') && (
                    <td className="py-2.5 px-3 text-right tabular-nums text-text-secondary">
                      <AnimatedNumber
                        value={row.nfVal}
                        language={language}
                        maxDecimals={row.decimals}
                        suffix={row.suffix}
                      />
                    </td>
                  )}
                  {viewMode === 'both' && (
                    <td className={`py-2.5 pl-3 text-right tabular-nums text-xs ${row.delta.tone}`}>
                      {row.delta.text}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {fairness.insights.length > 0 && (
          <div className="space-y-2 pt-3 border-t border-hairline">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-text-secondary">
              {t.allocation.insightsHeading}
            </h3>
            <ul className="space-y-1.5 text-xs sm:text-sm text-text-secondary list-disc pl-5">
              {fairness.insights.map((insight) => (
                <li key={insight.key}>{insight.label[language]}</li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {/* Interactive 3D Equity Landscape */}
      {needWeighted.allocations.length > 0 && (
        <section className="rounded-[var(--radius-xl)] border border-hairline bg-surface p-4 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-text">{t.three.equityTitle}</h2>
              <p className="text-xs text-text-secondary">{t.three.equitySubtitle}</p>
            </div>
            <ProvenanceBadge provenance="MODEL_OUTPUT" language={language} />
          </div>
          <ErrorBoundary>
            <Suspense fallback={<SceneFallback className="h-[320px] sm:h-[360px]" />}>
              <Equity3DChart
                needZones={needWeighted.allocations}
                nearestZones={nearestFirst.allocations}
                viewMode={viewMode}
                selectedZoneId={selectedZoneId}
                targetLpp={allocationParams.targetLitresPerPerson}
                onSelectZone={(zoneId) => {
                  setSelectedZoneId((prev) => (prev === zoneId ? null : zoneId));
                  const rowEl = document.getElementById(`alloc-zone-row-${zoneId}`);
                  rowEl?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                }}
                className="h-[320px] sm:h-[360px] w-full"
              />
            </Suspense>
          </ErrorBoundary>
        </section>
      )}

      {/* Per-zone allocation table with inline prior relief R_i editing */}
      <section className="rounded-[var(--radius-xl)] border border-hairline bg-surface p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h2 className="text-lg font-semibold text-text">
              {t.allocation.tableHeading}
            </h2>
            <p className="text-xs text-text-secondary">{t.allocation.priorReliefHint}</p>
          </div>
          <div className="flex items-center gap-1.5">
            <ProvenanceBadge provenance="SYNTHETIC" language={language} />
            <ProvenanceBadge provenance="MODEL_OUTPUT" language={language} />
          </div>
        </div>

        <div className="overflow-x-auto -mx-5 sm:mx-0 px-5 sm:px-0">
          <table className="w-full min-w-[780px] border-collapse text-xs">
            <thead>
              <tr className="border-b border-hairline text-left text-text-secondary">
                <th className="sticky left-0 z-10 bg-surface py-2.5 pr-3 font-semibold text-text">
                  {t.allocation.cols.zone}
                </th>
                <th className="py-2.5 px-2 text-right font-medium">
                  {t.allocation.cols.pop}
                </th>
                <th className="py-2.5 px-2 text-right font-medium">
                  {t.allocation.cols.vuln}
                </th>
                <th className="py-2.5 px-2 text-right font-medium">
                  {t.allocation.cols.essential}
                </th>
                <th className="py-2.5 px-2 text-right font-medium">
                  {t.allocation.cols.distance}
                </th>
                <th className="py-2.5 px-2 text-right font-medium">
                  {t.allocation.cols.prior}
                </th>
                {(viewMode === 'both' || viewMode === 'need_weighted') && (
                  <>
                    <th className="py-2.5 px-2 text-right font-semibold text-accent">
                      NW {t.allocation.cols.trips}
                    </th>
                    <th className="py-2.5 px-2 text-right font-semibold text-accent">
                      NW {t.allocation.cols.litres}
                    </th>
                    <th className="py-2.5 px-2 text-right font-semibold text-accent">
                      NW {t.allocation.cols.lpp}
                    </th>
                  </>
                )}
                {(viewMode === 'both' || viewMode === 'nearest_first') && (
                  <>
                    <th className="py-2.5 px-2 text-right font-medium">
                      NF {t.allocation.cols.trips}
                    </th>
                    <th className="py-2.5 px-2 text-right font-medium">
                      NF {t.allocation.cols.litres}
                    </th>
                    <th className="py-2.5 pl-2 text-right font-medium">
                      NF {t.allocation.cols.lpp}
                    </th>
                  </>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-hairline">
              {needWeighted.allocations.map((nwRow) => {
                const nfRow = nearestByZoneId.get(nwRow.zoneId);
                const currentPrior =
                  allocationParams.previousReliefLitresPerPerson[nwRow.zoneId] ?? 0;

                return (
                  <tr
                    id={`alloc-zone-row-${nwRow.zoneId}`}
                    key={nwRow.zoneId}
                    onClick={() => setSelectedZoneId(nwRow.zoneId)}
                    className={`transition-colors ${
                      selectedZoneId === nwRow.zoneId
                        ? 'bg-accent/12 ring-1 ring-inset ring-accent/40'
                        : 'hover:bg-bg/60'
                    }`}
                  >
                    <td className="sticky left-0 z-10 bg-surface py-2 pr-3 font-medium text-text whitespace-nowrap">
                      {nwRow.zoneName[language]}
                    </td>
                    <td className="py-2 px-2 text-right tabular-nums text-text-secondary">
                      {formatNumber(nwRow.affectedPopulation, language)}
                    </td>
                    <td className="py-2 px-2 text-right tabular-nums text-text-secondary">
                      {formatNumber(nwRow.vulnerability, language, 2)}
                    </td>
                    <td className="py-2 px-2 text-right tabular-nums text-text-secondary">
                      {formatNumber(nwRow.essentialService, language, 2)}
                    </td>
                    <td className="py-2 px-2 text-right tabular-nums text-text-secondary">
                      {nwRow.distanceKm !== null
                        ? formatNumber(nwRow.distanceKm, language, 1)
                        : t.allocation.unlocated}
                    </td>
                    <td className="py-2 px-2 text-right">
                      <input
                        type="number"
                        min={0}
                        max={200}
                        step={1}
                        aria-label={`${nwRow.zoneName[language]} ${t.allocation.cols.prior}`}
                        value={currentPrior}
                        onChange={(e) =>
                          setZonePreviousRelief(
                            nwRow.zoneId,
                            Math.max(0, Number(e.target.value) || 0),
                          )
                        }
                        className="h-7 w-16 rounded border border-hairline bg-bg px-1.5 text-right text-xs tabular-nums text-text focus-visible:outline-2 focus-visible:outline-accent"
                      />
                    </td>

                    {(viewMode === 'both' || viewMode === 'need_weighted') && (
                      <>
                        <td className="py-2 px-2 text-right tabular-nums text-text">
                          {formatNumber(nwRow.tripsAssigned, language)}
                        </td>
                        <td className="py-2 px-2 text-right tabular-nums font-medium text-text">
                          {formatNumber(nwRow.allocatedLitres, language)}
                        </td>
                        <td className="py-2 px-2 text-right tabular-nums font-semibold text-accent">
                          {formatNumber(nwRow.allocatedLitresPerPerson, language, 2)}
                        </td>
                      </>
                    )}

                    {(viewMode === 'both' || viewMode === 'nearest_first') && nfRow && (
                      <>
                        <td className="py-2 px-2 text-right tabular-nums text-text-secondary">
                          {formatNumber(nfRow.tripsAssigned, language)}
                        </td>
                        <td className="py-2 px-2 text-right tabular-nums text-text-secondary">
                          {formatNumber(nfRow.allocatedLitres, language)}
                        </td>
                        <td className="py-2 pl-2 text-right tabular-nums text-text-secondary">
                          {formatNumber(nfRow.allocatedLitresPerPerson, language, 2)}
                        </td>
                      </>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Collapsible Trip-by-Trip Dispatch Audit Log */}
      <section className="rounded-[var(--radius-xl)] border border-hairline bg-surface p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-semibold text-text">
            {t.allocation.logHeading}{' '}
            <span className="text-xs font-normal text-text-secondary tabular-nums">
              ({formatNumber(activeLog.length, language)})
            </span>
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            {logOpen && viewMode === 'both' && (
              <SegmentedControl
                value={logStrategy}
                options={[
                  {
                    value: 'need_weighted',
                    label: t.allocation.viewToggle.need_weighted,
                  },
                  {
                    value: 'nearest_first',
                    label: t.allocation.viewToggle.nearest_first,
                  },
                ]}
                onChange={setLogStrategy}
                ariaLabel={t.allocation.logHeading}
                size="xs"
              />
            )}
            <GlassButton
              variant="subtle"
              size="sm"
              aria-expanded={logOpen}
              onClick={() => setLogOpen((v) => !v)}
            >
              <span>{logOpen ? t.allocation.logHide : t.allocation.logShow}</span>
              <ChevronDown
                className={`h-3.5 w-3.5 transition-transform ${
                  logOpen ? 'rotate-180' : ''
                }`}
                aria-hidden="true"
              />
            </GlassButton>
          </div>
        </div>

        {logOpen && (
          activeLog.length === 0 ? (
            <p className="text-xs text-text-secondary py-4 text-center">
              {t.allocation.logEmpty}
            </p>
          ) : (
            <div className="overflow-x-auto -mx-5 sm:mx-0 px-5 sm:px-0">
              <table className="w-full min-w-[700px] border-collapse text-xs">
                <thead>
                  <tr className="border-b border-hairline text-left text-text-secondary">
                    <th className="py-2 pr-2 font-medium">{t.allocation.step}</th>
                    <th className="py-2 px-2 font-medium">{t.allocation.round}</th>
                    <th className="py-2 px-2 font-medium">{t.allocation.tanker}</th>
                    <th className="py-2 px-2 font-medium">{t.allocation.cols.zone}</th>
                    <th className="py-2 px-2 text-right font-medium">
                      {t.allocation.delivered}
                    </th>
                    <th className="py-2 px-2 text-right font-medium">
                      {t.allocation.priorityChange}
                    </th>
                    <th className="py-2 pl-2 text-right font-medium">
                      {t.allocation.reliefChange}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-hairline">
                  {activeLog.map((entry) => (
                    <tr key={`${entry.strategy}-${entry.step}`}>
                      <td className="py-2 pr-2 tabular-nums text-text-secondary">
                        #{entry.step}
                      </td>
                      <td className="py-2 px-2 tabular-nums text-text-secondary">
                        R{entry.round}
                      </td>
                      <td className="py-2 px-2 font-mono text-[11px] text-text">
                        {entry.tankerId}
                      </td>
                      <td className="py-2 px-2 font-medium text-text">
                        {entry.zoneName[language]}
                      </td>
                      <td className="py-2 px-2 text-right tabular-nums text-text">
                        {formatLitres(entry.deliveredL, language)}
                      </td>
                      <td className="py-2 px-2 text-right tabular-nums text-text-secondary">
                        {formatNumber(entry.priorityBefore, language, 0)} →{' '}
                        <span className="text-text font-medium">
                          {formatNumber(entry.priorityAfter, language, 0)}
                        </span>
                      </td>
                      <td className="py-2 pl-2 text-right tabular-nums text-text-secondary">
                        {formatNumber(entry.reliefBeforeLpp, language, 2)} →{' '}
                        <span className="text-text font-medium">
                          {formatNumber(entry.reliefAfterLpp, language, 2)}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        )}
      </section>
    </div>
  );
}
