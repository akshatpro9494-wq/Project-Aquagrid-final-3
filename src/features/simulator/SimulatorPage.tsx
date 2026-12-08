import { lazy, Suspense, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  FlaskConical,
  PowerOff,
  RotateCcw,
  Search,
} from 'lucide-react';
import { selectSimulationResult, useAppStore } from '../../app/store';
import { SceneFallback } from '../../components/three/SceneFallback';
import { AnimatedNumber } from '../../components/ui/AnimatedNumber';
import { CloudSyncPill } from '../../components/ui/CloudSyncPill';
import { DataLoadingState } from '../../components/ui/DataLoadingState';
import { ErrorBoundary } from '../../components/ui/ErrorBoundary';
import { GlassButton } from '../../components/ui/GlassButton';
import { ProvenanceBadge } from '../../components/ui/ProvenanceBadge';
import { SegmentedControl } from '../../components/ui/SegmentedControl';
import { StatusPill } from '../../components/ui/StatusPill';
import { showToast } from '../../components/ui/Toast';
import { JabalpurMap } from '../map/JabalpurMap';
import { getDictionary } from '../../i18n';
import { CASCADE_WAVE_DELAYS_MS, springSmooth } from '../../styles/motion';
import { formatNumber } from '../../utils/format';
import { RecoveryTimelinePanel } from './RecoveryTimelinePanel';
import { SavedScenariosBar } from './SavedScenariosBar';

const Cascade3DScene = lazy(() => import('../../components/three/Cascade3DScene'));

export function SimulatorPage() {
  const navigate = useNavigate();
  const data = useAppStore((s) => s.data);
  const language = useAppStore((s) => s.language);
  const referenceNowIso = useAppStore((s) => s.referenceNowIso);
  const scenario = useAppStore((s) => s.scenario);
  const updateScenario = useAppStore((s) => s.updateScenario);
  const togglePlantFailure = useAppStore((s) => s.togglePlantFailure);
  const setPlantCapacityFactor = useAppStore((s) => s.setPlantCapacityFactor);
  const toggleTankFailure = useAppStore((s) => s.toggleTankFailure);
  const resetScenario = useAppStore((s) => s.resetScenario);
  const updateAllocationParams = useAppStore((s) => s.updateAllocationParams);

  const [tankQuery, setTankQuery] = useState('');
  const [stageMode, setStageMode] = useState<'twin' | 'map'>('twin');
  const t = getDictionary(language);

  const sim = useMemo(
    () => selectSimulationResult({ data, scenario, referenceNowIso }),
    [data, scenario, referenceNowIso],
  );

  const filteredTanks = useMemo(() => {
    if (!data) return [];
    const q = tankQuery.trim().toLowerCase();
    const list = data.tanks
      .slice()
      .sort((a, b) => a.name[language].localeCompare(b.name[language]));
    if (!q) return list;
    return list.filter(
      (tk) =>
        tk.name.en.toLowerCase().includes(q) ||
        tk.name.hi.toLowerCase().includes(q) ||
        tk.id.toLowerCase().includes(q),
    );
  }, [data, tankQuery, language]);

  const depthGroups = useMemo(() => {
    if (!sim) return { d0: [], d1: [], d2: [] };
    const { cascade } = sim;
    const d0 = [
      ...cascade.affectedPlants.map((p) => ({
        id: p.id,
        type: 'plant' as const,
        name: p.name,
        deficitFraction: p.deficitFraction,
        severity: p.severity,
        note: `${formatNumber(p.capacityLostMld, language, 1)} ${t.landing.mldUnit}`,
      })),
      ...cascade.affectedTanks
        .filter((tk) => tk.depth === 0)
        .map((tk) => ({
          id: tk.id,
          type: 'tank' as const,
          name: tk.name,
          deficitFraction: tk.deficitFraction,
          severity: tk.severity,
          note: tk.explanationPaths[0]?.explanation[language] ?? '',
        })),
    ];
    const d1 = [
      ...cascade.affectedTanks
        .filter((tk) => tk.depth === 1)
        .map((tk) => ({
          id: tk.id,
          type: 'tank' as const,
          name: tk.name,
          deficitFraction: tk.deficitFraction,
          severity: tk.severity,
          note: tk.explanationPaths[0]?.explanation[language] ?? '',
        })),
      ...cascade.affectedZones
        .filter((z) => z.depth === 1)
        .map((z) => ({
          id: z.id,
          type: 'zone' as const,
          name: z.name,
          deficitFraction: z.deficitFraction,
          severity: z.severity,
          note: z.explanationPaths[0]?.explanation[language] ?? '',
        })),
    ];
    const d2 = cascade.affectedZones
      .filter((z) => z.depth === 2)
      .map((z) => ({
        id: z.id,
        type: 'zone' as const,
        name: z.name,
        deficitFraction: z.deficitFraction,
        severity: z.severity,
        note: z.explanationPaths[0]?.explanation[language] ?? '',
      }));
    return { d0, d1, d2 };
  }, [sim, language, t.landing.mldUnit]);

  if (!data || !sim) {
    return <DataLoadingState />;
  }

  const hasImpact =
    sim.cascade.affectedPlants.length > 0 ||
    sim.cascade.affectedTanks.length > 0 ||
    sim.cascade.affectedZones.length > 0;

  const applyPreset = (preset: 'ramnagra' | 'lalpur' | 'chaupati') => {
    if (preset === 'ramnagra') {
      updateScenario({
        failedPlantIds: ['ramnagra'],
        plantCapacityFactors: {},
        failedTankIds: [],
        tankCapacityFactors: {},
        cutEdgeIds: [],
      });
    } else if (preset === 'lalpur') {
      updateScenario({
        failedPlantIds: [],
        plantCapacityFactors: { 'lalpur-01': 0.5 },
        failedTankIds: [],
        tankCapacityFactors: {},
        cutEdgeIds: [],
      });
    } else {
      updateScenario({
        failedPlantIds: [],
        plantCapacityFactors: {},
        failedTankIds: ['chaupati'],
        tankCapacityFactors: {},
        cutEdgeIds: [],
      });
    }
    showToast(t.toasts.presetApplied, 'info');
  };

  const handleResetScenario = () => {
    resetScenario();
    showToast(t.toasts.scenarioReset, 'info');
  };

  const cascadeWaveKey = [
    scenario.failedPlantIds.join(','),
    scenario.failedTankIds.join(','),
    Object.entries(scenario.plantCapacityFactors ?? {})
      .map(([k, v]) => `${k}:${v}`)
      .join(','),
  ].join('|');

  const handleOpenAllocation = () => {
    updateAllocationParams({
      availableTankerCount: scenario.availableTankerCount,
      tripsPerTanker: scenario.tripsPerTanker,
      outageHours: scenario.outageHours,
      targetLitresPerPerson: scenario.targetLitresPerPerson,
      targetZoneIds: [],
    });
    navigate('/admin/allocation');
  };

  return (
    <div className="space-y-8">
      {/* Header */}
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-2 max-w-3xl">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight text-text">
              {t.simulator.title}
            </h1>
            <StatusPill status="simulated" language={language} compact />
            <CloudSyncPill />
          </div>
          <p className="text-sm sm:text-base text-text-secondary leading-relaxed">
            {t.simulator.subtitle}
          </p>
        </div>

        <GlassButton variant="primary" size="md" onClick={handleOpenAllocation}>
          <span>{t.simulator.openAllocation}</span>
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </GlassButton>
      </header>

      {/* Cloud-synced named scenarios save/load bar */}
      <SavedScenariosBar kind="simulator" />

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left control column */}
        <aside className="xl:col-span-5 space-y-5">
          {/* Quick presets */}
          <section className="rounded-[var(--radius-xl)] border border-hairline bg-surface p-5 space-y-3">
            <h2 className="text-sm font-semibold text-text">
              {t.simulator.presetsHeading}
            </h2>
            <div className="flex flex-wrap gap-2">
              <GlassButton
                variant="subtle"
                size="sm"
                onClick={() => applyPreset('ramnagra')}
              >
                {t.simulator.presetRamnagra}
              </GlassButton>
              <GlassButton
                variant="subtle"
                size="sm"
                onClick={() => applyPreset('lalpur')}
              >
                {t.simulator.presetLalpur}
              </GlassButton>
              <GlassButton
                variant="subtle"
                size="sm"
                onClick={() => applyPreset('chaupati')}
              >
                {t.simulator.presetChaupati}
              </GlassButton>
              <GlassButton variant="subtle" size="sm" onClick={handleResetScenario}>
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t.simulator.presetReset}</span>
              </GlassButton>
            </div>
          </section>

          {/* Treatment plants */}
          <section className="rounded-[var(--radius-xl)] border border-hairline bg-surface p-5 space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-text">
                {t.simulator.plantsHeading}
              </h2>
              <ProvenanceBadge provenance="VERIFIED_PUBLIC" language={language} />
            </div>

            <div className="space-y-3">
              {data.plants.map((plant) => {
                const isOffline = scenario.failedPlantIds.includes(plant.id);
                const rawFactor = isOffline
                  ? 0
                  : (scenario.plantCapacityFactors?.[plant.id] ?? 1);
                const pct = Math.round(rawFactor * 100);
                const isDegraded = pct < 100;

                return (
                  <div
                    key={plant.id}
                    className={`rounded-[var(--radius-md)] border p-3.5 space-y-2.5 transition-colors ${
                      isDegraded
                        ? 'border-dashed border-status-simulated/70 bg-status-simulated-bg/40'
                        : 'border-hairline bg-bg'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-text truncate">
                          {plant.name[language]}
                        </p>
                        <p className="text-[11px] text-text-secondary tabular-nums">
                          {formatNumber(plant.capacityMld, language)} {t.landing.mldUnit}
                        </p>
                      </div>
                      <button
                        type="button"
                        aria-pressed={isOffline}
                        onClick={() => togglePlantFailure(plant.id)}
                        className={`inline-flex items-center gap-1 rounded-[var(--radius-pill)] border px-2.5 py-1 text-[11px] font-medium cursor-pointer transition-colors ${
                          isOffline
                            ? 'border-status-simulated bg-status-simulated text-white'
                            : 'border-hairline bg-surface text-text-secondary hover:text-text'
                        }`}
                      >
                        <PowerOff className="h-3 w-3" aria-hidden="true" />
                        <span>{t.simulator.offline}</span>
                      </button>
                    </div>

                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[11px] text-text-secondary tabular-nums">
                        <span>{t.simulator.capacityPct}</span>
                        <span className="font-semibold text-text">{pct}%</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={5}
                        aria-label={`${plant.name[language]} ${t.simulator.capacityPct}`}
                        value={pct}
                        onChange={(e) => {
                          const nextPct = Number(e.target.value);
                          if (nextPct === 0) {
                            if (!isOffline) togglePlantFailure(plant.id);
                          } else {
                            setPlantCapacityFactor(plant.id, nextPct / 100);
                          }
                        }}
                        className="w-full accent-accent cursor-pointer"
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Overhead tanks filterable toggles */}
          <section className="rounded-[var(--radius-xl)] border border-hairline bg-surface p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-text">
                {t.simulator.tanksHeading}{' '}
                <span className="text-xs font-normal text-text-secondary tabular-nums">
                  ({formatNumber(scenario.failedTankIds.length, language)}/
                  {formatNumber(data.tanks.length, language)})
                </span>
              </h2>
              <ProvenanceBadge provenance="SYNTHETIC" language={language} />
            </div>

            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-text-secondary"
                aria-hidden="true"
              />
              <input
                type="search"
                value={tankQuery}
                onChange={(e) => setTankQuery(e.target.value)}
                placeholder={t.simulator.tankFilter}
                className="h-9 w-full rounded-[var(--radius-sm)] border border-hairline bg-bg pl-8 pr-3 text-xs text-text placeholder:text-text-secondary/70 focus-visible:outline-2 focus-visible:outline-accent"
              />
            </div>

            <div className="max-h-60 overflow-y-auto pr-1 space-y-1.5">
              {filteredTanks.map((tank) => {
                const isDirectOffline = scenario.failedTankIds.includes(tank.id);
                const isCascaded =
                  !isDirectOffline && Boolean(sim.cascade.tankById[tank.id]);
                return (
                  <button
                    key={tank.id}
                    type="button"
                    aria-pressed={isDirectOffline}
                    onClick={() => toggleTankFailure(tank.id)}
                    className={`flex w-full items-center justify-between gap-2 rounded-[var(--radius-sm)] border px-3 py-2 text-left text-xs cursor-pointer transition-colors ${
                      isDirectOffline
                        ? 'border-status-simulated bg-status-simulated-bg text-status-simulated font-semibold'
                        : isCascaded
                          ? 'border-dashed border-status-simulated/50 bg-status-simulated-bg/30 text-text'
                          : 'border-hairline bg-bg text-text hover:border-text/25'
                    }`}
                  >
                    <span className="truncate">{tank.name[language]}</span>
                    <span className="text-[10px] shrink-0 uppercase tracking-wide">
                      {isDirectOffline
                        ? t.simulator.offline
                        : isCascaded
                          ? t.status.simulated
                          : tank.plantId === null
                            ? 'Cant.'
                            : ''}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Outage & tanker parameters */}
          <section className="rounded-[var(--radius-xl)] border border-hairline bg-surface p-5 space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-text">
                {t.simulator.paramsHeading}
              </h2>
              <ProvenanceBadge provenance="USER_ENTERED" language={language} />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <label className="space-y-1 text-xs">
                <span className="text-text-secondary block">
                  {t.simulator.outageHours}
                </span>
                <input
                  type="number"
                  min={1}
                  max={336}
                  value={scenario.outageHours}
                  onChange={(e) =>
                    updateScenario({
                      outageHours: Math.max(1, Math.min(336, Number(e.target.value) || 1)),
                    })
                  }
                  className="h-9 w-full rounded-[var(--radius-sm)] border border-hairline bg-bg px-2.5 text-sm font-semibold tabular-nums text-text focus-visible:outline-2 focus-visible:outline-accent"
                />
              </label>

              <label className="space-y-1 text-xs">
                <span className="text-text-secondary block">
                  {t.simulator.tankersAvailable}
                </span>
                <input
                  type="number"
                  min={0}
                  max={50}
                  value={scenario.availableTankerCount}
                  onChange={(e) =>
                    updateScenario({
                      availableTankerCount: Math.max(
                        0,
                        Math.min(50, Math.floor(Number(e.target.value) || 0)),
                      ),
                    })
                  }
                  className="h-9 w-full rounded-[var(--radius-sm)] border border-hairline bg-bg px-2.5 text-sm font-semibold tabular-nums text-text focus-visible:outline-2 focus-visible:outline-accent"
                />
              </label>

              <label className="space-y-1 text-xs">
                <span className="text-text-secondary block">
                  {t.simulator.tripsPerTanker}
                </span>
                <input
                  type="number"
                  min={0}
                  max={20}
                  value={scenario.tripsPerTanker}
                  onChange={(e) =>
                    updateScenario({
                      tripsPerTanker: Math.max(
                        0,
                        Math.min(20, Math.floor(Number(e.target.value) || 0)),
                      ),
                    })
                  }
                  className="h-9 w-full rounded-[var(--radius-sm)] border border-hairline bg-bg px-2.5 text-sm font-semibold tabular-nums text-text focus-visible:outline-2 focus-visible:outline-accent"
                />
              </label>

              <label className="space-y-1 text-xs">
                <span className="text-text-secondary block">
                  {t.simulator.targetRref}
                </span>
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={scenario.targetLitresPerPerson}
                  onChange={(e) =>
                    updateScenario({
                      targetLitresPerPerson: Math.max(
                        1,
                        Math.min(100, Number(e.target.value) || 15),
                      ),
                    })
                  }
                  className="h-9 w-full rounded-[var(--radius-sm)] border border-hairline bg-bg px-2.5 text-sm font-semibold tabular-nums text-text focus-visible:outline-2 focus-visible:outline-accent"
                />
              </label>
            </div>
          </section>
        </aside>

        {/* Right live results column */}
        <div className="xl:col-span-7 space-y-5">
          {/* Summary KPIs */}
          <section className="rounded-[var(--radius-xl)] border border-hairline bg-surface p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h2 className="text-lg font-semibold text-text">
                  {t.simulator.resultsHeading}
                </h2>
                <StatusPill status="simulated" language={language} compact />
              </div>
              <ProvenanceBadge provenance="MODEL_OUTPUT" language={language} showIcon />
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="rounded-[var(--radius-md)] border border-hairline bg-bg p-3.5 space-y-1">
                <p className="text-[11px] text-text-secondary">{t.simulator.kpiTanks}</p>
                <p className="text-2xl font-semibold tabular-nums text-text">
                  <AnimatedNumber
                    value={sim.summary.affectedTankCount}
                    language={language}
                  />
                </p>
              </div>
              <div className="rounded-[var(--radius-md)] border border-hairline bg-bg p-3.5 space-y-1">
                <p className="text-[11px] text-text-secondary">{t.simulator.kpiZones}</p>
                <p className="text-2xl font-semibold tabular-nums text-text">
                  <AnimatedNumber
                    value={sim.summary.affectedZoneCount}
                    language={language}
                  />
                </p>
              </div>
              <div className="rounded-[var(--radius-md)] border border-hairline bg-bg p-3.5 space-y-1">
                <p className="text-[11px] text-text-secondary">{t.simulator.kpiPop}</p>
                <p className="text-2xl font-semibold tabular-nums text-text">
                  <AnimatedNumber
                    value={sim.summary.estimatedAffectedPopulation}
                    language={language}
                  />
                </p>
              </div>
              <div className="rounded-[var(--radius-md)] border border-hairline bg-bg p-3.5 space-y-1">
                <p className="text-[11px] text-text-secondary">
                  {t.simulator.kpiLostMld}
                </p>
                <p className="text-2xl font-semibold tabular-nums text-text">
                  <AnimatedNumber
                    value={sim.summary.totalPlantCapacityLostMld}
                    language={language}
                    maxDecimals={1}
                  />
                </p>
              </div>
            </div>

            {!hasImpact && (
              <div className="rounded-[var(--radius-md)] border border-dashed border-hairline bg-bg p-4 sm:p-5 space-y-3">
                <div className="flex items-start gap-3 text-xs sm:text-sm text-text-secondary">
                  <FlaskConical
                    className="h-4.5 w-4.5 shrink-0 text-status-simulated mt-0.5"
                    aria-hidden="true"
                  />
                  <div className="space-y-1">
                    <p className="text-text font-medium">{t.simulator.noImpact}</p>
                    <p className="text-xs text-text-secondary">{t.empty.simulatorCtaHint}</p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2 pl-7">
                  <GlassButton
                    variant="subtle"
                    size="sm"
                    onClick={() => applyPreset('ramnagra')}
                  >
                    {t.simulator.presetRamnagra}
                  </GlassButton>
                  <GlassButton
                    variant="subtle"
                    size="sm"
                    onClick={() => applyPreset('lalpur')}
                  >
                    {t.simulator.presetLalpur}
                  </GlassButton>
                  <GlassButton
                    variant="subtle"
                    size="sm"
                    onClick={() => applyPreset('chaupati')}
                  >
                    {t.simulator.presetChaupati}
                  </GlassButton>
                </div>
              </div>
            )}
          </section>

          {/* Interactive 3D Digital Twin / Embedded Jabalpur Map Switcher */}
          <section className="rounded-[var(--radius-xl)] border border-hairline bg-surface p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="space-y-0.5">
                <h2 className="text-sm font-semibold text-text">
                  {stageMode === 'twin' ? t.three.cascadeTitle : t.simulator.mapPreviewHeading}
                </h2>
                <p className="text-[11px] text-text-secondary">
                  {stageMode === 'twin' ? t.three.cascadeSubtitle : t.simulator.unlocatedNote}
                </p>
              </div>
              <SegmentedControl<'twin' | 'map'>
                value={stageMode}
                onChange={setStageMode}
                ariaLabel={t.three.cascadeTitle}
                size="xs"
                options={[
                  { value: 'twin', label: t.three.view3dTwin },
                  { value: 'map', label: t.three.viewMap },
                ]}
              />
            </div>

            {stageMode === 'twin' ? (
              <ErrorBoundary>
                <Suspense fallback={<SceneFallback className="h-[380px] sm:h-[420px]" />}>
                  <Cascade3DScene
                    data={data}
                    scenario={scenario}
                    cascade={sim.cascade}
                    onTogglePlant={(id) => {
                      togglePlantFailure(id);
                      showToast(t.three.toggledPlantToast, 'info');
                    }}
                    onToggleTank={(id) => {
                      toggleTankFailure(id);
                      showToast(t.three.toggledTankToast, 'info');
                    }}
                    className="h-[380px] sm:h-[420px] w-full"
                  />
                </Suspense>
              </ErrorBoundary>
            ) : (
              <div className="h-[340px] sm:h-[380px] w-full overflow-hidden rounded-[var(--radius-lg)] border border-hairline">
                <JabalpurMap
                  mode="admin"
                  compact
                  simulatedCascade={hasImpact ? sim.cascade : null}
                  simulatedNodeStatuses={hasImpact ? sim.simulatedNodeStatuses : undefined}
                />
              </div>
            )}
          </section>

          {/* 4-Stage Hydraulic Recovery Timeline Simulator */}
          <RecoveryTimelinePanel />

          {/* Depth-grouped cascade breakdown */}
          {hasImpact && (
            <section className="rounded-[var(--radius-xl)] border border-hairline bg-surface p-5 sm:p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-semibold text-text">
                  {t.simulator.depthHeading}
                </h2>
                <ProvenanceBadge provenance="MODEL_OUTPUT" language={language} />
              </div>

              {(
                [
                  {
                    label: t.simulator.depth0,
                    items: depthGroups.d0,
                    delaySec: CASCADE_WAVE_DELAYS_MS.depth0 / 1000,
                  },
                  {
                    label: t.simulator.depth1,
                    items: depthGroups.d1,
                    delaySec: CASCADE_WAVE_DELAYS_MS.depth1 / 1000,
                  },
                  {
                    label: t.simulator.depth2,
                    items: depthGroups.d2,
                    delaySec: CASCADE_WAVE_DELAYS_MS.depth2 / 1000,
                  },
                ] as const
              ).map(
                (group) =>
                  group.items.length > 0 && (
                    <motion.div
                      key={`${cascadeWaveKey}-${group.label}`}
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ ...springSmooth, delay: group.delaySec }}
                      className="space-y-2"
                    >
                      <h3 className="text-xs font-semibold uppercase tracking-wide text-text-secondary tabular-nums">
                        {group.label} ({formatNumber(group.items.length, language)})
                      </h3>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {group.items.map((item) => (
                          <div
                            key={`${item.type}-${item.id}`}
                            className="rounded-[var(--radius-md)] border border-dashed border-status-simulated/45 bg-bg p-3 space-y-1"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-semibold text-text truncate">
                                {item.name[language]}
                              </span>
                              <span className="rounded border border-hairline bg-surface px-1.5 py-0.5 text-[10px] text-text-secondary shrink-0">
                                {t.map.nodeTypes[item.type]}
                              </span>
                            </div>
                            <div className="flex items-center gap-3 text-[11px] text-text-secondary tabular-nums">
                              <span>
                                {t.simulator.deficit}:{' '}
                                <strong className="text-text font-medium">
                                  {formatNumber(item.deficitFraction * 100, language)}%
                                </strong>
                              </span>
                              <span>
                                {t.simulator.severity}:{' '}
                                <strong className="text-text font-medium">
                                  {formatNumber(item.severity, language, 1)}
                                </strong>
                              </span>
                            </div>
                            {item.note && (
                              <p className="text-[11px] text-text-secondary line-clamp-2">
                                {item.note}
                              </p>
                            )}
                          </div>
                        ))}
                      </div>
                    </motion.div>
                  ),
              )}
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
