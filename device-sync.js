/* Shared GitHub Pages sync engine. Credentials are held in memory only. */
(() => {
'use strict';
const a=window.syncAdapter, LEGACY_MAX=96*1024*1024, INLINE=24*1024*1024, CHUNK=4*1024*1024, path=a.id+'/data.json', prefix='personalSync.v1.'+a.id+'.';
const $=id=>document.getElementById('ds-'+id);
const restorePendingKey=prefix+'restore-pending',reloadStatusKey=prefix+'reload-status';
let pendingLocalRestore=false;try{pendingLocalRestore=localStorage.getItem(restorePendingKey)==='1';}catch{}
function setRestorePending(value){pendingLocalRestore=value;try{if(value)localStorage.setItem(restorePendingKey,'1');else localStorage.removeItem(restorePendingKey);}catch{}}
let reopening=false;function finishAndReload(message){reopening=true;status(message+' Reopening notebook…');try{sessionStorage.setItem(reloadStatusKey,message);}catch{}setTimeout(()=>location.reload(),300);}

let conn=null, busy=false, conflict=null, retryAt=0, pointer=new Set(), resumeAfterRestore=false;
const utf=s=>new TextEncoder().encode(s);
const canonical=v=>JSON.stringify(v,(_,x)=>x&&typeof x==='object'&&!Array.isArray(x)?Object.fromEntries(Object.keys(x).sort().map(k=>[k,x[k]])):x);
const digest=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join('');
const hash=s=>digest(utf(s));
const encode=b=>{let s='';for(let i=0;i<b.length;i+=8192)s+=String.fromCharCode(...b.subarray(i,i+8192));return btoa(s);};
const decode=s=>{const raw=atob(s.replace(/\s/g,'')),b=new Uint8Array(raw.length);for(let i=0;i<raw.length;i++)b[i]=raw.charCodeAt(i);return b;};
const status=s=>{$('status').textContent=s;const badge=document.querySelector?.('.app-name .offline');
 if(badge){let label=!navigator.onLine?'Offline':!conn?'Local':conflict?'Conflict':/^(Synced|Up to date)/.test(s)?'Synced':/^(Checking|Uploading|Downloading|Publishing|Saving)/.test(s)?'Syncing':'Online';badge.textContent=label;badge.dataset.syncState=label.toLowerCase();badge.title=s;}
 document.querySelectorAll('.ds-open').forEach(b=>{b.textContent='Device Sync'+(conflict?' (!)':conn?' •':'');b.title=s;});};
function setBusy(v){busy=v;if(!v&&$('progress'))$('progress').hidden=true;for(const id of ['connect','disconnect','now','local','remote','upload','download','backup','restore','close'])$(id).disabled=v;}
function setConflict(v){conflict=v;$('conflict').hidden=!v;}
function progress(done,total){
 const bar=$('progress');if(!bar)return;bar.hidden=false;bar.max=Math.max(1,total);bar.value=Math.max(0,done);
}
const key=()=>prefix+conn.repo.toLowerCase();
function last(){try{return JSON.parse(localStorage.getItem(key())||'null');}catch{return null;}}
function resumeAutomatic(){if(resumeAfterRestore||pendingLocalRestore){$('auto').checked=true;resumeAfterRestore=false;}setRestorePending(false);}
function remember(sha,h){try{localStorage.setItem(key(),JSON.stringify({sha,hash:h,format:3,at:new Date().toISOString()}));}catch{status('Synced, but local sync history could not be saved.');return false;}showLast();resumeAutomatic();return true;}
function showLast(){const l=conn&&last();$('last').textContent=l?.at?'Last successful sync: '+new Date(l.at).toLocaleString():'';}
async function req(p,{method='GET',body,missing=false,accept='application/vnd.github+json',raw=false}={}){
 const controller=new AbortController(), timer=setTimeout(()=>controller.abort(),120000);let r;
 try{r=await fetch('https://api.github.com/repos/'+conn.repo+p,{method,headers:{Accept:accept,Authorization:'Bearer '+conn.token,'X-GitHub-Api-Version':'2022-11-28',...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined,credentials:'omit',cache:'no-store',redirect:'error',signal:controller.signal});
 if(r.status===404&&missing)return null;
 if(!r.ok){if(r.status===403||r.status===429){retryAt=Date.now()+Math.max(60000,Number(r.headers.get('Retry-After')||0)*1000);throw Error('GitHub denied access or is rate limiting. Check Contents permissions and try later.');}if(r.status===401)throw Error('Token expired or invalid. Disconnect and enter a valid token.');if(r.status===409||r.status===422)throw Error('GitHub rejected the write (possibly another device saved first). Sync again; no local data was replaced.');if(r.status===404)throw Error('Repository not found or token lacks access.');throw Error('GitHub request failed (HTTP '+r.status+').');}return raw?new Uint8Array(await r.arrayBuffer()):await r.json();}finally{clearTimeout(timer);}
}
async function verify(){const repo=await req('');if(repo.private!==true||repo.has_pages!==false)throw Error('Choose a PRIVATE data repository with GitHub Pages disabled.');if(!repo.default_branch)throw Error('Initialize the repository with a README first.');if(conn.branch&&conn.branch!==repo.default_branch)throw Error('Default branch changed. Disconnect and reconnect.');conn.branch=repo.default_branch;}
async function meta(){const m=await req('/contents/'+path+'?ref='+encodeURIComponent(conn.branch),{missing:true,accept:'application/vnd.github.object+json'});if(m&&(m.type!=='file'||!m.sha))throw Error('Invalid shared file.');return m;}
function validate(s){if(s?.version!==1||s.app!==a.id)throw Error('This backup belongs to a different app or is damaged.');a.validate(s.data);return s.data;}
async function readBytes(m,limit){if(!m||m.type!=='file'||!m.sha||m.size>limit)throw Error('Invalid or oversized shared file.');const b=m.encoding==='base64'&&m.content?m:await req('/git/blobs/'+encodeURIComponent(m.sha));if(b.encoding!=='base64'||!b.content)throw Error('GitHub did not return readable data.');const bytes=decode(b.content);if(bytes.length>limit||bytes.length!==m.size)throw Error('Shared file size mismatch.');return bytes;}
const chunkPath=h=>a.id+'/chunks/'+h+'.bin';
async function chunkMeta(h){return req('/contents/'+chunkPath(h)+'?ref='+encodeURIComponent(conn.branch),{missing:true,accept:'application/vnd.github.object+json'});}
async function fetchPart(c){
 const p='/contents/'+chunkPath(c.hash)+'?ref='+encodeURIComponent(conn.branch);
 try{
  const bytes=await req(p,{accept:'application/vnd.github.raw+json',raw:true});
  if(bytes.length===c.size&&await digest(bytes)===c.hash)return bytes;
 }catch(e){if(Date.now()<retryAt||!navigator.onLine)throw e;}
 const bytes=await readBytes(await chunkMeta(c.hash),CHUNK);
 if(bytes.length!==c.size||await digest(bytes)!==c.hash)throw Error('A shared notebook chunk is missing or damaged. Local data unchanged.');
 return bytes;
}

// v3 stores immutable, independently compressed page parts. The root is small;
// only a changed root is published, after all referenced parts are available.
const hex=h=>typeof h==='string'&&/^[a-f0-9]{64}$/.test(h);
const pause=()=>new Promise(r=>setTimeout(r,0));
async function transform(bytes,format,compress){
 const Stream=compress?globalThis.CompressionStream:globalThis.DecompressionStream;
 if(!Stream)throw Error('This browser cannot decode compressed sync data. Update your browser.');
 return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new Stream(format))).arrayBuffer());
}
async function readLegacy(root){
 if(root?.version!==2)return validate(root);
 if(root.app!==a.id||root.format!=='chunked-json-v1'||!Number.isInteger(root.size)||root.size<=INLINE||root.size>LEGACY_MAX||!Array.isArray(root.chunks)||root.chunks.length!==Math.ceil(root.size/CHUNK)||!hex(root.hash))throw Error('Invalid legacy notebook manifest.');
 const bytes=new Uint8Array(root.size);let offset=0;
 for(let i=0;i<root.chunks.length;i++){
  const c=root.chunks[i],n=Math.min(CHUNK,root.size-offset);
  if(!c||!hex(c.hash)||c.size!==n)throw Error('Invalid legacy notebook chunk.');
  status(`Downloading older notebook data ${i+1}/${root.chunks.length}…`);
  const part=await fetchPart(c);progress(i+1,root.chunks.length);
  bytes.set(part,offset);offset+=n;
 }
 if(await digest(bytes)!==root.hash)throw Error('Shared notebook checksum mismatch.');
 return validate(JSON.parse(new TextDecoder().decode(bytes)));
}
let lastPlan=null,lastRemote=null;
const sheetHashes=new WeakMap(),referenceHashes=new Map();
function refHashKey(sheet){const ref=a.refOf?.(sheet);return ref?ref+'|'+(sheet.linkId||''):null;}
function knownSheetHash(sheet){
 const key=refHashKey(sheet);
 return a.knownHash?.(sheet)||sheetHashes.get(sheet)||(key?referenceHashes.get(key):null)||null;
}
async function sheetHash(sheet){
 let h=knownSheetHash(sheet);if(h)return h;
 const body=await a.readSheet(sheet);h=await hash(canonical(body));sheetHashes.set(sheet,h);
 const key=refHashKey(sheet);
 if(key){if(referenceHashes.size>=10000)referenceHashes.clear();referenceHashes.set(key,h);}
 return h;
}

const normalizedRecord=(v,sheets)=>({...v,activeTabId:v.pages[0]?.id||'',pages:v.pages.map((p,i)=>({...p,sheetIndex:0,sheets:sheets[i]}))});
async function plan(data,cache=true){
 if(cache&&lastPlan?.data===data)return lastPlan;
 a.validate(data);const entries={},leaves=new Map();
 for(const [k,v] of Object.entries(data.entries)){
  if(v==='1'){entries[k]='1';continue;}
  const sheets=[];
  for(const p of v.pages){
   const row=[];
   for(const sheet of p.sheets){
    const h=await sheetHash(sheet);
    row.push(h);leaves.set(h,sheet);
   }sheets.push(row);
  }entries[k]=normalizedRecord(v,sheets);
 }
 const out={data,entries,leaves,hash:await hash(canonical(entries))};
 if(cache)lastPlan=out;return out;
}
function validateDescriptor(d){
 if(!d||!hex(d.hash)||!Number.isSafeInteger(d.size)||d.size<1||!['raw','gzip'].includes(d.encoding)||!Number.isSafeInteger(d.stored)||d.stored<1||!Array.isArray(d.parts)||d.parts.length!==Math.ceil(d.stored/CHUNK))throw Error('Invalid notebook page descriptor.');
 if(d.encoding==='raw'&&d.stored!==d.size)throw Error('Invalid notebook page size.');
 let total=0;
 for(const c of d.parts){if(!c||!hex(c.hash)||c.size!==Math.min(CHUNK,d.stored-total))throw Error('Invalid notebook page chunk.');total+=c.size;}
}
async function inspectRoot(m,descriptorOnly=false){
 if(!m)return null;
 if(lastRemote?.sha===m.sha&&lastRemote.repo===conn.repo)return lastRemote;
 const root=JSON.parse(new TextDecoder().decode(await readBytes(m,INLINE)));
 let result;
 if(root?.version===3){
  if(root.app!==a.id||root.format!=='page-chunks-v1'||!root.entries||typeof root.entries!=='object'||Array.isArray(root.entries)||!hex(root.hash))throw Error('Invalid shared notebook manifest.');
  const entries={},descriptors=new Map(),shape={};
  for(const [k,v] of Object.entries(root.entries)){
   if(v==='1'){entries[k]=shape[k]='1';continue;}
   if(!v||!Array.isArray(v.pages))throw Error('Invalid shared notebook pages.');
   const sheets=[],dummy=[];
   for(const p of v.pages){
    if(!p||!Array.isArray(p.sheets))throw Error('Invalid shared notebook page.');
    const row=[],dr=[];
    for(const d of p.sheets){validateDescriptor(d);row.push(d.hash);descriptors.set(d.hash,d);dr.push({heading:'',html:''});}
    sheets.push(row);dummy.push(dr);
   }
   entries[k]=normalizedRecord(v,sheets);shape[k]=normalizedRecord(v,dummy);
  }
  a.validate({entries:shape});
  const h=await hash(canonical(entries));if(h!==root.hash)throw Error('Shared notebook manifest checksum mismatch.');
  result={root,entries,descriptors,hash:h};
 }else{if(descriptorOnly)return {hash:null,descriptors:new Map()};const data=await readLegacy(root);result={data,...await plan(data,false),descriptors:new Map()};}
 const found={...result,sha:m.sha,repo:conn.repo};if(root?.version===3)lastRemote=found;return found;
}
async function uploadChunk(bytes,h){
 let m=await chunkMeta(h);
 if(m){const existing=await readBytes(m,CHUNK);if(await digest(existing)!==h)throw Error('Existing shared chunk failed integrity check.');return;}
 try{await req('/contents/'+chunkPath(h),{method:'PUT',body:{message:'Store notebook page data',content:encode(bytes),branch:conn.branch}});}
 catch(e){m=await chunkMeta(h);if(!m||await digest(await readBytes(m,CHUNK))!==h)throw e;}
}
async function makeDescriptor(h,sheet){
 const bytes=utf(canonical(sheet));if(await digest(bytes)!==h)throw Error('Notebook page changed during sync.');
 let stored=bytes,encoding='raw';
 if(globalThis.CompressionStream&&globalThis.DecompressionStream&&bytes.length>1024){
  const zipped=await transform(bytes,'gzip',true);
  if(zipped.length<bytes.length){stored=zipped;encoding='gzip';}
 }
 const parts=[];
 for(let offset=0;offset<stored.length;offset+=CHUNK){
  const part=stored.subarray(offset,Math.min(offset+CHUNK,stored.length)),ch=await digest(part);
  await uploadChunk(part,ch);parts.push({hash:ch,size:part.length});
 }
 return {hash:h,size:bytes.length,encoding,stored:stored.length,parts};
}
async function downloadSheet(d){
 const bytes=new Uint8Array(d.stored);
 // One chunk at a time limits peak memory during mobile downloads.
 for(let i=0;i<d.parts.length;i++){
  const group=d.parts.slice(i,i+1);
  await Promise.all(group.map(async(c,j)=>{
   const part=await fetchPart(c);
   bytes.set(part,(i+j)*CHUNK);
  }));
 }
 const raw=d.encoding==='gzip'?await transform(bytes,'gzip',false):bytes;
 if(raw.length!==d.size||await digest(raw)!==d.hash)throw Error('Notebook page checksum mismatch. Local data unchanged.');
 return JSON.parse(new TextDecoder().decode(raw));
}
// Keep automatic sync downloads sequential to limit memory on phones.
let stagedRemote=null,stagedLeaves=new Map(),stagedBytes=0;
function clearStaged(){stagedRemote=null;stagedLeaves.clear();stagedBytes=0;}
async function materialize(remote,local){
 if(remote.data)return remote.data;
 if(stagedRemote!==remote.sha){clearStaged();stagedRemote=remote.sha;}
 const leaves=new Map(),need=[];
 for(const [h,d] of remote.descriptors){
  if(local.leaves.has(h))leaves.set(h,local.leaves.get(h));
  else if(stagedLeaves.has(h))leaves.set(h,stagedLeaves.get(h));
  else need.push([h,d]);
 }
 let complete=0;progress(0,need.length);
 if(need.length)status(`Downloading pages 0/${need.length}…`);
 // Download one page at a time.
 for(let i=0;i<need.length;){
  const group=[need[i++]];
  const results=await Promise.allSettled(group.map(async([h,d])=>{
   const sheet=await downloadSheet(d);leaves.set(h,sheet);
   if(stagedBytes+d.size<=8*1024*1024){stagedLeaves.set(h,sheet);stagedBytes+=d.size;}
   status(`Downloading pages ${++complete}/${need.length}…`);progress(complete,need.length);
  }));
  const failure=results.find(r=>r.status==='rejected');if(failure)throw failure.reason;
  await pause();
 }
 const entries={};
 for(const [k,v] of Object.entries(remote.entries))entries[k]=v==='1'?'1':{...v,pages:v.pages.map(p=>({...p,sheets:p.sheets.map(h=>leaves.get(h))}))};
 const data={entries};a.validate(data);return data;
}
async function snap(allowUnsaved=false){const s=await a.capture({allowUnsaved});return {...s,plan:await plan(s.data)};}
function confirmDiscard(s){
 if(s.unsavedState&&!confirm('This device has UNSAVED edits. Download a local backup first if you need them. Continue and replace the unsaved edits?'))throw Error('Cancelled — unsaved notes kept.');
}
async function unchanged(s){
 if(await a.unchanged(s))return s;
 // The user may navigate while a long phone download runs. A different
 // selected tab is not a content change; keep the newest navigation state.
 if(s.plan){const current=await snap();if(current.plan.hash===s.plan.hash)return current;}
 throw Error('Local notes changed during sync. Your edits are safe. Please sync again.');
}
async function push(m,s,remote){
 await verify();s=await unchanged(s);
 // Reuse every content-addressed page already in the remote manifest.
 const descriptors=new Map(remote?.descriptors||[]),needed=[...s.plan.leaves.keys()].filter(h=>!descriptors.has(h));
 let i=0;
 for(const h of needed){
  status(`Uploading changed pages ${i+1}/${needed.length}…`);progress(i,needed.length);i++;
  descriptors.set(h,await makeDescriptor(h,await a.readSheet(s.plan.leaves.get(h))));progress(i,needed.length);await pause();
 }
 const entries={};
 for(const [k,v] of Object.entries(s.plan.entries))entries[k]=v==='1'?'1':{...v,pages:v.pages.map(p=>({...p,sheets:p.sheets.map(h=>descriptors.get(h))}))};
 const root=utf(JSON.stringify({version:3,app:a.id,format:'page-chunks-v1',hash:s.plan.hash,entries}));
 if(root.length>INLINE)throw Error('Notebook contains too many individual pages for a single manifest. Local backup remains available.');
 s=await unchanged(s);status('Publishing notebook changes…');
 const body={message:'Sync notebook pages',content:encode(root),branch:conn.branch};if(m)body.sha=m.sha;
 const r=await req('/contents/'+path,{method:'PUT',body});if(!r.content?.sha)throw Error('GitHub did not confirm the save. Sync again.');
 lastRemote={sha:r.content.sha,repo:conn.repo,hash:s.plan.hash,entries:s.plan.entries,descriptors:new Map([...s.plan.leaves.keys()].map(h=>[h,descriptors.get(h)]))};setConflict(null);if(remember(r.content.sha,s.plan.hash))status('Synced to GitHub.');
}
async function pullStaged(m,s,remote){
 const tx=await a.beginStagedRestore(s),next=new Map(),now=new Date().toISOString();
 try{
  let done=0,total=0,reused=0;
  // Verified hashes are persisted with sheet references. An unchanged page
  // does not need to be downloaded or loaded into memory again.
  const localKnown=new Map(s.plan?.leaves||[]);
  for(const v of Object.values(s.data.entries))if(v!=='1')for(const p of v.pages)for(const sheet of p.sheets){const h=knownSheetHash(sheet);if(h)localKnown.set(h,sheet);}
  for(const v of Object.values(remote.entries))if(v!=='1')for(const p of v.pages)total+=p.sheets.length;
  progress(0,total);status(`Checking and saving pages 0/${total}…`);
  for(const [k,v] of Object.entries(remote.entries)){
   if(v==='1'){next.set(k,'1');continue;}
   const prior=s.data.entries[k],selected=new Map((prior?.pages||[]).map(p=>[p.id,p.sheetIndex])),priorPages=new Map((prior?.pages||[]).map(p=>[p.id,p]));
   const pages=[];
   for(const p of v.pages){
    const refs=[],old=priorPages.get(p.id);
    async function resolvePage(h,j){
     const known=localKnown.get(h);
     if(known)return {sheet:known,reuse:true};
     // First update of an older notebook: compare the matching local sheet
     // one at a time only if its size is known and bounded.
     const candidate=old?.sheets[j];
     if(candidate&&!knownSheetHash(candidate)&&(a.isRef?.(candidate)?Number.isFinite(candidate.size)&&candidate.size<=8*1024*1024:candidate.html?.length<=8*1024*1024)){
      if(await sheetHash(candidate)===h){localKnown.set(h,candidate);return {sheet:candidate,reuse:true};}
     }
     return {sheet:await downloadSheet(remote.descriptors.get(h)),reuse:false};
    }
    for(let j=0;j<p.sheets.length;){
     const h=p.sheets[j],d=remote.descriptors.get(h),group=[{h,j}];j++;
     // Two tiny new sheets can overlap their network waits without loading
     // multiple large image-heavy pages. Keep big pages strictly serial.
     if(a.lowMemory&&j<p.sheets.length&&!localKnown.has(h)&&!old?.sheets[j-1]){
      const nextHash=p.sheets[j],nd=remote.descriptors.get(nextHash);
      if(!localKnown.has(nextHash)&&!old?.sheets[j]&&d?.size<=1024*1024&&nd?.size<=1024*1024&&d?.stored<=1024*1024&&nd?.stored<=1024*1024){group.push({h:nextHash,j});j++;}
     }
     const results=await Promise.all(group.map(item=>resolvePage(item.h,item.j)));
     for(let i=0;i<results.length;i++){
      const result=results[i];refs.push(await tx.put(result.sheet,group[i].h));if(result.reuse)reused++;
      progress(++done,total);status(`Saving pages ${done}/${total} · ${reused} reused…`);
     }
     await pause();
    }
    pages.push({...p,sheets:refs,sheetIndex:Math.max(0,Math.min(refs.length-1,selected.get(p.id)??p.sheetIndex??0))});
   }
   next.set(k,{...v,pages,activeTabId:pages.some(p=>p.id===prior?.activeTabId)?prior.activeTabId:v.activeTabId,updatedAt:now});
  }
  status('Finishing verified download…');await tx.commit(next);
 }catch(e){await tx.abort().catch(()=>{});throw e;}
 lastPlan=null;clearStaged();setConflict(null);remember(m.sha,remote.hash);
 if(a.lowMemory){await a.reopenAfterStage();status(`Synced from GitHub. Choose a page to open.`);}else finishAndReload('Synced from GitHub. Reconnect to resume automatic sync.');
}
async function pull(m,s,remote,manual){
 if(!manual&&blocked())throw Error('New shared version available. Finish editing, then Sync Now.');
 if((manual||a.lowMemory)&&!remote.data){await pullStaged(m,s,remote);return;}
 const data=await materialize(remote,s.plan);s=await unchanged(s);
 if(!manual&&blocked())throw Error('Finish editing before downloading changes.');
 status('Saving downloaded notebook locally…');await pause();
 await a.apply(data,s,{preserveNavigation:true,progress:(i,n)=>status(`Saving downloaded notepads ${i}/${n}…`)});
 lastPlan=null;clearStaged();setConflict(null);if(remember(m.sha,remote.hash))status('Synced from GitHub.');
}
function blocked(){return pointer.size>0||a.interacting?.();}
function markConflict(m,h,message){setConflict({sha:m?.sha||null,hash:h});status(message+' Download a backup on each device, then choose which version to keep.');}
async function sync(mode='auto'){
 if(!conn||busy||reopening)return;
 if(mode==='auto'&&(pendingLocalRestore||!$('auto').checked||document.hidden||conflict||blocked()||Date.now()<retryAt))return;
 if(!navigator.onLine){status('Offline — local editing remains available.');return;}
 setBusy(true);status('Checking shared data…');
 try{
  const m=await meta();
  if(a.lowMemory&&mode==='download'){
   const s=await a.capture({allowUnsaved:true});confirmDiscard(s);
   if(!m)throw Error('No notebook has been uploaded. Upload from laptop first.');
   const remote=await inspectRoot(m);
   if(!remote.data){await pullStaged(m,s,remote);return;}
   await a.apply(remote.data,s,{preserveNavigation:true});lastPlan=null;clearStaged();setConflict(null);remember(m.sha,remote.hash);status('Synced from GitHub. Choose a page to open.');return;
  }
  const s=await snap(mode==='download'||mode==='remote'),h=s.plan.hash,l=last();if(mode==='download'||mode==='remote')confirmDiscard(s);
  if(mode==='upload'){
   const remote=await inspectRoot(m,true);
   if(remote?.hash===h){setConflict(null);remember(m.sha,h);status('Up to date — this device matches GitHub.');return;}
   await push(m,s,remote);return;
  }
  if(mode==='download'){
   if(!m)throw Error('No notebook has been uploaded to the private repository yet. Upload from the laptop first.');
   const remote=await inspectRoot(m);
   if(remote.hash===h&&!s.unsavedState){setConflict(null);remember(m.sha,h);status('Up to date — this device matches GitHub.');return;}
   await pull(m,s,remote,true);return;
  }
  if(mode==='local'||mode==='remote'){
   if(!conflict||conflict.sha!==(m?.sha||null)||conflict.hash!==h){markConflict(m,h,'A version changed since the conflict was shown.');return;}
   const remote=await inspectRoot(m);
   if(mode==='local'){await push(m,s,remote);return;}
   if(!m)throw Error('GitHub copy no longer exists.');await pull(m,s,remote,true);return;
  }
  if(!m){if(l?.sha){markConflict(m,h,'The shared file is missing.');return;}await push(null,s,null);return;}
  const rc=m.sha!==l?.sha;
  // Existing sync-history entries remain usable during the first upgrade.
  const lc=!l||(l.format===3?h!==l.hash:a.lowMemory||await hash(canonical(s.data))!==l.hash);
  if(l&&!rc&&!lc){setConflict(null);if(l.format!==3)remember(m.sha,h);else resumeAutomatic();status('Up to date.');return;}
  const remote=await inspectRoot(m);
  if(remote.hash===h){setConflict(null);remember(m.sha,h);status('Up to date.');return;}
  if(!l&&a.empty(s.data)){await pull(m,s,remote,mode!=='auto');return;}
  if(!l||rc&&lc){markConflict(m,h,!l?'This device and GitHub contain different notes.':'Both devices changed since the last sync.');return;}
  if(rc){await pull(m,s,remote,mode!=='auto');return;}
  if(lc){await push(m,s,remote);return;}
 }catch(e){status(navigator.onLine?(e.message||'Sync failed.'):'Offline — local editing remains available.');}
 finally{if(!reopening)setBusy(false);}
}

async function connect(){if(busy)return;const repo=$('repo').value.trim(),token=$('token').value.trim();if(!/^[A-Za-z0-9][A-Za-z0-9-]*\/[A-Za-z0-9_.-]+$/.test(repo)||/\/\.{1,2}$/.test(repo)||!token.startsWith('github_pat_')){status('Enter username/repository and a fine-grained personal access token.');return;}if(!isSecureContext||!crypto.subtle){status('Open the HTTPS GitHub Pages site to connect.');return;}conn={repo,token};lastRemote=null;clearStaged();setBusy(true);try{await verify();try{localStorage.setItem(prefix+'repo',repo);}catch{}$('token').value='';$('setup').hidden=true;$('connected').hidden=false;$('account').textContent='Connected to '+repo;setConflict(null);showLast();}catch(e){conn=null;status(e.message);return;}finally{setBusy(false);}if(pendingLocalRestore){$('auto').checked=false;status('Restore complete. Choose Upload This Device only if this is your correct copy, or Download GitHub Copy.');return;}if(a.lowMemory){$('auto').checked=false;status('Connected. Choose Download GitHub Copy to receive laptop notes, or Sync Now.');return;}await sync('manual');}
function disconnect(){conn=null;clearStaged();lastRemote=null;setConflict(null);$('setup').hidden=false;$('connected').hidden=true;$('token').value='';showLast();status('Disconnected. Local data is still saved.');}

async function backup(){
 if(busy)return;setBusy(true);status('Preparing local backup…');await pause();
 try{
  const data=await a.backupSnapshot();a.validate(data);
  // Avoid making redundant canonical, UTF-8 and base64 copies of a large backup.
  const parts=['{"version":1,"app":',JSON.stringify(a.id),',"data":{"entries":{'];let first=true;
  for(const [k,v] of Object.entries(data.entries)){
   if(!first)parts.push(',');first=false;parts.push(JSON.stringify(k),':');
   if(v==='1'){parts.push('"1"');continue;}
   const {pages,...meta}=v;parts.push(JSON.stringify(meta).slice(0,-1),',"pages":[');
   for(let i=0;i<pages.length;i++){
    if(i)parts.push(',');const {sheets,...p}=pages[i];parts.push(JSON.stringify(p).slice(0,-1),',"sheets":[');
    for(let j=0;j<sheets.length;j++){if(j)parts.push(',');parts.push(new Blob([JSON.stringify(await a.readSheet(sheets[j]))]));await pause();}
    parts.push(']}');
   }parts.push(']}');
  }parts.push('}}}');
  const u=URL.createObjectURL(new Blob(parts,{type:'application/json'}));
  const link=document.createElement('a');link.href=u;link.download=a.id+'-backup-'+new Date().toISOString().slice(0,10)+'.json';document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(u),30000);status('Backup downloaded. Keep it private.');
 }catch(e){status(e.message);}finally{setBusy(false);}
}
async function parseRestore(file,callbacks){
 if(typeof Worker==='function'){
  let started=false;
  try{
   await new Promise((resolve,reject)=>{
    let worker;try{worker=new Worker('notebook-restore-worker.js?v=phone-speed-3');}catch(e){reject(Object.assign(Error('Backup worker unavailable.'),{fallback:true}));return;}
    const finish=err=>{worker.terminate();err?reject(err):resolve();};
    worker.onerror=()=>finish(Object.assign(Error('Backup worker stopped.'),{fallback:!started}));
    worker.onmessage=async e=>{
     const m=e.data;
     try{
      if(m.type==='error')return finish(Error(m.message));
      if(m.type==='done')return finish();
      if(m.type==='progress'){callbacks.progress(m.count,m.offset,m.total);return;}
      started=true;
      if(m.type==='sheet')await callbacks.sheet(m.key,m.i,m.j,m.sheet);
      else if(m.type==='entry')await callbacks.entry(m.key,m.value);
      worker.postMessage({type:'ack'});
     }catch(err){finish(err);}
    };
    worker.postMessage({type:'restore',file});
   });return;
  }catch(e){if(!e.fallback||started)throw e;}
 }
 // No full-file parse fallback: use the same streaming reader.
 await globalThis.readNotebookBackup(file,callbacks);
}
async function restore(file){
 if(!file||busy)return;if(!confirm('Replace this device’s data with the backup? Download a current backup first if needed.'))return;
 setBusy(true);status('Reading backup one page at a time…');await pause();
 let tx,committed=false;
 try{
  const s=await a.capture({allowUnsaved:true});confirmDiscard(s);tx=await a.beginStagedRestore(s);
  const refs=new Map(),next=new Map(),now=new Date().toISOString();
  await parseRestore(file,{
   async sheet(key,i,j,sh){let rows=refs.get(key);if(!rows)refs.set(key,rows=[]);if(!rows[i])rows[i]=[];rows[i][j]=await tx.put(sh);},
   async entry(key,v){
    if(v==='1'){next.set(key,'1');return;}
    const rows=refs.get(key)||[];
    const pages=v.pages.map((p,i)=>({...p,sheets:p.sheets.map((_,j)=>{const ref=rows[i]?.[j];if(!ref)throw Error('Missing restored page.');return ref;})}));
    next.set(key,{...v,pages,updatedAt:now});refs.delete(key);
   },
   progress(count,offset,total){status(`Reading and saving backup · ${count} pages…`);progress(offset,total);}
  });
  status('Finishing restore…');await tx.commit(next);committed=true;
  lastPlan=null;clearStaged();resumeAfterRestore=resumeAfterRestore||$('auto').checked;$('auto').checked=false;setRestorePending(true);setConflict(null);
  if(a.lowMemory){await a.reopenAfterStage();status('Restore complete. Choose a page. Verify your notebook before syncing.');}else finishAndReload('Restore complete. Verify your notebook before syncing.');
 }catch(e){if(tx&&!committed)await tx.abort().catch(()=>{});status('Restore stopped: '+(e.message||'Storage unavailable.')+' Previous notes were not replaced.');}
 finally{if(!committed||a.lowMemory)setBusy(false);}
}

const dialog=document.createElement('dialog');dialog.id='ds-dialog';dialog.innerHTML=`<div class="ds-head"><h2>Device Synchronization</h2><button id="ds-close" type="button" aria-label="Close">×</button></div><p>Use the same private GitHub data repository on your devices.</p><div id="ds-setup"><label>Private GitHub repository<input id="ds-repo" placeholder="username/website-apps-data" autocomplete="off" autocapitalize="none" spellcheck="false"></label><label>GitHub access token<input id="ds-token" type="password" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="github_pat_…"></label><button id="ds-connect" type="button">Connect</button></div><div id="ds-connected" hidden><p id="ds-account"></p><label class="ds-check"><input id="ds-auto" type="checkbox" checked> Automatic sync (15 seconds)</label><div class="ds-grid"><button id="ds-now" type="button">Sync Now</button><button id="ds-disconnect" type="button">Disconnect</button></div><div class="ds-grid ds-direction"><button id="ds-upload" type="button">Upload This Device</button><button id="ds-download" type="button">Download GitHub Copy</button></div><div id="ds-conflict" hidden><p>Two versions exist. Back up first. Choosing a version replaces the other copy.</p><div class="ds-grid"><button id="ds-local" type="button">Keep this device</button><button id="ds-remote" type="button">Use GitHub copy</button></div></div></div><div class="ds-grid"><button id="ds-backup" type="button">Download Local Backup</button><button id="ds-restore" type="button">Restore Backup</button></div><input id="ds-file" type="file" accept=".json,application/json" hidden><progress id="ds-progress" max="1" value="0" hidden aria-label="Sync progress"></progress><p id="ds-status" role="status" aria-live="polite">Not connected. Local saving still works.</p><p id="ds-last"></p><small>Token is never saved permanently. Reconnect after a reload. Keep your repository private. Use Upload This Device on the device with your correct notes, then Download GitHub Copy on the other device. Back up both devices first. Browser and GitHub storage limits still apply. Update both devices before connecting. On phones, downloads and restoration return to the page chooser. Use automatic sync only after verifying your notes.</small>`;document.body.append(dialog);status(navigator.onLine?'Not connected. Local saving still works.':'Offline — local editing remains available.');
try{$('repo').value=localStorage.getItem(prefix+'repo')||'';const msg=sessionStorage.getItem(reloadStatusKey);if(msg){sessionStorage.removeItem(reloadStatusKey);status(msg);}}catch{}
if(pendingLocalRestore)$('auto').checked=false;
document.querySelectorAll('.ds-open').forEach(b=>b.onclick=()=>{if(!dialog.open)dialog.showModal();});$('close').onclick=()=>{if(!busy)dialog.close();};dialog.addEventListener('cancel',e=>{if(busy)e.preventDefault();});$('connect').onclick=connect;$('disconnect').onclick=disconnect;$('now').onclick=()=>sync('manual');$('upload').onclick=()=>{if(confirm('Upload this device as the shared version? This replaces the GitHub copy. Back up both devices first.'))sync('upload');};$('download').onclick=()=>{if(confirm('Download the latest GitHub copy and replace this device’s local notes? Back up this device first.'))sync('download');};$('local').onclick=()=>{if(confirm('Replace shared data with this device’s current version?'))sync('local');};$('remote').onclick=()=>{if(confirm('Replace local data with the GitHub version?'))sync('remote');};$('backup').onclick=backup;$('restore').onclick=()=>$('file').click();$('file').onchange=e=>{const f=e.target.files[0];e.target.value='';restore(f);};$('auto').onchange=()=>{if($('auto').checked)sync('auto');};
document.addEventListener('pointerdown',e=>pointer.add(e.pointerId),true);for(const e of ['pointerup','pointercancel'])window.addEventListener(e,x=>pointer.delete(x.pointerId),true);window.addEventListener('blur',()=>pointer.clear());window.addEventListener('online',()=>{if(conn)sync('auto');else status('Not connected. Local saving still works.');});window.addEventListener('offline',()=>{status('Offline — local editing remains available.');});document.addEventListener('visibilitychange',()=>{if(!document.hidden)sync('auto');});window.addEventListener('pageshow',()=>sync('auto'));window.addEventListener('focus',()=>sync('auto'));setInterval(()=>sync('auto'),15000);
})();
