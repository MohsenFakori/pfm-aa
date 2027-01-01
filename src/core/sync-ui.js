import './sync-ui.css';

export function initSyncUI(db) {
  if (document.getElementById('pfm-sync-status')) return;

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
      offline: ['آفلاین؛ تغییرات ذخیره می‌شوند', 'offline'],
      syncing: ['در حال همگام‌سازی…', 'busy'],
      synced: ['اطلاعات همگام است', 'ok'],
      pending: [`تغییرات در انتظار ارسال: ${detail.pending || 0}`, 'pending'],
      'auth-required': ['برای همگام‌سازی دوباره وارد شوید', 'pending'],
      error: ['همگام‌سازی با خطا روبه‌رو شد', 'error']
    };
    const [label, tone] = map[state] || ['وضعیت همگام‌سازی', ''];
    status.textContent = label;
    status.dataset.state = tone;
    status.title = detail.message || label;
  };

  window.addEventListener('pfm:sync-status', event => setStatus(event.detail.status, event.detail));
  window.addEventListener('offline', () => setStatus('offline'));
  if (!navigator.onLine) setStatus('offline');
  else db.syncState().then(state => {
    if (state.pending) setStatus('pending', state);
    else setStatus('synced');
  }).catch(() => setStatus('offline'));
}
