// Server-backed data layer. The public repository API is intentionally preserved.
const API = '/server/api.php';
const STORES = {
  employers:{keyPath:'id'}, partners:{keyPath:'id'}, projects:{keyPath:'id'},
  projectShares:{keyPath:'id'}, receipts:{keyPath:'id'}, receiptAllocations:{keyPath:'id'},
  employerCredits:{keyPath:'id'}, expenses:{keyPath:'id'}, partnerTransfers:{keyPath:'id'},
  dailyActivities:{keyPath:'id'}, equipment:{keyPath:'id'}, tags:{keyPath:'id'}
};
async function request(action, options = {}) {
  const response = await fetch(`${API}?action=${encodeURIComponent(action)}${options.query || ''}`, {
    method: options.method || 'GET',
    credentials: 'same-origin',
    cache: 'no-store',
    headers: options.body === undefined ? { 'Accept':'application/json' } : { 'Accept':'application/json', 'Content-Type':'application/json' },
    body: options.body === undefined ? undefined : JSON.stringify(options.body)
  });
  let result;
  try { result = await response.json(); } catch { throw new Error('پاسخ نامعتبر از سرور دریافت شد'); }
  if (!response.ok || result.ok !== true) {
    if (response.status === 401) window.dispatchEvent(new CustomEvent('pfm:unauthorized'));
    throw new Error(result.error || 'خطا در ارتباط با سرور');
  }
  return result;
}
export const db = {
  stores: STORES,
  async create(storeName, record) {
    await request('data.save',{method:'POST',body:{store:storeName,record}});
    return record;
  },
  async update(storeName, record) {
    await request('data.save',{method:'POST',body:{store:storeName,record}});
    return record;
  },
  async getById(storeName,id) {
    const r=await request('data.get',{query:`&store=${encodeURIComponent(storeName)}&id=${encodeURIComponent(id)}`});
    return r.item || null;
  },
  async getAll(storeName,{includeDeleted=false}={}) {
    if (!STORES[storeName]) throw new Error('Unknown data collection');
    const r=await request('data.list',{query:`&store=${encodeURIComponent(storeName)}`});
    return includeDeleted ? r.items : r.items.filter(x=>!x.deletedAt);
  },
  async query(storeName,predicate,{includeDeleted=false}={}) {
    return (await this.getAll(storeName,{includeDeleted})).filter(predicate);
  },
  async softDelete(storeName,id) {
    const record=await this.getById(storeName,id);
    if(!record) throw new Error('Record not found: '+id);
    const timestamp=new Date().toISOString();
    return this.update(storeName,{...record,deletedAt:timestamp,updatedAt:timestamp});
  },
  async hardDelete(storeName,id) {
    await request('data.delete',{method:'POST',body:{store:storeName,id}});
    return true;
  },
  async clearAll() {
    await request('data.clear',{method:'POST',body:{store:'*'}});
  },
  async bulkInsert(storeName,records) {
    if (!STORES[storeName]) throw new Error('Unknown data collection');
    if (!Array.isArray(records)) throw new Error('Records must be an array');
    if(records.length) await request('data.bulk',{method:'POST',body:{store:storeName,records}});
    return records;
  }
};
export async function openDB() { return db; }
export async function transaction() {
  throw new Error('Raw IndexedDB transactions are not available in server mode. Use repository methods.');
}
