import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import { doc, getDocFromServer, getFirestore, initializeFirestore } from 'firebase/firestore';
import type { Firestore } from 'firebase/firestore';
import bundledConfig from '../../firebase-applet-config.json';

const env = import.meta.env;

const customProjectId = (env.VITE_FIREBASE_PROJECT_ID as string) || '';
const usingCustomProject = Boolean(customProjectId && customProjectId !== bundledConfig.projectId);

const firebaseConfig = {
  apiKey: (env.VITE_FIREBASE_API_KEY as string) || bundledConfig.apiKey,
  authDomain: (env.VITE_FIREBASE_AUTH_DOMAIN as string) || bundledConfig.authDomain,
  projectId: customProjectId || bundledConfig.projectId,
  storageBucket: (env.VITE_FIREBASE_STORAGE_BUCKET as string) || bundledConfig.storageBucket,
  messagingSenderId:
    (env.VITE_FIREBASE_MESSAGING_SENDER_ID as string) || bundledConfig.messagingSenderId,
  appId: (env.VITE_FIREBASE_APP_ID as string) || bundledConfig.appId,
};

const firestoreDatabaseId =
  (env.VITE_FIREBASE_DATABASE_ID as string) ||
  (usingCustomProject ? undefined : bundledConfig.firestoreDatabaseId);

export const MASTER_OWNER_EMAIL = (
  (env.VITE_OWNER_EMAIL as string) || 'hirus8794@gmail.com'
)
  .trim()
  .toLowerCase();

export const DEFAULT_PAYHERE_MERCHANT_ID = (
  (env.VITE_PAYHERE_MERCHANT_ID as string) || ''
).trim();

const app = initializeApp(firebaseConfig);

function createFirestoreInstance(): Firestore {
  try {
    return firestoreDatabaseId
      ? initializeFirestore(app, { experimentalForceLongPolling: true }, firestoreDatabaseId)
      : initializeFirestore(app, { experimentalForceLongPolling: true });
  } catch {
    return firestoreDatabaseId ? getFirestore(app, firestoreDatabaseId) : getFirestore(app);
  }
}

export const db = createFirestoreInstance();
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();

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
  path: string | null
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

async function testConnection() {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return;
  }
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.warn('Firestore operating in offline/local preview fallback mode.');
    }
  }
}

testConnection();
