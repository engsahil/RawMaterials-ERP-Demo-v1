import { STORES, initial } from '../core/model.js';
export const DATABASE_VERSION = 2;
let writeGuard = null;
/** The browser entry point registers a guard that throws unless the server recently authorized access. */
export const setWriteGuard = (fn) => {
  writeGuard = fn;
};
export function openDatabase(name = 'servixa-local') {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(name, DATABASE_VERSION);
    r.onblocked = () => reject(Error('Close other Servixa tabs to finish the database update.'));
    r.onerror = () => reject(r.error);
    r.onupgradeneeded = (e) => {
      const db = r.result,
        tx = r.transaction;
      for (const k of [...STORES, 'meta', 'accounts', 'safety'])
        if (!db.objectStoreNames.contains(k)) db.createObjectStore(k, { keyPath: 'id' });
      const index = (k, n, path, unique = false) => {
        const os = tx.objectStore(k);
        if (!os.indexNames.contains(n)) os.createIndex(n, path, { unique });
      };
      index('items', 'sku', 'sku', true);
      index('ledger', 'itemId', 'itemId');
      index('ledger', 'docId', 'docId');
      index('documents', 'sourceId', 'sourceId');
      index('documents', 'typeDate', ['type', 'date']);
      index('documents', 'ref', 'ref', true);
      index('recipes', 'productId', 'productId');
      if (e.oldVersion === 0) {
        const seed = initial();
        for (const k of STORES) for (const v of seed[k]) tx.objectStore(k).add(v);
        tx.objectStore('meta').put({ id: 'revision', value: 0 });
      }
    };
    r.onsuccess = () => {
      const db = r.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };
  });
}
export function readRecord(db, store, key) {
  return new Promise((resolve, reject) => {
    const r = db.transaction(store).objectStore(store).get(key);
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
export function snapshot(db) {
  return new Promise((resolve, reject) => {
    const t = db.transaction([...STORES, 'meta'], 'readonly'),
      data = {};
    let revision;
    for (const k of STORES) {
      const r = t.objectStore(k).getAll();
      r.onsuccess = () => {
        data[k] = r.result;
      };
    }
    const r = t.objectStore('meta').get('revision');
    r.onsuccess = () => {
      revision = r.result.value;
    };
    t.oncomplete = () => resolve({ data, revision });
    t.onabort = t.onerror = () => reject(t.error || Error('Could not read the local database.'));
  });
}
/** All writes including the revision check share one transaction. No asynchronous gap inside it. */
export function commit(db, revision, changes, { replace = false, safety = null } = {}) {
  return new Promise((resolve, reject) => {
    writeGuard?.();
    const names = [
      ...new Set([
        'meta',
        ...changes.map((c) => c.store),
        ...(replace ? STORES : []),
        ...(safety ? ['safety'] : []),
      ]),
    ];
    let err;
    const t = db.transaction(names, 'readwrite');
    const r = t.objectStore('meta').get('revision');
    r.onsuccess = () => {
      try {
        if (r.result.value !== revision)
          throw Error('Workspace changed in another tab. Review the refreshed data and try again.');
        if (safety) t.objectStore('safety').put({ id: 'latest', backup: safety });
        if (replace) for (const k of STORES) t.objectStore(k).clear();
        for (const c of changes) {
          const os = t.objectStore(c.store);
          if (c.row) os.put(c.row);
          else os.delete(c.key);
        }
        t.objectStore('meta').put({ id: 'revision', value: revision + 1 });
      } catch (e) {
        err = e;
        t.abort();
      }
    };
    t.oncomplete = () => resolve(revision + 1);
    t.onabort = () => {
      const e =
        err || t.error || Error('Local transaction was interrupted. No changes were saved.');
      reject(
        e.name === 'QuotaExceededError'
          ? Error('Device storage is full. No changes were saved. Free space and retry.')
          : e,
      );
    };
    t.onerror = () => {};
  });
}
export const allWrites = (data) => STORES.flatMap((k) => data[k].map((row) => ({ store: k, row })));
