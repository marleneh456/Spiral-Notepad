/* IndexedDB storage, transactional writes, and one-time migration. */
'use strict';
window.notebookStorage = (() => {
  const base='spiral-notepad-v1', marker='__migration_v1__';
  const owns=k=>k===base|| (typeof k==='string'&&(k.startsWith(base+':subject:')||k.startsWith(base+':deleted:')));
  let db, channel; let cache=new Map();
  const listeners=new Set();
  const notify=()=>{try{channel?.postMessage('changed');}catch{};try{localStorage.setItem('spiral-notepad-idb-change',String(Date.now())+Math.random());}catch{}};
  function legacy(){const out=new Map();try{for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i);if(owns(k))out.set(k,localStorage.getItem(k));}}catch{}return out;}
  function transaction(mode,work){return new Promise((resolve,reject)=>{if(!db){reject(Error('IndexedDB is unavailable.'));return;}let tx,result,problem;try{tx=db.transaction('notebooks',mode);const s=tx.objectStore('notebooks');tx.oncomplete=()=>resolve(result);tx.onabort=()=>reject(problem||tx.error||Error('Storage transaction aborted.'));tx.onerror=()=>{};work(s,v=>{result=v;},err=>{problem=err;try{tx.abort();}catch{}});}catch(e){try{tx?.abort();}catch{}reject(e);}});}
  function readAll(mode,fn){return transaction(mode,(s,done,fail)=>{const result=new Map();const r=s.openCursor();r.onsuccess=()=>{const c=r.result;if(c){result.set(c.key,c.value);c.continue();}else{try{fn(result,s,done);}catch(e){fail(e);}}};});}
  const filtered=m=>new Map([...m].filter(([k])=>owns(k)));
  async function refresh(){const m=await readAll('readonly',(m,s,done)=>done(filtered(m)));cache=m;return new Map(m);}
  async function init(){const old=legacy();cache=old;db=await new Promise((resolve,reject)=>{const r=indexedDB.open('SpiralNotepadStorage',1);r.onupgradeneeded=()=>r.result.createObjectStore('notebooks');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);r.onblocked=()=>reject(Error('Close other notepad windows and reload.'));});db.onversionchange=()=>db.close();
    const copied=await readAll('readwrite',(m,s,done)=>{const copied=new Map();if(!m.has(marker)){for(const [k,v] of old){if(!m.has(k)){s.put(v,k);copied.set(k,v);}}s.put('1',marker);}done(copied);});
    await refresh(); // Only remove old values after successful commit and readback.
    for(const [k,v] of copied){try{if(cache.get(k)===v&&localStorage.getItem(k)===v)localStorage.removeItem(k);}catch{}}
    try{channel=new BroadcastChannel('spiral-notepad-idb');channel.onmessage=()=>listeners.forEach(f=>f());}catch{}
    window.addEventListener('storage',e=>{if(e.key==='spiral-notepad-idb-change'||owns(e.key)||e.key===null)listeners.forEach(f=>f());});
    return cache;
  }
  async function change(fn){const next=await readAll('readwrite',(all,s,done)=>{const before=filtered(all),next=new Map(before);fn(next,before);for(const k of before.keys())if(!next.has(k))s.delete(k);for(const [k,v] of next)if(before.get(k)!==v)s.put(v,k);done(next);});cache=next;notify();return new Map(next);}
  async function saveSubject(key,deletedKey,expected,raw){await transaction('readwrite',(s,done,fail)=>{const r=s.get(deletedKey);r.onsuccess=()=>{if(r.result!==undefined){fail(Error('This notepad was deleted in another window'));return;}const q=s.get(key);q.onsuccess=()=>{if((q.result??null)!==expected){fail(Error('This notepad changed in another window'));return;}s.put(raw,key);done();};};});cache.set(key,raw);notify();}
  return {init,refresh,change,saveSubject,get:k=>cache.get(k)??null,entries:()=>new Map(cache),onChange:f=>listeners.add(f),owns};
})();
