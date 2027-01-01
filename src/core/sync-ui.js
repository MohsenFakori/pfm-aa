import './sync-ui.css';
import { formatJalali } from '../utils/date.js';

const collectionLabels = {
  employers:'کارفرما', partners:'شریک', projects:'پروژه', projectShares:'سهم پروژه',
  receipts:'دریافتی', receiptAllocations:'تخصیص دریافتی', employerCredits:'اعتبار کارفرما',
  expenses:'هزینه', partnerTransfers:'انتقال بین شرکا', dailyActivities:'فعالیت روزانه',
  equipment:'ابزارآلات', tags:'برچسب'
};

const fieldLabels = {
  name:'نام', title:'عنوان', amount:'مبلغ', date:'تاریخ', startDate:'تاریخ شروع',
  endDate:'تاریخ پایان', purchaseDate:'تاریخ خرید', note:'توضیحات', description:'شرح',
  phone:'شماره تماس', email:'ایمیل', address:'نشانی', status:'وضعیت',
  employerId:'کارفرما', partnerId:'شریک', receiverPartnerId:'دریافت‌کننده',
  paidByPartnerId:'پرداخت‌کننده', projectId:'پروژه', fromPartnerId:'انتقال از',
  toPartnerId:'انتقال به', ownerPartnerId:'مالک ابزار', purpose:'موضوع انتقال',
  amountUndetermined:'مبلغ پروژه', amountType:'نوع مبلغ', pinned:'پروژه سنجاق‌شده',
  color:'رنگ', avatarColor:'رنگ نمایه', shares:'سهم شرکا',
  partnerShares:'سهم شرکا', shareDistribution:'تقسیم سهم هزینه',
  percent:'درصد', value:'مقدار', quantity:'تعداد', unit:'واحد',
  category:'دسته‌بندی', type:'نوع', createdAt:'زمان ثبت', deletedAt:'وضعیت رکورد'
};

const relationCollections = {
  employerId:'employers', partnerId:'partners', receiverPartnerId:'partners',
  paidByPartnerId:'partners', projectId:'projects', fromPartnerId:'partners',
  toPartnerId:'partners', ownerPartnerId:'partners'
};
const hiddenFields = new Set(['id','updatedAt','createdAt','_syncDeleted']);
const statusLabels = {active:'فعال', archived:'بایگانی‌شده', completed:'تکمیل‌شده'};
const purposeLabels = {project_settlement:'تسویه سهم پروژه‌ها', expense_settlement:'تسویه هزینه‌ها'};

function escapeHtml(value) {
  return String(value ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;')
    .replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
}
function humanLabel(key) {
  return fieldLabels[key] || key.replace(/([A-Z])/g,' $1').replace(/^./, c => c.toUpperCase());
}
function formatNumber(value) {
  return new Intl.NumberFormat('fa-IR').format(value);
}
function sameValue(a, b) {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}
function recordTitle(store, record, related) {
  if (!record) return collectionLabels[store] || 'رکورد';
  const direct = record.title || record.name;
  if (direct) return direct;
  if (record.projectId) return related.projects?.find(x => x.id === record.projectId)?.title || collectionLabels[store];
  if (record.employerId) return related.employers?.find(x => x.id === record.employerId)?.name || collectionLabels[store];
  return collectionLabels[store] || 'رکورد';
}
function displayValue(key, value, related) {
  if (value === null || value === undefined || value === '') return 'ثبت نشده';
  if (relationCollections[key]) {
    const collection = related[relationCollections[key]] || [];
    const found = collection.find(item => item.id === value);
    return found?.name || found?.title || 'مورد حذف‌شده یا نامشخص';
  }
  if (key === 'status') return statusLabels[value] || String(value);
  if (key === 'deletedAt') return value ? 'حذف‌شده' : 'فعال';
  if (key === 'purpose') return purposeLabels[value] || String(value);
  if (key === 'amountUndetermined') return value ? 'نامشخص' : 'مبلغ مشخص';
  if (key === 'pinned') return value ? 'بله' : 'خیر';
  if (['date','startDate','endDate','purchaseDate'].includes(key)) {
    try { return formatJalali(value); } catch { return String(value); }
  }
  if (key === 'amount' || key.toLowerCase().includes('amount')) {
    return typeof value === 'number' ? formatNumber(value) + ' تومان' : String(value) + ' تومان';
  }
  if (typeof value === 'boolean') return value ? 'بله' : 'خیر';
  if (typeof value === 'number') return formatNumber(value);
  if (Array.isArray(value)) {
    if (!value.length) return 'موردی ثبت نشده';
    return value.map(item => typeof item === 'object'
      ? Object.entries(item).filter(([k]) => !hiddenFields.has(k))
          .map(([k,v]) => humanLabel(k) + ': ' + displayValue(k,v,related)).join('، ')
      : displayValue(key,item,related)).join('؛ ');
  }
  if (typeof value === 'object') {
    const entries = Object.entries(value).filter(([k]) => !hiddenFields.has(k));
    return entries.length ? entries.map(([k,v]) => humanLabel(k) + ': ' + displayValue(k,v,related)).join('، ') : '—';
  }
  return String(value);
}
async function getRelatedData(db) {
  const names = ['employers','partners','projects'];
  const entries = await Promise.all(names.map(async name => [name, await db.getAll(name).catch(() => [])]));
  return Object.fromEntries(entries);
}
function buildDifferences(conflict, related) {
  const unwrap = value => value?.record || value?.item || value;
  const local = unwrap(conflict.local);
  const current = unwrap(conflict.current);
  const base = unwrap(conflict.base);
  if (!local || !current || local._syncDeleted || current._syncDeleted) return [];
  const keys = [...new Set([...Object.keys(local), ...Object.keys(current)])]
    .filter(key => !hiddenFields.has(key) && !sameValue(local[key], current[key]));
  return keys.map(key => ({
    label: humanLabel(key),
    local: displayValue(key, local[key], related),
    current: displayValue(key, current[key], related),
    base: base && Object.prototype.hasOwnProperty.call(base, key)
      ? displayValue(key, base[key], related) : '—'
  }));
}

export function initSyncUI(db) {
  if (document.getElementById('pfm-sync-status')) return;
  const conflictQueue = [];
  let activeConflict = null;
  const status = document.createElement('button');
  status.id = 'pfm-sync-status';
  status.type = 'button';
  status.className = 'pfm-sync-status';
  status.textContent = 'وضعیت همگام‌سازی';
  status.setAttribute('aria-live', 'polite');
  status.addEventListener('click', () => db.syncNow());
  document.body.append(status);

  const setStatus = (state, detail = {}) => {
    const map = {
      offline:['آفلاین؛ تغییرات ذخیره می‌شوند','offline'],
      syncing:['در حال همگام‌سازی…','busy'],
      synced:['اطلاعات همگام است','ok'],
      pending:[`تغییرات در انتظار ارسال: ${detail.pending || 0}`,'pending'],
      conflict:['تعارض اطلاعات؛ نیازمند تصمیم شما','conflict'],
      'auth-required':['برای همگام‌سازی دوباره وارد شوید','pending'],
      error:['همگام‌سازی با خطا روبه‌رو شد','error']
    };
    const [label, tone] = map[state] || ['وضعیت همگام‌سازی', ''];
    status.textContent = label;
    status.dataset.state = tone;
    status.title = detail.message || label;
  };
  window.addEventListener('pfm:sync-status', event => setStatus(event.detail.status, event.detail));

  function showConflict(conflict) {
    const existing = conflictQueue.findIndex(item => item.store === conflict.store && item.id === conflict.id);
    if (activeConflict?.store === conflict.store && activeConflict?.id === conflict.id) {
      activeConflict = conflict;
      renderConflict();
      return;
    }
    if (existing >= 0) conflictQueue[existing] = conflict;
    else conflictQueue.push(conflict);
    if (!activeConflict) {
      activeConflict = conflictQueue.shift();
      renderConflict();
    }
  }

  async function renderConflict() {
    if (!activeConflict) return;
    const conflict = activeConflict;
    document.getElementById('pfm-conflict-dialog')?.remove();
    const related = await getRelatedData(db);
    if (activeConflict !== conflict) return;
    const differences = buildDifferences(conflict, related);
    const localExists = Boolean(conflict.local && !conflict.local._syncDeleted);
    const serverExists = Boolean(conflict.current && !conflict.current._syncDeleted);
    let explanation = '';
    if (!localExists && serverExists) explanation = 'این رکورد در دستگاه شما حذف شده، اما روی سرور هنوز وجود دارد.';
    else if (localExists && !serverExists) explanation = 'این رکورد روی سرور حذف شده، اما در دستگاه شما هنوز وجود دارد یا تغییر کرده است.';
    else if (!localExists && !serverExists) explanation = 'وضعیت حذف این رکورد در دو نسخه یکسان نیست.';
    else explanation = differences.length
      ? 'هر دو نسخه این مورد را تغییر داده‌اند؛ تفاوت‌های زیر را بررسی کنید و نسخه موردنظر را نگه دارید.'
      : 'این رکورد در دو نسخه وضعیت متفاوتی دارد. جزئیات فنی با اطلاعات قابل‌نمایش یکسان نیستند.';
    const title = recordTitle(conflict.store, localExists ? conflict.local : conflict.current, related);
    const rows = differences.length ? differences.map(item => `
      <div class="pfm-diff-row">
        <div class="pfm-diff-label">${escapeHtml(item.label)}</div>
        <div class="pfm-diff-values">
          <div><span>قبل از تغییر</span><strong>${escapeHtml(item.base)}</strong></div>
          <div><span>این دستگاه</span><strong>${escapeHtml(item.local)}</strong></div>
          <div><span>روی سرور</span><strong>${escapeHtml(item.current)}</strong></div>
        </div>
      </div>`).join('') : '<p class="pfm-diff-empty">مقدار قابل‌نمایش متفاوتی پیدا نشد؛ ممکن است تفاوت مربوط به حذف یا وضعیت ثبت رکورد باشد.</p>';
    const dialog = document.createElement('section');
    dialog.id = 'pfm-conflict-dialog';
    dialog.className = 'pfm-conflict-backdrop';
    dialog.innerHTML = `
      <div class="pfm-conflict-panel" role="dialog" aria-modal="true" aria-labelledby="pfm-conflict-title">
        <div class="pfm-conflict-heading">
          <div><h2 id="pfm-conflict-title">دو نسخه متفاوت از یک اطلاعات</h2><p>${escapeHtml(collectionLabels[conflict.store] || 'رکورد')} · ${escapeHtml(title)}</p></div>
          <span aria-hidden="true">!</span>
        </div>
        <p class="pfm-conflict-intro">${escapeHtml(explanation)}</p>
        <div class="pfm-diff-list">${rows}</div>
        <div class="pfm-conflict-actions">
          <button type="button" data-choice="local">نگه‌داشتن اطلاعات این دستگاه</button>
          <button type="button" data-choice="server">نگه‌داشتن اطلاعات روی سرور</button>
          <button type="button" data-choice="discard" class="danger">بازگشت به وضعیت قبل از این دو تغییر</button>
        </div>
        <p class="pfm-conflict-note">تا زمان انتخاب، هیچ‌یک از نسخه‌ها جایگزین دیگری نمی‌شود.</p>
      </div>`;
    document.body.append(dialog);
    dialog.querySelectorAll('[data-choice]').forEach(button => {
      button.addEventListener('click', async () => {
        dialog.querySelectorAll('button').forEach(item => item.disabled = true);
        const originalText = button.textContent;
        button.textContent = 'در حال اعمال انتخاب…';
        try {
          await db.resolveConflict(conflict, button.dataset.choice);
          dialog.remove();
          activeConflict = null;
          if (conflictQueue.length) { activeConflict = conflictQueue.shift(); renderConflict(); }
        } catch (error) {
          const note = dialog.querySelector('.pfm-conflict-note');
          note.textContent = error.status === 409
            ? 'اطلاعات روی سرور دوباره تغییر کرده است. نسخه جدید دریافت شد؛ لطفاً تفاوت‌ها را دوباره بررسی کنید.'
            : `اعمال انتخاب انجام نشد: ${error.message}. هر دو نسخه همچنان حفظ شده‌اند؛ دوباره تلاش کنید.`;
          dialog.querySelectorAll('button').forEach(item => item.disabled = false);
          button.textContent = originalText;
        }
      });
    });
  }
  window.addEventListener('pfm:sync-conflict', event => showConflict(event.detail));
  window.addEventListener('pfm:sync-conflict-updated', event => showConflict(event.detail));
  window.addEventListener('pfm:conflict-resolved', () => {
    const dialog = document.getElementById('pfm-conflict-dialog');
    if (dialog) dialog.remove();
  });
  window.addEventListener('offline', () => setStatus('offline'));
  if (!navigator.onLine) setStatus('offline');
  else db.syncState().then(state => {
    if (state.conflicts) setStatus('conflict');
    else if (state.pending) setStatus('pending', state);
    else setStatus('synced');
  }).catch(() => setStatus('offline'));
}
