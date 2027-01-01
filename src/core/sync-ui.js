import './sync-ui.css';

const labels = {
  employers:'کارفرما', partners:'شریک', projects:'پروژه', projectShares:'سهم پروژه',
  receipts:'دریافتی', receiptAllocations:'تخصیص دریافتی', employerCredits:'اعتبار کارفرما',
  expenses:'هزینه', partnerTransfers:'انتقال بین شرکا', dailyActivities:'فعالیت روزانه',
  equipment:'ابزارآلات', tags:'برچسب'
};

function safe(value) {
  return (JSON.stringify(value, null, 2) || '—').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/\"/g,'&quot;').replace(/'/g,'&#39;');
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

  function renderConflict() {
    if (!activeConflict) return;
    const conflict = activeConflict;
    document.getElementById('pfm-conflict-dialog')?.remove();
    const dialog = document.createElement('section');
    dialog.id = 'pfm-conflict-dialog';
    dialog.className = 'pfm-conflict-backdrop';
    dialog.innerHTML = `
      <div class="pfm-conflict-panel" role="dialog" aria-modal="true" aria-labelledby="pfm-conflict-title">
        <div class="pfm-conflict-heading">
          <div><h2 id="pfm-conflict-title">تعارض در اطلاعات</h2><p>${labels[conflict.store] || 'رکورد'} — ${String(conflict.id).replace(/[<>&"]/g, '')}</p></div>
          <span aria-hidden="true">!</span>
        </div>
        <p class="pfm-conflict-intro">این رکورد در این دستگاه و روی سرور به شکل متفاوتی تغییر کرده است. هیچ‌کدام از نسخه‌ها هنوز حذف نشده‌اند.</p>
        <div class="pfm-conflict-versions">
          <section><h3>نسخه این دستگاه</h3><pre>${safe(conflict.local)}</pre></section>
          <section><h3>آخرین نسخه سرور</h3><pre>${safe(conflict.current)}</pre></section>
        </div>
        <div class="pfm-conflict-actions">
          <button type="button" data-choice="local">استفاده از نسخه این دستگاه</button>
          <button type="button" data-choice="server">استفاده از نسخه سرور</button>
          <button type="button" data-choice="discard" class="danger">حذف هر دو تغییر و بازگشت به نسخه قبلی</button>
        </div>
        <p class="pfm-conflict-note">تا زمان انتخاب، این رکورد همگام‌سازی نمی‌شود و هر دو نسخه نگهداری می‌شوند.</p>
      </div>`;
    document.body.append(dialog);
    dialog.querySelectorAll('[data-choice]').forEach(button => {
      button.addEventListener('click', async () => {
        dialog.querySelectorAll('button').forEach(item => item.disabled = true);
        button.textContent = 'در حال اعمال انتخاب…';
        try {
          await db.resolveConflict(conflict, button.dataset.choice);
          dialog.remove();
          activeConflict = null;
          if (conflictQueue.length) { activeConflict = conflictQueue.shift(); renderConflict(); }
        } catch (error) {
          const note = dialog.querySelector('.pfm-conflict-note');
          note.textContent = error.status === 409
            ? 'این رکورد دوباره در سرور تغییر کرده است؛ نسخه جدید سرور نمایش داده شد. دوباره انتخاب کنید.'
            : `اعمال انتخاب انجام نشد: ${error.message}. هر دو نسخه همچنان حفظ شده‌اند؛ دوباره تلاش کنید.`;
          dialog.querySelectorAll('button').forEach(item => item.disabled = false);
          button.textContent = button.dataset.choice === 'local' ? 'استفاده از نسخه این دستگاه' :
            button.dataset.choice === 'server' ? 'استفاده از نسخه سرور' : 'حذف هر دو تغییر و بازگشت به نسخه قبلی';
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
