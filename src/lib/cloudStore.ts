import { collection, doc, getDocs, setDoc, writeBatch, deleteDoc, onSnapshot } from 'firebase/firestore';
import { getFirebaseAuth, getFirebaseDb } from './firebase';
import { readUpdateMeta, touchUpdateMeta } from './localStore';
import { idbClear } from './idbStore';

const PREFIX = 'life_os_';
export const SYNC_OUTBOX_KEY = 'life_os_sync_outbox_v1';
export const CACHED_AUTH_USER_KEY = 'life_os_cached_auth_user_v1';
export const SYNC_STATE_EVENT = 'life_os_sync_state';

export type CloudSyncState = 'synced' | 'syncing' | 'offline';

const rawSetItem = typeof Storage !== 'undefined' ? Storage.prototype.setItem : undefined;
const rawRemoveItem = typeof Storage !== 'undefined' ? Storage.prototype.removeItem : undefined;
const rawClear = typeof Storage !== 'undefined' ? Storage.prototype.clear : undefined;

let activeUid: string | null = null;
let pending = new Map<string, string>();
let pendingDeletions = new Set<string>();
let timer: ReturnType<typeof setTimeout> | null = null;
let patched = false;
let unsubscribeSnapshot: (() => void) | null = null;
let hydrationEpoch = 0;

interface StoredSyncOutbox {
  uid: string;
  updatedKeys: string[];
  deletedKeys: string[];
}

function dispatchSyncState(state: CloudSyncState, pendingCount = 0) {
  if (typeof window === 'undefined') return;
  setTimeout(() => {
    window.dispatchEvent(
      new CustomEvent(SYNC_STATE_EVENT, {
        detail: { state, pendingCount },
      })
    );
  }, 0);
}

function persistOutbox() {
  if (typeof localStorage === 'undefined' || !activeUid) return;
  try {
    const payload: StoredSyncOutbox = {
      uid: activeUid,
      updatedKeys: Array.from(pending.keys()),
      deletedKeys: Array.from(pendingDeletions),
    };
    if (payload.updatedKeys.length === 0 && payload.deletedKeys.length === 0) {
      if (rawRemoveItem) rawRemoveItem.call(localStorage, SYNC_OUTBOX_KEY);
      else localStorage.removeItem(SYNC_OUTBOX_KEY);
    } else {
      const str = JSON.stringify(payload);
      if (rawSetItem) rawSetItem.call(localStorage, SYNC_OUTBOX_KEY, str);
      else localStorage.setItem(SYNC_OUTBOX_KEY, str);
    }
  } catch {}
}

function hydrateOutboxForUid(uid: string) {
  if (typeof localStorage === 'undefined' || !uid) return;
  try {
    const raw = localStorage.getItem(SYNC_OUTBOX_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as StoredSyncOutbox;
    if (!parsed || parsed.uid !== uid) return;

    if (Array.isArray(parsed.updatedKeys)) {
      for (const key of parsed.updatedKeys) {
        if (!isManagedKvKey(key)) continue;
        const val = localStorage.getItem(key);
        if (val !== null) {
          pending.set(key, val);
        }
      }
    }
    if (Array.isArray(parsed.deletedKeys)) {
      for (const key of parsed.deletedKeys) {
        if (isManagedKvKey(key) && !pending.has(key)) {
          pendingDeletions.add(key);
        }
      }
    }
  } catch {}
}

function kvRef(uid: string, key: string) {
  return doc(getFirebaseDb(), 'users', uid, 'kv', key);
}

export function isBookStorageKey(key: string): boolean {
  if (!key) return false;
  return (
    key.startsWith('life_os_knowledge_docs') ||
    key.startsWith('life_os_books') ||
    key.startsWith('life_os_study_docs') ||
    key.startsWith('life_os_docs') ||
    key.startsWith('life_os_imported_books') ||
    key.startsWith('life_os_book_') ||
    key.startsWith('life_os_deleted_book_ids') ||
    key.startsWith('knowledge_docs')
  );
}

export function isManagedKvKey(key: string): boolean {
  if (!key) return false;
  const isPrefixMatch = key.startsWith('life_os_') || key.startsWith('life-os-') || key.startsWith('lifeos_');
  if (!isPrefixMatch) return false;
  if (
    key === 'life_os_kv_updated_v1' ||
    key === 'life_os_active_uid' ||
    key === 'life_os_guest_vault_pin' ||
    key === 'life_os_guest_mode' ||
    key === 'life_os_light_default_migrated_v1' ||
    key === SYNC_OUTBOX_KEY ||
    key === CACHED_AUTH_USER_KEY
  ) {
    return false;
  }

  // Books and knowledge documents have their own dedicated cloud sync via bookCloudSync.ts with multi-chunk storage.
  // They must NEVER be stored in or pruned by the single-document KV collection.
  if (isBookStorageKey(key)) {
    return false;
  }

  return true;
}

function snapshotLocal(): Array<[string, string]> {
  const rows: Array<[string, string]> = [];
  if (typeof localStorage === 'undefined') return rows;
  for (let i = 0; i < localStorage.length; i += 1) {
    const key = localStorage.key(i);
    if (!key || !isManagedKvKey(key)) continue;
    const value = localStorage.getItem(key);
    if (value !== null) rows.push([key, value]);
  }
  return rows;
}

/**
 * Clears all local workspace keys directly via raw Storage.prototype.removeItem
 * so logging out or switching accounts NEVER triggers patchedRemoveItem -> Firestore deletes!
 */
export function clearLocalWorkspaceSilently() {
  if (typeof localStorage === 'undefined') return;
  const toRemove: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (
      k &&
      (k.startsWith('life_os_') || k.startsWith('life-os-') || k.startsWith('lifeos_') || k === 'knowledge_docs') &&
      k !== 'life_os_sidebar_collapsed'
    ) {
      toRemove.push(k);
    }
  }
  toRemove.forEach((k) => {
    try {
      if (rawRemoveItem) rawRemoveItem.call(localStorage, k);
      else localStorage.removeItem(k);
    } catch {}
  });
  try {
    if (rawRemoveItem) rawRemoveItem.call(localStorage, 'life_os_active_uid');
    else localStorage.removeItem('life_os_active_uid');
  } catch {}
}

/**
 * Clears local Tasks, Goals, Projects, Dreams, Inbox, Calendar, Habits, Routine, and Settings
 * WITHOUT touching Book keys, IndexedDB books, or Firestore users/{uid}/books.
 */
export function clearNonBookLocalWorkspace() {
  if (typeof localStorage === 'undefined') return;
  const toRemove: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (!k) continue;
    const isWorkspaceKey =
      k.startsWith('life_os_') || k.startsWith('life-os-') || k.startsWith('lifeos_');
    if (
      isWorkspaceKey &&
      !isBookStorageKey(k) &&
      k !== 'life_os_sidebar_collapsed' &&
      k !== 'life_os_active_uid' &&
      k !== 'life_os_guest_mode' &&
      k !== 'life_os_guest_vault_pin'
    ) {
      toRemove.push(k);
    }
  }
  toRemove.forEach((k) => {
    try {
      if (rawRemoveItem) rawRemoveItem.call(localStorage, k);
      else localStorage.removeItem(k);
    } catch {}
  });
}

/**
 * Resets KV data (Tasks, Goals, Projects, Dreams, Idea Parking, Calendar, Habits, Routine)
 * in both localStorage and Firestore users/{uid}/kv while leaving all Books intact.
 */
export async function startFreshKeepBooks(uid?: string | null): Promise<void> {
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  pending.clear();
  pendingDeletions.clear();

  clearNonBookLocalWorkspace();

  if (uid) {
    await wipeCloudKv(uid);
  }
}

export async function flushCloudNow(): Promise<void> {
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  if (!activeUid) {
    pending.clear();
    pendingDeletions.clear();
    return;
  }

  if (pending.size === 0 && pendingDeletions.size === 0) {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      dispatchSyncState('offline', 0);
    } else {
      dispatchSyncState('synced', 0);
    }
    return;
  }

  // When offline, keep all edits safely in localStorage + durable outbox until online reconnects
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    persistOutbox();
    dispatchSyncState('offline', pending.size + pendingDeletions.size);
    return;
  }

  // Verify Firebase Auth matches activeUid; if Firebase Auth is still initializing, keep outbox intact
  let currentAuthUid: string | null = null;
  try {
    currentAuthUid = getFirebaseAuth().currentUser?.uid || null;
  } catch {
    currentAuthUid = null;
  }
  if (!currentAuthUid) {
    persistOutbox();
    return;
  }
  if (currentAuthUid !== activeUid) {
    pending.clear();
    pendingDeletions.clear();
    persistOutbox();
    return;
  }

  const uid = activeUid;
  const db = getFirebaseDb();
  const meta = readUpdateMeta();

  dispatchSyncState('syncing', pending.size + pendingDeletions.size);

  const entriesToSet = Array.from(pending.entries());
  pending = new Map();

  const entriesToDelete = Array.from(pendingDeletions);
  pendingDeletions = new Set();

  try {
    // Commit updates/creations preserving local edit timestamps so offline edits win cleanly
    for (let i = 0; i < entriesToSet.length; i += 400) {
      const chunk = entriesToSet.slice(i, i + 400);
      const batch = writeBatch(db);
      chunk.forEach(([key, value]) => {
        const updatedAt = meta[key] || Date.now();
        let safeValue = value;
        // Guard against Firestore 1MB single-document quota limit for generic KV keys
        if (typeof value === 'string' && value.length > 900000) {
          safeValue = value.slice(0, 900000);
        }
        batch.set(kvRef(uid, key), { v: safeValue, updatedAt });
      });
      await batch.commit();
    }

    // Commit key deletions
    for (let i = 0; i < entriesToDelete.length; i += 400) {
      const chunk = entriesToDelete.slice(i, i + 400);
      const batch = writeBatch(db);
      chunk.forEach((key) => {
        batch.delete(kvRef(uid, key));
      });
      await batch.commit();
    }

    persistOutbox();
    dispatchSyncState('synced', pending.size + pendingDeletions.size);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('life_os_writing_done'));
    }
  } catch (err: unknown) {
    const code = typeof err === 'object' && err && 'code' in err ? String((err as { code: string }).code) : '';
    if (code === 'permission-denied' || code === 'unauthenticated') {
      persistOutbox();
      return;
    }
    // Re-queue updates & deletions into durable outbox so they sync automatically when online
    console.warn('[LifeOS] Cloud flush deferred (offline/network), queued in outbox:', err);
    entriesToSet.forEach(([k, v]) => {
      if (!pending.has(k)) pending.set(k, v);
    });
    entriesToDelete.forEach((k) => {
      if (!pending.has(k)) pendingDeletions.add(k);
    });
    persistOutbox();
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      dispatchSyncState('offline', pending.size + pendingDeletions.size);
    } else {
      setTimeout(() => {
        if (activeUid === uid) void flushCloudNow();
      }, 4000);
    }
  }
}

function scheduleFlush() {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    void flushCloudNow();
  }, 150);
}

function patchLocalStorage() {
  if (patched || !rawSetItem) return;
  patched = true;

  Storage.prototype.setItem = function patchedSetItem(key: string, value: string) {
    rawSetItem.call(this, key, value);
    if (this === localStorage && isManagedKvKey(key) && activeUid) {
      touchUpdateMeta(key);
      pendingDeletions.delete(key);
      pending.set(key, value);
      persistOutbox();
      scheduleFlush();
      // Notify UI asynchronously that a write is in progress so sync indicator can show safely
      if (typeof window !== 'undefined') {
        setTimeout(() => {
          window.dispatchEvent(new CustomEvent('life_os_writing'));
        }, 0);
      }
    }
  };

  if (rawRemoveItem) {
    Storage.prototype.removeItem = function patchedRemoveItem(key: string) {
      rawRemoveItem.call(this, key);
      if (this === localStorage && isManagedKvKey(key) && activeUid) {
        pending.delete(key);
        pendingDeletions.add(key);
        persistOutbox();
        scheduleFlush();
      }
    };
  }

  if (rawClear) {
    Storage.prototype.clear = function patchedClear() {
      if (this === localStorage && activeUid) {
        const local = snapshotLocal();
        local.forEach(([k]) => {
          if (isManagedKvKey(k)) {
            pending.delete(k);
            pendingDeletions.add(k);
          }
        });
        persistOutbox();
        scheduleFlush();
      }
      rawClear.call(this);
    };
  }
}

/**
 * Hydrates local storage from Firestore.
 * If Firestore already has user data, syncs the cloud state to localStorage.
 */
export async function hydrateFromCloud(uid: string): Promise<boolean> {
  const myEpoch = ++hydrationEpoch;
  let sameAccountSession = true;

  // Check if last active user was different to isolate user data safely without deleting Firestore docs
  if (typeof localStorage !== 'undefined') {
    const lastUid = localStorage.getItem('life_os_active_uid');
    if (lastUid && lastUid !== uid) {
      sameAccountSession = false;
      pending.clear();
      pendingDeletions.clear();
      clearLocalWorkspaceSilently();
      await idbClear();
      if (myEpoch !== hydrationEpoch) return false;
    }
    if (rawSetItem) rawSetItem.call(localStorage, 'life_os_active_uid', uid);
    else localStorage.setItem('life_os_active_uid', uid);
  }

  activeUid = uid;
  patchLocalStorage();
  if (sameAccountSession) {
    hydrateOutboxForUid(uid);
  }

  const isOfflineNow = typeof navigator !== 'undefined' && !navigator.onLine;
  const fetchDocsPromise = getDocs(collection(getFirebaseDb(), 'users', uid, 'kv')).catch(() => null);
  const timeoutMs = isOfflineNow ? 1200 : 10000;
  const timeoutPromise = new Promise<null>((resolve) => setTimeout(() => resolve(null), timeoutMs));
  
  const snap = await Promise.race([fetchDocsPromise, timeoutPromise]);
  if (myEpoch !== hydrationEpoch) return false;
  if (!snap) {
    activeUid = uid;
    if (isOfflineNow) {
      dispatchSyncState('offline', pending.size + pendingDeletions.size);
    }
    if (typeof window !== 'undefined') {
      setTimeout(() => {
        window.dispatchEvent(new CustomEvent('life_os_cloud_synced'));
        (window as Window & {
          sarilingDesktop?: { notifyWorkspaceReady?: () => void };
        }).sarilingDesktop?.notifyWorkspaceReady?.();
      }, 0);
    }
    return false;
  }

  const meta = readUpdateMeta();
  const cloudTimestamps = new Map<string, number>();

  if (!snap.empty) {
    snap.forEach((item) => {
      if (!isManagedKvKey(item.id)) return;
      const value = item.data().v;
      if (typeof value !== 'string') return;
      const cloudAt = Number(item.data().updatedAt) || 0;
      cloudTimestamps.set(item.id, cloudAt);
      const localValue = localStorage.getItem(item.id);
      const localAt = meta[item.id] || 0;

      // Cloud wins when local is absent or older/equal; strictly newer offline edits are preserved and queued up
      if (localValue === null || cloudAt >= localAt) {
        if (rawSetItem) rawSetItem.call(localStorage, item.id, value);
        touchUpdateMeta(item.id, cloudAt || Date.now());
      }
    });
  }

  // Push any un-synced or strictly newer local edits from this same account up to Firestore
  if (sameAccountSession) {
    for (const [key, localVal] of snapshotLocal()) {
      const localAt = meta[key] || 0;
      const cloudAt = cloudTimestamps.get(key);
      if (cloudAt === undefined || localAt > cloudAt) {
        pending.set(key, localVal);
      }
    }
  }

  activeUid = uid;
  if (pending.size > 0 || pendingDeletions.size > 0) {
    await flushCloudNow();
    if (myEpoch !== hydrationEpoch) return false;
  }

  // Notify all components and desktop companion that cloud data is loaded
  if (typeof window !== 'undefined') {
    (window as Window & { __lifeOsCloudHydratedUid?: string }).__lifeOsCloudHydratedUid = uid;
    setTimeout(() => {
      window.dispatchEvent(new CustomEvent('life_os_cloud_synced'));
      (window as Window & {
        sarilingDesktop?: { notifyWorkspaceReady?: () => void };
      }).sarilingDesktop?.notifyWorkspaceReady?.();
    }, 0);
  }

  return true;
}

export function startCloudSync(uid: string) {
  if (activeUid === uid && unsubscribeSnapshot) {
    return;
  }

  if (unsubscribeSnapshot) {
    unsubscribeSnapshot();
    unsubscribeSnapshot = null;
  }

  activeUid = uid;
  patchLocalStorage();
  hydrateOutboxForUid(uid);
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    dispatchSyncState('offline', pending.size + pendingDeletions.size);
  } else if (pending.size > 0 || pendingDeletions.size > 0) {
    scheduleFlush();
  } else {
    dispatchSyncState('synced', 0);
  }

  // Attach real-time Firestore listener so changes on other devices sync instantly
  try {
    const db = getFirebaseDb();
    const kvCollection = collection(db, 'users', uid, 'kv');
    
    unsubscribeSnapshot = onSnapshot(
      kvCollection,
      (snap) => {
        let hasChanges = false;
        const meta = readUpdateMeta();

        snap.docChanges().forEach((change) => {
          const key = change.doc.id;
          if (!isManagedKvKey(key)) {
            return;
          }

          if (change.type === 'removed') {
            if (!pending.has(key) && !pendingDeletions.has(key)) {
              if (typeof localStorage !== 'undefined' && localStorage.getItem(key) !== null) {
                if (rawRemoveItem) rawRemoveItem.call(localStorage, key);
                else localStorage.removeItem(key);
                hasChanges = true;
              }
            }
          } else if (change.type === 'added' || change.type === 'modified') {
            const data = change.doc.data();
            const cloudVal = data?.v;
            const cloudAt = Number(data?.updatedAt) || 0;

            if (typeof cloudVal !== 'string') return;
            if (pending.has(key)) return; // Skip if we have an un-flushed local edit

            const localVal = typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
            const localAt = meta[key] || 0;

            if (localVal === null || localVal !== cloudVal) {
              if (cloudAt >= localAt || localVal === null) {
                if (rawSetItem) rawSetItem.call(localStorage, key, cloudVal);
                else localStorage.setItem(key, cloudVal);
                touchUpdateMeta(key, cloudAt || Date.now());
                hasChanges = true;
              }
            }
          }
        });

        if (hasChanges && typeof window !== 'undefined') {
          setTimeout(() => {
            window.dispatchEvent(new CustomEvent('life_os_cloud_synced'));
          }, 0);
        }
      },
      (err) => {
        console.warn('[LifeOS] Realtime sync listener warning:', err);
      }
    );
  } catch (err) {
    console.warn('[LifeOS] Could not start realtime sync listener:', err);
  }

  if (typeof window === 'undefined' || (window as Window & { __lifeOsFlushBound?: boolean }).__lifeOsFlushBound) {
    return;
  }
  (window as Window & { __lifeOsFlushBound?: boolean }).__lifeOsFlushBound = true;
  const flush = () => {
    void flushCloudNow();
  };
  const handleOnline = () => {
    if (!activeUid) return;
    hydrateOutboxForUid(activeUid);
    dispatchSyncState('syncing', pending.size + pendingDeletions.size);
    void hydrateFromCloud(activeUid).then(() => flushCloudNow());
  };
  const handleOffline = () => {
    dispatchSyncState('offline', pending.size + pendingDeletions.size);
  };
  window.addEventListener('online', handleOnline);
  window.addEventListener('offline', handleOffline);
  window.addEventListener('pagehide', flush);
  window.addEventListener('beforeunload', flush);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flush();
  });
}

export async function stopCloudSync(options: { flushWrites?: boolean; clearOutbox?: boolean } = {}) {
  hydrationEpoch += 1;
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  if (unsubscribeSnapshot) {
    unsubscribeSnapshot();
    unsubscribeSnapshot = null;
  }
  if (options.flushWrites) {
    await flushCloudNow();
  }
  if (options.clearOutbox) {
    pending.clear();
    pendingDeletions.clear();
    if (typeof localStorage !== 'undefined') {
      try {
        if (rawRemoveItem) rawRemoveItem.call(localStorage, SYNC_OUTBOX_KEY);
        else localStorage.removeItem(SYNC_OUTBOX_KEY);
      } catch {}
    }
  } else {
    persistOutbox();
    pending.clear();
    pendingDeletions.clear();
  }
  activeUid = null;
}

export async function wipeCloudKv(uid: string) {
  const snap = await getDocs(collection(getFirebaseDb(), 'users', uid, 'kv'));
  await Promise.all(snap.docs.map((item) => deleteDoc(item.ref)));
}
