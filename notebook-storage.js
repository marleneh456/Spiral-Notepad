/* IndexedDB storage. All notebook records are kept in the original namespace,
   but in an isolated database; no other app's storage is modified. */
'use strict';
window.notebookStorage = (() => {
  const main='spiral-notepad-v1', marker='@migration-v1';
  const isKey=k=>typeof k==='string'&&(k===main||k.startsWith(main+':subject:')||k.startsWith(main+':deleted:'));
  let db, cache=new Map(), channel, cacheRevision=null;
  const revisionKey='@storage-revision-v2';
  const touch=s=>s.put(globalThis.crypto?.randomUUID?.()||Date.now()+'-'+Math.random(),revisionKey);
  const listeners=new Set();
  const emit=()=>{for(const fn of listeners)try{fn();}catch(e){console.error(e);}};
  const announce=()=>{try{channel?.postMessage('changed');}catch{}};
  const open=()=>new Promise((resolve,reject)=>{
    const r=indexedDB.open('SpiralNotepadStorage',1);
    r.onupgradeneeded=()=>r.result.createObjectStore('notebooks');
    r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);r.onblocked=()=>reject(Error('Close other notebook tabs, then reload.'));
  });
  // Read and write in one transaction; IndexedDB serializes concurrent writes.
  function transact(mode, work){return new Promise((resolve,reject)=>{
    let tx,result,reason;
    try{tx=db.transaction('notebooks',mode);const s=tx.objectStore('notebooks');
      tx.oncomplete=()=>resolve(result);tx.onabort=()=>reject(reason||tx.error||Error('Notebook storage transaction aborted.'));
      const keys=s.getAllKeys(), values=s.getAll();
      values.onsuccess=()=>{try{const all=new Map(keys.result.map((k,i)=>[k,values.result[i]]));result=work(s,all);}catch(e){reason=e;tx.abort();}};
    }catch(e){reject(e);}
  });}
  const filtered=all=>new Map([...all].filter(([k])=>isKey(k)));
  const same=(a,b)=>a.size===b.size&&[...a].every(([k,v])=>b.has(k)&&b.get(k)===v);
  async function refresh(force=false){
    // A tiny revision read avoids copying the entire IndexedDB on every sync tick.
    const result=await new Promise((resolve,reject)=>{
      const tx=db.transaction('notebooks','readonly'),s=tx.objectStore('notebooks'),r=s.get(revisionKey);
      let next,revision;tx.onabort=()=>reject(tx.error||Error('Notebook read failed.'));
      r.onsuccess=()=>{revision=r.result??null;if(!force&&revision!==null&&revision===cacheRevision)return;
        const keys=s.getAllKeys(),values=s.getAll();values.onsuccess=()=>{next=filtered(new Map(keys.result.map((k,i)=>[k,values.result[i]])));};
      };tx.oncomplete=()=>resolve({next,revision});
    });
    if(result.next){cache=result.next;cacheRevision=result.revision;}return new Map(cache);
  }
  async function init(){
    db=await open();db.onversionchange=()=>db.close();
    const old=new Map();try{for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i);if(isKey(k))old.set(k,localStorage.getItem(k));}}catch{}
    const migrated=await transact('readwrite',(s,all)=>{
      if(all.has(marker)){if(!all.has(revisionKey))touch(s);return false;}
      for(const [k,v] of old)if(v!==null&&!all.has(k)){s.put(v,k);all.set(k,v);}
      s.put('done',marker);touch(s);return true;
    });
    // Only remove the exact migrated values after the transaction committed.
    // Never clear the origin or unrelated applications' storage.
    await refresh(true);
    if(migrated)for(const [k,v] of old)try{if(cache.get(k)===v&&localStorage.getItem(k)===v)localStorage.removeItem(k);}catch{}
    if(typeof BroadcastChannel==='function'){channel=new BroadcastChannel('spiral-notepad-idb-v1');channel.onmessage=()=>refresh(true).then(emit).catch(()=>{});}
    window.addEventListener('focus',()=>refresh().then(emit).catch(()=>{}));
    return migrated;
  }
  async function write(key,value,expected,deletedKey){
    // Only read the edited record and its deletion marker on ordinary saves.
    // Do not clone every image in every notebook for each keystroke.
    await new Promise((resolve,reject)=>{
      const tx=db.transaction('notebooks','readwrite'),s=tx.objectStore('notebooks');let reason;
      tx.oncomplete=resolve;tx.onabort=()=>reject(reason||tx.error||Error('Notebook save failed.'));
      const old=s.get(key),deleted=s.get(deletedKey);
      deleted.onsuccess=()=>{try{if((old.result??null)!==expected||deleted.result!==undefined)throw Error('This notepad changed or was deleted in another window.');s.put(value,key);touch(s);}catch(e){reason=e;tx.abort();}};
    });
    cache.set(key,value);cacheRevision=null;announce();
  }
  async function remove(key,deletedKey,expected){
    cache=await transact('readwrite',(s,all)=>{
      if((all.get(key)??null)!==expected||all.has(deletedKey))throw Error('This notepad changed in another window.');
      s.put('1',deletedKey);s.delete(key);touch(s);all.set(deletedKey,'1');all.delete(key);return filtered(all);
    });cacheRevision=null;announce();
  }
  async function replace(before,next){
    cache=await transact('readwrite',(s,all)=>{
      if(!same(filtered(all),before))throw Error('Another notepad changed during sync. Try again.');
      for(const k of before.keys())if(!next.has(k))s.delete(k);
      for(const [k,v] of next)if(before.get(k)!==v)s.put(v,k);
      touch(s);
      return new Map(next);
    });cacheRevision=null;announce();
  }
  // App-only clipboard. The key is deliberately outside isKey(), so it is
  // never included in notebook backups, sync snapshots or subject listings.
  const clipboardKey='@table-clipboard-v1';
  function readTableClipboard(){return new Promise((resolve,reject)=>{
    try{const tx=db.transaction('notebooks','readonly'),req=tx.objectStore('notebooks').get(clipboardKey);
      tx.oncomplete=()=>resolve(typeof req.result==='string'?req.result:null);
      tx.onabort=()=>reject(tx.error||Error('Clipboard read failed.'));
    }catch(e){reject(e);}
  });}
  function writeTableClipboard(html){return new Promise((resolve,reject)=>{
    try{const tx=db.transaction('notebooks','readwrite');tx.objectStore('notebooks').put(html,clipboardKey);
      tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error||Error('Clipboard write failed.'));
    }catch(e){reject(e);}
  });}
  const cutKey='@object-cut-clipboard-v1';
  function readCutClipboard(){return new Promise((resolve,reject)=>{try{const tx=db.transaction('notebooks','readonly'),req=tx.objectStore('notebooks').get(cutKey);tx.oncomplete=()=>resolve(req.result||null);tx.onabort=()=>reject(tx.error||Error('Clipboard read failed.'));}catch(e){reject(e);}});}
  function writeCutClipboard(payload){return new Promise((resolve,reject)=>{try{const tx=db.transaction('notebooks','readwrite');tx.objectStore('notebooks').put(payload,cutKey);tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error||Error('Clipboard write failed.'));}catch(e){reject(e);}});}
  return {init,refresh,write,remove,replace,readTableClipboard,writeTableClipboard,readCutClipboard,writeCutClipboard,get:k=>cache.get(k)??null,entries:()=>new Map(cache),onChange:fn=>listeners.add(fn)};
})();
