import { ClockAlert } from 'lucide-react';
import { useAppStore } from '../../app/store';
import { getDictionary } from '../../i18n';
import { formatDateTime } from '../../utils/format';

interface StaleDataBannerProps {
  floating?: boolean;
  className?: string;
}

/**
 * Automatically displayed whenever `meta.lastSuccessfulRefresh` is older than 36 hours.
 */
export function StaleDataBanner({ floating = false, className = '' }: StaleDataBannerProps) {
  const isDataStale = useAppStore((s) => s.isDataStale);
  const data = useAppStore((s) => s.data);
  const language = useAppStore((s) => s.language);

  if (!isDataStale || !data) {
    return null;
  }

  const t = getDictionary(language);

  return (
    <div
      role="status"
      className={`flex flex-wrap items-center gap-2.5 rounded-[var(--radius-md)] border border-status-unconfirmed/40 px-3.5 py-2.5 text-xs ${
        floating
          ? 'bg-glass-fill-strong backdrop-blur-md shadow-sm'
          : 'bg-status-unconfirmed-bg/70'
      } ${className}`}
    >
      <ClockAlert
        className="h-4 w-4 shrink-0 text-status-unconfirmed"
        aria-hidden="true"
      />
      <div className="min-w-0 flex-1 text-text">
        <span className="font-semibold text-status-unconfirmed">{t.stale.title}:</span>{' '}
        <span className="text-text-secondary">{t.stale.body}</span>
      </div>
      <span className="tabular-nums text-[11px] font-medium text-text shrink-0">
        {t.stale.lastChecked}: {formatDateTime(data.meta.lastSuccessfulRefresh, language)}
      </span>
    </div>
  );
}
