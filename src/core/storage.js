import { offlineStore } from './offline-store.js';

const DEFAULT_SETTINGS = {
  userName:'', avatarColor:'brand', avatarIcon:'', unit:'toman', calendar:'jalali',
  theme:'dark', autoBackup:false, lastBackup:null, onboardingCompleted:false
};
const DEFAULT_CUSTOM_ORDERS = { employers:[],partners:[],projects_active:[],projects_completed:[],projects_archived:[] };
const DEFAULT_DASHBOARD_SHORTCUTS = ['add_receipt','add_expense','add_activity','export_json'];
const cache = {
  settings:{...DEFAULT_SETTINGS}, customOrders:{...DEFAULT_CUSTOM_ORDERS},
  onboarding:{completed:false,step:0}, dashboardShortcuts:[...DEFAULT_DASHBOARD_SHORTCUTS],
  autoBackup:{enabled:false,lastBackup:null,data:null}, templates:[]
};
const API='/server/api.php';
let writeQueue=Promise.resolve();

function snapshot() {
  return {
    SETTINGS:cache.settings,CUSTOM_ORDERS:cache.customOrders,ONBOARDING:cache.onboarding,
    DASHBOARD_SHORTCUTS:cache.dashboardShortcuts,AUTO_BACKUP:cache.autoBackup,TEMPLATES:cache.templates
  };
}
function applySnapshot(data = {}) {
  if(data.SETTINGS)cache.settings={...DEFAULT_SETTINGS,...data.SETTINGS};
  if(data.CUSTOM_ORDERS)cache.customOrders={...DEFAULT_CUSTOM_ORDERS,...data.CUSTOM_ORDERS};
  if(data.ONBOARDING)cache.onboarding=data.ONBOARDING;
  if(Array.isArray(data.DASHBOARD_SHORTCUTS))cache.dashboardShortcuts=data.DASHBOARD_SHORTCUTS;
  if(data.AUTO_BACKUP)cache.autoBackup=data.AUTO_BACKUP;
  if(Array.isArray(data.TEMPLATES))cache.templates=data.TEMPLATES;
}
async function remote(action,body) {
  const response=await fetch(`${API}?action=${action}`,{
    method:body===undefined?'GET':'POST',credentials:'same-origin',cache:'no-store',
    headers:body===undefined?{'Accept':'application/json'}:{'Accept':'application/json','Content-Type':'application/json'},
    body:body===undefined?undefined:JSON.stringify(body)
  });
  const result=await response.json();
  if(!response.ok||!result.ok) {
    if(response.status===401)window.dispatchEvent(new CustomEvent('pfm:unauthorized'));
    throw new Error(result.error||'خطا در ذخیره‌سازی اطلاعات');
  }
  return result;
}
async function persistLocal() {
  await offlineStore.setMeta('settingsCache',snapshot());
  await offlineStore.setMeta('settingsPending',true);
}
async function flushPendingSettings() {
  if(!navigator.onLine)return;
  const pending=await offlineStore.getMeta('settingsPending');
  if(!pending)return;
  const data=snapshot();
  const entries=[
    ['settings',data.SETTINGS],['customOrders',data.CUSTOM_ORDERS],['onboarding',data.ONBOARDING],
    ['dashboardShortcuts',data.DASHBOARD_SHORTCUTS],['autoBackup',data.AUTO_BACKUP],['templates',data.TEMPLATES]
  ];
  for(const [key,value] of entries)await remote('settings.save',{key,value});
  await offlineStore.setMeta('settingsPending',false);
}
function persist(key,value) {
  writeQueue=writeQueue.then(async()=>{
    await persistLocal();
    if(navigator.onLine) {
      try { await flushPendingSettings(); }
      catch(error) {
        console.error('Settings sync deferred:',error);
        window.dispatchEvent(new CustomEvent('pfm:storage-error',{detail:{key,message:error.message}}));
      }
    }
  });
  return writeQueue;
}

export const storage = {
  async loadRemote() {
    const pendingLocal=await offlineStore.getMeta('settingsPending');
    const cachedLocal=await offlineStore.getMeta('settingsCache');
    if(pendingLocal && cachedLocal) {
      applySnapshot(cachedLocal);
      if(navigator.onLine) {
        try { await flushPendingSettings(); }
        catch(error) { console.warn('Pending settings remain queued:',error.message); }
      }
      return cache;
    }
    try {
      const result=await remote('settings.get');
      const s=result.settings||{};
      cache.settings={...DEFAULT_SETTINGS,...(s.settings||{})};
      cache.customOrders={...DEFAULT_CUSTOM_ORDERS,...(s.customOrders||{})};
      cache.onboarding=s.onboarding||{completed:false,step:0};
      cache.dashboardShortcuts=Array.isArray(s.dashboardShortcuts)?s.dashboardShortcuts:[...DEFAULT_DASHBOARD_SHORTCUTS];
      cache.autoBackup=s.autoBackup||{enabled:false,lastBackup:null,data:null};
      cache.templates=Array.isArray(s.templates)?s.templates:[];
      await offlineStore.setMeta('settingsCache',snapshot());
      return cache;
    } catch(error) {
      const local=await offlineStore.getMeta('settingsCache');
      if(!local)throw error;
      applySnapshot(local);
      return cache;
    }
  },
  getSettings(){return {...cache.settings};},
  saveSettings(settings){cache.settings={...cache.settings,...settings};persist('settings');return {...cache.settings};},
  getCustomOrders(){return {...cache.customOrders};},
  getCustomOrder(key){return cache.customOrders[key]||[];},
  saveCustomOrder(key,ids){cache.customOrders={...cache.customOrders,[key]:ids};persist('customOrders');return cache.customOrders;},
  getAllCustomOrders(){return {...cache.customOrders};},
  getOnboardingState(){return {...cache.onboarding};},
  saveOnboardingState(value){cache.onboarding=value;persist('onboarding');},
  getDashboardShortcuts(){return [...cache.dashboardShortcuts];},
  saveDashboardShortcuts(ids){cache.dashboardShortcuts=[...ids];persist('dashboardShortcuts');},
  getAutoBackup(){return {...cache.autoBackup};},
  saveAutoBackup(value){cache.autoBackup=value;persist('autoBackup');},
  getTemplates(){return [...cache.templates];},
  saveTemplates(value){cache.templates=[...value];persist('templates');},
  clearAll(){
    cache.settings={...DEFAULT_SETTINGS};cache.customOrders={...DEFAULT_CUSTOM_ORDERS};
    cache.onboarding={completed:false,step:0};cache.dashboardShortcuts=[...DEFAULT_DASHBOARD_SHORTCUTS];
    cache.autoBackup={enabled:false,lastBackup:null,data:null};cache.templates=[];
    writeQueue=writeQueue.then(async()=>{await persistLocal();if(navigator.onLine)await flushPendingSettings();});
    return writeQueue;
  },
  flush(){return writeQueue;},
  exportAll(){return snapshot();},
  importAll(data){applySnapshot(data);persist('import');}
};

window.addEventListener('online',()=>{flushPendingSettings().catch(error=>console.error('Settings sync failed:',error));});
