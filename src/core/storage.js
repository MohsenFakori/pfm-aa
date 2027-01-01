// Server-backed settings with a synchronous in-memory facade for existing UI modules.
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
async function remote(action,body) {
  const response=await fetch(`${API}?action=${action}`,{
    method:body===undefined?'GET':'POST',credentials:'same-origin',cache:'no-store',
    headers:body===undefined?{'Accept':'application/json'}:{'Accept':'application/json','Content-Type':'application/json'},
    body:body===undefined?undefined:JSON.stringify(body)
  });
  const result=await response.json();
  if(!response.ok||!result.ok) {
    if(response.status===401) window.dispatchEvent(new CustomEvent('pfm:unauthorized'));
    throw new Error(result.error||'خطا در ذخیره‌سازی اطلاعات');
  }
  return result;
}
function persist(key,value) {
  // Serialize writes to preserve ordering during backup restoration.
  writeQueue=writeQueue.then(()=>remote('settings.save',{key,value})).catch(error=>{
    console.error('Server settings save failed:',key,error);
    window.dispatchEvent(new CustomEvent('pfm:storage-error',{detail:{key,message:error.message}}));
  });
  return writeQueue;
}
export const storage = {
  async loadRemote() {
    const result=await remote('settings.get');
    const s=result.settings||{};
    cache.settings={...DEFAULT_SETTINGS,...(s.settings||{})};
    cache.customOrders={...DEFAULT_CUSTOM_ORDERS,...(s.customOrders||{})};
    cache.onboarding=s.onboarding||{completed:false,step:0};
    cache.dashboardShortcuts=Array.isArray(s.dashboardShortcuts)?s.dashboardShortcuts:[...DEFAULT_DASHBOARD_SHORTCUTS];
    cache.autoBackup=s.autoBackup||{enabled:false,lastBackup:null,data:null};
    cache.templates=Array.isArray(s.templates)?s.templates:[];
    return cache;
  },
  getSettings(){return {...cache.settings};},
  saveSettings(settings){cache.settings={...cache.settings,...settings};persist('settings',cache.settings);return {...cache.settings};},
  getCustomOrders(){return {...cache.customOrders};},
  getCustomOrder(key){return cache.customOrders[key]||[];},
  saveCustomOrder(key,ids){cache.customOrders={...cache.customOrders,[key]:ids};persist('customOrders',cache.customOrders);return cache.customOrders;},
  getAllCustomOrders(){return {...cache.customOrders};},
  getOnboardingState(){return {...cache.onboarding};},
  saveOnboardingState(value){cache.onboarding=value;persist('onboarding',value);},
  getDashboardShortcuts(){return [...cache.dashboardShortcuts];},
  saveDashboardShortcuts(ids){cache.dashboardShortcuts=[...ids];persist('dashboardShortcuts',cache.dashboardShortcuts);},
  getAutoBackup(){return {...cache.autoBackup};},
  saveAutoBackup(value){cache.autoBackup=value;persist('autoBackup',value);},
  getTemplates(){return [...cache.templates];},
  saveTemplates(value){cache.templates=[...value];persist('templates',cache.templates);},
  clearAll(){
    cache.settings={...DEFAULT_SETTINGS};cache.customOrders={...DEFAULT_CUSTOM_ORDERS};
    cache.onboarding={completed:false,step:0};cache.dashboardShortcuts=[...DEFAULT_DASHBOARD_SHORTCUTS];
    cache.autoBackup={enabled:false,lastBackup:null,data:null};cache.templates=[];
    writeQueue=writeQueue.then(()=>remote('settings.clear')).catch(error=>console.error('Server settings clear failed:',error));
    return writeQueue;
  },
  flush(){return writeQueue;},
  exportAll(){
    return {
      SETTINGS:cache.settings,CUSTOM_ORDERS:cache.customOrders,ONBOARDING:cache.onboarding,
      DASHBOARD_SHORTCUTS:cache.dashboardShortcuts,AUTO_BACKUP:cache.autoBackup,TEMPLATES:cache.templates
    };
  },
  importAll(data){
    if(data.SETTINGS)this.saveSettings(data.SETTINGS);
    if(data.CUSTOM_ORDERS){cache.customOrders=data.CUSTOM_ORDERS;persist('customOrders',cache.customOrders);}
    if(data.ONBOARDING)this.saveOnboardingState(data.ONBOARDING);
    if(data.DASHBOARD_SHORTCUTS)this.saveDashboardShortcuts(data.DASHBOARD_SHORTCUTS);
    if(data.AUTO_BACKUP)this.saveAutoBackup(data.AUTO_BACKUP);
    if(data.TEMPLATES)this.saveTemplates(data.TEMPLATES);
  }
};
