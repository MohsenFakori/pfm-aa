// src/core/state.js
// Central state manager; financial/domain calculations are unchanged.
import { repo } from './repository.js';
import { storage } from './storage.js';
import { events, EVENT_TYPES } from './events.js';
import { clearCalcCache } from '../domain/calculations.js';

const state = {
  data:{
    employers:[],partners:[],projects:[],projectShares:[],receipts:[],receiptAllocations:[],
    employerCredits:[],expenses:[],partnerTransfers:[],dailyActivities:[],equipment:[],tags:[],
    settings:storage.getSettings(),customOrders:storage.getCustomOrders(),
    dashboardShortcuts:storage.getDashboardShortcuts()
  },
  hydrated:false,subscribers:new Map(),
  subscribe(path,callback){
    if(!this.subscribers.has(path))this.subscribers.set(path,new Set());
    this.subscribers.get(path).add(callback);callback(this.get(path));
    return()=>{const set=this.subscribers.get(path);if(set)set.delete(callback);};
  },
  emit(path){
    const set=this.subscribers.get(path);if(!set)return;
    const value=this.get(path);
    for(const cb of set){try{cb(value);}catch(e){console.error(`State subscriber error for "${path}":`,e);}}
  },
  get(path){return path.split('.').reduce((value,key)=>value==null?undefined:value[key],this.data);},
  set(path,value){
    const parts=path.split('.');let current=this.data;
    for(let i=0;i<parts.length-1;i++)current=current[parts[i]];
    current[parts.at(-1)]=value;this.emit(path);if(parts.length>1)this.emit(parts[0]);
  },
  async hydrate(){
    try{
      await storage.loadRemote();
      const names=['employers','partners','projects','projectShares','receipts','receiptAllocations','employerCredits','expenses','partnerTransfers','dailyActivities','equipment','tags'];
      const values=await Promise.all(names.map(name=>repo[name].getAll()));
      names.forEach((name,index)=>{this.data[name]=values[index];});
      this.data.settings=storage.getSettings();
      this.data.customOrders=storage.getCustomOrders();
      this.data.dashboardShortcuts=storage.getDashboardShortcuts();
      this.hydrated=true;events.emit(EVENT_TYPES.STATE_HYDRATED);return this.data;
    }catch(e){console.error('State hydration failed:',e);throw e;}
  },
  updateEntity(collectionName,entity){
    const list=this.data[collectionName]||[];const idx=list.findIndex(item=>item.id===entity.id);
    if(idx>=0)list[idx]=entity;else list.push(entity);
    this.data[collectionName]=list;this.emit(collectionName);clearCalcCache();
  },
  removeEntity(collectionName,id){
    this.data[collectionName]=(this.data[collectionName]||[]).filter(item=>item.id!==id);
    this.emit(collectionName);clearCalcCache();
  },
  updateSettings(patch){
    const next={...this.data.settings,...patch};this.data.settings=next;
    storage.saveSettings(next);this.emit('settings');events.emit(EVENT_TYPES.SETTINGS_UPDATED,next);
  },
  updateCustomOrder(key,ids){
    this.data.customOrders[key]=ids;storage.saveCustomOrder(key,ids);this.emit('customOrders');
  }
};
export {state};
