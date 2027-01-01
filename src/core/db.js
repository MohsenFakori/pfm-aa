import { offlineStore } from './offline-store.js';

const API = '/server/api.php';
const STORES = {
  employers:{keyPath:'id'}, partners:{keyPath:'id'}, projects:{keyPath:'id'},
  projectShares:{keyPath:'id'}, receipts:{keyPath:'id'}, receiptAllocations:{keyPath:'id'},
  employerCredits:{keyPath:'id'}, expenses:{keyPath:'id'}, partnerTransfers:{keyPath:'id'},
  dailyActivities:{keyPath:'id'}, equipment:{keyPath:'id'}, tags:{keyPath:'id'}
};
let syncing = false;
let syncPromise = null;
let resyncRequested = false;
let batching = false;
const storeNames = Object.keys(STORES);

class ApiError extends Error {
  constructor(message, status, payload) {
    super(message);
    this.status = status;
    this.payload = payload;
  }
}

async function request(action, options = {}) {
  let response;
  try {
    response = await fetch(`${API}?action=${encodeURIComponent(action)}${options.query || ''}`, {
      method: options.method || 'GET',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: options.body === undefined ? { 'Accept':'application/json' } : { 'Accept':'application/json', 'Content-Type':'application/json' },
      body: options.body === undefined ? undefined : JSON.stringify(options.body)
    });
  } catch (error) {
    throw new ApiError('اتصال اینترنت یا سرور برقرار نیست', 0, null);
  }
  let result;
  try { result = await response.json(); } catch { throw new ApiError('پاسخ نامعتبر از سرور دریافت شد', response.status, null); }
  if (!response.ok || result.ok !== true) {
    if (response.status === 401) window.dispatchEvent(new CustomEvent('pfm:unauthorized'));
    throw new ApiError(result.error || 'خطا در ارتباط با سرور', response.status, result);
  }
  return result;
}

async function ensureStore(storeName) {
  if (!STORES[storeName]) throw new Error('Unknown data collection');
  if (await offlineStore.hasSnapshot(storeName)) return;
  const items = await request('data.list', { query: `&store=${encodeURIComponent(storeName)}` });
  await offlineStore.replaceStore(storeName, items.items || []);
  await offlineStore.markSnapshot(storeName);
}

async function refreshStore(storeName) {
  const result = await request('data.list', { query: `&store=${encodeURIComponent(storeName)}` });
  const pending = new Set((await offlineStore.queue()).filter(x => x.store === storeName).map(x => x.record.id));
  const remoteItems = result.items || [];
  const remoteIds = new Set(remoteItems.map(x => x.id));
  for (const record of remoteItems) {
    if (!pending.has(record.id)) await offlineStore.put(storeName, record);
  }
  for (const local of await offlineStore.getAll(storeName)) {
    if (!remoteIds.has(local.id) && !pending.has(local.id)) await offlineStore.remove(storeName, local.id);
  }
  await offlineStore.markSnapshot(storeName);
}

function emitSyncStatus(status, detail = {}) {
  window.dispatchEvent(new CustomEvent('pfm:sync-status', { detail: { status, ...detail } }));
}

async function syncNow() {
  if (syncPromise) { resyncRequested = true; return syncPromise; }
  syncPromise = (async () => {
    if (!navigator.onLine) {
      emitSyncStatus('offline');
      return { synced: 0, conflicts: 0 };
    }
    syncing = true;
    emitSyncStatus('syncing');
    let synced = 0, conflicts = 0;
    try {
      const queued = await offlineStore.queue();
      for (const item of queued) {
        // Clear conflict markers left by earlier app versions; synchronization now uses last-write-wins.
        if (item.conflict) await offlineStore.setConflict(item.store, item.record.id, null, item.queueVersion ?? null);
        try {
          let savedRecord = null;
          if (item.record?._syncDeleted) {
            await request('data.delete', {
              method: 'POST',
              body: { store: item.store, id: item.record.id }
            });
          } else {
            const result = await request('data.save', {
              method: 'POST',
              body: { store: item.store, record: item.record }
            });
            savedRecord = result.item || item.record;
          }
          const removed = await offlineStore.dequeue(item.store, item.record.id, item.queueVersion ?? null);
          if (removed) {
            if (item.record?._syncDeleted) await offlineStore.remove(item.store, item.record.id);
            else if (savedRecord) await offlineStore.put(item.store, savedRecord);
          } else {
            // A newer edit was queued while this request was in flight. Keep it,
            // but compare it against the version that was just accepted by the server.
            await offlineStore.rebaseQueue(item.store, item.record.id, savedRecord);
          }
          synced++;
        } catch (error) {
          if (error.status === 401) {
            emitSyncStatus('auth-required', { pending: queued.length - synced });
            return { synced, conflicts, authRequired: true };
          } else if (error.status === 0) {
            emitSyncStatus('offline', { pending: queued.length - synced });
            return { synced, conflicts };
          } else {
            console.error('Sync operation failed:', error);
            emitSyncStatus('error', { message: error.message, pending: queued.length - synced });
            return { synced, conflicts, error: error.message };
          }
        }
      }
      if (navigator.onLine) {
        for (const name of storeNames) {
          try { await refreshStore(name); } catch (error) {
            if (error.status === 401) return { synced, conflicts, authRequired: true };
            if (error.status === 0) break;
            throw error;
          }
        }
      }
      const remaining = (await offlineStore.queue()).length;
      emitSyncStatus(remaining ? (conflicts ? 'conflict' : 'pending') : 'synced', { pending: remaining, synced, conflicts });
      return { synced, conflicts, pending: remaining };
    } catch (error) {
      console.error('Synchronization failed:', error);
      emitSyncStatus(error.status === 0 ? 'offline' : 'error', { message: error.message });
      return { synced, conflicts, error: error.message };
    } finally {
      syncing = false;
      const rerun = resyncRequested && navigator.onLine;
      resyncRequested = false;
      syncPromise = null;
      if (rerun) queueMicrotask(() => syncNow());
    }
  })();
  return syncPromise;
}

export const db = {
  stores: STORES,
  async create(storeName, record) {
    await ensureStore(storeName);
    const previous = await offlineStore.get(storeName, record.id);
    await offlineStore.put(storeName, record);
    await offlineStore.enqueue(storeName, record, previous?.updatedAt ?? null, previous);
    if (!batching) syncNow();
    return record;
  },
  async update(storeName, record) {
    await ensureStore(storeName);
    const previous = await offlineStore.get(storeName, record.id);
    await offlineStore.put(storeName, record);
    await offlineStore.enqueue(storeName, record, previous?.updatedAt ?? null, previous);
    if (!batching) syncNow();
    return record;
  },
  async getById(storeName, id) {
    await ensureStore(storeName);
    const item = await offlineStore.get(storeName, id);
    return item?._syncDeleted ? null : (item || null);
  },
  async getAll(storeName, { includeDeleted = false } = {}) {
    await ensureStore(storeName);
    const items = await offlineStore.getAll(storeName);
    return items.filter(x => !x._syncDeleted && (includeDeleted || !x.deletedAt));
  },
  async query(storeName, predicate, { includeDeleted = false } = {}) {
    return (await this.getAll(storeName, { includeDeleted })).filter(predicate);
  },
  async softDelete(storeName, id) {
    const record = await this.getById(storeName, id);
    if (!record) throw new Error('Record not found: ' + id);
    const timestamp = new Date().toISOString();
    return this.update(storeName, { ...record, deletedAt: timestamp, updatedAt: timestamp });
  },
  async hardDelete(storeName, id) {
    await ensureStore(storeName);
    const previous = await offlineStore.get(storeName, id);
    if (!previous) return true;
    const tombstone = { id, _syncDeleted:true, updatedAt:new Date().toISOString() };
    await offlineStore.put(storeName, tombstone);
    await offlineStore.enqueue(storeName, tombstone, previous.updatedAt ?? null, previous);
    if (!batching) syncNow();
    return true;
  },
  async clearAll() {
    batching = true;
    try {
      for (const storeName of storeNames) {
        const records = await offlineStore.getAll(storeName);
        for (const record of records) await this.hardDelete(storeName, record.id);
      }
    } finally {
      batching = false;
    }
    await syncNow();
  },
  async bulkInsert(storeName, records) {
    if (!STORES[storeName]) throw new Error('Unknown data collection');
    if (!Array.isArray(records)) throw new Error('Records must be an array');
    batching = true;
    try {
      for (const record of records) await this.create(storeName, record);
    } finally {
      batching = false;
    }
    await syncNow();
    return records;
  },
  syncNow,
  async syncState() {
    const queue = await offlineStore.queue();
    return { pending:queue.length, conflicts:0, syncing };
  },
  async hasLocalSession() {
    return Boolean(await offlineStore.getMeta('authenticated'));
  },
  async setLocalSession(value) {
    await offlineStore.setMeta('authenticated', Boolean(value));
  },
  async logoutLocal() {
    await offlineStore.setMeta('authenticated', false);
  }
};
export async function openDB() { return db; }
export async function transaction() {
  throw new Error('Raw IndexedDB transactions are not available. Use repository methods.');
}

if (typeof window !== 'undefined') window.addEventListener('online', () => { syncNow(); });
