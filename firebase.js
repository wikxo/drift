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
  buildCourseGhostDocId,
  sanitizeDriverName,
  sanitizeOnlineEntry,
  validateOnlinePayload,
  mergePersonalBest,
  encodeCompactGhost,
  decodeCompactGhost,
  validateCourseGhostPayload,
  encodeRunReplayFrames,
  decodeRunReplayFrames,
  validateRunReplayPayload
} from './leaderboard.js';

export const ADMIN_EMAIL = 'ekulhuang@gmail.com';
export const LEADERBOARD_COLLECTION = 'leaderboardEntries';
export const COURSE_GHOSTS_COLLECTION = 'courseGhosts';
export const RUN_REPLAYS_COLLECTION = 'runReplays';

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
    const replayRef = doc(db, RUN_REPLAYS_COLLECTION, entryId);
    try {
      const rSnap = await getDoc(replayRef);
      if (rSnap.exists()) {
        await deleteDoc(replayRef);
      }
    } catch {}
  }
  return deleted;
}

export async function fetchCourseWorldRecordGhost(courseId, carKey) {
  const ghostId = buildCourseGhostDocId(courseId, carKey);
  const docPath = `${COURSE_GHOSTS_COLLECTION}/${ghostId}`;
  const docRef = doc(db, COURSE_GHOSTS_COLLECTION, ghostId);
  try {
    const snap = await getDoc(docRef);
    if (!snap.exists()) return null;
    const data = snap.data();
    if (!data || data.isPublic !== true) return null;
    const frames = decodeCompactGhost(data.ghostData);
    if (!frames || frames.length < 2) return null;
    const time = Number(data.time);
    const stride = Math.round(Number(data.stride));
    if (!Number.isFinite(time) || time <= 0.5 || !Number.isInteger(stride) || stride < 2) return null;
    return {
      id: snap.id,
      ownerId: typeof data.ownerId === 'string' ? data.ownerId : null,
      courseId,
      carKey,
      driverName: sanitizeDriverName(data.driverName, 'WR'),
      time: Math.round(time * 1000) / 1000,
      weather: data.weather === 'RAIN' ? 'RAIN' : 'DRY',
      stride,
      frames
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, docPath);
    return null;
  }
}

export async function uploadCourseWorldRecordGhost({
  user,
  courseId,
  carKey,
  driverName,
  time,
  weather,
  ghostFrames,
  sourceStride = 2
}) {
  if (!user || !user.uid || user.emailVerified !== true) return { uploaded: false, reason: 'unauthenticated' };
  const encoded = encodeCompactGhost(ghostFrames, sourceStride);
  if (!encoded) return { uploaded: false, reason: 'no_frames' };

  const cleanTime = Math.round(Number(time) * 1000) / 1000;
  const cleanDriver = sanitizeDriverName(driverName, 'DRIVER');
  const cleanWeather = weather === 'RAIN' ? 'RAIN' : 'DRY';

  const payload = {
    ownerId: user.uid,
    courseId,
    carKey,
    driverName: cleanDriver,
    time: cleanTime,
    weather: cleanWeather,
    stride: encoded.stride,
    frameCount: encoded.frameCount,
    ghostData: encoded.ghostData,
    isPublic: true
  };
  const check = validateCourseGhostPayload(payload);
  if (!check.valid) return { uploaded: false, reason: check.reason };

  const ghostId = buildCourseGhostDocId(courseId, carKey);
  const docPath = `${COURSE_GHOSTS_COLLECTION}/${ghostId}`;
  const docRef = doc(db, COURSE_GHOSTS_COLLECTION, ghostId);

  let existing = null;
  try {
    const snap = await getDoc(docRef);
    if (snap.exists()) existing = snap.data();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, docPath);
  }

  if (existing) {
    const existingTime = Number(existing.time);
    const isFaster = Number.isFinite(existingTime) ? cleanTime < existingTime : true;
    const isOwnSameOrFaster = existing.ownerId === user.uid && (!Number.isFinite(existingTime) || cleanTime <= existingTime);
    if (!isFaster && !isOwnSameOrFaster) {
      return { uploaded: false, reason: 'not_world_record', wrTime: existingTime };
    }
    try {
      await updateDoc(docRef, {
        ownerId: user.uid,
        driverName: cleanDriver,
        time: cleanTime,
        weather: cleanWeather,
        stride: encoded.stride,
        frameCount: encoded.frameCount,
        ghostData: encoded.ghostData,
        updatedAt: serverTimestamp()
      });
      return { uploaded: true, isNewWorldRecord: true, ghostId };
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, docPath);
    }
  } else {
    try {
      await setDoc(docRef, {
        ...payload,
        updatedAt: serverTimestamp()
      });
      return { uploaded: true, isNewWorldRecord: true, ghostId };
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, docPath);
    }
  }
  return { uploaded: false, reason: 'unknown' };
}

export async function fetchLeaderboardRunReplay(entryId) {
  if (typeof entryId !== 'string' || entryId.length < 3 || entryId.length > 128) return null;
  const docPath = `${RUN_REPLAYS_COLLECTION}/${entryId}`;
  const docRef = doc(db, RUN_REPLAYS_COLLECTION, entryId);
  try {
    const snap = await getDoc(docRef);
    if (!snap.exists()) return null;
    const data = snap.data();
    if (!data || data.isPublic !== true) return null;
    const frames = decodeRunReplayFrames(data.frames);
    if (!frames || frames.length < 2) return null;
    const time = Number(data.time);
    if (!Number.isFinite(time) || time <= 0.5) return null;
    return {
      id: snap.id,
      ownerId: typeof data.ownerId === 'string' ? data.ownerId : null,
      courseId: data.courseId,
      carKey: data.carKey,
      driverName: sanitizeDriverName(data.driverName, 'DRIVER'),
      time: Math.round(time * 1000) / 1000,
      weather: data.weather === 'RAIN' ? 'RAIN' : 'DRY',
      frames
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, docPath);
    return null;
  }
}

export async function uploadLeaderboardRunReplay({
  user,
  courseId,
  carKey,
  driverName,
  time,
  weather,
  replayFrames,
  frames,
  onlyIfMissing = false
}) {
  if (!user || !user.uid || user.emailVerified !== true) return { uploaded: false, reason: 'unauthenticated' };
  const sourceFrames = Array.isArray(replayFrames) ? replayFrames : frames;
  const encoded = encodeRunReplayFrames(sourceFrames, 2400);
  if (!encoded) return { uploaded: false, reason: 'no_frames' };

  const cleanTime = Math.round(Number(time) * 1000) / 1000;
  const cleanDriver = sanitizeDriverName(driverName, 'DRIVER');
  const cleanWeather = weather === 'RAIN' ? 'RAIN' : 'DRY';

  const payload = {
    ownerId: user.uid,
    courseId,
    carKey,
    driverName: cleanDriver,
    time: cleanTime,
    weather: cleanWeather,
    frameCount: encoded.frameCount,
    frames: encoded.frames,
    isPublic: true
  };
  const check = validateRunReplayPayload(payload);
  if (!check.valid) return { uploaded: false, reason: check.reason };

  const replayId = buildEntryDocId(user.uid, courseId, carKey);
  const docPath = `${RUN_REPLAYS_COLLECTION}/${replayId}`;
  const docRef = doc(db, RUN_REPLAYS_COLLECTION, replayId);

  let exists = false;
  try {
    const snap = await getDoc(docRef);
    exists = snap.exists();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, docPath);
  }

  if (exists && onlyIfMissing) {
    return { uploaded: false, reason: 'already_exists', replayId };
  }

  if (exists) {
    try {
      await updateDoc(docRef, {
        driverName: cleanDriver,
        time: cleanTime,
        weather: cleanWeather,
        frameCount: encoded.frameCount,
        frames: encoded.frames,
        updatedAt: serverTimestamp()
      });
      return {
        uploaded: true,
        replayId,
        frameCount: encoded.frameCount,
        frames: decodeRunReplayFrames(encoded.frames)
      };
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, docPath);
    }
  } else {
    try {
      await setDoc(docRef, {
        ...payload,
        updatedAt: serverTimestamp()
      });
      return {
        uploaded: true,
        replayId,
        frameCount: encoded.frameCount,
        frames: decodeRunReplayFrames(encoded.frames)
      };
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, docPath);
    }
  }
  return { uploaded: false, reason: 'unknown' };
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

  const batch = writeBatch(db);
  let count = 0;
  if (snap && !snap.empty) {
    snap.forEach((docSnap) => {
      batch.delete(docSnap.ref);
      count++;
    });
  }

  // Also clear archived Top 5 replays for this course
  try {
    const rq = query(
      collection(db, RUN_REPLAYS_COLLECTION),
      where('isPublic', '==', true),
      where('courseId', '==', courseId),
      limit(100)
    );
    const rSnap = await getDocs(rq);
    if (rSnap && !rSnap.empty) {
      rSnap.forEach((docSnap) => {
        batch.delete(docSnap.ref);
        count++;
      });
    }
  } catch {}

  // Also clear any World Record ghosts stored for this course
  for (const carKey of VALID_CARS) {
    const ghostId = buildCourseGhostDocId(courseId, carKey);
    const gRef = doc(db, COURSE_GHOSTS_COLLECTION, ghostId);
    try {
      const gSnap = await getDoc(gRef);
      if (gSnap.exists()) {
        batch.delete(gRef);
        count++;
      }
    } catch {}
  }

  if (count === 0) return 0;
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
  return count;
}
