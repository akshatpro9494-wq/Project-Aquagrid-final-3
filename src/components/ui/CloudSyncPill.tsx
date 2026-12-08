import { Cloud, CloudOff, HardDrive } from 'lucide-react';
import { useAppStore } from '../../app/store';
import { getDictionary } from '../../i18n';
import { isFirebaseConfigured } from '../../lib/firebase';

interface CloudSyncPillProps {
  className?: string;
}

/**
 * Quiet, accessible sync-status indicator showing whether records are currently
 * synced via Cloud Firestore or stored locally on this device.
 */
export function CloudSyncPill({ className = '' }: CloudSyncPillProps) {
  const language = useAppStore((s) => s.language);
  const auth = useAppStore((s) => s.auth);
  const cloudSyncState = useAppStore((s) => s.cloudSyncState);
  const t = getDictionary(language);

  const isSignedIn = auth.status === 'authenticated' && auth.user !== null;
  const isSynced = isFirebaseConfigured && isSignedIn && cloudSyncState === 'synced';
  const isPublicFeedOnly = isFirebaseConfigured && !isSignedIn && cloudSyncState === 'synced';
  const isOffline = isFirebaseConfigured && cloudSyncState === 'offline';

  if (isSynced) {
    return (
      <span
        className={`inline-flex items-center gap-1.5 rounded-full border border-status-restored/30 bg-status-restored-bg px-2.5 py-1 text-[11px] font-medium text-status-restored whitespace-nowrap ${className}`}
      >
        <Cloud className="h-3 w-3 shrink-0" aria-hidden="true" />
        <span>{t.cloud.synced}</span>
      </span>
    );
  }

  if (isOffline) {
    return (
      <span
        className={`inline-flex items-center gap-1.5 rounded-full border border-status-unconfirmed/30 bg-status-unconfirmed-bg px-2.5 py-1 text-[11px] font-medium text-status-unconfirmed whitespace-nowrap ${className}`}
      >
        <CloudOff className="h-3 w-3 shrink-0" aria-hidden="true" />
        <span>{t.cloud.offlineFallback}</span>
      </span>
    );
  }

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border border-hairline bg-surface/80 px-2.5 py-1 text-[11px] font-medium text-text-secondary whitespace-nowrap ${className}`}
      title={isPublicFeedOnly ? t.cloud.publicFeedHint : t.cloud.localHint}
    >
      <HardDrive className="h-3 w-3 shrink-0" aria-hidden="true" />
      <span>{isPublicFeedOnly ? t.cloud.publicFeed : t.cloud.local}</span>
    </span>
  );
}
