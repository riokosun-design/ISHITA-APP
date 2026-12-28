import { initializeApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  browserLocalPersistence,
  getAuth,
  setPersistence,
} from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  type Firestore,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);

const DATABASE_ID = firebaseConfig.firestoreDatabaseId;

export function getPublicFirestoreDocResourceName(docPath: string): string {
  const clean = docPath.replace(/^\/+/, '');
  return `projects/${firebaseConfig.projectId}/databases/${DATABASE_ID}/documents/${clean}`;
}

export function getPublicFirestoreBatchGetRestUrl(): string {
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseConfig.projectId)}/databases/${encodeURIComponent(DATABASE_ID)}/documents:batchGet`;
}

export function getPublicFirestoreDocRestUrl(docPath: string): string {
  const clean = docPath.replace(/^\/+/, '');
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseConfig.projectId)}/databases/${encodeURIComponent(DATABASE_ID)}/documents/${clean}`;
}

function createFirestoreInstance(): Firestore {
  try {
    // Buffering proxies in preview iframes and mobile carriers abort CI=0 streaming XHRs
    // (causing net::ERR_ABORTED and exceeding OnlineStateTracker's 10s timer).
    // Forcing long-polling (CI=1) with a steady 20s idle poll connects cleanly on the first attempt.
    return initializeFirestore(
      app,
      {
        experimentalForceLongPolling: true,
        experimentalLongPollingOptions: {
          timeoutSeconds: 20,
        },
        ignoreUndefinedProperties: true,
      },
      DATABASE_ID,
    );
  } catch {
    return getFirestore(app, DATABASE_ID);
  }
}

export const db = createFirestoreInstance();
export const auth = getAuth(app);
if (typeof window !== 'undefined') {
  void setPersistence(auth, browserLocalPersistence).catch(() => {});
}
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

let connectionCheckInFlight = false;
let connectionCheckSucceeded = false;

async function prewarmFirestoreSocket(timeoutMs = 5000): Promise<boolean> {
  if (typeof fetch !== 'function') return true;
  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => controller.abort(), timeoutMs);
  try {
    // Stateless batchGet probe to publicly readable appConfig/companion returns HTTP 200 even when doc is missing.
    // Pre-warms DNS/TCP/TLS/HTTP2 so WebChannel Listen connects instantly without red 404 console errors.
    const resp = await fetch(getPublicFirestoreBatchGetRestUrl(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        documents: [getPublicFirestoreDocResourceName('appConfig/companion')],
      }),
      signal: controller.signal,
    });
    return resp.status === 200 || resp.status === 404 || resp.status === 403;
  } catch {
    return false;
  } finally {
    globalThis.clearTimeout(timer);
  }
}

async function testConnection() {
  if (connectionCheckInFlight || connectionCheckSucceeded) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return;
  }
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
    return;
  }
  connectionCheckInFlight = true;
  try {
    const reachable = await prewarmFirestoreSocket(5000);
    if (!reachable) {
      if (typeof window !== 'undefined') {
        window.addEventListener('online', () => {
          void testConnection();
        }, { once: true });
      }
      return;
    }
    // Only open a WebChannel Listen stream once the user is actually signed in,
    // keeping unauthenticated boot fast and free of unnecessary Listen channel timeouts.
    if (!auth.currentUser) {
      connectionCheckSucceeded = true;
      return;
    }
    await getDocFromServer(doc(db, 'appConfig', 'companion'));
    connectionCheckSucceeded = true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.warn('Firestore is currently operating in offline mode; waiting to reconnect.');
      if (typeof window !== 'undefined') {
        window.addEventListener('online', () => {
          void testConnection();
        }, { once: true });
      }
    }
  } finally {
    connectionCheckInFlight = false;
  }
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  const scheduleCheck = () => {
    if (connectionCheckSucceeded) return;
    if (document.visibilityState !== 'visible' || navigator.onLine === false) {
      return;
    }
    const run = () => {
      void testConnection();
    };
    if ('requestIdleCallback' in window) {
      (window as Window & { requestIdleCallback: (cb: () => void, opts?: { timeout: number }) => number }).requestIdleCallback(run, { timeout: 2500 });
    } else {
      globalThis.setTimeout(run, 1200);
    }
  };
  if (document.readyState === 'complete') {
    scheduleCheck();
  } else {
    window.addEventListener('load', scheduleCheck, { once: true });
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') scheduleCheck();
  });
} else {
  void testConnection();
}

