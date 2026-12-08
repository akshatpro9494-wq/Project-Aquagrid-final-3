import { useEffect, useState } from 'react';
import { WifiOff } from 'lucide-react';
import { useAppStore } from '../../app/store';
import { getDictionary } from '../../i18n';

interface OfflineBannerProps {
  compact?: boolean;
}

export function OfflineBanner({ compact = false }: OfflineBannerProps) {
  const language = useAppStore((s) => s.language);
  const t = getDictionary(language);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  if (isOnline) return null;

  if (compact) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="no-print pointer-events-auto inline-flex items-center gap-2 rounded-full border border-status-unconfirmed/40 bg-surface/95 px-3.5 py-1.5 text-xs font-medium text-text shadow-sm backdrop-blur-md"
      >
        <WifiOff className="h-3.5 w-3.5 shrink-0 text-status-unconfirmed" aria-hidden="true" />
        <span>{t.offline.bannerTitle}</span>
      </div>
    );
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="no-print flex items-start gap-3 rounded-2xl border border-status-unconfirmed/35 bg-status-unconfirmed/10 px-4 py-3 text-sm text-text"
    >
      <WifiOff
        className="mt-0.5 h-4 w-4 shrink-0 text-status-unconfirmed"
        aria-hidden="true"
      />
      <div className="min-w-0 space-y-0.5">
        <p className="font-semibold leading-snug">{t.offline.bannerTitle}</p>
        <p className="text-xs leading-relaxed text-text-secondary">{t.offline.bannerBody}</p>
      </div>
    </div>
  );
}
