import { useState, type FormEvent } from 'react';
import { Bookmark, FolderOpen, Save, Trash2 } from 'lucide-react';
import { useAppStore } from '../../app/store';
import { CloudSyncPill } from '../../components/ui/CloudSyncPill';
import { GlassButton } from '../../components/ui/GlassButton';
import { ProvenanceBadge } from '../../components/ui/ProvenanceBadge';
import { showToast } from '../../components/ui/Toast';
import { ReactiveGlassSurface } from '../../components/ui/useReactiveGlass';
import { getDictionary } from '../../i18n';
import { formatDateTime } from '../../utils/format';

interface SavedScenariosBarProps {
  kind: 'simulator' | 'allocation';
}

export function SavedScenariosBar({ kind }: SavedScenariosBarProps) {
  const language = useAppStore((s) => s.language);
  const auth = useAppStore((s) => s.auth);
  const openAuthModal = useAppStore((s) => s.openAuthModal);
  const savedScenarios = useAppStore((s) => s.savedScenarios);
  const saveCurrentScenario = useAppStore((s) => s.saveCurrentScenario);
  const loadSavedScenario = useAppStore((s) => s.loadSavedScenario);
  const deleteSavedScenario = useAppStore((s) => s.deleteSavedScenario);

  const [name, setName] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const t = getDictionary(language);

  const isSignedIn = auth.status === 'authenticated' && auth.user !== null;

  const handleSave = (event: FormEvent) => {
    event.preventDefault();
    const created = saveCurrentScenario(name, kind);
    if (!created) return;
    setName('');
    setSelectedId(created.id);
    showToast(t.cloud.scenarioSaved, 'success');
  };

  const handleLoad = () => {
    if (!selectedId) return;
    if (loadSavedScenario(selectedId)) {
      showToast(t.cloud.scenarioLoaded, 'info');
    }
  };

  const handleDelete = (id: string) => {
    deleteSavedScenario(id);
    if (selectedId === id) setSelectedId('');
    showToast(t.cloud.scenarioDeleted, 'info');
  };

  return (
    <ReactiveGlassSurface
      tilt={false}
      className="rounded-[var(--radius-xl)] p-4 sm:p-5 space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Bookmark className="h-4 w-4 text-accent" aria-hidden="true" />
          <h2 className="text-sm font-semibold text-text">{t.cloud.savedScenariosTitle}</h2>
          <ProvenanceBadge provenance="USER_ENTERED" language={language} />
        </div>
        <div className="flex items-center gap-2">
          <CloudSyncPill />
          {!isSignedIn && (
            <button
              type="button"
              onClick={openAuthModal}
              className="text-xs font-medium text-accent hover:underline cursor-pointer whitespace-nowrap"
            >
              {t.cloud.signInToSync}
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-center">
        <form onSubmit={handleSave} className="lg:col-span-6 flex items-center gap-2">
          <label htmlFor={`save-scenario-${kind}`} className="sr-only">
            {t.cloud.scenarioNameLabel}
          </label>
          <input
            id={`save-scenario-${kind}`}
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={100}
            placeholder={t.cloud.scenarioNamePlaceholder}
            className="min-w-0 flex-1 rounded-xl border border-hairline bg-bg/80 px-3 py-2 text-xs sm:text-sm text-text placeholder:text-text-secondary focus:border-accent"
          />
          <GlassButton
            type="submit"
            variant="primary"
            size="sm"
            disabled={name.trim().length === 0}
          >
            <Save className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t.cloud.saveScenarioBtn}</span>
          </GlassButton>
        </form>

        <div className="lg:col-span-6 flex items-center gap-2">
          <label htmlFor={`load-scenario-${kind}`} className="sr-only">
            {t.cloud.loadScenarioLabel}
          </label>
          <select
            id={`load-scenario-${kind}`}
            value={selectedId}
            onChange={(e) => setSelectedId(e.target.value)}
            disabled={savedScenarios.length === 0}
            className="min-w-0 flex-1 rounded-xl border border-hairline bg-bg/80 px-3 py-2 text-xs sm:text-sm text-text disabled:opacity-60"
          >
            <option value="">
              {savedScenarios.length === 0
                ? t.cloud.noSavedScenarios
                : `${t.cloud.selectScenario} (${savedScenarios.length})`}
            </option>
            {savedScenarios.map((sc) => (
              <option key={sc.id} value={sc.id}>
                {sc.name} · {formatDateTime(sc.updatedAt, language)}
              </option>
            ))}
          </select>
          <GlassButton
            type="button"
            variant="subtle"
            size="sm"
            disabled={!selectedId}
            onClick={handleLoad}
          >
            <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t.cloud.loadBtn}</span>
          </GlassButton>
          {selectedId && (
            <button
              type="button"
              onClick={() => handleDelete(selectedId)}
              aria-label={t.cloud.deleteScenario}
              title={t.cloud.deleteScenario}
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-hairline bg-bg/70 text-text-secondary hover:text-status-reported hover:border-status-reported/40 transition-colors cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
    </ReactiveGlassSurface>
  );
}
