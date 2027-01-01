const DB_NAME = 'pfm-offline-v1';
const DB_VERSION = 1;
let opening;

function open() {
  if (opening) return opening;
  opening = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('records')) db.createObjectStore('records', { keyPath: 'key' });
      if (!db.objectStoreNames.contains('queue')) db.createObjectStore('queue', { keyPath: 'key' });
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'key' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('پایگاه داده محلی در دسترس نیست'));
  });
  return opening;
}

async function run(storeName, mode, action) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, mode);
    const store = tx.objectStore(storeName);
    let result;
    try { result = action(store); } catch (error) { reject(error); return; }
    tx.oncomplete = () => resolve(result?.result);
    tx.onerror = () => reject(tx.error || new Error('خطا در ذخیره محلی'));
    tx.onabort = () => reject(tx.error || new Error('ذخیره محلی لغو شد'));
  });
}

const recordKey = (store, id) => `${store}:${id}`;
export const offlineStore = {
  async get(store, id) {
    const row = await run('records', 'readonly', s => s.get(recordKey(store, id)));
    return row?.value ?? null;
  },
  async getAll(store) {
    const rows = await run('records', 'readonly', s => s.getAll());
    return (rows || []).filter(row => row.store === store).map(row => row.value);
  },
  async put(store, record) {
    return run('records', 'readwrite', s => s.put({ key: recordKey(store, record.id), store, value: record }));
  },
  async remove(store, id) {
    return run('records', 'readwrite', s => s.delete(recordKey(store, id)));
  },
  async replaceStore(store, records) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('records', 'readwrite');
      const s = tx.objectStore('records');
      const get = s.getAll();
      get.onsuccess = () => {
        for (const row of get.result) if (row.store === store) s.delete(row.key);
        for (const record of records) s.put({ key: recordKey(store, record.id), store, value: record });
      };
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  },
  async hasSnapshot(store) {
    return Boolean(await run('meta', 'readonly', s => s.get(`snapshot:${store}`)));
  },
  async markSnapshot(store) {
    return run('meta', 'readwrite', s => s.put({ key: `snapshot:${store}`, value: true, at: Date.now() }));
  },
  async enqueue(store, record, baseUpdatedAt, baseRecord = null) {
    const key = recordKey(store, record.id);
    const previous = await run('queue', 'readonly', s => s.get(key));
    return run('queue', 'readwrite', s => s.put({
      key, store, record, baseUpdatedAt: previous ? previous.baseUpdatedAt : (baseUpdatedAt ?? null),
      baseRecord: previous ? previous.baseRecord : (baseRecord ?? null),
      conflict: previous?.conflict || null,
      queueVersion: (previous?.queueVersion || 0) + 1,
      queuedAt: previous?.queuedAt || Date.now()
    }));
  },
  async queue() {
    return (await run('queue', 'readonly', s => s.getAll())) || [];
  },
  async setConflict(store, id, conflict, expectedVersion = null) {
    const key = recordKey(store, id);
    const row = await run('queue', 'readonly', s => s.get(key));
    if (!row || (expectedVersion !== null && row.queueVersion !== expectedVersion)) return false;
    row.conflict = conflict;
    await run('queue', 'readwrite', s => s.put(row));
    return true;
  },
  async getQueueItem(store, id) {
    return run('queue', 'readonly', s => s.get(recordKey(store, id)));
  },
  async rebaseQueue(store, id, baseRecord) {
    const key = recordKey(store, id);
    const row = await run('queue', 'readonly', s => s.get(key));
    if (!row) return;
    row.baseRecord = baseRecord || null;
    row.baseUpdatedAt = baseRecord?.updatedAt ?? null;
    row.conflict = null;
    return run('queue', 'readwrite', s => s.put(row));
  },
  async dequeue(store, id, expectedVersion = null) {
    const key = recordKey(store, id);
    const row = await run('queue', 'readonly', s => s.get(key));
    if (!row || (expectedVersion !== null && row.queueVersion !== expectedVersion)) return false;
    await run('queue', 'readwrite', s => s.delete(key));
    return true;
  },
  async getMeta(key) {
    const row = await run('meta', 'readonly', s => s.get(key));
    return row?.value ?? null;
  },
  async setMeta(key, value) {
    return run('meta', 'readwrite', s => s.put({ key, value, updatedAt: Date.now() }));
  }
};
