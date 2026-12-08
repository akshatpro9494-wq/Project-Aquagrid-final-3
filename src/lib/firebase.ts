import { getApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import { getAuth, type Auth } from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  type Firestore,
} from 'firebase/firestore';

interface AppletFirebaseConfig {
  apiKey?: string;
  authDomain?: string;
  projectId?: string;
  storageBucket?: string;
  messagingSenderId?: string;
  appId?: string;
  firestoreDatabaseId?: string;
}

/**
 * Optionally loads the AI Studio provisioned `firebase-applet-config.json` when present
 * at repository root, without failing external builds (e.g. Vercel) where it is absent.
 */
const appletConfigModules = import.meta.glob('../../firebase-applet-config.json', {
  eager: true,
  import: 'default',
}) as Record<string, AppletFirebaseConfig | undefined>;

const provisionedConfig: AppletFirebaseConfig =
  Object.values(appletConfigModules)[0] ?? {};

const envApiKey = import.meta.env.VITE_FIREBASE_API_KEY?.trim();
const envAuthDomain = import.meta.env.VITE_FIREBASE_AUTH_DOMAIN?.trim();
const envProjectId = import.meta.env.VITE_FIREBASE_PROJECT_ID?.trim();
const envStorageBucket = import.meta.env.VITE_FIREBASE_STORAGE_BUCKET?.trim();
const envMessagingSenderId = import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID?.trim();
const envAppId = import.meta.env.VITE_FIREBASE_APP_ID?.trim();
const envDatabaseId = import.meta.env.VITE_FIREBASE_DATABASE_ID?.trim();

const useEnvConfig = Boolean(envApiKey && envAuthDomain && envProjectId && envAppId);

const firebaseConfig = useEnvConfig
  ? {
      apiKey: envApiKey!,
      authDomain: envAuthDomain!,
      projectId: envProjectId!,
      storageBucket: envStorageBucket || '',
      messagingSenderId: envMessagingSenderId || '',
      appId: envAppId!,
    }
  : {
      apiKey: provisionedConfig.apiKey?.trim() || '',
      authDomain: provisionedConfig.authDomain?.trim() || '',
      projectId: provisionedConfig.projectId?.trim() || '',
      storageBucket: provisionedConfig.storageBucket?.trim() || '',
      messagingSenderId: provisionedConfig.messagingSenderId?.trim() || '',
      appId: provisionedConfig.appId?.trim() || '',
    };

const firestoreDatabaseId = useEnvConfig
  ? envDatabaseId || undefined
  : provisionedConfig.firestoreDatabaseId?.trim() || undefined;

const isPlaceholderProject = firebaseConfig.projectId === 'remixed-project-id';

/**
 * True when valid Firebase credentials are configured either via `VITE_FIREBASE_*`
 * or `firebase-applet-config.json`. Never throws when empty so Demo Mode + localStorage
 * continue functioning with zero errors.
 */
export const isFirebaseConfigured: boolean = Boolean(
  firebaseConfig.apiKey &&
    firebaseConfig.authDomain &&
    firebaseConfig.projectId &&
    firebaseConfig.appId &&
    !isPlaceholderProject,
);

let firebaseApp: FirebaseApp | null = null;
let authInstance: Auth | null = null;
let dbInstance: Firestore | null = null;

if (isFirebaseConfigured) {
  try {
    firebaseApp = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
    authInstance = getAuth(firebaseApp);

    // Initialize Cloud Firestore with multi-tab offline persistence, falling back cleanly.
    try {
      const settings =
        typeof window !== 'undefined'
          ? {
              localCache: persistentLocalCache({
                tabManager: persistentMultipleTabManager(),
              }),
            }
          : {};
      dbInstance = firestoreDatabaseId
        ? initializeFirestore(firebaseApp, settings, firestoreDatabaseId)
        : initializeFirestore(firebaseApp, settings);
    } catch {
      dbInstance = firestoreDatabaseId
        ? getFirestore(firebaseApp, firestoreDatabaseId)
        : getFirestore(firebaseApp);
    }
  } catch {
    firebaseApp = null;
    authInstance = null;
    dbInstance = null;
  }
}

export { firebaseApp, firestoreDatabaseId };
export const auth: Auth | null = authInstance;
export const db: Firestore | null = dbInstance;

let connectionProbeStarted = false;

/**
 * Lightweight startup probe verifying Firestore server reachability.
 * Only flags configuration issues when the SDK reports `'the client is offline'`.
 */
export async function testFirestoreConnection(): Promise<'online' | 'offline' | 'unconfigured'> {
  if (!dbInstance || typeof window === 'undefined') return 'unconfigured';
  if (connectionProbeStarted) return navigator.onLine ? 'online' : 'offline';
  connectionProbeStarted = true;
  try {
    await getDocFromServer(doc(dbInstance, 'test', 'connection'));
    return 'online';
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message.toLowerCase().includes('the client is offline')) {
      console.warn('[AquaGrid Firebase] Firestore client is offline — using local cache / localStorage fallback.');
      return 'offline';
    }
    // Permission denied means server responded cleanly.
    return 'online';
  }
}
