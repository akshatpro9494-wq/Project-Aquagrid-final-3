import { useEffect, type ReactNode } from 'react';
import { MotionConfig } from 'motion/react';
import { ErrorBoundary } from '../components/ui/ErrorBoundary';
import { subscribeToAuthState } from '../features/auth/authService';
import { isFirebaseConfigured, testFirestoreConnection } from '../lib/firebase';
import {
  subscribeCitizenReports,
  subscribeSavedScenarios,
  subscribeUserProfile,
  subscribeUserWaterDiary,
} from '../lib/firestoreSync';
import { useAppStore } from './store';

interface AppProvidersProps {
  children: ReactNode;
}

export function AppProviders({ children }: AppProvidersProps) {
  const theme = useAppStore((s) => s.theme);
  const language = useAppStore((s) => s.language);
  const dataStatus = useAppStore((s) => s.dataStatus);
  const authStatus = useAppStore((s) => s.auth.status);
  const authUid = useAppStore((s) => s.auth.user?.uid ?? null);
  const loadData = useAppStore((s) => s.loadData);
  const setAuthState = useAppStore((s) => s.setAuthState);
  const setCloudSyncState = useAppStore((s) => s.setCloudSyncState);
  const hydrateCloudCitizenReports = useAppStore((s) => s.hydrateCloudCitizenReports);
  const hydrateCloudWaterDiary = useAppStore((s) => s.hydrateCloudWaterDiary);
  const hydrateCloudUserProfile = useAppStore((s) => s.hydrateCloudUserProfile);
  const hydrateCloudSavedScenarios = useAppStore((s) => s.hydrateCloudSavedScenarios);
  const reloadWaterDiary = useAppStore((s) => s.reloadWaterDiary);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  useEffect(() => {
    document.documentElement.setAttribute('lang', language);
  }, [language]);

  useEffect(() => {
    if (dataStatus === 'idle') {
      void loadData();
    }
  }, [dataStatus, loadData]);

  // 1. Startup Firebase connection probe & live Auth state listener
  useEffect(() => {
    if (!isFirebaseConfigured) {
      setCloudSyncState('local');
      return;
    }

    void testFirestoreConnection().then((status) => {
      if (status === 'offline') {
        setCloudSyncState('offline');
      }
    });

    const unsubscribe = subscribeToAuthState((user) => {
      if (user) {
        setAuthState('authenticated', user);
      } else {
        const currentShellMode = useAppStore.getState().authShell.mode;
        if (currentShellMode === 'demo') {
          setAuthState('demo', null);
        } else {
          setAuthState('guest', null);
        }
      }
    });
    return unsubscribe;
  }, [setAuthState, setCloudSyncState]);

  // 2. Public cross-device citizen_reports real-time feed (bounded to 200 docs, zero PII)
  useEffect(() => {
    if (!isFirebaseConfigured) return;
    const unsubscribe = subscribeCitizenReports(
      (reports, authorNames) => {
        hydrateCloudCitizenReports(reports, authorNames);
      },
      (syncState) => {
        setCloudSyncState(syncState);
      },
    );
    return unsubscribe;
  }, [hydrateCloudCitizenReports, setCloudSyncState]);

  // 3. Private per-user Firestore listeners (gated strictly on authenticated uid)
  useEffect(() => {
    if (!isFirebaseConfigured || authStatus !== 'authenticated' || !authUid) {
      if (authStatus === 'guest' || authStatus === 'demo') {
        reloadWaterDiary();
      }
      return;
    }

    const unsubDiary = subscribeUserWaterDiary(authUid, (entries) => {
      hydrateCloudWaterDiary(entries);
    });
    const unsubProfile = subscribeUserProfile(authUid, (profile) => {
      if (profile) {
        hydrateCloudUserProfile(profile);
      }
    });
    const unsubScenarios = subscribeSavedScenarios(authUid, (scenarios) => {
      hydrateCloudSavedScenarios(scenarios);
    });

    return () => {
      unsubDiary();
      unsubProfile();
      unsubScenarios();
    };
  }, [
    authStatus,
    authUid,
    hydrateCloudWaterDiary,
    hydrateCloudUserProfile,
    hydrateCloudSavedScenarios,
    reloadWaterDiary,
  ]);

  return (
    <MotionConfig reducedMotion="user">
      <ErrorBoundary>{children}</ErrorBoundary>
    </MotionConfig>
  );
}
