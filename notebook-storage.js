/* Existing notebook IDs and database are retained. New records store metadata
   and sheet bodies separately. Legacy JSON is read without destructive conversion. */
'use strict';
window.notebookStorage=(()=>{
 const main='spiral-notepad-v1', marker='@migration-v1', revisionKey='@storage-revision-v2', fmt='sheet-records-v2', sheetPrefix='@sheet-v2:';
 // Phones open notebook metadata only. The full sheet stays in IndexedDB
 // until the editor or sync explicitly requests it.
 const lowMemory=globalThis.NOTEBOOK_SAFE_MODE===true||/iPhone|iPad|iPod|Android/i.test(globalThis.navigator?.userAgent||'')||(globalThis.navigator?.platform==='MacIntel'&&(globalThis.navigator?.maxTouchPoints||0)>1);
 const REF=Symbol('notebook-sheet-ref');
 const refOf=x=>x&&typeof x==='object'?x[REF]:undefined;
 const isRef=x=>typeof refOf(x)==='string';
 const infoOf=x=>({heading:typeof x?.heading==='string'?x.heading:'',...(typeof x?.linkId==='string'?{linkId:x.linkId}:{}),...(Number.isFinite(x?.size)?{size:x.size}:typeof x?.html==='string'?{size:x.html.length}: {})});
 const validHash=h=>typeof h==='string'&&/^[0-9a-f]{64}$/.test(h);
 const describe=(ref,info)=>({[REF]:ref,...infoOf(info),...(validHash(info?.syncHash)?{syncHash:info.syncHash}:{})});
 const knownHash=sheet=>isRef(sheet)&&validHash(sheet.syncHash)?sheet.syncHash:null;
 const allInfo=(header,ref)=>header?.info?.[ref]||{};
 const overlayInfo=(body,info)=>typeof info?.linkId==='string'&&info.linkId!==body.linkId?{...body,linkId:info.linkId}:body;
 const isKey=k=>typeof k==='string'&&(k===main||k.startsWith(main+':subject:')||k.startsWith(main+':deleted:'));
 const range=()=>IDBKeyRange.bound(main,main+'\uffff');
 const uid=()=>globalThis.crypto?.randomUUID?.()||Date.now()+'-'+Math.random().toString(36).slice(2)+'-'+Math.random().toString(36).slice(2);
 const touch=(s,id=uid())=>(s.put(id,revisionKey),id);
 const split=x=>x&&typeof x==='object'&&x.format===fmt;
 const token=x=>split(x)?x.rev:x;
 const equal=(a,b)=>{
  if(a===b)return true;
  if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false;
  const keys=Object.keys(a);return keys.length===Object.keys(b).length&&keys.every(k=>Object.prototype.hasOwnProperty.call(b,k)&&equal(a[k],b[k]));
 };
 let db,cache=new Map(),headers=new Map(),cacheRevision=null,channel;
 const listeners=new Set();
 const emit=()=>{for(const fn of listeners)try{fn();}catch(e){console.error(e);}};
 const announce=()=>{try{channel?.postMessage('changed');}catch{}};
 const open=()=>new Promise((resolve,reject)=>{
  const r=indexedDB.open('SpiralNotepadStorage',2);
  r.onupgradeneeded=()=>{if(!r.result.objectStoreNames.contains('notebooks'))r.result.createObjectStore('notebooks');};
  r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);r.onblocked=()=>reject(Error('Close older Spiral Notepad tabs, then reload.'));
 });
 function run(mode,fn){
  return new Promise((resolve,reject)=>{
   let tx,result,reason;
   try{
    tx=db.transaction('notebooks',mode);const s=tx.objectStore('notebooks');
    tx.oncomplete=()=>resolve(result);tx.onabort=()=>reject(reason||tx.error||Error('Notebook storage transaction failed.'));
    const fail=e=>{reason=e;try{tx.abort();}catch{reject(e);}};
    const safe=f=>()=>{try{f();}catch(e){fail(e);}};
    fn(s,v=>{result=v;},safe,fail);
   }catch(e){reject(e);}
  });
 }
 function readHeaders(s,done,safe){
  const keys=s.getAllKeys(range()),values=s.getAll(range());
  values.onsuccess=safe(()=>done(new Map(keys.result.map((k,i)=>[k,values.result[i]]).filter(([k])=>isKey(k)))));
 }
 function decodeStored(raw){return typeof raw==='string'?(raw==='1'?'1':JSON.parse(raw)):raw;}
 let refreshQueue=Promise.resolve();
 function refresh(force=false){
  const task=refreshQueue.catch(()=>{}).then(()=>run('readonly',(s,finish,safe,fail)=>{
   const r=s.get(revisionKey);
   r.onsuccess=safe(()=>{
    const rev=r.result??null;
    if(!force&&rev!==null&&rev===cacheRevision){finish(null);return;}
    readHeaders(s,physical=>{
     const next=new Map(),sheetCache=new Map(),reads=[];
     // Reuse bodies already held by this tab; never re-read untouched sheets.
     if(!lowMemory)for(const [k,h] of headers){
      if(!split(h))continue;const v=cache.get(k);if(!v?.pages)continue;
      h.data.pages.forEach((p,i)=>p.sheets.forEach((ref,j)=>sheetCache.set(ref,v.pages[i]?.sheets[j])));
     }
     for(const [k,h] of physical){
      if(headers.has(k)&&token(headers.get(k))===token(h)){next.set(k,cache.get(k));continue;}
      if(!split(h)){next.set(k,decodeStored(h));continue;}
      if(lowMemory){next.set(k,{...h.data,pages:h.data.pages.map(p=>({...p,sheets:p.sheets.map(ref=>describe(ref,allInfo(h,ref)))}))});continue;}
      const body={...h.data,pages:h.data.pages.map(p=>({...p,sheets:new Array(p.sheets.length)}))};
      next.set(k,body);
      h.data.pages.forEach((p,i)=>p.sheets.forEach((ref,j)=>{
       const old=sheetCache.get(ref);
       if(old!==undefined){body.pages[i].sheets[j]=overlayInfo(old,allInfo(h,ref));return;}
       reads.push([ref,body.pages[i].sheets,j,allInfo(h,ref)]);
      }));
     }
     function readNext(i){if(i===reads.length){finish({next,physical,rev});return;}const [ref,target,j,info]=reads[i],q=s.get(ref);q.onsuccess=safe(()=>{if(!q.result||typeof q.result.html!=='string')throw Error('A saved notebook page is missing. Restore a backup.');target[j]=overlayInfo(q.result,info);readNext(i+1);});}
     readNext(0);
    },safe);
   });
  })).then(result=>{
   if(result){cache=result.next;headers=result.physical;cacheRevision=result.rev;}
   return new Map(cache);
  });
  refreshQueue=task;return task;
 }
 async function init(){
  db=await open();db.onversionchange=()=>db.close();
  const ready=await run('readonly',(s,finish,safe)=>{
   const mark=s.get(marker),rev=s.get(revisionKey);
   rev.onsuccess=safe(()=>finish(mark.result!==undefined&&rev.result!==undefined));
  });
  const old=new Map();let migrated=false;
  if(!ready){
   try{for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i);if(isKey(k))old.set(k,localStorage.getItem(k));}}catch{}
   migrated=await run('readwrite',(s,finish,safe)=>{
    const mark=s.get(marker),rev=s.get(revisionKey);
    rev.onsuccess=safe(()=>{
     if(mark.result!==undefined){if(rev.result===undefined)touch(s);finish(false);return;}
     for(const [k,v] of old){const q=s.get(k);q.onsuccess=safe(()=>{if(q.result===undefined&&v!==null)s.put(v,k);});}
     s.put('done',marker);touch(s);finish(true);
    });
   });
  }
  // A browser killed during staging may leave temporary records; remove
  // only abandoned runs older than 48 hours, never a live restore.
  const cleanup=()=>run('readwrite',(s,finish,safe)=>{
   const q=s.openCursor(IDBKeyRange.bound('@restore-stage:','@restore-stage:\uffff'));
   q.onsuccess=safe(()=>{const c=q.result;if(!c){finish(true);return;}
    const m=c.value;if(m?.started<Date.now()-48*60*60*1000&&typeof m.prefix==='string'&&m.prefix.startsWith(sheetPrefix+'@restore-stage:')){
     const r=(s.openKeyCursor?s.openKeyCursor(IDBKeyRange.bound(m.prefix,m.prefix+'\uffff')):s.openCursor(IDBKeyRange.bound(m.prefix,m.prefix+'\uffff')));
     r.onsuccess=safe(()=>{const item=r.result;if(item){s.delete(item.primaryKey||item.key);item.continue();}else{c.delete();c.continue();}});
    }else c.continue();
   });
  });
  if(!lowMemory)await cleanup();
  await refresh(true);
  if(lowMemory){const timer=setTimeout(()=>cleanup().catch(()=>{}),10000);timer?.unref?.();}
  if(migrated)for(const [k,v] of old)try{if(headers.get(k)===v&&localStorage.getItem(k)===v)localStorage.removeItem(k);}catch{}
  if(typeof BroadcastChannel==='function'){channel=new BroadcastChannel('spiral-notepad-idb-v1');channel.onmessage=()=>refresh(true).then(emit).catch(()=>{});}
  window.addEventListener('focus',()=>refresh().then(emit).catch(()=>{}));
  return migrated;
 }
 async function readSheet(sheet){
  if(!isRef(sheet))return sheet;
  const ref=refOf(sheet);
  const body=await run('readonly',(s,finish,safe)=>{
   const q=s.get(ref);q.onsuccess=safe(()=>{if(!q.result||typeof q.result.html!=='string')throw Error('This page could not be read from storage. Your other notes are unchanged.');finish(q.result);});
  });
  return overlayInfo(body,sheet);
 }
 function refs(h){return split(h)?h.data.pages.flatMap(p=>p.sheets):[];}
 function prepare(key,value,prior,h){
  if(value==='1')return {header:'1',value:'1',puts:[],deletes:refs(h)};
  const prevPages=new Map((prior?.pages||[]).map((p,i)=>[p.id,{p,refs:split(h)?h.data.pages[i]?.sheets||[]:[]}]));
  const allowed=new Set(refs(h)),puts=[],retained=new Set(),logicalPages=[],info=Object.create(null);
  const data={...value,pages:value.pages.map(p=>{
   const old=prevPages.get(p.id),logicalSheets=[];
   const physicalSheets=p.sheets.map((sheet,j)=>{
    let id=refOf(sheet),body=sheet;
    if(id){
     if(!allowed.has(id)||retained.has(id))throw Error('A page reference changed. Reload before saving.');
     retained.add(id);const oldInfo=allInfo(h,id);info[id]={...oldInfo,...infoOf(sheet)};if(oldInfo.linkId!==sheet.linkId)delete info[id].syncHash;
    }else{
     const prev=old?.p.sheets?.[j],ref=old?.refs[j];
     if(prev&&!isRef(prev)&&equal(sheet,prev)&&ref&&!retained.has(ref)){id=ref;retained.add(id);body=prev;}
     else {id=sheetPrefix+uid();puts.push([id,body]);}
     info[id]={...infoOf(body),...(retained.has(id)&&validHash(allInfo(h,id).syncHash)?{syncHash:allInfo(h,id).syncHash}:{})};
    }
    logicalSheets.push(lowMemory?describe(id,info[id]):body);return id;
   });
   logicalPages.push({...p,sheets:logicalSheets});return {...p,sheets:physicalSheets};
  })};
  return {header:{format:fmt,rev:uid(),data,info},value:{...value,pages:logicalPages},puts,deletes:refs(h).filter(ref=>!retained.has(ref))};
 }
 function writePrepared(s,key,p){
  for(const [id,value] of p.puts)s.put(value,id);
  s.put(p.header,key);
  for(const id of p.deletes)s.delete(id);
 }
 const sameExpected=(before,actual)=>before.size===actual.size&&[...before].every(([k,v])=>actual.has(k)&&token(v)===token(actual.get(k)));
 // Serialize updates issued by this tab so its optimistic header tokens remain coherent.
 let mutationQueue=Promise.resolve();
 function mutate(fn){const task=mutationQueue.catch(()=>{}).then(fn);mutationQueue=task;return task;}
 function assertCurrent(key,expected){if((cache.get(key)??null)!==expected)throw Error('This notepad changed in another window.');}
 function write(key,value,expected,deletedKey){
  return mutate(async()=>{
   await refreshQueue.catch(()=>{});assertCurrent(key,expected);
   const h=headers.get(key),p=prepare(key,value,expected,h);
   const rev=await run('readwrite',(s,finish,safe)=>{
    const old=s.get(key),deleted=s.get(deletedKey);
    deleted.onsuccess=safe(()=>{
     if(token(old.result)!==token(h)||deleted.result!==undefined)throw Error('This notepad changed or was deleted in another window.');
     writePrepared(s,key,p);finish(touch(s));
    });
   });
   cache.set(key,p.value);headers.set(key,p.header);cacheRevision=null;announce();return p.value;
  });
 }
 function remove(key,deletedKey,expected){
  return mutate(async()=>{
   await refreshQueue.catch(()=>{});assertCurrent(key,expected);const h=headers.get(key);
   await run('readwrite',(s,finish,safe)=>{
    const old=s.get(key),deleted=s.get(deletedKey);
    deleted.onsuccess=safe(()=>{
     if(token(old.result)!==token(h)||deleted.result!==undefined)throw Error('This notepad changed in another window.');
     for(const id of refs(h))s.delete(id);s.delete(key);s.put('1',deletedKey);touch(s);finish(true);
    });
   });
   cache.delete(key);headers.delete(key);cache.set(deletedKey,'1');headers.set(deletedKey,'1');cacheRevision=null;announce();
  });
 }
 function replace(before,next){
  return mutate(async()=>{
   await refreshQueue.catch(()=>{});
   // A snapshot from this tab must still be current before preparing any writes.
   if(before.size!==cache.size||[...before].some(([k,v])=>cache.get(k)!==v))throw Error('Another notepad changed during sync. Try again.');
   const expectedHeaders=new Map(headers),prepared=new Map();
   for(const [k,v] of next)if(before.get(k)!==v||(v!=='1'&&!split(headers.get(k))))prepared.set(k,prepare(k,v,before.get(k),headers.get(k)));
   const newHeaders=await run('readwrite',(s,finish,safe)=>{
    readHeaders(s,physical=>{
     if(!sameExpected(expectedHeaders,physical))throw Error('Another notepad changed during sync. Try again.');
     const updated=new Map(physical);
     for(const k of before.keys())if(!next.has(k)){for(const id of refs(physical.get(k)))s.delete(id);s.delete(k);updated.delete(k);}
     for(const [k,p] of prepared){writePrepared(s,k,p);updated.set(k,p.header);}
     touch(s);finish(updated);
    },safe);
   });
   cache=new Map(next);for(const [k,p] of prepared)cache.set(k,p.value);headers=newHeaders;cacheRevision=null;announce();
  });
 }
 // Restore staging keeps incoming page bodies out of the live in-memory cache.
 // The old headers remain untouched until a verified snapshot is committed.
 async function beginRestore(before){
  await refreshQueue.catch(()=>{});
  if(before.size!==cache.size||[...before].some(([k,v])=>cache.get(k)!==v))throw Error('Local notes changed. Try again.');
  const expectedRevision=cacheRevision;
  const stage='@restore-stage:'+uid(),prefix=sheetPrefix+stage+':';
  let serial=0,closed=false;
  const existingSheets=new WeakMap(),retained=new Set(),existingRefs=new Set(),stageInfo=new Map();
  for(const [k,h] of headers)if(split(h)){
   const data=cache.get(k);
   h.data.pages.forEach((p,i)=>p.sheets.forEach((id,j)=>{const sheet=data?.pages[i]?.sheets[j];existingRefs.add(id);if(sheet&&typeof sheet==='object')existingSheets.set(sheet,id);}));
  }
  await run('readwrite',(s,finish)=>{s.put({started:Date.now(),prefix},stage);finish(true);});
  async function abort(){
   if(closed)return;closed=true;
   await run('readwrite',(s,finish,safe)=>{
    const q=(s.openKeyCursor?s.openKeyCursor(IDBKeyRange.bound(prefix,prefix+'\uffff')):s.openCursor(IDBKeyRange.bound(prefix,prefix+'\uffff')));
    q.onsuccess=safe(()=>{const c=q.result;if(c){s.delete(c.primaryKey||c.key);c.continue();}else{s.delete(stage);finish(true);}});
   });
  }
  return {
   async put(sheet,verifiedHash=null){
    if(closed||!sheet||(!isRef(sheet)&&(typeof sheet.heading!=='string'||typeof sheet.html!=='string')))throw Error('Invalid restore page.');
    const reusable=refOf(sheet)||existingSheets.get(sheet);
    if(reusable&&existingRefs.has(reusable)&&!retained.has(reusable)){
     retained.add(reusable);stageInfo.set(reusable,{...infoOf(sheet),...(validHash(verifiedHash)?{syncHash:verifiedHash}:knownHash(sheet)?{syncHash:knownHash(sheet)}:{})});return reusable;
    }
    if(isRef(sheet))sheet=await readSheet(sheet);
    const ref=prefix+(++serial);stageInfo.set(ref,{...infoOf(sheet),...(validHash(verifiedHash)?{syncHash:verifiedHash}:{})});
    await run('readwrite',(s,finish)=>{s.put(sheet,ref);finish(true);});return ref;
   },
   async commit(next){
    if(closed)throw Error('Restore is closed.');
    const expectedHeaders=new Map(headers);
    const oldRefs=[...expectedHeaders.values()].flatMap(refs);
    await mutate(()=>run('readwrite',(s,finish,safe)=>{
     const req=s.get(revisionKey);req.onsuccess=safe(()=>{
      if((req.result??null)!==expectedRevision)throw Error('Local notes changed during restore. Your notes were kept.');
      for(const [k] of expectedHeaders)if(!next.has(k))s.delete(k);
      for(const [k,v] of next){
       if(v==='1'){s.put('1',k);continue;}
       const info=Object.fromEntries(v.pages.flatMap(p=>p.sheets.map(ref=>[ref,stageInfo.get(ref)||{}])));
       s.put({format:fmt,rev:uid(),data:v,info},k);
      }
      for(const id of oldRefs)if(!retained.has(id))s.delete(id);
      s.delete(stage);touch(s);finish(true);
     });
    }));
    closed=true;cache=new Map();headers=new Map();cacheRevision=null;announce();
   },
   abort
  };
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
  return {lowMemory,isRef,refOf,knownHash,readSheet,init,refresh,write,remove,replace,beginRestore,readTableClipboard,writeTableClipboard,readCutClipboard,writeCutClipboard,get:k=>cache.get(k)??null,entries:()=>new Map(cache),onChange:fn=>listeners.add(fn)};
})();
