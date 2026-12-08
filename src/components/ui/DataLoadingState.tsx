import { RefreshCw } from 'lucide-react';
import { useAppStore } from '../../app/store';
import { getDictionary } from '../../i18n';
import { GlassButton } from './GlassButton';
import { PageSkeleton } from './Skeleton';

interface DataLoadingStateProps {
  variant?: 'default' | 'map' | 'analytics';
}

export function DataLoadingState({ variant = 'default' }: DataLoadingStateProps) {
  const { dataStatus, dataError, loadData, language } = useAppStore();
  const t = getDictionary(language);

  if (dataStatus === 'error') {
    return (
      <div
        role="alert"
        className="rounded-[var(--radius-lg)] border border-status-reported/35 bg-surface p-6 text-center space-y-3"
      >
        <p className="text-sm font-semibold text-status-reported">{t.app.loadError}</p>
        {dataError && <p className="text-xs text-text-secondary">{dataError}</p>}
        <GlassButton variant="primary" size="sm" onClick={() => void loadData()}>
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{t.app.retry}</span>
        </GlassButton>
      </div>
    );
  }

  return (
    <div aria-label={t.app.loading}>
      <PageSkeleton variant={variant} />
    </div>
  );
}
