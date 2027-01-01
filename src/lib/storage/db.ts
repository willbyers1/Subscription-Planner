import {
  EvidenceItem,
  SourceFileRecord,
  WorkspaceOverrides,
} from '../../types/domain';

const DB_NAME = 'silentsub_guardian_local_db';
const DB_VERSION = 1;

const STORE_SOURCES = 'sources';
const STORE_EVIDENCE = 'evidence';
const STORE_META = 'workspace_meta';

const OVERRIDES_KEY = 'user_overrides_v1';

export interface PersistedWorkspaceState {
  sources: SourceFileRecord[];
  evidence: EvidenceItem[];
  overrides: WorkspaceOverrides;
}

const DEFAULT_OVERRIDES: WorkspaceOverrides = {
  editsBySubscriptionId: {},
  evidenceGroupOverrides: {},
};

function openLocalDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IND_DB_UNAVAILABLE'));
      return;
    }

    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_SOURCES)) {
        db.createObjectStore(STORE_SOURCES, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_EVIDENCE)) {
        const evStore = db.createObjectStore(STORE_EVIDENCE, { keyPath: 'id' });
        evStore.createIndex('by_sourceFileId', 'sourceFileId', { unique: false });
        evStore.createIndex('by_fingerprint', 'fingerprint', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_META)) {
        db.createObjectStore(STORE_META, { keyPath: 'key' });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(new Error('IND_DB_OPEN_ERROR'));
  });
}

/**
 * Loads all persisted sources, evidence items, and user overrides from IndexedDB.
 */
export async function loadWorkspaceFromDb(): Promise<PersistedWorkspaceState> {
  const db = await openLocalDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(
      [STORE_SOURCES, STORE_EVIDENCE, STORE_META],
      'readonly'
    );

    const sourcesReq = tx.objectStore(STORE_SOURCES).getAll();
    const evidenceReq = tx.objectStore(STORE_EVIDENCE).getAll();
    const metaReq = tx.objectStore(STORE_META).get(OVERRIDES_KEY);

    tx.oncomplete = () => {
      db.close();
      const sources = Array.isArray(sourcesReq.result)
        ? (sourcesReq.result as SourceFileRecord[])
        : [];
      const evidence = Array.isArray(evidenceReq.result)
        ? (evidenceReq.result as EvidenceItem[])
        : [];
      const rawOverrides = metaReq.result?.value;
      const overrides: WorkspaceOverrides =
        rawOverrides && typeof rawOverrides === 'object'
          ? {
              editsBySubscriptionId: rawOverrides.editsBySubscriptionId || {},
              evidenceGroupOverrides: rawOverrides.evidenceGroupOverrides || {},
            }
          : {
              editsBySubscriptionId: {},
              evidenceGroupOverrides: {},
            };

