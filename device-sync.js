/* Shared GitHub Pages sync engine. Credentials are held in memory only. */
(() => {
'use strict';
const a=window.syncAdapter, MAX=96*1024*1024, INLINE=24*1024*1024, CHUNK=4*1024*1024, path=a.id+'/data.json', prefix='personalSync.v1.'+a.id+'.';
const $=id=>document.getElementById('ds-'+id);
let conn=null, busy=false, conflict=null, retryAt=0, pointer=new Set();
const utf=s=>new TextEncoder().encode(s);
const canonical=v=>JSON.stringify(v,(_,x)=>x&&typeof x==='object'&&!Array.isArray(x)?Object.fromEntries(Object.keys(x).sort().map(k=>[k,x[k]])):x);
const digest=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join('');
const hash=s=>digest(utf(s));
const encode=b=>{let s='';for(let i=0;i<b.length;i+=8192)s+=String.fromCharCode(...b.subarray(i,i+8192));return btoa(s);};
const decode=s=>Uint8Array.from(atob(s.replace(/\s/g,'')),c=>c.charCodeAt(0));
const status=s=>{$('status').textContent=s;document.querySelectorAll('.ds-open').forEach(b=>{b.textContent='Device Sync'+(conflict?' (!)':conn?' •':'');b.title=s;});};
function setBusy(v){busy=v;for(const id of ['connect','disconnect','now','local','remote','backup','restore'])$(id).disabled=v;}
function setConflict(v){conflict=v;$('conflict').hidden=!v;}
const key=()=>prefix+conn.repo.toLowerCase();
function last(){try{return JSON.parse(localStorage.getItem(key())||'null');}catch{return null;}}
function remember(sha,h){try{localStorage.setItem(key(),JSON.stringify({sha,hash:h,at:new Date().toISOString()}));}catch{status('Synced, but local sync history could not be saved.');return false;}showLast();return true;}
function showLast(){const l=conn&&last();$('last').textContent=l?.at?'Last successful sync: '+new Date(l.at).toLocaleString():'';}
async function req(p,{method='GET',body,missing=false,accept='application/vnd.github+json'}={}){
 const controller=new AbortController(), timer=setTimeout(()=>controller.abort(),60000);let r;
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
async function read(m){
 const root=JSON.parse(new TextDecoder().decode(await readBytes(m,INLINE)));
 if(root?.version!==2)return validate(root);
 if(root.app!==a.id||root.format!=='chunked-json-v1'||!Number.isInteger(root.size)||root.size<=INLINE||root.size>MAX||!Array.isArray(root.chunks)||root.chunks.length!==Math.ceil(root.size/CHUNK)||!(/^[a-f0-9]{64}$/).test(root.hash))throw Error('Invalid shared notebook manifest.');
 const bytes=new Uint8Array(root.size);let offset=0;
 for(let i=0;i<root.chunks.length;i++){const c=root.chunks[i],n=Math.min(CHUNK,root.size-offset);if(!c||!(/^[a-f0-9]{64}$/).test(c.hash)||c.size!==n)throw Error('Invalid notebook chunk.');status(`Downloading notebook data ${i+1}/${root.chunks.length}…`);const part=await readBytes(await chunkMeta(c.hash),CHUNK);if(part.length!==n||await digest(part)!==c.hash)throw Error('Notebook chunk is missing or damaged. Local data unchanged.');bytes.set(part,offset);offset+=n;}
 if(await digest(bytes)!==root.hash)throw Error('Shared notebook checksum mismatch.');return validate(JSON.parse(new TextDecoder().decode(bytes)));
}
function pack(data){a.validate(data);return utf(canonical({version:1,app:a.id,data}));}
async function uploadChunk(bytes,h){let m=await chunkMeta(h);if(m){const existing=await readBytes(m,CHUNK);if(await digest(existing)!==h)throw Error('Existing shared chunk failed integrity check.');return;}
 try{await req('/contents/'+chunkPath(h),{method:'PUT',body:{message:'Store '+a.id+' data chunk',content:encode(bytes),branch:conn.branch}});}catch(e){m=await chunkMeta(h);if(!m||await digest(await readBytes(m,CHUNK))!==h)throw e;}
}
async function makeRoot(bytes){if(bytes.length<=INLINE)return bytes;const chunks=[];for(let offset=0;offset<bytes.length;offset+=CHUNK){const part=bytes.subarray(offset,Math.min(offset+CHUNK,bytes.length)),h=await digest(part);status(`Uploading notebook data ${chunks.length+1}/${Math.ceil(bytes.length/CHUNK)}…`);await uploadChunk(part,h);chunks.push({hash:h,size:part.length});}return utf(JSON.stringify({version:2,app:a.id,format:'chunked-json-v1',size:bytes.length,hash:await digest(bytes),chunks}));}
async function snap(){const data=await a.snapshot();a.validate(data);return {data,raw:canonical(data)};}
async function unchanged(s){if((await snap()).raw!==s.raw)throw Error('Local content changed during sync. Please try again.');}
async function push(m,s,h){const bytes=pack(s.data);if(bytes.length>MAX)throw Error('Notebook exceeds the 96 MiB sync limit. Local saving and backup remain available.');await verify();await unchanged(s);const root=await makeRoot(bytes);await unchanged(s);const body={message:'Save '+a.id+' snapshot',content:encode(root),branch:conn.branch};if(m)body.sha=m.sha;const r=await req('/contents/'+path,{method:'PUT',body});if(!r.content?.sha)throw Error('GitHub did not confirm the save. Sync again.');setConflict(null);if(remember(r.content.sha,h))status('Synced to GitHub.');}
async function pull(m,s,data,manual){if(!manual&&blocked())throw Error('New shared version available. Finish editing, then Sync Now.');await unchanged(s);if(!manual&&blocked())throw Error('Finish editing before downloading changes.');await a.apply(data,s.raw,canonical);const h=await hash((await snap()).raw);setConflict(null);if(remember(m.sha,h))status('Synced from GitHub.');}
function blocked(){return pointer.size>0||a.interacting?.();}
function markConflict(m,h,message){setConflict({sha:m?.sha||null,hash:h});status(message+' Download a backup, then choose which version to keep.');}
async function sync(mode='auto'){
 if(!conn||busy)return;if(mode==='auto'&&(!$('auto').checked||document.hidden||conflict||blocked()||Date.now()<retryAt))return;
 if(!navigator.onLine){status('Offline — local editing remains available.');return;}
 setBusy(true);status('Checking shared data…');
 try{await verify();const s=await snap(),h=await hash(s.raw),m=await meta(),l=last();
 if(mode==='local'||mode==='remote'){
  if(!conflict||conflict.sha!==(m?.sha||null)||conflict.hash!==h){markConflict(m,h,'A version changed since the conflict was shown.');return;}
  if(mode==='local'){await push(m,s,h);return;}await pull(m,s,await read(m),true);return;
 }
 if(!m){if(l?.sha){markConflict(m,h,'The shared file is missing.');return;}await push(null,s,h);return;}
 const rc=m.sha!==l?.sha,lc=h!==l?.hash;
 if(!l||rc&&lc){const data=await read(m);await unchanged(s);if(canonical(data)===s.raw){setConflict(null);remember(m.sha,h);status('Up to date.');return;}
  if(!l&&a.empty(s.data)){await pull(m,s,data,mode!=='auto');return;}
  markConflict(m,h,!l?'This device and GitHub contain different data.':'Both devices changed since the last sync.');return;}
 if(rc){await pull(m,s,await read(m),mode!=='auto');return;}if(lc){await push(m,s,h);return;}setConflict(null);status('Up to date.');
 }catch(e){status(navigator.onLine?(e.message||'Sync failed.'):'Offline — local editing remains available.');}finally{setBusy(false);}
}
async function connect(){if(busy)return;const repo=$('repo').value.trim(),token=$('token').value.trim();if(!/^[A-Za-z0-9][A-Za-z0-9-]*\/[A-Za-z0-9_.-]+$/.test(repo)||/\/\.{1,2}$/.test(repo)||!token.startsWith('github_pat_')){status('Enter username/repository and a fine-grained personal access token.');return;}if(!isSecureContext||!crypto.subtle){status('Open the HTTPS GitHub Pages site to connect.');return;}conn={repo,token};setBusy(true);try{await verify();try{localStorage.setItem(prefix+'repo',repo);}catch{}$('token').value='';$('setup').hidden=true;$('connected').hidden=false;$('account').textContent='Connected to '+repo;setConflict(null);showLast();}catch(e){conn=null;status(e.message);return;}finally{setBusy(false);}await sync('manual');}
function disconnect(){conn=null;setConflict(null);$('setup').hidden=false;$('connected').hidden=true;$('token').value='';showLast();status('Disconnected. Local data is still saved.');}
async function backup(){if(busy)return;setBusy(true);try{const data=pack(a.backupSnapshot?await a.backupSnapshot(): (await snap()).data),u=URL.createObjectURL(new Blob([data],{type:'application/json'}));const link=document.createElement('a');link.href=u;link.download=a.id+'-backup-'+new Date().toISOString().slice(0,10)+'.json';document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(u),30000);status('Backup downloaded. Keep it private.');}catch(e){status(e.message);}finally{setBusy(false);}}
async function restore(file){if(!file||busy)return;if(!confirm('Replace this device’s data with the backup? Download a current backup first if needed.'))return;setBusy(true);try{const s=await snap(),data=validate(JSON.parse(await file.text()));await unchanged(s);await a.apply(data,s.raw,canonical);$('auto').checked=false;setConflict(null);status('Backup restored locally. Automatic sync is paused.');}catch(e){status(e.message);}finally{setBusy(false);}}
const dialog=document.createElement('dialog');dialog.id='ds-dialog';dialog.innerHTML=`<div class="ds-head"><h2>Device Synchronization</h2><button id="ds-close" type="button" aria-label="Close">×</button></div><p>Use the same private GitHub data repository on your devices.</p><div id="ds-setup"><label>Private GitHub repository<input id="ds-repo" placeholder="username/website-apps-data" autocomplete="off" autocapitalize="none" spellcheck="false"></label><label>GitHub access token<input id="ds-token" type="password" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="github_pat_…"></label><button id="ds-connect" type="button">Connect</button></div><div id="ds-connected" hidden><p id="ds-account"></p><label class="ds-check"><input id="ds-auto" type="checkbox" checked> Automatic sync (30 seconds)</label><div class="ds-grid"><button id="ds-now" type="button">Sync Now</button><button id="ds-disconnect" type="button">Disconnect</button></div><div id="ds-conflict" hidden><p>Two versions exist. Back up first. Choosing a version replaces the other copy.</p><div class="ds-grid"><button id="ds-local" type="button">Keep this device</button><button id="ds-remote" type="button">Use GitHub copy</button></div></div></div><div class="ds-grid"><button id="ds-backup" type="button">Download Local Backup</button><button id="ds-restore" type="button">Restore Backup</button></div><input id="ds-file" type="file" accept=".json,application/json" hidden><p id="ds-status" role="status" aria-live="polite">Not connected. Local saving still works.</p><p id="ds-last"></p><small>Token is never saved permanently. Reconnect after a reload. Keep your repository private. Sync limit: 96 MiB of serialized data. Larger local notebooks can still be backed up. Update both devices before syncing large notebooks.</small>`;document.body.append(dialog);
try{$('repo').value=localStorage.getItem(prefix+'repo')||'';}catch{}
document.querySelectorAll('.ds-open').forEach(b=>b.onclick=()=>{if(!dialog.open)dialog.showModal();});$('close').onclick=()=>dialog.close();$('connect').onclick=connect;$('disconnect').onclick=disconnect;$('now').onclick=()=>sync('manual');$('local').onclick=()=>{if(confirm('Replace shared data with this device’s current version?'))sync('local');};$('remote').onclick=()=>{if(confirm('Replace local data with the GitHub version?'))sync('remote');};$('backup').onclick=backup;$('restore').onclick=()=>$('file').click();$('file').onchange=e=>{const f=e.target.files[0];e.target.value='';restore(f);};$('auto').onchange=()=>{if($('auto').checked)sync('auto');};
document.addEventListener('pointerdown',e=>pointer.add(e.pointerId),true);for(const e of ['pointerup','pointercancel'])window.addEventListener(e,x=>pointer.delete(x.pointerId),true);window.addEventListener('blur',()=>pointer.clear());window.addEventListener('online',()=>sync('auto'));window.addEventListener('offline',()=>{if(conn)status('Offline — local editing remains available.');});document.addEventListener('visibilitychange',()=>{if(!document.hidden)sync('auto');});setInterval(()=>sync('auto'),30000);
})();
