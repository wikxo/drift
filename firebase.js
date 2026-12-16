import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  initializeAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  browserLocalPersistence,
  browserSessionPersistence,
  inMemoryPersistence,
  browserPopupRedirectResolver
} from 'firebase/auth';
import {
  getFirestore,
  collection,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  writeBatch,
  query,
  where,
  limit,
  onSnapshot,
  serverTimestamp
} from 'firebase/firestore';
import firebaseConfig from './firebase-applet-config.json';
import {
  VALID_CARS,
  buildEntryDocId,
  sanitizeOnlineEntry,
  validateOnlinePayload,
  mergePersonalBest
} from './leaderboard.js';

export const ADMIN_EMAIL = 'ekulhuang@gmail.com';
export const LEADERBOARD_COLLECTION = 'leaderboardEntries';

export const OperationType = Object.freeze({
  CREATE: 'create',
  UPDATE: 'update',
  DELETE: 'delete',
  LIST: 'list',
  GET: 'get',
  WRITE: 'write'
});

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);

function initResilientAuth(firebaseApp) {
  if (typeof window === 'undefined') return getAuth(firebaseApp);
  try {
    return initializeAuth(firebaseApp, {
      persistence: [
        browserLocalPersistence,
        browserSessionPersistence,
        inMemoryPersistence
      ],
      popupRedirectResolver: browserPopupRedirectResolver
    });
  } catch {
    return getAuth(firebaseApp);
  }
}

export const auth = initResilientAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export { formatAuthError } from './leaderboard.js';

export function handleFirestoreError(error, operationType, path) {
  const errInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid ?? null,
      email: auth.currentUser?.email ?? null,
      emailVerified: auth.currentUser?.emailVerified ?? null,
      isAnonymous: auth.currentUser?.isAnonymous ?? null,
      tenantId: auth.currentUser?.tenantId ?? null,
      providerInfo: auth.currentUser?.providerData?.map((provider) => ({
        providerId: provider.providerId,
        email: provider.email
      })) || []
    },
    operationType,
    path
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

if (typeof window !== 'undefined') {
  testConnection();
}

export function isCurrentUserAdmin(user) {
  return Boolean(
    user &&
    user.emailVerified === true &&
    typeof user.email === 'string' &&
    user.email.toLowerCase() === ADMIN_EMAIL
  );
}

export function signInWithGoogle() {
  return signInWithPopup(auth, googleProvider, browserPopupRedirectResolver);
}

export async function signOutUser() {
  return signOut(auth);
}

export function subscribeToAuth(callback) {
  return onAuthStateChanged(auth, callback);
}

export function subscribeToCourseLeaderboard(courseId, onEntries, onError) {
  const path = LEADERBOARD_COLLECTION;
  const q = query(
    collection(db, path),
    where('isPublic', '==', true),
    where('courseId', '==', courseId),
    limit(100)
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const entries = [];
      snapshot.forEach((docSnap) => {
        const clean = sanitizeOnlineEntry({ id: docSnap.id, ...docSnap.data() }, docSnap.id);
        if (clean) entries.push(clean);
      });
      onEntries(entries);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        if (onError) onError(wrapped);
      }
    }
  );
}

export async function submitOnlineLeaderboardRun({ user, courseId, carKey, time, driftScore, weather, driverName }) {
  if (!user || !user.uid || user.emailVerified !== true) {
    throw new Error('Verified Google sign-in is required to post online leaderboard times.');
  }

  const entryId = buildEntryDocId(user.uid, courseId, carKey);
  const docPath = `${LEADERBOARD_COLLECTION}/${entryId}`;
  const docRef = doc(db, LEADERBOARD_COLLECTION, entryId);

  let existingEntry = null;
  try {
    const snap = await getDoc(docRef);
    if (snap.exists()) {
      existingEntry = sanitizeOnlineEntry({ id: snap.id, ...snap.data() }, snap.id);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, docPath);
  }

  const merged = mergePersonalBest(existingEntry, { time, driftScore, weather, driverName });
  const payloadCheck = validateOnlinePayload({
    ownerId: user.uid,
    courseId,
    carKey,
    driverName: merged.nextDriverName,
    time: merged.nextTime,
    driftScore: merged.nextDrift,
    weather: merged.nextWeather,
    isPublic: true
  });
  if (!payloadCheck.valid) {
    throw new Error(`Invalid leaderboard payload: ${payloadCheck.reason}`);
  }

  if (!merged.shouldWrite) {
    return {
      saved: false,
      improvedTime: false,
      improvedDrift: false,
      entryId,
      bestTime: merged.nextTime,
      bestDrift: merged.nextDrift
    };
  }

  if (merged.isCreate) {
    try {
      await setDoc(docRef, {
        ownerId: user.uid,
        courseId,
        carKey,
        driverName: merged.nextDriverName,
        time: merged.nextTime,
        driftScore: merged.nextDrift,
        weather: merged.nextWeather,
        isPublic: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, docPath);
    }
  } else {
    try {
      await updateDoc(docRef, {
        driverName: merged.nextDriverName,
        time: merged.nextTime,
        driftScore: merged.nextDrift,
        weather: merged.nextWeather,
        updatedAt: serverTimestamp()
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, docPath);
    }
  }

  return {
    saved: true,
    improvedTime: merged.improvedTime,
    improvedDrift: merged.improvedDrift,
    entryId,
    bestTime: merged.nextTime,
    bestDrift: merged.nextDrift
  };
}

export async function deleteUserCourseEntries(user, courseId, carKeys = VALID_CARS) {
  if (!user || !user.uid) return 0;
  let deleted = 0;
  for (const carKey of carKeys) {
    const entryId = buildEntryDocId(user.uid, courseId, carKey);
    const docPath = `${LEADERBOARD_COLLECTION}/${entryId}`;
    const docRef = doc(db, LEADERBOARD_COLLECTION, entryId);
    try {
      const snap = await getDoc(docRef);
      if (snap.exists()) {
        await deleteDoc(docRef);
        deleted++;
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, docPath);
    }
  }
  return deleted;
}

export async function adminResetCourseLeaderboard(courseId) {
  const path = LEADERBOARD_COLLECTION;
  const q = query(
    collection(db, path),
    where('isPublic', '==', true),
    where('courseId', '==', courseId),
    limit(100)
  );
  let snap;
  try {
    snap = await getDocs(q);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }

  if (!snap || snap.empty) return 0;
  const batch = writeBatch(db);
  snap.forEach((docSnap) => batch.delete(docSnap.ref));
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
  return snap.size;
}
