/** Lokale Weltspeicherung in IndexedDB (mehrere Welten + Autosave). */
const DB_NAME = 'physics-foundry';
const DB_VERSION = 1;
const STORE = 'worlds';
export const AUTOSAVE_ID = '__autosave__';

export interface StoredWorldMeta {
  id: string;
  name: string;
  savedAt: string;
  width: number;
  height: number;
  tick: number;
}

interface StoredWorld extends StoredWorldMeta {
  data: string;
}

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  dbPromise ??= new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB nicht verfügbar'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB-Fehler'));
  });
  dbPromise.catch(() => {
    dbPromise = null;
  });
  return dbPromise;
}

function tx<T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const t = db.transaction(STORE, mode);
        const req = fn(t.objectStore(STORE));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error ?? new Error('IndexedDB-Fehler'));
      }),
  );
}

export function putWorld(meta: StoredWorldMeta, data: string): Promise<IDBValidKey> {
  const rec: StoredWorld = { ...meta, data };
  return tx('readwrite', (s) => s.put(rec));
}

export async function getWorldData(id: string): Promise<string | null> {
  const rec = await tx<StoredWorld | undefined>('readonly', (s) => s.get(id) as IDBRequest<StoredWorld | undefined>);
  return rec?.data ?? null;
}

export async function listWorlds(): Promise<StoredWorldMeta[]> {
  const all = await tx<StoredWorld[]>('readonly', (s) => s.getAll() as IDBRequest<StoredWorld[]>);
  return all
    .map(({ data: _data, ...meta }) => meta)
    .sort((a, b) => b.savedAt.localeCompare(a.savedAt));
}

export function deleteWorld(id: string): Promise<undefined> {
  return tx('readwrite', (s) => s.delete(id));
}

/** Bittet den Browser, lokale Daten nicht automatisch zu entfernen (iOS kann trotzdem löschen). */
export function requestPersistence(): void {
  void navigator.storage?.persist?.().catch(() => undefined);
}
