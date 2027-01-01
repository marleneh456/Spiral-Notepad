/* Read-only backup access; never replaces saved notes. */
'use strict';
(async()=>{
 const $=id=>document.getElementById(id),store=window.notebookStorage,main='spiral-notepad-v1',sub=main+':subject:',del=main+':deleted:';
 let entries=new Map(),busy=false;
 const status=s=>$('safeStatus').textContent=s;
 const book=()=>entries.get($('safeBook').value);
 const tab=()=>book()?.pages?.[Number($('safeTab').value)];
 const sheet=()=>tab()?.sheets?.[Number($('safePage').value)];
 const pause=()=>new Promise(r=>setTimeout(r,0));
 function updateButtons(){for(const id of ['safePreview','safeDownload'])$(id).disabled=busy||!sheet();$('safeBackup').disabled=busy||!entries.size;}
 function fillPages(){const list=$('safePage');list.replaceChildren();tab()?.sheets?.forEach((sh,i)=>list.add(new Option('Page '+(i+1)+(sh.heading?' — '+sh.heading:''),String(i))));list.disabled=!list.options.length;$('safeResult').hidden=true;updateButtons();}
 function fillTabs(){const list=$('safeTab');list.replaceChildren();book()?.pages?.forEach((p,i)=>list.add(new Option(p.label||'Tab '+(i+1),String(i))));list.disabled=!list.options.length;fillPages();}
 function saveFile(blob,name){const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);}
 async function task(fn){if(busy)return;busy=true;updateButtons();try{await fn();}catch(e){status(e.message||'Could not read saved data. Nothing was erased.');}finally{busy=false;updateButtons();}}
 try{
  await store.init();entries=await store.refresh();
  for(const [k,v] of entries){
   if(k!==main&&!k.startsWith(sub))continue;
   if(entries.has(del+(k===main?'main':k.slice(sub.length))))continue;
   $('safeBook').add(new Option(v.subjectName||'Untitled notepad',k));
  }
  $('safeBook').disabled=!$('safeBook').options.length;
  $('safeBook').onchange=fillTabs;$('safeTab').onchange=fillPages;$('safePage').onchange=()=>{$('safeResult').hidden=true;updateButtons();};
  fillTabs();status($('safeBook').options.length?'Choose a saved page. This screen makes no edits.':'No saved notepads found for this website.');
  $('safePreview').onclick=()=>task(async()=>{
   status('Reading selected page…');const sh=await store.readSheet(sheet());
   // Detached template: no image decoding or script execution. Show text only.
   const template=document.createElement('template');template.innerHTML=sh.html;
   template.content.querySelectorAll('script,style,svg,iframe,object,embed').forEach(x=>x.remove());
   for(const img of template.content.querySelectorAll('img'))img.replaceWith(document.createTextNode('[Image]'));
   for(const br of template.content.querySelectorAll('br'))br.replaceWith(document.createTextNode('\n'));
   for(const block of template.content.querySelectorAll('div,p,tr,li,h1,h2,h3,h4,h5,h6'))block.append(document.createTextNode('\n'));
   $('safeTitle').textContent=sh.heading||'Untitled page';$('safeText').textContent=template.content.textContent||'No text on this page.';$('safeResult').hidden=false;status('Text preview only. Your images and original formatting remain saved.');
  });
  $('safeDownload').onclick=()=>task(async()=>{
   const sh=await store.readSheet(sheet());saveFile(new Blob([JSON.stringify(sh)],{type:'application/json'}),'spiral-notepad-page.json');status('Selected page data downloaded. It includes the original content.');
  });
  $('safeBackup').onclick=()=>task(async()=>{
   status('Preparing private backup one page at a time…');const parts=['{"version":1,"app":"spiral-notepad","data":{"entries":{'];let first=true,n=0;
   const before=await store.refresh();
   for(const [k,v] of before){
    if(!first)parts.push(',');first=false;parts.push(JSON.stringify(k),':');
    if(v==='1'){parts.push('"1"');continue;}
    const {pages,updatedAt,...meta}=v;parts.push(JSON.stringify(meta).slice(0,-1),',"pages":[');
    for(let i=0;i<pages.length;i++){
     if(i)parts.push(',');const {sheets,...page}=pages[i];parts.push(JSON.stringify(page).slice(0,-1),',"sheets":[');
     for(let j=0;j<sheets.length;j++){if(j)parts.push(',');parts.push(new Blob([JSON.stringify(await store.readSheet(sheets[j]))]));status('Preparing backup · '+(++n)+' pages…');await pause();}
     parts.push(']}');
    }parts.push(']}');
   }parts.push('}}}');
   const after=await store.refresh();if(before.size!==after.size||[...before].some(([k,v])=>after.get(k)!==v))throw Error('The notebook changed while backing up. Try again.');
   saveFile(new Blob(parts,{type:'application/json'}),'spiral-notepad-backup-'+new Date().toISOString().slice(0,10)+'.json');status('Backup downloaded. Keep it private.');
  });
 }catch(e){console.error(e);status('Storage could not be opened. Try closing other Spiral Notepad tabs and reopen this page. Do not clear website data.');}
})();
