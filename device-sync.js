/* Shared GitHub Pages sync engine. Credentials are held in memory only. */
(() => {
'use strict';
const a=window.syncAdapter, LEGACY_MAX=96*1024*1024, INLINE=24*1024*1024, CHUNK=4*1024*1024, path=a.id+'/data.json', prefix='personalSync.v1.'+a.id+'.';
const $=id=>document.getElementById('ds-'+id);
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
function setBusy(v){busy=v;for(const id of ['connect','disconnect','now','local','remote','backup','restore'])$(id).disabled=v;}
function setConflict(v){conflict=v;$('conflict').hidden=!v;}
const key=()=>prefix+conn.repo.toLowerCase();
function last(){try{return JSON.parse(localStorage.getItem(key())||'null');}catch{return null;}}
function resumeAutomatic(){if(resumeAfterRestore){$('auto').checked=true;resumeAfterRestore=false;}}
function remember(sha,h){try{localStorage.setItem(key(),JSON.stringify({sha,hash:h,format:3,at:new Date().toISOString()}));}catch{status('Synced, but local sync history could not be saved.');return false;}showLast();resumeAutomatic();return true;}
function showLast(){const l=conn&&last();$('last').textContent=l?.at?'Last successful sync: '+new Date(l.at).toLocaleString():'';}
async function req(p,{method='GET',body,missing=false,accept='application/vnd.github+json'}={}){
 const controller=new AbortController(), timer=setTimeout(()=>controller.abort(),120000);let r;
 try{r=await fetch('https://api.github.com/repos/'+conn.repo+p,{method,headers:{Accept:accept,Authorization:'Bearer '+conn.token,'X-GitHub-Api-Version':'2022-11-28',...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined,credentials:'omit',cache:'no-store',redirect:'error',signal:controller.signal});
 if(r.status===404&&missing)return null;
 if(!r.ok){if(r.status===403||r.status===429){retryAt=Date.now()+Math.max(60000,Number(r.headers.get('Retry-After')||0)*1000);throw Error('GitHub denied access or is rate limiting. Check Contents permissions and try later.');}if(r.status===401)throw Error('Token expired or invalid. Disconnect and enter a valid token.');if(r.status===409||r.status===422)throw Error('GitHub rejected the write (possibly another device saved first). Sync again; no local data was replaced.');if(r.status===404)throw Error('Repository not found or token lacks access.');throw Error('GitHub request failed (HTTP '+r.status+').');}return await r.json();}finally{clearTimeout(timer);}
}
async function verify(){const repo=await req('');if(repo.private!==true||repo.has_pages!==false)throw Error('Choose a PRIVATE data repository with GitHub Pages disabled.');if(!repo.default_branch)throw Error('Initialize the repository with a README first.');if(conn.branch&&conn.branch!==repo.default_branch)throw Error('Default branch changed. Disconnect and reconnect.');conn.branch=repo.default_branch;}
async function meta(){const m=await req('/contents/'+path+'?ref='+encodeURIComponent(conn.branch),{missing:true,accept:'application/vnd.github.object+json'});if(m&&(m.type!=='file'||!m.sha))throw Error('Invalid shared file.');return m;}
function validate(s){if(s?.version!==1||s.app!==a.id)throw Error('This backup belongs to a different app or is damaged.');a.validate(s.data);return s.data;}
async function readBytes(m,limit){if(!m||m.type!=='file'||!m.sha||m.size>limit)throw Error('Invalid or oversized shared file.');const b=m.encoding==='base64'&&m.content?m:await req('/git/blobs/'+encodeURIComponent(m.sha));if(b.encoding!=='base64'||!b.content)throw Error('GitHub did not return readable data.');const bytes=decode(b.content);if(bytes.length>limit||bytes.length!==m.size)throw Error('Shared file size mismatch.');return bytes;}
const chunkPath=h=>a.id+'/chunks/'+h+'.bin';
async function chunkMeta(h){return req('/contents/'+chunkPath(h)+'?ref='+encodeURIComponent(conn.branch),{missing:true,accept:'application/vnd.github.object+json'});}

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
  const part=await readBytes(await chunkMeta(c.hash),CHUNK);
  if(part.length!==n||await digest(part)!==c.hash)throw Error('Notebook chunk is missing or damaged. Local data unchanged.');
  bytes.set(part,offset);offset+=n;
 }
 if(await digest(bytes)!==root.hash)throw Error('Shared notebook checksum mismatch.');
 return validate(JSON.parse(new TextDecoder().decode(bytes)));
}
let lastPlan=null,lastRemote=null;
const sheetHashes=new WeakMap();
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
    let h=sheetHashes.get(sheet);
    if(!h){h=await hash(canonical(sheet));sheetHashes.set(sheet,h);}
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
async function inspectRoot(m){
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
 }else{const data=await readLegacy(root);result={data,...await plan(data,false),descriptors:new Map()};}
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
 // Parallel reads only; GitHub Contents writes stay sequential.
 for(let i=0;i<d.parts.length;i+=3){
  const group=d.parts.slice(i,i+3);
  await Promise.all(group.map(async(c,j)=>{
   const part=await readBytes(await chunkMeta(c.hash),CHUNK);
   if(part.length!==c.size||await digest(part)!==c.hash)throw Error('A shared notebook chunk is missing or damaged. Local data unchanged.');
   bytes.set(part,(i+j)*CHUNK);
  }));
 }
 const raw=d.encoding==='gzip'?await transform(bytes,'gzip',false):bytes;
 if(raw.length!==d.size||await digest(raw)!==d.hash)throw Error('Notebook page checksum mismatch. Local data unchanged.');
 return JSON.parse(new TextDecoder().decode(raw));
}
async function materialize(remote,local){
 if(remote.data)return remote.data;
 const leaves=new Map(),need=[...remote.descriptors.keys()].filter(h=>!local.leaves.has(h));
 let n=0;
 for(const [h,d] of remote.descriptors){
  if(local.leaves.has(h)){leaves.set(h,local.leaves.get(h));continue;}
  status(`Downloading changed pages ${++n}/${need.length}…`);
  leaves.set(h,await downloadSheet(d));await pause();
 }
 const entries={};
 for(const [k,v] of Object.entries(remote.entries)){
  entries[k]=v==='1'?'1':{...v,pages:v.pages.map(p=>({...p,sheets:p.sheets.map(h=>leaves.get(h))}))};
 }
 const data={entries};a.validate(data);return data;
}
async function snap(){const s=await a.capture();return {...s,plan:await plan(s.data)};}
async function unchanged(s){if(!await a.unchanged(s))throw Error('Local content changed during sync. Please try again.');}
async function push(m,s,remote){
 await verify();await unchanged(s);
 // Reuse every content-addressed page already in the remote manifest.
 const descriptors=new Map(remote?.descriptors||[]),needed=[...s.plan.leaves.keys()].filter(h=>!descriptors.has(h));
 let i=0;
 for(const h of needed){
  status(`Uploading changed pages ${++i}/${needed.length}…`);
  descriptors.set(h,await makeDescriptor(h,s.plan.leaves.get(h)));await pause();
 }
 const entries={};
 for(const [k,v] of Object.entries(s.plan.entries))entries[k]=v==='1'?'1':{...v,pages:v.pages.map(p=>({...p,sheets:p.sheets.map(h=>descriptors.get(h))}))};
 const root=utf(JSON.stringify({version:3,app:a.id,format:'page-chunks-v1',hash:s.plan.hash,entries}));
 if(root.length>INLINE)throw Error('Notebook contains too many individual pages for a single manifest. Local backup remains available.');
 await unchanged(s);status('Publishing notebook changes…');
 const body={message:'Sync notebook pages',content:encode(root),branch:conn.branch};if(m)body.sha=m.sha;
 const r=await req('/contents/'+path,{method:'PUT',body});if(!r.content?.sha)throw Error('GitHub did not confirm the save. Sync again.');
 lastRemote={sha:r.content.sha,repo:conn.repo,hash:s.plan.hash,entries:s.plan.entries,descriptors:new Map([...s.plan.leaves.keys()].map(h=>[h,descriptors.get(h)]))};setConflict(null);if(remember(r.content.sha,s.plan.hash))status('Synced to GitHub.');
}
async function pull(m,s,remote,manual){
 if(!manual&&blocked())throw Error('New shared version available. Finish editing, then Sync Now.');
 const data=await materialize(remote,s.plan);await unchanged(s);
 if(!manual&&blocked())throw Error('Finish editing before downloading changes.');
 status('Saving downloaded notebook locally…');await pause();
 await a.apply(data,s,{preserveNavigation:true,progress:(i,n)=>status(`Saving downloaded notepads ${i}/${n}…`)});
 lastPlan=null;setConflict(null);if(remember(m.sha,remote.hash))status('Synced from GitHub.');
}
function blocked(){return pointer.size>0||a.interacting?.();}
function markConflict(m,h,message){setConflict({sha:m?.sha||null,hash:h});status(message+' Download a backup on each device, then choose which version to keep.');}
async function sync(mode='auto'){
 if(!conn||busy)return;
 if(mode==='auto'&&(!$('auto').checked||document.hidden||conflict||pointer.size||Date.now()<retryAt))return;
 if(!navigator.onLine){status('Offline — local editing remains available.');return;}
 setBusy(true);status('Checking shared data…');
 try{
  const m=await meta(),s=await snap(),h=s.plan.hash,l=last();
  if(mode==='local'||mode==='remote'){
   if(!conflict||conflict.sha!==(m?.sha||null)||conflict.hash!==h){markConflict(m,h,'A version changed since the conflict was shown.');return;}
   const remote=await inspectRoot(m);
   if(mode==='local'){await push(m,s,remote);return;}
   if(!m)throw Error('GitHub copy no longer exists.');await pull(m,s,remote,true);return;
  }
  if(!m){if(l?.sha){markConflict(m,h,'The shared file is missing.');return;}await push(null,s,null);return;}
  const rc=m.sha!==l?.sha;
  // Existing sync-history entries remain usable during the first upgrade.
  const lc=!l||(l.format===3?h!==l.hash:await hash(canonical(s.data))!==l.hash);
  if(l&&!rc&&!lc){setConflict(null);if(l.format!==3)remember(m.sha,h);else resumeAutomatic();status('Up to date.');return;}
  const remote=await inspectRoot(m);
  if(remote.hash===h){setConflict(null);remember(m.sha,h);status('Up to date.');return;}
  if(!l&&a.empty(s.data)){await pull(m,s,remote,mode!=='auto');return;}
  if(!l||rc&&lc){markConflict(m,h,!l?'This device and GitHub contain different notes.':'Both devices changed since the last sync.');return;}
  if(rc){await pull(m,s,remote,mode!=='auto');return;}
  if(lc){await push(m,s,remote);return;}
 }catch(e){status(navigator.onLine?(e.message||'Sync failed.'):'Offline — local editing remains available.');}
 finally{setBusy(false);}
}

async function connect(){if(busy)return;const repo=$('repo').value.trim(),token=$('token').value.trim();if(!/^[A-Za-z0-9][A-Za-z0-9-]*\/[A-Za-z0-9_.-]+$/.test(repo)||/\/\.{1,2}$/.test(repo)||!token.startsWith('github_pat_')){status('Enter username/repository and a fine-grained personal access token.');return;}if(!isSecureContext||!crypto.subtle){status('Open the HTTPS GitHub Pages site to connect.');return;}conn={repo,token};lastRemote=null;setBusy(true);try{await verify();try{localStorage.setItem(prefix+'repo',repo);}catch{}$('token').value='';$('setup').hidden=true;$('connected').hidden=false;$('account').textContent='Connected to '+repo;setConflict(null);showLast();}catch(e){conn=null;status(e.message);return;}finally{setBusy(false);}await sync('manual');}
function disconnect(){conn=null;setConflict(null);$('setup').hidden=false;$('connected').hidden=true;$('token').value='';showLast();status('Disconnected. Local data is still saved.');}

async function backup(){
 if(busy)return;setBusy(true);status('Preparing local backup…');await pause();
 try{
  const data=await a.backupSnapshot();a.validate(data);
  // Avoid making redundant canonical, UTF-8 and base64 copies of a large backup.
  const u=URL.createObjectURL(new Blob([JSON.stringify({version:1,app:a.id,data})],{type:'application/json'}));
  const link=document.createElement('a');link.href=u;link.download=a.id+'-backup-'+new Date().toISOString().slice(0,10)+'.json';document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(u),30000);status('Backup downloaded. Keep it private.');
 }catch(e){status(e.message);}finally{setBusy(false);}
}
async function restore(file){
 if(!file||busy)return;if(!confirm('Replace this device’s data with the backup? Download a current backup first if needed.'))return;
 setBusy(true);status('Reading backup…');await pause();
 try{
  const s=await a.capture();const raw=await file.text();
  status('Checking backup pages…');await pause();const data=validate(JSON.parse(raw));
  await unchanged(s);status('Restoring to device storage…');await pause();
  await a.apply(data,s,{progress:(i,n)=>status(`Restoring notepads ${i}/${n}…`)});
  lastPlan=null;resumeAfterRestore=resumeAfterRestore||$('auto').checked;$('auto').checked=false;setConflict(null);
  status(conn?'Backup restored locally. Tap Sync Now to synchronize safely. Automatic sync resumes if it was enabled before restore.':'Backup restored locally. Connect to the same private repository, then Sync Now.');
 }catch(e){status(e.message);}finally{setBusy(false);}
}

const dialog=document.createElement('dialog');dialog.id='ds-dialog';dialog.innerHTML=`<div class="ds-head"><h2>Device Synchronization</h2><button id="ds-close" type="button" aria-label="Close">×</button></div><p>Use the same private GitHub data repository on your devices.</p><div id="ds-setup"><label>Private GitHub repository<input id="ds-repo" placeholder="username/website-apps-data" autocomplete="off" autocapitalize="none" spellcheck="false"></label><label>GitHub access token<input id="ds-token" type="password" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="github_pat_…"></label><button id="ds-connect" type="button">Connect</button></div><div id="ds-connected" hidden><p id="ds-account"></p><label class="ds-check"><input id="ds-auto" type="checkbox" checked> Automatic sync (15 seconds)</label><div class="ds-grid"><button id="ds-now" type="button">Sync Now</button><button id="ds-disconnect" type="button">Disconnect</button></div><div id="ds-conflict" hidden><p>Two versions exist. Back up first. Choosing a version replaces the other copy.</p><div class="ds-grid"><button id="ds-local" type="button">Keep this device</button><button id="ds-remote" type="button">Use GitHub copy</button></div></div></div><div class="ds-grid"><button id="ds-backup" type="button">Download Local Backup</button><button id="ds-restore" type="button">Restore Backup</button></div><input id="ds-file" type="file" accept=".json,application/json" hidden><p id="ds-status" role="status" aria-live="polite">Not connected. Local saving still works.</p><p id="ds-last"></p><small>Token is never saved permanently. Reconnect after a reload. Keep your repository private. Large notebooks use compressed, incremental page sync. Browser and GitHub storage limits still apply. Update both devices before connecting.</small>`;document.body.append(dialog);status(navigator.onLine?'Not connected. Local saving still works.':'Offline — local editing remains available.');
try{$('repo').value=localStorage.getItem(prefix+'repo')||'';}catch{}
document.querySelectorAll('.ds-open').forEach(b=>b.onclick=()=>{if(!dialog.open)dialog.showModal();});$('close').onclick=()=>dialog.close();$('connect').onclick=connect;$('disconnect').onclick=disconnect;$('now').onclick=()=>sync('manual');$('local').onclick=()=>{if(confirm('Replace shared data with this device’s current version?'))sync('local');};$('remote').onclick=()=>{if(confirm('Replace local data with the GitHub version?'))sync('remote');};$('backup').onclick=backup;$('restore').onclick=()=>$('file').click();$('file').onchange=e=>{const f=e.target.files[0];e.target.value='';restore(f);};$('auto').onchange=()=>{if($('auto').checked)sync('auto');};
document.addEventListener('pointerdown',e=>pointer.add(e.pointerId),true);for(const e of ['pointerup','pointercancel'])window.addEventListener(e,x=>pointer.delete(x.pointerId),true);window.addEventListener('blur',()=>pointer.clear());window.addEventListener('online',()=>{if(conn)sync('auto');else status('Not connected. Local saving still works.');});window.addEventListener('offline',()=>{status('Offline — local editing remains available.');});document.addEventListener('visibilitychange',()=>{if(!document.hidden)sync('auto');});setInterval(()=>sync('auto'),15000);
})();
