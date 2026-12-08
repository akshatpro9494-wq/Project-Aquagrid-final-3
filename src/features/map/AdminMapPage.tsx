import { lazy, Suspense, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Box, Map as MapIcon } from 'lucide-react';
import { selectSimulationResult, useAppStore } from '../../app/store';
import { SceneFallback } from '../../components/three/SceneFallback';
import { DataLoadingState } from '../../components/ui/DataLoadingState';
import { ErrorBoundary } from '../../components/ui/ErrorBoundary';
import { showToast } from '../../components/ui/Toast';
import { getDictionary } from '../../i18n';
import { JabalpurMap } from './JabalpurMap';

const Cascade3DScene = lazy(() => import('../../components/three/Cascade3DScene'));

export function AdminMapPage() {
  const [params] = useSearchParams();
  const selectId = params.get('select');
  const data = useAppStore((s) => s.data);
  const language = useAppStore((s) => s.language);
  const sidebarExpanded = useAppStore((s) => s.sidebarExpanded);
  const scenario = useAppStore((s) => s.scenario);
  const referenceNowIso = useAppStore((s) => s.referenceNowIso);
  const togglePlantFailure = useAppStore((s) => s.togglePlantFailure);
  const toggleTankFailure = useAppStore((s) => s.toggleTankFailure);

  const [viewMode, setViewMode] = useState<'map' | 'twin'>('map');
  const t = getDictionary(language);

  const hasActiveSim =
    scenario.failedPlantIds.length > 0 ||
    scenario.failedTankIds.length > 0 ||
    scenario.cutEdgeIds.length > 0 ||
    Object.keys(scenario.plantCapacityFactors ?? {}).length > 0;

  const sim = useMemo(() => {
    if (!data) return null;
    return selectSimulationResult({ data, scenario, referenceNowIso });
  }, [data, scenario, referenceNowIso]);

  const leftPad = sidebarExpanded ? 'md:pl-[284px]' : 'md:pl-[100px]';

  return (
    <div className="relative h-dvh w-full overflow-hidden">
      {/* Floating top-center Liquid Glass switcher between Jabalpur Map & 3D Digital Twin */}
      <div className="fixed left-1/2 top-3 z-30 -translate-x-1/2 hidden sm:flex">
        <div className="liquid-glass inline-flex items-center gap-1 rounded-full p-1 text-[11px] font-medium">
          <button
            type="button"
            onClick={() => setViewMode('map')}
            aria-pressed={viewMode === 'map'}
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 transition-colors cursor-pointer ${
              viewMode === 'map'
                ? 'bg-accent text-white shadow-xs'
                : 'text-text hover:bg-text/8'
            }`}
          >
            <MapIcon className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t.three.viewMap}</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode('twin')}
            aria-pressed={viewMode === 'twin'}
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 transition-colors cursor-pointer ${
              viewMode === 'twin'
                ? 'bg-accent text-white shadow-xs'
                : 'text-text hover:bg-text/8'
            }`}
          >
            <Box className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t.three.view3dTwin}</span>
          </button>
        </div>
      </div>

      {viewMode === 'map' ? (
        <JabalpurMap
          mode="admin"
          initialSelectedId={selectId}
          simulatedCascade={hasActiveSim ? (sim?.cascade ?? null) : null}
          simulatedNodeStatuses={hasActiveSim ? sim?.simulatedNodeStatuses : undefined}
        />
      ) : !data || !sim ? (
        <DataLoadingState variant="map" />
      ) : (
        <div className={`h-full w-full p-3 pt-16 pb-24 md:pb-3 md:pt-16 ${leftPad}`}>
          <h1 className="sr-only">{t.three.cascadeTitle}</h1>
          <ErrorBoundary>
            <Suspense fallback={<SceneFallback className="h-full" />}>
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
                className="h-full w-full"
              />
            </Suspense>
          </ErrorBoundary>
        </div>
      )}
    </div>
  );
}
