// src/main.js
import './styles/main.css';
import { createIcons } from 'lucide';
import { getIcons } from './ui/components/icons.js';
if(typeof window!=='undefined'){
  const icons=getIcons();const renderIcons=()=>createIcons({icons});
  window.lucide={createIcons:renderIcons,icons};
}
import {state} from './core/state.js';
import {db} from './core/db.js';
import {initSyncUI} from './core/sync-ui.js';
import {initRouter,registerRoute,navigate} from './core/router.js';
import {renderShell,refreshHeader} from './ui/components/shell.js';
import './ui/components/toast.js';
import './ui/components/sheet.js';
import {renderDashboardPage} from './ui/screens/dashboard.js';
import {renderProjectsPage,renderProjectDetailPage} from './ui/screens/projects.js';
import {renderActivityPage,renderAddActivityPage} from './ui/screens/activity.js';
import {renderEmployersPage} from './ui/screens/employers.js';
import {renderPartnersPage} from './ui/screens/partners.js';
import {renderTransactionsPage,renderAddTransactionPage} from './ui/screens/transactions.js';
import {renderAddExpensePage,renderAddTransferPage} from './ui/screens/expenses.js';
import {renderOnboardingPage} from './ui/screens/onboarding.js';

async function renderReportsPageLazy(params){const {renderReportsPage}=await import('./ui/screens/reports.js');renderReportsPage(params);}
async function renderBackupPageLazy(params){const {renderBackupPage}=await import('./ui/screens/backup.js');renderBackupPage(params);}
async function renderSettingsPageLazy(params){const {renderSettingsPage}=await import('./ui/screens/backup.js');renderSettingsPage(params);}
async function renderEquipmentPageLazy(params){const {renderEquipmentPage}=await import('./ui/screens/equipment.js');renderEquipmentPage(params);}

let initialized=false;
const API='/server/api.php';
function showLogin(message=''){
  const app=document.getElementById('app');
  app.innerHTML=`<main class="min-h-screen flex items-center justify-center p-5"><form id="pfm-login" class="w-full max-w-sm rounded-2xl border border-line bg-ink-soft p-6 shadow-2xl"><div class="text-center mb-6"><div class="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-brand text-white"><i data-lucide="lock-keyhole" class="h-7 w-7"></i></div><h1 class="text-xl font-bold">مدیریت مالی پروژه‌ها</h1><p class="mt-2 text-sm text-fg-muted">برای ورود، رمز عبور را وارد کنید</p></div><label for="pfm-password" class="mb-2 block text-sm">رمز عبور</label><input id="pfm-password" type="password" autocomplete="current-password" required class="h-12 w-full rounded-xl border border-line bg-ink px-4 text-sm outline-none focus:border-brand" placeholder="رمز عبور"><p id="pfm-login-error" class="mt-3 min-h-5 text-xs text-danger">${message}</p><button class="mt-2 h-11 w-full rounded-xl bg-brand text-white font-semibold" type="submit">ورود</button></form></main>`;
  if(window.lucide)window.lucide.createIcons();
  document.getElementById('pfm-login').addEventListener('submit',async event=>{
    event.preventDefault();const button=event.currentTarget.querySelector('button');const error=document.getElementById('pfm-login-error');
    button.disabled=true;button.textContent='در حال بررسی…';error.textContent='';
    try{
      const response=await fetch(API+'?action=auth.login',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({password:document.getElementById('pfm-password').value})});
      const result=await response.json();if(!response.ok||!result.ok)throw new Error(result.error||'ورود ناموفق بود');
      await db.setLocalSession(true);
      await init();
    }catch(e){error.textContent=e.message;button.disabled=false;button.textContent='ورود';}
  });
}
async function start(){
  if('serviceWorker' in navigator){
    navigator.serviceWorker.register('/sw.js').catch(error=>console.warn('PWA service worker registration failed:',error));
  }
  initSyncUI(db);
  try{
    const response=await fetch(API+'?action=auth.status',{credentials:'same-origin',cache:'no-store'});
    const result=await response.json();
    if(!response.ok||!result.ok)throw new Error(result.error||'سرور آماده نیست');
    if(result.authenticated){
      await db.setLocalSession(true);
      await init();
    }else{
      await db.logoutLocal();
      showLogin();
    }
  }catch(e){
    if(await db.hasLocalSession()){
      try{await init();return;}catch(localError){console.error('Offline startup failed:',localError);}
    }
    const app=document.getElementById('app');
    app.innerHTML=`<main class="min-h-screen flex items-center justify-center p-6 text-center"><div><h2 class="text-lg font-bold mb-2">اتصال به سرور برقرار نشد</h2><p class="text-sm text-fg-muted">برای اولین ورود، اتصال اینترنت لازم است. پس از ورود موفق، می‌توانید بدون اینترنت نیز از برنامه استفاده کنید.</p><button onclick="location.reload()" class="mt-4 h-11 px-5 rounded-xl bg-brand text-white">تلاش مجدد</button></div></main>`;
  }
}
window.addEventListener('pfm:unauthorized',()=>{initialized=false;showLogin('نشست سرور پایان یافته است؛ برای همگام‌سازی دوباره وارد شوید. اطلاعات ذخیره‌شده روی این دستگاه حفظ شده‌اند.');});
window.addEventListener('pfm:conflict-resolved',()=>{state.hydrate().catch(error=>console.error('State refresh after conflict failed:',error));});
window.addEventListener('pfm:storage-error',event=>console.error('Settings were not saved on server:',event.detail));
async function init(){
  if(initialized)return;initialized=true;
  try{
    await state.hydrate();
    db.syncNow();
    const routes=[
      ['/dashboard',renderDashboardPage],['/projects',renderProjectsPage],['/project/:id',renderProjectDetailPage],
      ['/activity',renderActivityPage],['/activity/add',renderAddActivityPage],['/reports',renderReportsPageLazy],
      ['/employers',renderEmployersPage],['/partners',renderPartnersPage],['/equipment',renderEquipmentPageLazy],
      ['/transactions',renderTransactionsPage],['/transaction/add',renderAddTransactionPage],
      ['/expense/add',renderAddExpensePage],['/transfer/add',renderAddTransferPage],
      ['/backup',renderBackupPageLazy],['/settings',renderSettingsPageLazy],['/profile',(await import('./ui/screens/profile.js')).renderProfilePage],
      ['/onboarding',renderOnboardingPage]
    ];
    for(const [path,handler] of routes)registerRoute(path,(params)=>{
      const settings=state.data.settings||{};
      if(!settings.onboardingCompleted&&path!=='/onboarding'){navigate('/onboarding');return;}
      if(path==='/onboarding'){renderOnboardingPage();return;}
      renderShell();handler(params);refreshHeader();if(window.lucide)window.lucide.createIcons();
    });
    initRouter();
  }catch(e){
    initialized=false;console.error('App init failed:',e);
    const app=document.getElementById('app');if(app)app.innerHTML=`<div class="min-h-screen flex items-center justify-center p-6 text-center"><div><h2 class="text-lg font-bold mb-2">خطا در راه‌اندازی اپ</h2><p class="text-sm text-fg-muted mb-4">${e.message||'خطای ناشناخته'}</p><button onclick="location.reload()" class="h-11 px-5 rounded-xl bg-brand text-white">تلاش مجدد</button></div></div>`;
  }
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start);else start();
