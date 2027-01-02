'use strict';
const $ = id => document.getElementById(id);
const heading = $('heading'), notes = $('notes'), binding = $('binding'), notebook = document.querySelector('.notebook');
const status = $('status'), count = $('count'), dialog = $('insertDialog');
const mainStorageKey = 'spiral-notepad-v1';
const subjectPrefix = mainStorageKey + ':subject:';
const deletedPrefix = mainStorageKey + ':deleted:';
const launchParams = new URLSearchParams(location.hash.slice(1));
const requestedId = launchParams.get('notepad') || '';
const subjectId = /^[a-zA-Z0-9-]{1,80}$/.test(requestedId) && requestedId !== 'main' ? requestedId : 'main';
const storageKey = subjectId === 'main' ? mainStorageKey : subjectPrefix + subjectId;
const normalSubject = value => String(value || '').trim().slice(0,100) || 'Untitled notepad';
let subjectName = subjectId === 'main' ? 'Main notepad' : normalSubject(launchParams.get('subject'));
let lastStoredRaw = null, lastPayload = null, unsavedSubject = false, externalChange = false;
let deletedHere = false;
const store = window.notebookStorage;
const lowMemory=store.lowMemory;let mobileLoading=false,mobilePickerVisible=false,mobilePicker=null;
let storageReady=false, pendingSave=null, saveWorker=null, syncApplying=false;
let storageFailure=null;
// Keep native keystrokes light: save after a short pause, with a bounded
// deadline even during continuous typing. Explicit edits can still flush now.
const AUTO_SAVE_DELAY=300,AUTO_SAVE_MAX=1200;
let autoSaveTimer=0,autoSaveStarted=0,autoSaveQueued=false,lastNavigationTouch=0;
let observedSheet=null,notesHTMLDirty=true;
const safeSheetCache=new WeakMap();
const noteContentObserver=typeof MutationObserver==='function'?new MutationObserver(()=>{notesHTMLDirty=true;}):null;
// Only text/structure mutations: view-only classes and styles change during
// layout. Every explicit formatting/artwork command also marks HTML dirty.
noteContentObserver?.observe(notes,{subtree:true,childList:true,characterData:true});
function markPageHTMLDirty(){notesHTMLDirty=true;}
function drainContentMutations(){if(noteContentObserver?.takeRecords().length)notesHTMLDirty=true;}
function resetContentTracking(sheet){
  noteContentObserver?.takeRecords();observedSheet=sheet;notesHTMLDirty=false;
}
function safeSheetHTML(sheet){
  if(safeSheetCache.get(sheet)===sheet.html)return sheet.html;
  const html=cleanHTML(sheet.html);safeSheetCache.set(sheet,html);sheet.html=html;return html;
}
function isDeleted(id=subjectId){try{return store.get(deletedPrefix+id)!==null;}catch{return false;}}
function makeSubjectId(){return globalThis.crypto?.randomUUID?.() || ('subject-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2));}
function markDeletedElsewhere(){
  externalChange=true;
  document.title=`${subjectName} · Deleted elsewhere | Spiral Notepad`;
  status.textContent='This notepad was deleted in another window. Changes cannot be saved. Download any pages you want to keep, then reopen the app.';
  $('deleteNotepad').disabled=true;
}
function openRemainingSubject(){
  const next=listSubjects()[0] || {id:makeSubjectId(),name:'Untitled notepad'};
  // A hash-only navigation would not rerun the script. Reload after replacing
  // the URL so the next subject gets its own storage key and editor state.
  history.replaceState(null,'',subjectURL(next.id,next.name));
  location.reload();
}
function browserStatus(label, message) {
  const title=`${subjectName} · ${label} | Spiral Notepad`;
  if(document.title!==title)document.title=title;
  if(status.textContent!==message)status.textContent=message;
  unsavedSubject = label !== 'Saved' && label !== 'Updated elsewhere';
}
function updateSubjectField(){ $('subjectName').value = subjectName; }
function subjectURL(id, name){
  const url = new URL(location.href);
  url.hash = id === 'main' ? '' : new URLSearchParams({notepad:id,subject:name}).toString();
  return url.href;
}
const subjectInfoCache=new Map();
function listSubjects(){
  const entries = [];
  try {
    const records=store.entries();for(const k of subjectInfoCache.keys())if(!records.has(k))subjectInfoCache.delete(k);
    for(const [key,raw] of records){
      if(key!==mainStorageKey && !key?.startsWith(subjectPrefix))continue;
      const id=key===mainStorageKey?'main':key.slice(subjectPrefix.length);
      if(id===subjectId || !/^[a-zA-Z0-9-]{1,80}$/.test(id) || isDeleted(id))continue;
      try { let info=subjectInfoCache.get(key);
        if(!info||info.raw!==raw){const data=raw;if(!data||typeof data!=='object')continue;info={raw,id,name:normalSubject(data.subjectName||(id==='main'?'Main notepad':'Untitled notepad')),updatedAt:data.updatedAt};subjectInfoCache.set(key,info);}
        entries.push({id,name:info.name,updatedAt:info.updatedAt});
      }catch{}
    }
  }catch{}
  return entries.sort((a,b)=>a.name.localeCompare(b.name));
}
function refreshSubjectList(){
  const list=$('savedNotepads'), previous=list.value, entries=listSubjects();
  list.replaceChildren(new Option(entries.length?'Choose a saved notepad':'No other saved notepads',''));
  for(const entry of entries){const o=new Option(entry.name+' · Saved',entry.id);o.dataset.subject=entry.name;list.add(o);}
  if(entries.some(e=>e.id===previous))list.value=previous;
  $('openNotepad').disabled=!list.value;
}
function launchSubject(id,name,mode){
  const url=subjectURL(id,name);
  const target='spiral-notepad-'+id;
  let opened=null;
  try { opened=window.open(url,target,mode==='window'?'popup=yes,width=1250,height=950,resizable=yes,scrollbars=yes':''); }catch{}
  const msg=$('notepadMessage');
  msg.replaceChildren();
  if(opened){msg.textContent=`Opened ${name}. The browser controls whether it appears as a window or tab.`;try{opened.focus();}catch{}}
  else {msg.append('Browser blocked the new window. ');const a=document.createElement('a');a.href=url;a.target='_blank';a.rel='noopener';a.textContent='Open '+name;msg.append(a);}
}
function configureSubjects(){
  updateSubjectField();refreshSubjectList();
  $('subjectName').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();$('subjectName').blur();}});
  $('subjectName').addEventListener('change',()=>{
    subjectName=normalSubject($('subjectName').value);updateSubjectField();save();
  });
  $('newNotepad').addEventListener('click',()=>{
    $('newSubjectName').value='';$('newNotepadDialog').showModal();$('newSubjectName').focus();
  });
  $('cancelNewNotepad').addEventListener('click',()=>$('newNotepadDialog').close());
  $('newNotepadForm').addEventListener('submit',async e=>{
    e.preventDefault();const name=$('newSubjectName').value.trim();if(!name)return;
    const id=makeSubjectId();
    await save();
    if(unsavedSubject){alert('Save or back up this notepad before creating another.');return;}
    try {await store.write(subjectPrefix+id,{version:13,subjectName:name,updatedAt:new Date().toISOString(),pages:[],activeTabId:'',tabSerial:0},null,deletedPrefix+id);}catch(err){alert('Could not create notepad: '+err.message);return;}
    const mode=$('notepadOpenMode').value;$('newNotepadDialog').close();refreshSubjectList();launchSubject(id,name,mode);
  });
  $('savedNotepads').addEventListener('change',()=>{$('openNotepad').disabled=!$('savedNotepads').value;});
  $('openNotepad').addEventListener('click',()=>{
    const select=$('savedNotepads');if(!select.value)return;const opt=select.selectedOptions[0];
    save();launchSubject(select.value,opt.dataset.subject,$('notepadOpenMode').value);
  });
  $('deleteNotepad').addEventListener('click',()=>{
    if(isDeleted()){markDeletedElsewhere();return;}
    snapshotPage();
    $('deleteSubjectName').textContent=subjectName;
    const total=pages.reduce((n,p)=>n+p.sheets.length,0);
    $('deleteSubjectSummary').textContent=`${pages.length} divider${pages.length===1?'':'s'} · ${total} page${total===1?'':'s'} in this window.`;
    $('deleteNotepadError').hidden=true;
    $('deleteNotepadDialog').showModal();$('cancelDeleteNotepad').focus();
  });
  $('cancelDeleteNotepad').addEventListener('click',()=>$('deleteNotepadDialog').close());
  $('deleteNotepadForm').addEventListener('submit',async e=>{
    e.preventDefault();
    const error=$('deleteNotepadError');
    try {
      // Keep a tiny deletion marker so another open copy or old bookmark
      // cannot recreate the deleted subject by saving stale notes.
      await save();
      if(unsavedSubject)throw Error('Unsaved changes');
      await store.remove(storageKey,deletedPrefix+subjectId,lastStoredRaw);
    }catch(err){error.textContent='Could not delete this notepad from browser storage. Your notes have not been intentionally removed. Check storage permissions and try again.';error.hidden=false;return;}
    deletedHere=true;unsavedSubject=false;externalChange=true;
    $('deleteNotepadDialog').close();
    document.title=`${subjectName} · Deleted | Spiral Notepad`;
    status.textContent='Notepad deleted.';
    try{openRemainingSubject();}catch(err){$('notepadMessage').textContent='Notepad deleted. Reload to open a different notepad.';}
  });
  store.onChange(()=>{
    if(deletedHere)return;
    if(isDeleted()){markDeletedElsewhere();refreshSubjectList();return;}
    if(!saveWorker&&!syncApplying&&store.get(storageKey)!==lastStoredRaw){
      if(!unsavedSubject&&!window.syncAdapter?.interacting()&&store.get(storageKey)){
        pages=[];activeTabId='';tabSerial=0;lastPayload=null;externalChange=false;restore();
      }else{externalChange=true;browserStatus(unsavedSubject?'Unsaved':'Updated elsewhere','This notepad changed in another window. Download unsaved pages, then reload.');}
    }
    refreshSubjectList();
  });
  // Do not leave a debounced edit behind when the browser is backgrounded.
  document.addEventListener('visibilitychange',()=>{if(document.hidden&&autoSaveQueued)save(false,false);});
  window.addEventListener('pagehide',()=>{if(autoSaveQueued)save(false,false);});
  window.addEventListener('blur',()=>{if(autoSaveQueued)save(false,false);});
  window.addEventListener('beforeunload',e=>{
    if(autoSaveQueued)save(false,false);
    if(unsavedSubject&&!deletedHere){e.preventDefault();e.returnValue='';}
  });
}
let savedRange = null, dialogType = '';
let editorHold = null, editorTarget = 'notes', pendingTouchEditor = null;
const escapeHTML = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function validURL(s) { return /^(https?:\/\/|mailto:)/i.test(s.trim()); }
// Internal links are restricted to a tab and a persistent sheet identity,
// rather than a page number that could change when earlier sheets are removed.
function validSheetLinkId(id) { return typeof id==='string' && /^sheet-[a-zA-Z0-9-]{1,100}$/.test(id); }
function parseNotebookLink(url) {
  const match=/^#notepad-page\/(page-\d+)\/(sheet-[a-zA-Z0-9-]{1,100})$/.exec(url || '');
  return match ? {tabId:match[1],sheetId:match[2]} : null;
}
function validNoteURL(url) { return validURL(url) || !!parseNotebookLink(url); }
function notebookLinkTarget(url) {
  const ref=parseNotebookLink(url); if(!ref)return null;
  const tab=pages.find(p=>p.id===ref.tabId);
  const index=tab?.sheets.findIndex(sh=>sh.linkId===ref.sheetId) ?? -1;
  return index>=0 ? {tab,index,sheet:tab.sheets[index]} : null;
}
function sheetLinkLabel(tab,index){
  const title=tab.sheets[index]?.heading.trim();
  return 'Page '+(index+1)+(title?' — '+title:'');
}
function notebookTargetLabel(tab,index){
  return pageLabel(tab)+' / '+sheetLinkLabel(tab,index);
}
function makeNotebookLink(tab,index){
  const sheet=tab.sheets[index];
  if(!validSheetLinkId(sheet.linkId))sheet.linkId='sheet-'+makeSubjectId();
  return '#notepad-page/'+tab.id+'/'+sheet.linkId;
}
function explicitAlignment(el) {
  const value = (el.style.textAlign || el.getAttribute('align') || '').toLowerCase();
  return ['left','center','right'].includes(value) ? value : '';
}
function fragmentAlignment(el) {
  return el?.nodeType === 1 && el.tagName === 'SPAN' && (el.hasAttribute('data-text-alignment') || el.style.display === 'block') ? explicitAlignment(el) : '';
}
function setFragmentAlignment(el, alignment) {
  el.setAttribute('data-text-alignment', alignment);
  el.style.display = 'block';
  el.style.textAlign = alignment;
}
// Native list markers sit just outside the list item's own box. Match that
// box to the alignment of its first content line, including older saved
// pages where alignment lives on a child span rather than the list item.
// Keep the actual UL/OL/LI structure (and edit/keyboard behavior) intact.
function refreshListAlignment(root) {
  for (const item of root.querySelectorAll('li')) {
    if(item.hasAttribute('data-checklist')&&item.parentElement?.tagName!=='UL')item.removeAttribute('data-checklist');
    const walk = document.createTreeWalker(item, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (node.nodeType === 1) {
          if (node.matches('ul,ol,table')) return NodeFilter.FILTER_REJECT;
          if (node.matches('img,br')) return NodeFilter.FILTER_ACCEPT;
          return NodeFilter.FILTER_SKIP;
        }
        return /[^\s\u200b\u200c\u200d\u2060\ufeff]/u.test(node.data) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
      }
    });
    const first = walk.nextNode();
    let alignment = '';
    for (let el = first ? (first.nodeType === 1 ? first : first.parentElement) : item; el; el = el.parentElement) {
      alignment = explicitAlignment(el);
      if (alignment || el === root) break;
    }
    if (alignment === 'center' || alignment === 'right') {
      if (item.dataset.listAlign !== alignment) item.dataset.listAlign = alignment;
    } else if (item.hasAttribute('data-list-align')) item.removeAttribute('data-list-align');

    // Keep blank list lines editable and on the ruled paper, but suppress
    // their markers and exclude them from the native list-item counter.
    // BRs, whitespace and zero-width caret placeholders do not count as text.
    let text = first;
    while (text && text.nodeType !== 3) text = walk.nextNode();
    if (!text) {
      if (!item.hasAttribute('data-list-empty')) item.dataset.listEmpty = 'true';
    } else if (item.hasAttribute('data-list-empty')) item.removeAttribute('data-list-empty');

    // A list marker inherits the LI's color by default, not the color of
    // selected text wrapped in a child span. Match the first visible text
    // run so each item can have its own bullet/number color. This is a
    // presentation-only value: recompute it on load, paste or recoloring.
    if (root.isConnected) {
      const source = text?.parentElement || item;
      const color = getComputedStyle(source).color;
      const property = '--list-marker-color';
      if (color !== getComputedStyle(item).color) {
        if (item.style.getPropertyValue(property) !== color) item.style.setProperty(property, color);
      } else if (item.style.getPropertyValue(property)) {
        item.style.removeProperty(property);
      }
    }
  }
}
function validImage(src) { return /^data:image\/(?:png|jpeg|gif|webp|bmp|avif);base64,[A-Za-z0-9+/]+={0,2}$/i.test(src); }
function notebookViewScale(){return window.matchMedia('(max-width:600px)').matches ? .75 : 1;}
function savedFontSize(el){
  const scale=notebookViewScale();
  return Math.round(parseFloat(getComputedStyle(el).fontSize)/scale);
}
function updateViewImageWidth(img){
  const width=imageWidth(img),natural=img.naturalWidth;
  img.style.setProperty('--mobile-image-width',width!==null?(width*.75)+'%':natural?'min('+(natural*.75)+'px, 75%)':'75%');
}
function refreshViewImageWidths(){for(const img of notes.querySelectorAll('img'))updateViewImageWidth(img);}
function imageWidth(el) {
  const match = /^(\d{1,3})%$/.exec(el.style.width);
  return match && Number(match[1]) >= 1 && Number(match[1]) <= 100 ? Number(match[1]) : null;
}
function normalizeArtworkRotation(value){
  const n=Number(value);return Number.isFinite(n)?((Math.round(n)%360)+360)%360:0;
}
function imageRotation(el){return normalizeArtworkRotation(el.getAttribute('data-image-rotation'));}
function setImageRotation(el,value){
  const angle=normalizeArtworkRotation(value);
  if(angle)el.setAttribute('data-image-rotation',String(angle));else el.removeAttribute('data-image-rotation');
  paintArtworkRotation(el);
}
function paintArtworkRotation(el){
  const angle=imageRotation(el),center=!el.hasAttribute('data-header-media')&&['front','behind'].includes(imagePlacement(el))&&imageAlignment(el)==='center';
  el.style.removeProperty('translate');el.style.removeProperty('scale');
  el.style.transform=[center?'translateX(-50%)':'',angle?'rotate('+angle+'deg)':''].filter(Boolean).join(' ');
}
function fitRotatedArtwork(el,root,verticalRoot=root){
  paintArtworkRotation(el);if(!imageRotation(el))return;
  const bounds=root.getBoundingClientRect(),vertical=verticalRoot.getBoundingClientRect(),cs=getComputedStyle(root);
  const left=bounds.left+(parseFloat(cs.paddingLeft)||0),right=bounds.right-(parseFloat(cs.paddingRight)||0);
  let box=el.getBoundingClientRect();
  if(!box.width||!box.height||right<=left||vertical.height<=0)return;
  const scale=Math.min(1,(right-left)/box.width,vertical.height/box.height);
  if(scale<1){el.style.scale=String(scale);box=el.getBoundingClientRect();}
  const dx=box.left<left?left-box.left:box.right>right?right-box.right:0;
  const dy=box.top<vertical.top?vertical.top-box.top:box.bottom>vertical.bottom?vertical.bottom-box.bottom:0;
  if(dx||dy)el.style.translate=dx+'px '+dy+'px';
}
function refreshArtworkRotations(){for(const img of notes.querySelectorAll('img'))fitRotatedArtwork(img,notes);}
function imageAlignment(el) {
  const value=el.getAttribute('data-image-align');
  return ['left','center','right','beside-left','beside-right','next-text','next-text-left','free'].includes(value)?value:'';
}
const imagePlacements=['block','inline','wrap-left','wrap-right','front','behind'];
function imagePlacement(el){
  const value=el.getAttribute('data-image-layout');
  return imagePlacements.includes(value)?value:'block';
}
function imageLayerOrder(el){
  const n=Number(el.getAttribute('data-image-order'));
  return Number.isSafeInteger(n)&&Math.abs(n)<=100000?n:0;
}
function fixedImageTop(el){
  const raw=el.getAttribute('data-image-top');
  if(raw===null||raw==='')return null;
  const n=Number(raw);return Number.isInteger(n)&&n>=0&&n<=1000000?n:null;
}
const overlayPlacement=value=>value==='front'||value==='behind';
function legacyFlowResize(img){
  return imagePlacement(img)==='front'&&fixedImageTop(img)!==null&&img.getAttribute('data-image-overlay-explicit')!=='1'&&img.alt!=='Notebook drawing'&&(pageAlignment(imageAlignment(img))||besideAlignment(imageAlignment(img)));
}
function flowPlacementForAlignment(alignment){
  return besideAlignment(alignment)?'inline':'block';
}
const pageAlignment=value=>['left','center','right'].includes(value);
const nextAlignment=value=>value==='next-text'||value==='next-text-left';
const besideAlignment=value=>value==='beside-left'||value==='beside-right'||nextAlignment(value);
function imageNumber(el,name,max){
  const raw=el.getAttribute(name);if(raw==null||raw==='')return null;
  const value=Number(raw);return Number.isFinite(value)&&value>=0&&value<=max?value:null;
}
function readFreeCell(el){
  const raw=el.getAttribute('data-image-free-cell');if(!raw)return null;
  const a=raw.split(',').map(Number);return a.length===5&&a.every(Number.isFinite)&&a.slice(0,3).every(n=>Number.isInteger(n)&&n>=0&&n<=100000)&&a.slice(3).every(n=>n>=0&&n<=1)?a:null;
}
function applyImagePlacementStyle(el){
  const placement=imagePlacement(el),alignment=imageAlignment(el)||'left';
  for(const property of ['float','position','z-index','left','right','top','transform','margin','margin-left','margin-right','margin-top','margin-bottom','vertical-align','display','max-height','max-width'])el.style.removeProperty(property);
  if(placement==='inline'){
    el.style.display='inline-block';el.style.verticalAlign='middle';el.style.margin='0 6px';paintArtworkRotation(el);return;
  }
  el.style.display='block';
  if(placement==='wrap-left'||placement==='wrap-right'){
    const left=placement==='wrap-left';
    el.style.cssFloat=left?'left':'right';el.style.margin=left?'0 10px 5px 0':'0 0 5px 10px';paintArtworkRotation(el);return;
  }
  if(placement==='front'||placement==='behind'){
    const order=imageLayerOrder(el);el.style.position='absolute';
    el.style.zIndex=String(placement==='front'?Math.max(1,order):Math.min(-1,order));
    const top=fixedImageTop(el);
    if(top!==null){
      // A page-level overlay is out of the text/table flow and fitted inside
      // the existing paper, rather than adding height below it.
      const offset='min('+top+'px, max(0px, calc(100% - '+(besideAlignment(alignment)?4:48)+'px)))';
      el.style.top=offset;
      el.style.maxHeight='max(1px, calc(100% - '+offset+'))';
    }
    const x=imageNumber(el,'data-image-x',100),fit=imageNumber(el,'data-image-fit',100);
    if(alignment==='free'){el.style.left='var(--artwork-left-margin,44px)';}
    else if(besideAlignment(alignment)&&x!==null&&fit!==null){
      el.style.left=x+'%';
      el.style.maxWidth=nextAlignment(alignment)?fit+'%':'min('+fit+'%, var(--notebook-content-width,100%))';
    }else if(alignment==='center'){el.style.left=top!==null?'calc((100% + var(--artwork-left-margin, 44px) - var(--artwork-right-margin, 24px)) / 2)':'50%';el.style.transform='translateX(-50%)';}
    else if(alignment==='right'||alignment==='beside-right'||alignment==='next-text')el.style.right=top!==null?'var(--artwork-right-margin,24px)':'0';
    else el.style.left=top!==null?'var(--artwork-left-margin,44px)':'0';
    paintArtworkRotation(el);return;
  }
  el.style.marginLeft=alignment==='left'?'0':'auto';
  el.style.marginRight=alignment==='right'?'0':'auto';paintArtworkRotation(el);
}
function setImageAlignment(el, alignment) {
  if(!['left','center','right','beside-left','beside-right','next-text','next-text-left','free'].includes(alignment))return;
  if(alignment!=='free')for(const attr of ['data-image-free-x','data-image-free-cell'])el.removeAttribute(attr);
  else for(const attr of ['data-image-anchor-start','data-image-anchor-end'])el.removeAttribute(attr);
  if(!besideAlignment(alignment))for(const attr of ['data-image-x','data-image-fit','data-image-anchor','data-image-ratio'])el.removeAttribute(attr);
  el.setAttribute('data-image-align',alignment);applyImagePlacementStyle(el);
}
function setImagePlacement(el, placement,order=0){
  if(!imagePlacements.includes(placement))placement='block';
  if(placement==='block')el.removeAttribute('data-image-layout');
  else el.setAttribute('data-image-layout',placement);
  if(placement==='front'||placement==='behind'){
    const n=Number.isSafeInteger(order)&&Math.abs(order)<=100000?order:0;
    el.setAttribute('data-image-order',String(placement==='front'?Math.max(1,n):Math.min(-1,n)));
  }else {el.removeAttribute('data-image-overlay-explicit');el.removeAttribute('data-image-order');el.removeAttribute('data-image-top');el.removeAttribute('data-image-free-x');el.removeAttribute('data-image-free-cell');for(const attr of ['data-image-x','data-image-fit','data-image-anchor','data-image-ratio'])el.removeAttribute(attr);}
  applyImagePlacementStyle(el);
}
function nextImageLayer(placement){
  const orders=[...notes.querySelectorAll('img')].filter(img=>imagePlacement(img)===placement).map(imageLayerOrder);
  return placement==='front'?Math.min(100000,Math.max(0,...orders)+1):placement==='behind'?Math.max(-100000,Math.min(0,...orders)-1):0;
}
// Local system fonts only; safe canonical stacks keep imports inert and offline.
const fontFamilies = new Map([
  ['Arial','Arial, sans-serif'],['Calibri','Calibri, Arial, sans-serif'],
  ['Aptos','Aptos, Calibri, Arial, sans-serif'],['Segoe UI','"Segoe UI", Arial, sans-serif'],
  ['Verdana','Verdana, sans-serif'],['Tahoma','Tahoma, sans-serif'],
  ['Trebuchet MS','"Trebuchet MS", sans-serif'],['Georgia','Georgia, serif'],
  ['Times New Roman','"Times New Roman", serif'],['Cambria','Cambria, Georgia, serif'],
  ['Garamond','Garamond, Georgia, serif'],['Palatino Linotype','"Palatino Linotype", Georgia, serif'],
  ['Courier New','"Courier New", monospace'],['Consolas','Consolas, monospace'],
  ['Lucida Console','"Lucida Console", monospace'],['Comic Sans MS','"Comic Sans MS", cursive'],
  ['Century Gothic','"Century Gothic", Arial, sans-serif'],['Impact','Impact, sans-serif'],
  ['serif','serif'],['sans-serif','sans-serif'],['monospace','monospace']
]);
function checkedFontFamily(value){
  if(typeof value!=='string')return '';
  const first=value.split(',')[0].trim().replace(/^["']|["']$/g,'').toLowerCase();
  for(const [name,stack] of fontFamilies)if(name.toLowerCase()===first)return stack;
  return '';
}
function setFontFamily(el,value){const family=checkedFontFamily(value);if(family)el.style.fontFamily=family;else el.style.removeProperty('font-family');}
function populateFontOptions(select,first){
  select.replaceChildren(new Option(first,''));
  for(const [name,stack] of fontFamilies){const o=new Option(name,stack);o.style.fontFamily=stack;select.append(o);}
}
function checkedFontSize(value,header=false) {
  if (value==null || value==='') return null;
  const n=Number(value);return Number.isInteger(n)&&n>=(header?12:10)&&n<=(header?64:26)?n:null;
}
function setFontSize(el,size) {
  el.dataset.fontSize=String(size);el.style.fontSize=size+'px';
}
function clearFontSize(el) {delete el.dataset.fontSize;el.style.removeProperty('font-size');}
// Keep explicit, safe text formatting separate from the table theme and from
// the computed presentation CSS written to a downloadable Markdown page.
function readTextStyle(el, exported=false) {
  let source=el.style;
  if(exported){
    source=document.createElement('span').style;
    try{const data=JSON.parse(el.dataset.spiralTextStyle||'{}');
      for(const prop of ['font-weight','font-style','text-decoration-line','font-size','font-family','color','background-color'])if(typeof data[prop]==='string')source.setProperty(prop,data[prop]);
    }catch{}
  }
  const style={};
  // Cell foregrounds are generated by the table theme; selected text colors
  // live in inline spans and must be saved independently of that theme.
  if(!el.matches('td,th')&&checkedTextColor(source.color))style.color=checkedTextColor(source.color);
  if(el.matches('span,input,h1')&&checkedTextColor(source.backgroundColor))style['background-color']=checkedTextColor(source.backgroundColor);
  const family=checkedFontFamily(source.fontFamily);if(family)style['font-family']=family;
  const weight=source.fontWeight;
  if(/^(normal|bold|[1-9]00)$/.test(weight))style['font-weight']=weight;
  if(/^(normal|italic|oblique)$/.test(source.fontStyle))style['font-style']=source.fontStyle;
  const decoration=source.textDecorationLine||source.textDecoration;
  if(/^(none|(?:underline|line-through|overline)(?: (?:underline|line-through|overline))*)$/.test(decoration))style['text-decoration-line']=decoration;
  const m=/^(\d+(?:\.\d+)?)px$/.exec(source.fontSize);
  if(m&&Number(m[1])>=10&&Number(m[1])<=26)style['font-size']=m[1]+'px';
  return style;
}
function applyTextStyle(el,style){for(const [key,value] of Object.entries(style))el.style.setProperty(key,value);}
// The header is a single-line input: apply formatting to the whole title.
// Keep only validated explicit formatting; its centered alignment stays fixed.
const headerStyleProps=['font-weight','font-style','text-decoration-line','font-family','color','background-color'];
function safeHeaderStyle(value){
  const el=document.createElement('span');
  for(const key of headerStyleProps)if(typeof value?.[key]==='string')el.style.setProperty(key,value[key]);
  return readTextStyle(el);
}
function restoreHeaderStyle(value){
  for(const key of headerStyleProps)heading.style.removeProperty(key);
  applyTextStyle(heading,safeHeaderStyle(value));
}
function changeHeaderIndent(remove=false){
  const held=holdIsCurrent()&&editorHold.target==='header'?editorHold:null;
  const start=held?.headerStart??heading.selectionStart??0,end=held?.headerEnd??heading.selectionEnd??start;
  const direction=heading.selectionDirection||'none',value=heading.value;
  if(remove?(start<1||value[start-1]!=='\t'):value.length>=heading.maxLength&&heading.maxLength>=0)return true;
  const at=remove?start-1:start,delta=remove?-1:1;
  releaseEditorHold();editorTarget='header';heading.focus({preventScroll:true});
  heading.setRangeText(remove?'':'\t',at,remove?start:at,'preserve');
  heading.setSelectionRange(start+delta,end+delta,direction);
  // Keep cursor-anchored header artwork attached to the same words.
  const sheet=activeSheet();
  if(sheet?.headerMedia)sheet.headerMedia=sheet.headerMedia.map(item=>Number.isInteger(item.anchor)&&item.anchor>=start?{...item,anchor:Math.max(0,item.anchor+delta)}:item);
  save();updateTools();return true;
}
function headerTabDisplay(value){return String(value??'').replace(/\t/g,'    ');}
function headerCommand(name){
  if(name==='indent'||name==='outdent')return changeHeaderIndent(name==='outdent');
  const computed=getComputedStyle(heading);
  if(name==='bold')heading.style.fontWeight=Number(computed.fontWeight)>=600?'400':'700';
  else if(name==='italic')heading.style.fontStyle=computed.fontStyle==='normal'?'italic':'normal';
  else if(name==='strikeThrough'||name==='underline'){const line=name==='underline'?'underline':'line-through',set=new Set(computed.textDecorationLine.split(' ').filter(x=>x!=='none'));if(set.has(line))set.delete(line);else set.add(line);heading.style.textDecorationLine=[...set].join(' ')||'none';}
  else if(name==='removeFormat'){restoreHeaderStyle({});clearFontSize(heading);}
  else return false;
  save();updateTools();return true;
}
function sanitizeHeaderMedia(value){
  if(!Array.isArray(value))return [];
  return value.slice(0,24).filter(item=>item&&typeof item.src==='string'&&item.src.length<=Math.ceil(10*1024*1024*4/3)+100&&validImage(item.src)&&sourceBytes(item.src)<=10*1024*1024)
    .map(item=>{
      const position=['left','right','below','next','next-left','free'].includes(item.position)?item.position:'right';
      const size=Math.max(5,Math.min(100,Number.isFinite(item.size)?Math.round(item.size):25));
      return {src:item.src,alt:typeof item.alt==='string'?item.alt.slice(0,180):'Header image',position,size,...(Number.isFinite(item.titleSpace)?{titleSpace:Math.max(5,Math.min(100,Math.round(item.titleSpace)))}:{}),layer:item.layer==='front'?'front':'behind',...(position==='free'?{x:Number.isFinite(item.x)?Math.max(0,Math.min(100,item.x)):0,y:Number.isFinite(item.y)?Math.max(0,Math.min(100,item.y)):0}:{}),...(normalizeArtworkRotation(item.rotation)?{rotation:normalizeArtworkRotation(item.rotation)}:{}),...((position==='next'||position==='next-left')?{anchor:Number.isInteger(item.anchor)?Math.max(0,Math.min(160,item.anchor)):160}:{})};
    });
}
function cleanHTML(html, exported=false, asFragment=false) {
  const template = document.createElement('template'); template.innerHTML = html;
  // Cursor bookmarks are transient, never saved or copied to another page.
  const comments=document.createTreeWalker(template.content,NodeFilter.SHOW_COMMENT),temporary=[];
  let comment;while((comment=comments.nextNode()))if(comment.data==='spiral-image-insertion-caret')temporary.push(comment);
  for(const node of temporary)node.remove();
  const allowed = new Set('DIV P BR B STRONG I EM S STRIKE DEL U SPAN FONT H1 H2 H3 H4 H5 H6 UL OL LI BLOCKQUOTE A TABLE THEAD TBODY TFOOT TR TH TD IMG'.split(' '));
  for (const el of [...template.content.querySelectorAll('*')]) {
    if (['SCRIPT','STYLE','IFRAME','OBJECT','EMBED','SVG'].includes(el.tagName)) { el.remove(); continue; }
    if (!allowed.has(el.tagName)) { el.replaceWith(...el.childNodes); continue; }
    const href = el.getAttribute('href') || '';
    const listStart=el.tagName==='OL'?el.getAttribute('start'):null,listValue=el.tagName==='LI'?el.getAttribute('value'):null;
    const checklist=el.tagName==='LI'&&el.parentElement?.tagName==='UL'&&['checked','unchecked'].includes(el.dataset.checklist)?el.dataset.checklist:null;
    const src=el.getAttribute('src')||'', alt=el.getAttribute('alt')||'';
    if(el.tagName==='IMG'&&!validImage(src)){el.remove();continue;}
    const fragment = fragmentAlignment(el), alignment = explicitAlignment(el), width = el.tagName==='IMG' ? imageWidth(el) : null, imgAlign=el.tagName==='IMG'?imageAlignment(el):'';
    const imgRotation=el.tagName==='IMG'?imageRotation(el):0;
    const explicitOverlay=el.tagName==='IMG'&&el.getAttribute('data-image-overlay-explicit')==='1';
    const freeX=el.tagName==='IMG'?imageNumber(el,'data-image-free-x',100):null,freeCell=el.tagName==='IMG'?readFreeCell(el):null;
    const imgPlacement=el.tagName==='IMG'?imagePlacement(el):'block',imgOrder=el.tagName==='IMG'?imageLayerOrder(el):0,imgTop=el.tagName==='IMG'?fixedImageTop(el):null;
    const besideData=el.tagName==='IMG'?Object.fromEntries([...(besideAlignment(imgAlign)?[['data-image-x',100],['data-image-fit',100],['data-image-anchor',10000000],['data-image-ratio',10000]]:[]),['data-image-anchor-start',10000000],['data-image-anchor-end',10000000]].map(([name,max])=>[name,imageNumber(el,name,max)])):{};
    const textStyle=readTextStyle(el,exported);
    if(!exported&&el.tagName==='FONT'&&!textStyle['font-family']){const family=checkedFontFamily(el.getAttribute('face'));if(family)textStyle['font-family']=family;}
    if(!exported&&el.tagName==='FONT'&&!textStyle.color){const color=checkedTextColor(el.getAttribute('color'));if(color)textStyle.color=color;}
    // Older native HTML editing can produce <font size=...>. Convert it to
    // an editable span with a safe pixel size rather than discarding it.
    const legacySize=el.tagName==='FONT'?({1:10,2:13,3:16,4:18,5:24,6:26,7:26}[el.getAttribute('size')]):null;
    const fontSize = checkedFontSize(el.dataset.fontSize) ?? checkedFontSize(textStyle['font-size']?.replace(/px$/,'')) ?? legacySize;
    delete textStyle['font-size'];
    const tableDesign = el.tagName==='TABLE' ? readDesign(el) : null;
    const cellShade = el.matches('td,th') && validColor(el.dataset.cellShade) ? el.dataset.cellShade : '';
    const cellBorders = el.matches('td,th') ? readCellBorders(el) : null;
    for (const attr of [...el.attributes]) el.removeAttribute(attr.name);
    if(tableDesign)writeDesign(el,tableDesign);
    if(el.tagName!=='IMG'){
      applyTextStyle(el,textStyle);
      if(fontSize!=null)setFontSize(el,fontSize);
    }
    if(cellShade)el.dataset.cellShade=cellShade;
    if(cellBorders)writeCellBorders(el,cellBorders);
    if (alignment) el.style.textAlign = alignment;
    if (fragment) setFragmentAlignment(el, fragment);
    if (el.tagName === 'A' && validNoteURL(href)) el.setAttribute('href', href);
    if(listStart!==null&&/^-?\d{1,6}$/.test(listStart))el.setAttribute('start',listStart);
    if(listValue!==null&&/^-?\d{1,6}$/.test(listValue))el.setAttribute('value',listValue);
    if(checklist)el.dataset.checklist=checklist;
    if(el.tagName==='IMG'){el.setAttribute('src',src);el.setAttribute('alt',alt);el.setAttribute('draggable','false');if(width!==null)el.style.width=width+'%';if(imgAlign)setImageAlignment(el,imgAlign);if(imgTop!==null&&['front','behind'].includes(imgPlacement))el.setAttribute('data-image-top',String(imgTop));for(const [name,value] of Object.entries(besideData))if(value!==null&&(name==='data-image-anchor-start'||name==='data-image-anchor-end'||imgTop!==null&&overlayPlacement(imgPlacement)))el.setAttribute(name,String(value));if(imgPlacement!=='block')setImagePlacement(el,imgPlacement,imgOrder);if(explicitOverlay&&overlayPlacement(imgPlacement))el.setAttribute('data-image-overlay-explicit','1');if(imgRotation)setImageRotation(el,imgRotation);if(imgAlign==='free'&&imgTop!==null){if(freeX!==null)el.setAttribute('data-image-free-x',String(freeX));if(freeCell)el.setAttribute('data-image-free-cell',freeCell.join(','));}}
    if(el.tagName==='FONT'){
      const span=document.createElement('span');for(const attr of el.attributes)span.setAttribute(attr.name,attr.value);
      span.append(...el.childNodes);el.replaceWith(span);
    }
  }
  refreshListAlignment(template.content);
  return asFragment?{html:template.innerHTML,fragment:template.content}:template.innerHTML;
}
// Each divider owns a separate header, rich-text document and color.
const tabPalette = ['#e6a0a0','#a8d8ef','#f5d98c','#b8dab0','#cbb9e9','#f2b68d','#96d9d2','#edb6d2','#bdc9d5','#f0e7d4'];
let pages = [], activeTabId = '', tabSerial = 0;
const validColor = color => typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color);
function inkFor(color) {
  const rgb = [1,3,5].map(i => parseInt(color.slice(i,i+2),16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);
  return .2126*rgb[0]+.7152*rgb[1]+.0722*rgb[2] > .179 ? '#17232e' : '#ffffff';
}
function newPage(label, color) {
  return {id:'page-'+(++tabSerial),label,color,sheets:[{heading:'',html:''}],sheetIndex:0};
}
function activePage() { return pages.find(p=>p.id===activeTabId); }
// A divider follows its currently displayed sheet, not always the first sheet.
// The sheet index is already persisted for each divider, so reopening and
// switching pages derive the same name without changing any saved headers.
function pageLabel(page) {
  return page.sheets[page.sheetIndex]?.heading.trim() || page.label;
}
function activeSheet(){const tab=activePage();return tab?.sheets[tab.sheetIndex];}
function refreshPageNavigation(){
  const tab=activePage();if(!tab)return;const i=tab.sheetIndex,n=tab.sheets.length,label=`Page ${i+1} of ${n}`;
  if($('pageIndicator').textContent!==label)$('pageIndicator').textContent=label;
  for(const [id,disabled] of [['prevPage',i===0],['nextPage',i===n-1],['deletePage',n===1]])
    if($(id).disabled!==disabled)$(id).disabled=disabled;
}
function movePage(i){const tab=activePage();if(!tab||i<0||i>=tab.sheets.length||i===tab.sheetIndex)return;snapshotPage();tab.sheetIndex=i;loadPage(tab);}
function renderTabs(reveal = true) {
  cancelTabGesture();
  const list=$('notebookTabs'); list.replaceChildren();
  for(const page of pages) {
    const b=document.createElement('button'); b.type='button'; b.className='notebook-tab'; b.id='tab-'+page.id; b.dataset.page=page.id;
    b.setAttribute('role','tab'); b.setAttribute('aria-controls','notebookPanel');
    b.addEventListener('click',()=>switchTab(page.id)); list.append(b);
  }
  refreshTabs(reveal);
}
function refreshTabs(reveal = true) {
  let metricsChanged=false;
  for(const page of pages) {
    const b=$('tab-'+page.id); if(!b)continue;
    const label=pageLabel(page),active=page.id===activeTabId,selected=String(active);
    // Replacing every button's text nodes on each save forces a new strip
    // layout and can interrupt phone swipes. Only touch changed properties.
    if(b.textContent!==label){b.textContent=label;b.title=label;metricsChanged=true;}
    if(b.getAttribute('aria-selected')!==selected){b.setAttribute('aria-selected',selected);b.tabIndex=active?0:-1;metricsChanged=true;}
    if(b.style.getPropertyValue('--tab-color')!==page.color){
      b.style.setProperty('--tab-color',page.color);b.style.setProperty('--tab-ink',inkFor(page.color));
    }
  }
  const page=activePage();if(!page)return;
  const panel=$('notebookPanel'),label='tab-'+page.id;
  if(panel.getAttribute('aria-labelledby')!==label)panel.setAttribute('aria-labelledby',label);
  if($('tabColorPreview').dataset.currentColor!==page.color){
    $('tabColorPreview').dataset.currentColor=page.color;$('tabColorPreview').style.backgroundColor=page.color;
  }
  if($('deleteTab').disabled!==(pages.length===1))$('deleteTab').disabled=pages.length===1;
  refreshPageNavigation();
  const list=$('notebookTabs'),b=$('tab-'+page.id);
  if(metricsChanged&&b&&reveal&&!tabGesture&&!tabMomentumFrame&&!tabBarGesture){
    const outer=list.getBoundingClientRect(),inner=b.getBoundingClientRect();
    if(inner.left<outer.left)list.scrollLeft+=inner.left-outer.left;
    else if(inner.right>outer.right)list.scrollLeft+=inner.right-outer.right;
  }
  if(metricsChanged)syncTabScrollbar();
}
function snapshotPage() {
  const sheet=activeSheet(); if(!sheet||store.isRef(sheet)||mobilePickerVisible||mobileLoading)return;
  sheet.heading=heading.value;
  drainContentMutations();
  // Fast path for revisiting a clean page or saving only the header, ink,
  // or active-tab metadata. Unsanitized restored data is never trusted.
  if(notesHTMLDirty||observedSheet!==sheet||!noteContentObserver){
    sheet.html=cleanHTML(notes.innerHTML);safeSheetCache.set(sheet,sheet.html);
    resetContentTracking(sheet);
  }
  const headerFormat=safeHeaderStyle(readTextStyle(heading));
  if(Object.keys(headerFormat).length)sheet.headerStyle=headerFormat;else delete sheet.headerStyle;
  const hs=checkedFontSize(heading.dataset.fontSize,true), ns=checkedFontSize(notes.dataset.fontSize);
  if(hs!==null)sheet.headerSize=hs;else delete sheet.headerSize;
  if(ns!==null)sheet.noteSize=ns;else delete sheet.noteSize;
  const family=checkedFontFamily(notes.style.fontFamily);if(family)sheet.noteFamily=family;else delete sheet.noteFamily;
}
function normalizeSavedSheet(x){
 if(store.isRef(x))return {...x};
 return {heading:typeof x.heading==='string'?x.heading:'',html:typeof x.html==='string'?x.html:'',...(validSheetLinkId(x.linkId)?{linkId:x.linkId}:{}),...(Object.keys(safeHeaderStyle(x.headerStyle)).length?{headerStyle:safeHeaderStyle(x.headerStyle)}:{}),...(checkedFontSize(x.headerSize,true)!==null?{headerSize:checkedFontSize(x.headerSize,true)}:{}),...(checkedFontSize(x.noteSize)!==null?{noteSize:checkedFontSize(x.noteSize)}:{}),...(checkedFontFamily(x.noteFamily)?{noteFamily:checkedFontFamily(x.noteFamily)}:{}),...(Array.isArray(x.headerMedia)&&x.headerMedia.length?{headerMedia:sanitizeHeaderMedia(x.headerMedia)}:{}),...(Array.isArray(x.ink)&&x.ink.length?{ink:NotebookInk.sanitize(x.ink)}:{})};
}
function loadPage(page,saveOnLoad=true){
 if(!lowMemory)return renderPage(page,saveOnLoad);
 return openMobilePage(page,saveOnLoad);
}
async function openMobilePage(page,saveOnLoad=true){
 if(mobileLoading||syncApplying||!page)return;
 mobileLoading=true;workspace.inert=true;clearQueuedAutoSave();
 if(mobilePicker)$('mobilePageMessage').textContent='Preparing selected page…';
 try{
  if(saveWorker)await saveWorker;
  activeTabId=page.id;
  // All navigation callers snapshot the previous page before changing the
  // selection. Save that snapshot, without reading the old DOM as the new page.
  let payload=currentState();
  if(externalChange||deletedHere)throw Error('This notepad changed in another window. Reload before opening another page.');
  if(!lastStoredRaw||!lastPayload||!sameNotebookValue(payload,lastPayload)){
   lastStoredRaw=await store.write(storageKey,{...compactUnchangedPayload(payload),updatedAt:new Date().toISOString()},lastStoredRaw,deletedPrefix+subjectId);
  }
  // Release inactive HTML and image objects before loading another sheet.
  for(const p of pages){
   const saved=lastStoredRaw?.pages?.find(x=>x.id===p.id);
   if(saved&&saved.sheets.length===p.sheets.length)p.sheets=saved.sheets.map(sh=>store.isRef(sh)?{...sh}:sh);
  }
  payload=null;lastPayload=null;observedSheet=null;savedRange=null;releaseEditorHold();
  cancelScheduledView();globalThis.NotebookArtworkMove?.cancel();globalThis.NotebookArtworkResize?.cancel();
  selectImage(null);clearTableSelection();ruledFlowBlocks.clear();ruledInlineImages.clear();notes.replaceChildren();heading.value='';
  globalThis.NotebookHeaderMedia?.load();globalThis.NotebookPageInk?.load();
  const target=activeSheet();
  const raw=await store.readSheet(target);
  if(!raw||typeof raw.html!=='string')throw Error('The selected page is unavailable.');
  page.sheets[page.sheetIndex]=normalizeSavedSheet(raw);
  mobilePickerVisible=false;mobilePicker.hidden=true;workspace.style.display='';
  renderPage(page,false);
  lastPayload=currentState();browserStatus('Saved','Saved on this device');
  return true;
 }catch(err){
  console.error(err);showMobilePicker('Could not open this page: '+(err.message||'Try another page.')+' Your saved notes have not been erased.');return false;
 }finally{mobileLoading=false;workspace.inert=false;}
}
function renderPage(page,saveOnLoad=true) {
  cancelScheduledView();lastNavigationTouch=Date.now();
  globalThis.NotebookArtworkMove?.cancel();
  globalThis.NotebookArtworkResize?.cancel();
  hideLinkPreview();
  releaseEditorHold();editorTarget='notes';pendingTouchEditor=null;
  selectImage(null);
  clearTableSelection(); closeTableMenu(); activeCell=null; savedRange=null;
  const selection=window.getSelection(); if(selection?.rangeCount&&inNotes(selection.getRangeAt(0)))selection.removeAllRanges();
  activeTabId=page.id;const sheet=activeSheet();headingViewport.scrollLeft=0;notesViewport.scrollLeft=0;
  heading.value=sheet.heading;restoreHeaderStyle(sheet.headerStyle);
  if(lowMemory){
    const cleaned=cleanHTML(sheet.html,false,true);sheet.html=cleaned.html;safeSheetCache.set(sheet,sheet.html);
    for(const img of cleaned.fragment.querySelectorAll('img'))img.decoding='async';
    notes.replaceChildren(cleaned.fragment);
  }else notes.innerHTML=safeSheetHTML(sheet);
  resetContentTracking(sheet);
  setFontFamily(notes,sheet.noteFamily);
  for(const [el,value,isHeader] of [[heading,sheet.headerSize,true],[notes,sheet.noteSize,false]]){
    clearFontSize(el);const size=checkedFontSize(value,isHeader);if(size!==null)setFontSize(el,size);
  }
  for(const b of document.querySelectorAll('[data-command][aria-pressed]'))b.setAttribute('aria-pressed',String(b.dataset.command==='justifyLeft'));
  globalThis.NotebookHeaderMedia?.load();
  refreshTabs();
  // Let the browser display the new sheet promptly. If multiple tabs are
  // clicked rapidly, only the final page needs a full visual reflow.
  scheduleViewRefresh({layout:true,count:true,paint:true,tools:true,header:true,checkTables:true});
  // Schedule the annotation projection after the new table/image layout.
  globalThis.NotebookPageInk?.load();
  if(saveOnLoad)queueAutoSave();
}
function switchTab(id) {
  const page=pages.find(p=>p.id===id); if(!page||id===activeTabId)return;
  snapshotPage(); loadPage(page);
}
function restore() {
  let data=null;
  try { lastStoredRaw=store.get(storageKey); data=lastStoredRaw; }
  catch { externalChange=true;status.textContent='Saved notebook data is unreadable. Restore a backup before editing.'; }
  if(typeof data?.subjectName==='string')subjectName=normalSubject(data.subjectName);
  updateSubjectField();
  if(data && Array.isArray(data.pages)) {
    const seen=new Set();
    for(const p of data.pages) {
      if(!p||typeof p.id!=='string'||!/^page-\d+$/.test(p.id)||seen.has(p.id))continue;
      seen.add(p.id); tabSerial=Math.max(tabSerial,Number(p.id.slice(5)));
      const sheets=(Array.isArray(p.sheets)&&p.sheets.length?p.sheets:[p]).filter(x=>x&&typeof x==='object').map(normalizeSavedSheet);
      if(!sheets.length)sheets.push({heading:'',html:''});
      pages.push({id:p.id,label:typeof p.label==='string'&&p.label.trim()?p.label:'Header',color:validColor(p.color)?p.color:tabPalette[0],sheets,sheetIndex:Number.isInteger(p.sheetIndex)?Math.max(0,Math.min(sheets.length-1,p.sheetIndex)):0});
    }
  }
  if(!pages.length) {
    const page=newPage('Header',tabPalette[0]);
    if(data){page.sheets[0].heading=typeof data.heading==='string'?data.heading:'';page.sheets[0].html=typeof data.html==='string'?cleanHTML(data.html):typeof data.notes==='string'?escapeHTML(data.notes).replace(/\n/g,'<br>'):'';}
    pages.push(page);
  }
  if(Number.isSafeInteger(data?.tabSerial))tabSerial=Math.max(tabSerial,data.tabSerial);
  activeTabId=pages.some(p=>p.id===data?.activeTabId)?data.activeTabId:pages[0].id;
  // Do not rewrite an unchanged saved subject just because another window opens it.
  if(data?.version===13 && Array.isArray(data.pages))lastPayload={version:13,pages:data.pages,activeTabId:data.activeTabId,tabSerial:data.tabSerial,subjectName:data.subjectName};
  renderTabs(); if(lowMemory)showMobilePicker();else loadPage(activePage(),!data||data.version!==13||!Array.isArray(data.pages)||!data.pages.length);
  if(data&&data.version===13&&data.pages?.length)browserStatus('Saved','Saved on this device');
}
// Copy only lightweight page/sheet metadata; the immutable HTML strings are
// shared rather than serialized into another enormous JSON string.
function currentState(){
 return {version:13,pages:pages.map(p=>({...p,sheets:p.sheets.map(sh=>({...sh, ...(sh.headerStyle?{headerStyle:{...sh.headerStyle}}:{})}))})),activeTabId,tabSerial,subjectName};
}
// Mobile navigation often changes only the selected tab/page. Keep the
// saved body reference instead of cloning a large, unchanged HTML string.
function compactUnchangedPayload(payload){
 if(!lowMemory||!lastPayload||!lastStoredRaw)return payload;
 const prev=new Map(lastPayload.pages.map(p=>[p.id,p])),saved=new Map(lastStoredRaw.pages.map(p=>[p.id,p]));
 const used=new Set(payload.pages.flatMap(p=>p.sheets.map(store.refOf).filter(Boolean)));
 return {...payload,pages:payload.pages.map(p=>{
  const previous=prev.get(p.id),stored=saved.get(p.id);
  return {...p,sheets:p.sheets.map((sh,i)=>{
   const ref=stored?.sheets[i],old=previous?.sheets[i];
   if(!store.isRef(sh)&&store.isRef(ref)&&!used.has(store.refOf(ref))&&old&&!store.isRef(old)&&sameNotebookValue(sh,old)){used.add(store.refOf(ref));return ref;}return sh;
  })};
 })};
}
function clearQueuedAutoSave(){
  clearTimeout(autoSaveTimer);autoSaveTimer=0;autoSaveStarted=0;autoSaveQueued=false;
}
function queueAutoSave(){
  if(!storageReady||syncApplying||deletedHere||mobileLoading||mobilePickerVisible)return;
  if(isDeleted()){unsavedSubject=true;markDeletedElsewhere();return;}
  if(externalChange){browserStatus('Unsaved','Could not save safely — this notepad changed in another window. Download unsaved pages, then reload.');return;}
  if(!autoSaveQueued){autoSaveStarted=Date.now();autoSaveQueued=true;}
  // Unsaved state is visible immediately; the actual database transaction is
  // coalesced. A running older transaction must not clear this status.
  browserStatus('Saving','Saving on this device…');
  clearTimeout(autoSaveTimer);
  const remaining=Math.max(0,AUTO_SAVE_MAX-(Date.now()-autoSaveStarted));
  autoSaveTimer=setTimeout(()=>save(false,false),Math.min(AUTO_SAVE_DELAY,remaining));
}
function save(revealTabs = true, refreshVisual = true) {
  clearQueuedAutoSave();
  if(!storageReady||syncApplying||deletedHere||mobileLoading||mobilePickerVisible)return Promise.resolve();
  if(refreshVisual)scheduleViewRefresh({header:true});
  snapshotPage();refreshTabs(revealTabs !== false);
  const payload=currentState(),same=lastPayload&&sameNotebookValue(payload,lastPayload);
  if(isDeleted()){if(!same)unsavedSubject=true;markDeletedElsewhere();return Promise.resolve();}
  if(externalChange){browserStatus(same?'Updated elsewhere':'Unsaved','Could not save safely — this notepad changed in another window. Download unsaved pages, then reload.');return Promise.resolve();}
  if(same&&!saveWorker){browserStatus('Saved','Saved on this device');return Promise.resolve();}
  pendingSave=payload;browserStatus('Saving','Saving on this device…');
  if(!saveWorker){
    saveWorker=(async()=>{
      while(pendingSave!==null){
        const next=pendingSave;pendingSave=null;
        if(lastPayload&&sameNotebookValue(next,lastPayload))continue;
        const raw={...compactUnchangedPayload(next),updatedAt:new Date().toISOString()};
        try{lastStoredRaw=await store.write(storageKey,raw,lastStoredRaw,deletedPrefix+subjectId);lastPayload=next;storageFailure=null;}
        catch(err){storageFailure=err;pendingSave=null;if(/changed|deleted/.test(err.message||''))externalChange=true;browserStatus('Unsaved','Could not save locally — '+(externalChange?'notepad changed in another window.':'browser storage is full or unavailable.')+' Download your pages before closing.');return;}
      }
      if(!autoSaveQueued)browserStatus('Saved','Saved on this device');
    })().finally(()=>{saveWorker=null;});
  }
  return saveWorker;
}
async function drainScheduledWrites(){
  // Sync, backup, and other explicit boundaries must include every queued
  // keystroke, including anything entered while an older save was in flight.
  while(autoSaveQueued||saveWorker){if(autoSaveQueued)await save(false,false);else await saveWorker;}
}
async function flushSaves(){await drainScheduledWrites();if(unsavedSubject&&!deletedHere)throw Error('This window has unsaved changes. Download your pages and resolve the local storage warning first.');}
// A flow image can be fractional in height, have an extra text line, or be
// inside a formatted paragraph. Align the *actual block bottom* to the paper's
// grid, not the image height. Otherwise the next native text caret drifts
// progressively farther from the ruled lines.
function ruledFlowGap(bottom,origin,step){
  const distance=bottom-origin;
  if(!Number.isFinite(distance)||!Number.isFinite(step)||step<=0)return 0;
  const remainder=((distance%step)+step)%step;
  return remainder<.05||step-remainder<.05?0:step-remainder;
}
const ruledFlowBlocks=new Map(),ruledInlineImages=new Set();
function syncInlinePictureRows(step,root=notes,inlineImages=ruledInlineImages){
  // A tall inline picture expands its native line box. Round that actual box
  // to whole paper rows so subsequent text (even in the same paragraph or
  // directly in #notes) doesn't drift between the ruled lines.
  const inline=new Set([...root.querySelectorAll('img')].filter(img=>imagePlacement(img)==='inline'&&fixedImageTop(img)===null&&!img.closest('table')));
  for(const img of inlineImages){if(!inline.has(img)){img.classList.remove('ruled-inline-picture');img.style.removeProperty('--ruled-inline-gap');inlineImages.delete(img);}}
  for(const img of inline){
    img.classList.add('ruled-inline-picture');
    const b=img.getBoundingClientRect(),height=img.style.transform?(img.offsetHeight||b.height):b.height;
    const gap=height>0?ruledFlowGap(height,0,step):0;
    const value=gap+'px';
    if(img.style.getPropertyValue('--ruled-inline-gap')!==value)img.style.setProperty('--ruled-inline-gap',value);
    inlineImages.add(img);
  }
}
function clearRuledFlowBlock(el){
  el.classList.remove('ruled-flow-padding','ruled-flow-margin');
  el.style.removeProperty('--ruled-flow-gap');
}
function syncRuledFlowGrid(step,root=notes,blocks=ruledFlowBlocks,inlineImages=ruledInlineImages){
  syncInlinePictureRows(step,root,inlineImages);
  const targets=new Map();
  // Remove legacy image padding, including on blank lines that used to hold
  // an image. It was the source of drift after removing or relocating a photo.
  // No editable-text formatting tool sets vertical padding on these DIVs.
  for(const div of root.querySelectorAll('div[style]')){
    if(div.style.paddingBottom)div.style.removeProperty('padding-bottom');
  }
  for(const table of root.querySelectorAll('table')){
    if(!table.parentElement.closest('table')){
      // Previous versions set this generated margin inline.
      if(table.style.marginBottom)table.style.removeProperty('margin-bottom');
      targets.set(table,'margin');
    }
  }
  for(const img of root.querySelectorAll('img')){
    const placement=imagePlacement(img);
    if(overlayPlacement(placement)||fixedImageTop(img)!==null||img.closest('table'))continue;
    if(img.parentElement===root){
      if(placement==='block')targets.set(img,'margin');
      continue;
    }
    // Use the nearest true line-owning block, including formatted fragments,
    // paragraphs and list items. Whitespace/BRs/formatting in the same block
    // must be counted rather than assuming the image is the only child.
    let owner=img.parentElement;
    while(owner&&owner!==root&&!owner.matches('div,p,li,blockquote,h1,h2,h3,h4,h5,h6,[data-text-alignment]'))owner=owner.parentElement;
    if(owner&&owner!==root){
      targets.set(owner,'padding');
      // A legacy block may hold both a picture and the user's next words.
      // Padding the whole block is too late: align the picture's own bottom
      // before any following text in that same block.
      if(placement==='block'&&(owner.textContent?.trim()||owner.querySelectorAll('img,br').length>1))targets.set(img,'margin');
    }else if(placement==='block')targets.set(img,'margin');
  }
  // Clean up previous view-only gaps when an image changes layout, is deleted,
  // is moved, or the active page changes. Never leave padding on a plain line.
  for(const [el,mode] of blocks){
    if(!targets.has(el)||targets.get(el)!==mode){clearRuledFlowBlock(el);blocks.delete(el);}
  }
  // Split/duplicated markup can copy a view-only class before it has been
  // tracked. Remove gaps from every orphaned or untracked clone as well.
  for(const el of root.querySelectorAll('.ruled-flow-padding,.ruled-flow-margin')){
    if(!targets.has(el)||blocks.get(el)!==targets.get(el))clearRuledFlowBlock(el);
  }
  const viewport=root.parentElement;
  const origin=viewport?.id==='notesViewport'?viewport.getBoundingClientRect().top+(viewport.clientTop||0):root.getBoundingClientRect().top;
  // Inner blocks must settle first, then their containing block, then later
  // siblings. This also handles table margins nested in a formatted paragraph.
  const ordered=[...targets].sort(([a],[b])=>a===b?0:a.contains(b)?1:b.contains(a)?-1:(a.compareDocumentPosition(b)&Node.DOCUMENT_POSITION_FOLLOWING)?-1:1);
  for(const [el,mode] of ordered){
    const cssClass=mode==='padding'?'ruled-flow-padding':'ruled-flow-margin';
    const prior=blocks.get(el)===mode?(parseFloat(el.style.getPropertyValue('--ruled-flow-gap'))||0):0;
    if(!el.classList.contains(cssClass))el.classList.add(cssClass);
    const box=el.getBoundingClientRect();
    // Padding is part of the measured border box; margins are not. Subtract
    // our own previous contribution so repeated layout calls are idempotent.
    const baseBottom=box.bottom-(mode==='padding'?prior:0);
    const gap=box.height>0?ruledFlowGap(baseBottom,origin,step):0;
    if(Math.abs(gap-prior)>.02||!el.style.getPropertyValue('--ruled-flow-gap'))el.style.setProperty('--ruled-flow-gap',gap+'px');
    blocks.set(el,mode);
  }
}
function layout({header=true,checkTables=true}={}) {
  refreshListAlignment(notes);
  refreshViewImageWidths();
  if(header)refreshHeaderHighlight();
  refreshNotesOverflow(checkTables);
  const step = parseFloat(getComputedStyle(notes).lineHeight) || 32;
  syncRuledFlowGrid(step);

  // Give absolute images at the end of a page enough room to remain visible.
  if(notes.style.minHeight)notes.style.minHeight='';
  const absoluteImages=[...notes.querySelectorAll('img[data-image-layout]')].filter(img=>fixedImageTop(img)===null&&['front','behind'].includes(imagePlacement(img)));
  if(absoluteImages.length){
    const noteRect=notes.getBoundingClientRect();
    const endOfInk=Math.max(noteRect.bottom,...absoluteImages.map(img=>img.getBoundingClientRect().bottom));
    if(endOfInk>noteRect.bottom+1)notes.style.minHeight=Math.ceil(endOfInk-noteRect.top)+'px';
  }
  refreshBesideArtwork();
  refreshPageAlignedArtwork();
  globalThis.NotebookArtworkMove?.refresh();
  refreshArtworkRotations();
  globalThis.NotebookArtworkResize?.refresh();
  notesViewport.style.setProperty('--rule-width',Math.max(notesViewport.clientWidth,notes.scrollWidth)+'px');
  refreshPageImagePicker();
  syncOverflowBar(notesViewport,notesScroll,notesScrollStrip);
  globalThis.NotebookPageInk?.refresh();
  const needed = Math.max(0, Math.floor((notebook.offsetHeight - 16) / step));
  while (binding.childElementCount > needed) binding.lastElementChild.remove();
  while (binding.childElementCount < needed) {
    const ring = document.createElement('span'); ring.className = 'ring'; ring.style.top = `${12 + binding.childElementCount * step}px`; binding.appendChild(ring);
  }
  globalThis.NotebookCaret?.refresh();
}
function updateWordCount(){
  const n=notes.innerText.trim().match(/\S+/gu)?.length||0,label=`${n} ${n===1?'word':'words'}`;
  if(count.textContent!==label)count.textContent=label;
}
// Coalesce duplicate input/selection/resize/image-load events into a single
// visual refresh. During continuous typing the costly full-page geometry is
// limited to one pass about every 90 ms; native text remains immediate.
const VIEW_INTERVAL=90;
let viewFrame=0,viewTimer=0,viewFlags={},lastViewLayout=0;
function cancelScheduledView(){
  if(viewFrame)cancelAnimationFrame(viewFrame);
  if(viewTimer)clearTimeout(viewTimer);
  viewFrame=0;viewTimer=0;viewFlags={};
}
function runScheduledView(){
  viewFrame=0;viewTimer=0;const flags=viewFlags;viewFlags={};
  if(flags.paint)for(const table of notes.querySelectorAll('table'))paintTable(table);
  if(flags.layout){
    layout({header:!!flags.header,checkTables:!!flags.checkTables});
    lastViewLayout=performance.now();
  }else if(flags.header)refreshHeaderHighlight();
  if(flags.headerEnd&&heading.selectionEnd===heading.value.length&&headingViewport.scrollWidth>headingViewport.clientWidth)
    headingViewport.scrollLeft=headingViewport.scrollWidth;
  if(flags.count)updateWordCount();
  if(flags.tools)updateTools();
}
function scheduleViewRefresh(flags={layout:true,header:true,checkTables:true}){
  for(const [key,value] of Object.entries(flags))if(key!=='typing'&&value)viewFlags[key]=true;
  if(viewFrame)return;
  if(viewTimer){if(lowMemory||flags.typing||!flags.layout)return;clearTimeout(viewTimer);viewTimer=0;}
  const delay=(flags.typing||(lowMemory&&flags.layout))?Math.max(0,(lowMemory?150:VIEW_INTERVAL)-(performance.now()-lastViewLayout)):0;
  const frame=()=>{viewTimer=0;viewFrame=requestAnimationFrame(runScheduledView);};
  if(delay>1)viewTimer=setTimeout(frame,delay);else frame();
}
function changed(saveContent=true) {
  cancelScheduledView();markPageHTMLDirty();
  for(const table of notes.querySelectorAll('table'))paintTable(table);
  layout();lastViewLayout=performance.now();updateWordCount();
  if(saveContent!==false)save(true,false);
  updateTools();
}
function onNotesInput(event){
  markPageHTMLDirty();
  const simple=/^(insertText|insertCompositionText|deleteCompositionText|deleteContentBackward|deleteContentForward|deleteWordBackward|deleteWordForward)$/.test(event.inputType||'');
  const inTable=!!cellAt(window.getSelection()?.anchorNode);
  scheduleViewRefresh({layout:true,count:true,paint:!simple||inTable&&event.inputType.startsWith('delete'),tools:true,checkTables:!simple||inTable,typing:true});
  queueAutoSave();
}
// Artwork-only edits do not touch table themes, margins, text, line spacing,
// or the ruled-paper background. The existing data is merely saved.
function artworkChanged(){
  markPageHTMLDirty();
  refreshViewImageWidths();
  refreshBesideArtwork();
  refreshPageAlignedArtwork();
  globalThis.NotebookArtworkMove?.refresh();
  refreshArtworkRotations();
  globalThis.NotebookArtworkResize?.refresh();
  refreshPageImagePicker();
  globalThis.NotebookPageInk?.refresh();
  save(false);
  updateTools();
}
function inNotes(range) { return range && notes.contains(range.startContainer) && notes.contains(range.endContainer); }
// Editor selection is independent of a button, dialog or scrollbar taking
// focus. Never replace a remembered range with the browser's incidental
// collapsed selection while the user operates controls outside the paper.
function holdIsCurrent(){return !!editorHold&&editorHold.sheet===activeSheet();}
function headerIsTarget(){return document.activeElement===heading||(holdIsCurrent()&&editorHold.target==='header');}
// Remember the target before a file picker or modal steals native selection.
// The header title is preserved; artwork is inserted into its own area.
// A Range is live: the browser can move its endpoints if a page is
// rerendered. Freeze the real caret/selection before opening a file picker,
// and reject a changed destination rather than guessing another paper line.
function freezeImageCaret(range){
  if(!inNotes(range))return null;
  const endpoint=(node,offset)=>({
    node,offset,parent:node.parentNode,
    text:node.nodeType===3?node.data:null,
    before:node.nodeType===3?null:node.childNodes[offset-1]||null,
    after:node.nodeType===3?null:node.childNodes[offset]||null
  });
  return {sheet:activeSheet(),start:endpoint(range.startContainer,range.startOffset),end:endpoint(range.endContainer,range.endOffset)};
}
function restoreImageCaret(caret){
  if(!caret||caret.sheet!==activeSheet())return null;
  const valid=({node,offset,parent,text,before,after})=>notes.contains(node)&&node.parentNode===parent&&
    (node.nodeType===3?node.data===text&&offset<=node.length:
      offset<=node.childNodes.length&&(node.childNodes[offset-1]||null)===before&&(node.childNodes[offset]||null)===after);
  if(!valid(caret.start)||!valid(caret.end))return null;
  const r=document.createRange();
  r.setStart(caret.start.node,caret.start.offset);r.setEnd(caret.end.node,caret.end.offset);
  return inNotes(r)?r:null;
}
// Pin the exact browser insertion point in the live editable document before
// focus is transferred. Invisible DOM comments do not occupy a ruled line,
// alter formatting, or depend on character counts (multiple blank lines
// have exactly the same character count).
function pinImageCaret(range){
  if(!inNotes(range))return null;
  const start=document.createComment('spiral-image-insertion-caret');
  const end=range.collapsed?start:document.createComment('spiral-image-insertion-caret');
  if(end!==start){const last=range.cloneRange();last.collapse(false);last.insertNode(end);}
  const first=range.cloneRange();first.collapse(true);first.insertNode(start);
  return {sheet:activeSheet(),start,end};
}
function imageBookmarkRange(bookmark){
  if(!bookmark||bookmark.sheet!==activeSheet()||!notes.contains(bookmark.start)||!notes.contains(bookmark.end))return null;
  const r=document.createRange();r.setStartBefore(bookmark.start);
  if(bookmark.end!==bookmark.start)r.setEndBefore(bookmark.end);else r.collapse(true);
  return inNotes(r)?r:null;
}
function takeImageBookmark(bookmark){
  const exact=imageBookmarkRange(bookmark);
  if(bookmark){bookmark.start.remove();if(bookmark.end!==bookmark.start)bookmark.end.remove();}
  return exact;
}
function discardImageBookmark(target,restore=false){
  if(!target?.bookmark)return;
  const exact=takeImageBookmark(target.bookmark);target.bookmark=null;
  if(restore&&exact){savedRange=exact;restoreSelection();}
}
function artworkTarget(){
  capture();
  const bodyTarget=notes.contains(document.activeElement)||(holdIsCurrent()&&editorHold.target==='notes');
  const header=!bodyTarget&&(!!globalThis.NotebookHeaderMedia?.selected()||headerIsTarget()||editorTarget==='header');
  const range=!header&&inNotes(savedRange)?savedRange.cloneRange():null;
  return {sheet:activeSheet(),header,headerAnchorLeft:header?(holdIsCurrent()&&editorHold.target==='header'?editorHold.headerStart:undefined)??heading.selectionStart??0:null,headerAnchor:header?(holdIsCurrent()&&editorHold.target==='header'?editorHold.headerEnd:undefined)??heading.selectionEnd??(heading.value||'').length:null,range,caret:header?null:freezeImageCaret(range)};
}
function imageCursorTarget(range=undefined){
  const target=artworkTarget();
  if(range===undefined&&notes.contains(document.activeElement)){
    const selection=window.getSelection();
    if(selection?.rangeCount&&inNotes(selection.getRangeAt(0)))range=selection.getRangeAt(0);
  }
  if(range!==undefined){
    target.header=false;target.range=inNotes(range)?range.cloneRange():null;
    target.caret=freezeImageCaret(target.range);
  }
  return target;
}
function pinImageTarget(target){
  if(target.header)return target;
  const range=restoreImageCaret(target.caret);
  target.bookmark=pinImageCaret(range);
  return target;
}
function editorRange(){
  if(holdIsCurrent())return inNotes(savedRange)?savedRange:null;
  const sel=window.getSelection();
  return sel?.rangeCount&&inNotes(sel.getRangeAt(0))?sel.getRangeAt(0):inNotes(savedRange)?savedRange:null;
}
function refreshRememberedHighlight(){
  // This is a view-only highlight, not a change to the document's colors.
  if(!globalThis.CSS?.highlights||!globalThis.Highlight)return;
  CSS.highlights.delete('notepad-remembered');
  if(holdIsCurrent()&&editorHold.target==='notes'&&inNotes(savedRange)&&!savedRange.collapsed&&!selectedCells.length&&!selectedImage&&savedRange.toString()){
    CSS.highlights.set('notepad-remembered',new Highlight(savedRange.cloneRange()));
  }
}
function releaseEditorHold(){editorHold=null;globalThis.CSS?.highlights?.delete('notepad-remembered');}
function capture() {
  if(holdIsCurrent())return;
  const sel=window.getSelection();
  if(sel?.rangeCount&&inNotes(sel.getRangeAt(0))){savedRange=sel.getRangeAt(0).cloneRange();}
}
function holdEditorSelection(){
  if(holdIsCurrent())return;
  if(document.activeElement===heading)editorTarget='header';
  else if(notes.contains(document.activeElement))editorTarget='notes';
  capture();editorHold={sheet:activeSheet(),target:editorTarget,...(editorTarget==='header'?{headerStart:heading.selectionStart??0,headerEnd:heading.selectionEnd??(heading.value||'').length}:{})};refreshRememberedHighlight();
}
function restoreSelection() {
  const remembered = inNotes(savedRange) ? savedRange.cloneRange() : null;
  releaseEditorHold();editorTarget='notes';
  notes.focus({preventScroll:true}); const sel = window.getSelection(); const r = remembered || document.createRange();
  if (!remembered) { r.selectNodeContents(notes); r.collapse(false); }
  sel.removeAllRanges(); sel.addRange(r); savedRange=r.cloneRange();
}
// A ruled background can extend far beyond the actual contenteditable DOM.
// Clicking that unused space normally puts the browser caret at the end of
// the last real line. Turn the tapped paper row into a real blank paragraph
// instead, so both typing and every kind of paste have a valid insertion point.
let paperTap=null;
function plainBlankPaperLine(el){
  return el?.parentElement===notes&&el.matches?.('div,p')&&
    !el.textContent.replace(/[\u200b\ufeff]/g,'').trim()&&
    !/[\r\n]/.test(el.textContent)&&el.querySelectorAll('br').length<=1&&
    !el.querySelector('img,table,ul,ol,div,p,blockquote,[data-text-alignment]');
}
// A side click on a block image or table represents a real DOM boundary
// before/after that object. Keep it at that boundary; don't create another
// paragraph or move focus to a line above/below simply to show the caret.
function standaloneMediaBlock(node){
  if(node?.nodeType!==1||node.parentElement!==notes)return null;
  if(node.matches('table'))return {block:node,media:node};
  let media=node.matches('img')?node:null;
  // Pasted tables can live in an otherwise empty DIV, but their cell text
  // must not disqualify them as an object with an exterior edge.
  if(!media&&node.matches('div,p')){
    const content=[...node.childNodes].filter(n=>n.nodeType!==8&&!(n.nodeType===3&&!n.textContent.trim()));
    if(content.length===1&&content[0].nodeType===1&&content[0].matches('table'))return {block:node,media:content[0]};
  }
  if(!media&&node.matches('div,p')&&!node.textContent.replace(/[\u200b\ufeff]/g,'').trim()&&!node.querySelector('ul,ol,div,p,blockquote')){
    const items=node.querySelectorAll('img,table');
    if(items.length===1)media=items[0];
  }
  if(!media)return null;
  if(media.matches('table'))return {block:node,media};
  return imagePlacement(media)==='block'&&fixedImageTop(media)===null?{block:node,media}:null;
}
function mediaBoundaryRange(range){
  if(!inNotes(range)||!range.collapsed||cellAt(range.startContainer))return null;
  let node=range.startContainer,offset=range.startOffset;
  if(node.nodeType===3){
    if(node.length)return null;
    offset=[...node.parentNode.childNodes].indexOf(node);node=node.parentNode;
  }
  if(node===notes){
    const previous=standaloneMediaBlock(node.childNodes[offset-1]),next=standaloneMediaBlock(node.childNodes[offset]);
    return previous?{...previous,after:true}:next?{...next,after:false}:null;
  }
  let top=node;
  while(top&&top.parentElement!==notes)top=top.parentElement;
  const item=standaloneMediaBlock(top);
  if(!item||item.media.matches('table')&&item.media.contains(node)&&node!==top)return null;
  const edge=document.createRange();edge.setStartAfter(item.media);edge.collapse(true);
  return {...item,after:node===item.media||range.compareBoundaryPoints(Range.START_TO_START,edge)>=0};
}
function mediaEdgeAtPoint(x,y){
  const root=notes.getBoundingClientRect();
  if(x<root.left||x>root.right)return null;
  let closest=null,distance=Infinity;
  for(const node of notes.children){
    const item=standaloneMediaBlock(node);if(!item)continue;
    const b=item.media.getBoundingClientRect();
    if(b.width<=0||b.height<=0||y<b.top||y>b.bottom||x>b.left&&x<b.right)continue;
    const after=x>=b.right, gap=after?x-b.right:b.left-x;
    if(gap<distance){closest={...item,after};distance=gap;}
  }
  return closest;
}
function focusMediaEdge(item,after,y){
  if(!item||!notes.contains(item.block)||!notes.contains(item.media))return false;
  const range=document.createRange();
  if(after)range.setStartAfter(item.block);else range.setStartBefore(item.block);
  range.collapse(true);
  clearTableSelection();selectImage(null);closeTableMenu();focusPaperRange(range);
  // Store the clicked row only as a visual preference, bound to this exact
  // collapsed selection. Image insertion, paste and keyboard actions use
  // the real Range, not a floating screen coordinate.
  globalThis.NotebookCaret?.setMediaEdge(item.media,range,after,y);
  return true;
}
function focusPaperRange(range){
  releaseEditorHold();editorTarget='notes';activeCell=null;
  notes.focus({preventScroll:true});
  const sel=window.getSelection();sel.removeAllRanges();sel.addRange(range);
  savedRange=range.cloneRange();updateTools();
}
function focusPaperLine(line){
  const range=document.createRange();range.selectNodeContents(line);range.collapse(true);
  focusPaperRange(range);
}
notes.addEventListener('pointerdown',e=>{
  paperTap=null;
  if(!e.isPrimary||e.button!==0||e.shiftKey||e.ctrlKey||e.metaKey||e.altKey||
     e.target.closest?.('img,table,ul,ol,a')||
     $('pageInkToggle').getAttribute('aria-pressed')==='true')return;
  const rect=notes.getBoundingClientRect();
  paperTap={id:e.pointerId,sheet:activeSheet(),x:e.clientX,y:e.clientY,localY:e.clientY-rect.top,moved:false};
});
notes.addEventListener('pointermove',e=>{
  if(paperTap?.id===e.pointerId&&Math.hypot(e.clientX-paperTap.x,e.clientY-paperTap.y)>7)paperTap.moved=true;
},{passive:true});
notes.addEventListener('pointercancel',()=>{paperTap=null;});
notes.addEventListener('click',e=>{
  const tap=paperTap;paperTap=null;
  if(!tap||tap.moved||tap.sheet!==activeSheet()||e.detail>1||e.defaultPrevented||
     !storageReady||syncApplying||externalChange||deletedHere||!notes.isContentEditable||
     e.target.closest?.('img,table,ul,ol,a')||
     $('pageInkToggle').getAttribute('aria-pressed')==='true')return;
  // A plain tap outside a table also releases a stale touch cell selection.
  if(selectedCells.length)clearTableSelection();
  const sel=window.getSelection();
  const rect=notes.getBoundingClientRect();
  // A deliberate click in an exterior object margin takes precedence over
  // the browser selecting the whole picture/table or a nearby line.
  const clickedEdge=mediaEdgeAtPoint(e.clientX,rect.top+tap.localY);
  if(clickedEdge&&focusMediaEdge(clickedEdge,clickedEdge.after,rect.top+tap.localY))return;
  if(sel?.rangeCount&&inNotes(sel.getRangeAt(0))&&!sel.isCollapsed)return;
  const step=parseFloat(getComputedStyle(notes).lineHeight)||32;
  // Use paper-relative coordinates rather than viewport coordinates; opening
  // a touch keyboard or scrolling the page can move the notebook on screen.
  const row=Math.floor(tap.localY/step);
  if(row<0||tap.localY>=rect.height||row>1000)return;
  // A real blank paragraph is an unambiguous click target even when
  // the browser draws its caret in another paragraph.
  const clicked=e.target.closest?.('div,p');
  if(plainBlankPaperLine(clicked)){focusPaperLine(clicked);return;}
  const native=sel?.rangeCount&&inNotes(sel.getRangeAt(0))?sel.getRangeAt(0):null;
  // Keep the native caret's precise character offset when the user clicks
  // within existing text, including a wrapped paragraph.
  if(e.target!==notes&&native){
    const b=native.getBoundingClientRect();
    if(b.height&&imageRowFromBox(b,rect,step)===row){capture();return;}
    // Empty paragraphs nested inside formatted blocks can be hit when
    // native caret geometry reports the previous line. Prefer the real row
    // in that case, but keep ordinary text clicks as native character clicks.
    if(e.target.textContent?.trim()){capture();return;}
  }
  // Empty root-space clicks can be incorrectly mapped to the last real
  // paragraph. Resolve that physical row NOW, while the caret is being placed.
  // The image picker never resolves a row or reads new coordinates afterward.
  if(native){
    const bounds=native.getBoundingClientRect();
    if(bounds.height&&imageRowFromBox(bounds,rect,step)===row){capture();return;}
  }
  const exact=rangeAtImagePaperRow(row,native);
  if(exact){focusPaperRange(exact);markPageHTMLDirty();layout();}
  else if(native)capture();
},false);
notes.addEventListener('keyup',e=>{
  if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End'].includes(e.key)||e.shiftKey||e.ctrlKey||e.metaKey||e.altKey||selectedImage||selectedCells.length||e.isComposing||document.activeElement!==notes)return;
  const selection=window.getSelection(),range=selection?.rangeCount?selection.getRangeAt(0):null;
  const boundary=mediaBoundaryRange(range);
  // Keyboard movement is allowed to land at a real object boundary, too.
  // Never change its range or scroll it into the next paragraph.
  if(boundary)globalThis.NotebookCaret?.setMediaEdge(boundary.media,range,boundary.after);
});
// Pointer capture phase runs before the browser transfers focus. Touch taps
// use native click activation; mouse-only formatting buttons may retain focus.
document.addEventListener('pointerdown',e=>{
  if(!e.isPrimary)return;
  if(e.target===heading||notes.contains(e.target)){
    releaseEditorHold();editorTarget=e.target===heading?'header':'notes';
    if(editorTarget==='notes'&&globalThis.NotebookHeaderMedia?.selected())globalThis.NotebookHeaderMedia.selectAt(-1);
  }else {holdEditorSelection();pendingTouchEditor=null;}
},true);
document.addEventListener('focusin',e=>{
  if(e.target===heading||notes.contains(e.target)){releaseEditorHold();editorTarget=e.target===heading?'header':'notes';}
  else if(e.target.closest?.('.toolbox, #tableMenu, #selectionActions, .notebook-overflow-bar, #notebookScrollActions, dialog'))holdEditorSelection();
});
for(const el of [notes,heading]){
  el.addEventListener('keydown',e=>{releaseEditorHold();editorTarget=el===heading?'header':'notes';},true);
  el.addEventListener('input',()=>{releaseEditorHold();editorTarget=el===heading?'header':'notes';},true);
}
const textAlignCommands = {justifyLeft:'left', justifyCenter:'center', justifyRight:'right'};
const textBlockSelector = 'div,p,h1,h2,h3,h4,h5,h6,li,td,th,blockquote,[data-text-alignment]';
function textBlock(node) {
  const el = node.nodeType === 1 ? node : node.parentElement;
  const block = el?.closest(textBlockSelector);
  return block && notes.contains(block) ? block : notes;
}
// Ctrl+A is deliberately scoped to the editable notebook page. It includes
// image nodes and empty ruled lines, not just the currently selected text run.
function isFullNotebookRange(range){
  return inNotes(range)&&!range.collapsed&&range.startContainer===notes&&range.startOffset===0&&range.endContainer===notes&&range.endOffset===notes.childNodes.length;
}
function selectNotebookPage(){
  if(!storageReady||syncApplying||externalChange||deletedHere||!notes.isContentEditable)return false;
  globalThis.NotebookArtworkMove?.cancel();globalThis.NotebookArtworkResize?.cancel();
  globalThis.NotebookHeaderMedia?.selectAt(-1);selectImage(null);clearTableSelection();closeTableMenu();
  releaseEditorHold();editorTarget='notes';pendingTouchEditor=null;activeCell=null;
  notes.focus({preventScroll:true});const r=document.createRange();r.selectNodeContents(notes);
  const sel=window.getSelection();sel.removeAllRanges();sel.addRange(r);savedRange=r.cloneRange();
  refreshSelectionActions();updateTools();return true;
}
const wholePageBlockSelector='div,p,h1,h2,h3,h4,h5,h6,blockquote,ul,ol,li,td,th,[data-text-alignment]';
function isPageAlignmentBoundary(node){
  if(node.nodeType!==1)return false;
  if(node.matches('img'))return imagePlacement(node)!=='inline';
  return node.matches(wholePageBlockSelector+',table,thead,tbody,tfoot,tr');
}
function alignWholeNotebookPage(alignment){
  // Raw text, BRs and inline formatting directly under the editor need a
  // persistent block; CSS on the editor root alone disappears on reload.
  let group=[];
  const flush=()=>{
    if(!group.length)return;
    const block=document.createElement('div');block.style.textAlign=alignment;
    notes.insertBefore(block,group[0]);for(const n of group)block.append(n);group=[];
  };
  for(const node of [...notes.childNodes]){
    if(isPageAlignmentBoundary(node))flush();else group.push(node);
  }
  flush();
  // Re-align existing blocks in place without splitting text, changing font
  // styles, rebuilding tables, or discarding list/checklist state.
  for(const el of notes.querySelectorAll(wholePageBlockSelector+',[style],[align]')){
    if(el.matches('img,table,thead,tbody,tfoot,tr'))continue;
    if(fragmentAlignment(el))setFragmentAlignment(el,alignment);
    else if(el.matches(wholePageBlockSelector)||explicitAlignment(el))el.style.textAlign=alignment;
  }
  for(const img of notes.querySelectorAll('img')){
    const placement=imagePlacement(img);
    // Next-to-text images remain beside their words; centering the enclosing
    // paragraph aligns the complete inline group rather than detaching it.
    if(placement==='inline')continue;
    if(placement==='wrap-left'||placement==='wrap-right'){
      setImagePlacement(img,alignment==='center'?'block':'wrap-'+alignment);
    }
    // Separate pictures align to the page/cell, including existing free
    // overlays, while width, rotation, vertical position and front/back
    // layer remain intact.
    setImageAlignment(img,alignment);
  }
  selectNotebookPage();changed();
}
function wholeNotebookAlignmentValues(){
  const clean=n=>getComputedStyle(n).textAlign.replace(/^-(webkit|moz)-/,'');
  const values=[...notes.querySelectorAll(wholePageBlockSelector)].map(clean);
  for(const img of notes.querySelectorAll('img')){
    const placement=imagePlacement(img);
    values.push(placement==='inline'?clean(img.parentElement):imageAlignment(img)||clean(img.parentElement));
  }
  // Untouched raw editor text still uses the root's formatting until aligned.
  if([...notes.childNodes].some(n=>n.nodeType===3&&n.data.trim()||n.nodeType===1&&!isPageAlignmentBoundary(n)&&!n.matches('img,br')))values.push(clean(notes));
  return values.length?values:[clean(notes)];
}
// Each selected run belongs to its own paragraph, list item, cell or existing
// alignment fragment. Never move unselected text or the surrounding structure.
function selectedTextRuns(range) {
  const walker = document.createTreeWalker(notes, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  const runs = []; let current = null;
  while(walker.nextNode()) {
    const n = walker.currentNode;
    if (n.nodeType === 1) {
      if (n.matches('img,table,ul,ol,div,p,h1,h2,h3,h4,h5,h6,li,td,th,blockquote,[data-text-alignment]')) current = null;
      continue;
    }
    if (!n.length || !range.intersectsNode(n)) continue;
    const start = n === range.startContainer ? range.startOffset : 0;
    const end = n === range.endContainer ? range.endOffset : n.length;
    if (end <= start) continue;
    const parent = textBlock(n);
    if (!current || current.parent !== parent) {
      current = {parent, first:n, start, last:n, end}; runs.push(current);
    } else { current.last=n; current.end=end; }
  }
  return runs;
}
// Lift a boundary to the run's parent, splitting inline formatting elements
// at that point. This preserves formatting on both sides of the selection.
function liftMarker(marker, parent) {
  while (marker.parentNode !== parent) {
    const el = marker.parentNode, outer = el.parentNode;
    const right = el.cloneNode(false);
    while (marker.nextSibling) right.append(marker.nextSibling);
    outer.insertBefore(marker, el.nextSibling);
    if (right.hasChildNodes()) outer.insertBefore(right, marker.nextSibling);
    if (!el.hasChildNodes()) el.remove();
  }
}
function alignSelectedText(range, alignment) {
  const runs = selectedTextRuns(range);
  if (!runs.length) return;
  const results = [];
  for (const run of runs.reverse()) {
    const r = document.createRange(); r.setStart(run.first,run.start); r.setEnd(run.last,run.end);
    const parent = run.parent;
    // Re-align an existing entire fragment without nesting a second one.
    const all = document.createRange(); all.selectNodeContents(parent);
    if (fragmentAlignment(parent) && r.toString() === all.toString() && !parent.querySelector('img,table')) {
      setFragmentAlignment(parent, alignment); results.unshift(parent); continue;
    }
    const end = document.createComment('end alignment'); const start = document.createComment('start alignment');
    const tail = r.cloneRange(); tail.collapse(false); tail.insertNode(end);
    const head = r.cloneRange(); head.collapse(true); head.insertNode(start);
    liftMarker(end,parent); liftMarker(start,parent);
    const fragment = document.createElement('span'); setFragmentAlignment(fragment,alignment);
    while(start.nextSibling && start.nextSibling !== end) fragment.append(start.nextSibling);
    start.replaceWith(fragment); end.remove();
    // Avoid empty formatting wrappers and empty split text nodes at boundaries.
    parent.normalize();
    results.unshift(fragment);
  }
  const sel = window.getSelection(), result = document.createRange();
  result.setStart(results[0],0); result.setEnd(results.at(-1),results.at(-1).childNodes.length);
  sel.removeAllRanges(); sel.addRange(result); capture(); changed();
}
// Explicit table selection is not a continuous text range: e.g. selected
// column cells must never format intervening cells in other columns.
const inlineStyleCommands = new Set(['bold','italic','underline','strikeThrough']);
function formattingCells(){return selectedCells.filter(c=>notes.contains(c));}
function formattingSelection(){
  const cells=formattingCells();
  const range=editorRange();
  return {cells,kind:selectedKind,anchor:cellAnchor,range:inNotes(range)?range.cloneRange():null};
}
function formattingParts(ctx){
  const walker=document.createTreeWalker(notes,NodeFilter.SHOW_TEXT),parts=[];
  while(walker.nextNode()){
    const n=walker.currentNode;if(!n.length||!n.parentElement||n.parentElement.closest('script,style')||n.parentElement.matches('table,thead,tbody,tfoot,tr'))continue;
    if(ctx.cells.length){if(ctx.cells.some(c=>c.contains(n)))parts.push({n,start:0,end:n.length});continue;}
    const r=ctx.range;if(!r||r.collapsed||!r.intersectsNode(n))continue;
    const start=n===r.startContainer?r.startOffset:0,end=n===r.endContainer?r.endOffset:n.length;
    if(end>start)parts.push({n,start,end});
  }
  return parts;
}
function explicitDecorations(n){
  const lines=new Set();
  for(let el=n.parentElement;el&&el!==notes;el=el.parentElement){
    const value=el.style.textDecorationLine||el.style.textDecoration||'';
    for(const line of ['underline','line-through','overline'])if(value.split(/\s+/).includes(line))lines.add(line);
    if(el.matches('u'))lines.add('underline');if(el.matches('s,strike,del'))lines.add('line-through');
  }
  return lines;
}
function isInlineStyle(n,name){
  const st=getComputedStyle(n.nodeType===3?n.parentElement:n);
  if(name==='bold')return st.fontWeight==='bold'||Number(st.fontWeight)>=600;
  if(name==='italic')return st.fontStyle!=='normal';
  return explicitDecorations(n.nodeType===3?n:{parentElement:n}).has(name==='underline'?'underline':'line-through');
}
function restoreFormattingSelection(ctx,result){
  releaseEditorHold();editorTarget='notes';
  if(ctx.cells.length){const cells=ctx.cells.filter(c=>notes.contains(c));if(cells.length){notes.focus({preventScroll:true});markCells(cells,cells.includes(ctx.anchor)?ctx.anchor:cells[0],ctx.kind);return;}}
  if(result&&inNotes(result)){notes.focus({preventScroll:true});const sel=window.getSelection();sel.removeAllRanges();sel.addRange(result);savedRange=result.cloneRange();}
}
function wrapFormattingPart(n,start,end,apply){
  if(end<n.length)n.splitText(end);
  const selected=start?n.splitText(start):n;
  const parent=selected.parentElement;
  if(parent?.matches('span:not([data-text-alignment])')&&parent.childNodes.length===1){apply(parent);return parent;}
  const span=document.createElement('span');apply(span);selected.replaceWith(span);span.append(selected);return span;
}
function applyInlineStyle(name,ctx){
  const parts=formattingParts(ctx);
  if(!parts.length){
    if(!ctx.cells.length)return false;
    // Empty selected cells retain the requested style for text typed later.
    const on=!ctx.cells.every(c=>isInlineStyle(c,name));
    for(const c of ctx.cells){if(name==='bold')c.style.fontWeight=on?'700':'400';else if(name==='italic')c.style.fontStyle=on?'italic':'normal';else{const line=name==='underline'?'underline':'line-through',d=explicitDecorations({parentElement:c});if(on)d.add(line);else d.delete(line);c.style.textDecorationLine=[...d].join(' ')||'none';}}
    restoreFormattingSelection(ctx);changed();return true;
  }
  const on=!parts.every(p=>isInlineStyle(p.n,name)), results=[];
  if(name==='bold'||name==='italic'){
    for(const p of parts.reverse())results.unshift(wrapFormattingPart(p.n,p.start,p.end,span=>{if(name==='bold')span.style.fontWeight=on?'700':'400';else span.style.fontStyle=on?'italic':'normal';}));
  }else{
    // CSS text decorations paint through descendants. Split existing strike/
    // underline into independent leaf runs before toggling a partial selection.
    // Keep all other styles, including highlight colors and table design.
    const chosen=new Map(parts.map(p=>[p.n,p]));const runs=[];
    const walker=document.createTreeWalker(notes,NodeFilter.SHOW_TEXT);
    while(walker.nextNode()){const n=walker.currentNode;if(!n.length||n.parentElement?.matches('table,thead,tbody,tfoot,tr'))continue;const d=explicitDecorations(n);if(d.size||chosen.has(n))runs.push({n,d,p:chosen.get(n)});}
    for(const el of [...notes.querySelectorAll('u,s,strike,del,[style]')]){
      if(el.style.textDecorationLine||el.style.textDecoration){el.style.removeProperty('text-decoration');el.style.removeProperty('text-decoration-line');}
      if(el.matches('u,s,strike,del')){const span=document.createElement('span');for(const a of el.attributes)span.setAttribute(a.name,a.value);span.append(...el.childNodes);el.replaceWith(span);}
    }
    const line=name==='underline'?'underline':'line-through';
    for(const {n,d,p} of runs){
      const setStyle=(span,set)=>{if(set.size)span.style.textDecorationLine=[...set].join(' ');};
      if(!p){if(d.size)wrapFormattingPart(n,0,n.length,span=>setStyle(span,d));continue;}
      const length=n.length;const active=new Set(d);if(on)active.add(line);else active.delete(line);
      if(p.end<length){const tail=n.splitText(p.end);if(d.size)wrapFormattingPart(tail,0,tail.length,span=>setStyle(span,d));}
      const selected=p.start?n.splitText(p.start):n;
      if(p.start&&d.size)wrapFormattingPart(n,0,n.length,span=>setStyle(span,d));
      results.push(wrapFormattingPart(selected,0,selected.length,span=>setStyle(span,active)));
    }
  }
  const result=document.createRange();result.setStart(results[0],0);result.setEnd(results.at(-1),results.at(-1).childNodes.length);
  restoreFormattingSelection(ctx,result);changed();return true;
}
const listCommands=new Set(['insertUnorderedList','insertOrderedList','insertChecklist']);
function itemsInListSelection(range,details=null){
  if(!inNotes(range))return [];
  const containing=node=>(node.nodeType===1?node:node.parentElement)?.closest('li');
  if(range.collapsed){const item=containing(range.startContainer);return item&&notes.contains(item)?[item]:[];}
  // Use own content, not intersecting ancestor list items, for nested lists.
  const items=new Set();
  const walker=document.createTreeWalker(range.commonAncestorContainer,NodeFilter.SHOW_TEXT);
  // The common ancestor can itself be the selected text node.
  if(range.commonAncestorContainer.nodeType===3){
    const item=containing(range.commonAncestorContainer);
    if(!item&&details)details.plain=true;
    return item?[item]:[];
  }
  while(walker.nextNode()){
    const node=walker.currentNode;
    if(!node.length||!range.intersectsNode(node))continue;
    const start=node===range.startContainer?range.startOffset:0,end=node===range.endContainer?range.endOffset:node.length;
    if(end>start){const item=containing(node);if(item)items.add(item);else if(details&&node.data.slice(start,end).trim())details.plain=true;}
  }
  for(const item of range.commonAncestorContainer.querySelectorAll?.('li[data-list-empty]')||[]){
    if(item.dataset.listEmpty&&range.intersectsNode(item)&&!item.querySelector('ul,ol'))items.add(item);
  }
  if(!items.size){const item=containing(range.startContainer);if(item)items.add(item);}
  return [...items];
}
function applyListCommand(name){
  const sel=window.getSelection(),range=sel?.rangeCount?sel.getRangeAt(0):null;
  if(!inNotes(range))return;
  const details={plain:false},before=itemsInListSelection(range,details);
  const allUnordered=!details.plain&&before.length>0&&before.every(item=>item.parentElement?.tagName==='UL')&&
    (range.collapsed||document.queryCommandState('insertUnorderedList'));
  const allChecklist=allUnordered&&before.every(item=>item.hasAttribute('data-checklist'));
  const native=name==='insertChecklist'?'insertUnorderedList':name;
  document.execCommand('styleWithCSS',false,false);
  if(name==='insertChecklist'&&allUnordered&&!allChecklist){
    before.forEach(item=>{if(!item.hasAttribute('data-checklist'))item.dataset.checklist='unchecked';});
    return;
  }
  if(name==='insertUnorderedList'&&allUnordered&&before.some(item=>item.hasAttribute('data-checklist'))){
    before.forEach(item=>item.removeAttribute('data-checklist'));
    return;
  }
  if(name==='insertChecklist'&&allChecklist)before.forEach(item=>item.removeAttribute('data-checklist'));
  document.execCommand(native,false,null);
  const after=sel.rangeCount?itemsInListSelection(sel.getRangeAt(0)):[];
  if(name==='insertChecklist'&&!allChecklist){
    after.forEach(item=>{if(item.parentElement?.tagName==='UL'&&!item.hasAttribute('data-checklist'))item.dataset.checklist='unchecked';});
  }else if(name!=='insertChecklist'){
    after.forEach(item=>item.removeAttribute('data-checklist'));
  }
}
function toggleChecklistItem(item){
  if(!item?.matches('ul > li[data-checklist]:not([data-list-empty])')||!notes.contains(item)||
      !storageReady||syncApplying||externalChange||deletedHere||!notes.isContentEditable)return false;
  item.dataset.checklist=item.dataset.checklist==='checked'?'unchecked':'checked';
  changed();return true;
}
// A marker is outside the LI box. Hit-test its first ruled row, including
// the margin immediately beside the words, without intercepting text taps.
function checkboxAtPoint(e){
  const hit=e.target.closest?.('li,ul')||(e.target===notes?notes:null);
  if(!hit||!notes.contains(hit))return null;
  const candidates=hit.matches('li')?[hit,...hit.querySelectorAll('li[data-checklist]')]:[...hit.querySelectorAll('li[data-checklist]')];
  return candidates.reverse().find(item=>{
    if(!item.matches('ul > li[data-checklist]:not([data-list-empty])'))return false;
    const r=item.getBoundingClientRect(),line=parseFloat(getComputedStyle(item).lineHeight)||32;
    const width=Math.max(28,parseFloat(getComputedStyle(item).fontSize)*1.6);
    return e.clientX>=r.left-width&&e.clientX<r.left&&e.clientY>=r.top&&e.clientY<r.top+Math.min(line,r.height);
  })||null;
}
let checkboxGesture=null;
notes.addEventListener('pointerdown',e=>{
  const item=e.isPrimary&&e.button===0?checkboxAtPoint(e):null;
  checkboxGesture=item?{item,x:e.clientX,y:e.clientY}:null;
  if(checkboxGesture&&e.pointerType==='mouse')e.preventDefault();
},true);
notes.addEventListener('pointermove',e=>{
  if(checkboxGesture&&Math.hypot(e.clientX-checkboxGesture.x,e.clientY-checkboxGesture.y)>8)checkboxGesture=null;
},{passive:true});
notes.addEventListener('pointercancel',()=>{checkboxGesture=null;});
notes.addEventListener('click',e=>{
  const gesture=checkboxGesture;checkboxGesture=null;
  const item=checkboxAtPoint(e);
  if(!gesture||!item||item!==gesture.item)return;
  if(toggleChecklistItem(item)){e.preventDefault();e.stopImmediatePropagation();}
},true);
// Enter uses native list splitting. A new task starts unchecked even if the
// browser cloned the attributes from a completed task.
let splitChecklistItem=null;
notes.addEventListener('beforeinput',e=>{
  splitChecklistItem=null;
  if(e.inputType!=='insertParagraph')return;
  const sel=window.getSelection();
  const item=sel?.rangeCount?itemsInListSelection(sel.getRangeAt(0))[0]:null;
  if(item?.hasAttribute('data-checklist'))splitChecklistItem=item;
},true);
notes.addEventListener('input',e=>{
  if(e.inputType==='insertParagraph'&&splitChecklistItem){
    const sel=window.getSelection(),item=sel?.rangeCount?itemsInListSelection(sel.getRangeAt(0))[0]:null;
    if(item&&item.parentElement?.tagName==='UL')item.dataset.checklist='unchecked';
  }
  splitChecklistItem=null;
},true);
notes.addEventListener('keydown',e=>{
  if(e.key!=='Enter'||!(e.ctrlKey||e.metaKey)||e.shiftKey||e.altKey||e.isComposing)return;
  const sel=window.getSelection(),item=sel?.rangeCount&&sel.isCollapsed?itemsInListSelection(sel.getRangeAt(0))[0]:null;
  if(toggleChecklistItem(item)){e.preventDefault();e.stopImmediatePropagation();}
},true);
function applyCellCommand(name,value,ctx){
  if(!ctx.cells.length)return false;
  if(!textAlignCommands[name]&&!listCommands.has(name)&&!['removeFormat','indent','outdent'].includes(name))return false;
  for(const cell of ctx.cells){
    if(!notes.contains(cell))continue;
    if(textAlignCommands[name]){cell.style.textAlign=textAlignCommands[name];for(const el of cell.querySelectorAll('[data-text-alignment],[style]')){if(el.matches('img')||el.closest('table')!==cell.closest('table'))continue;if(fragmentAlignment(el))setFragmentAlignment(el,textAlignCommands[name]);else if(explicitAlignment(el))el.style.textAlign=textAlignCommands[name];}continue;}
    const r=document.createRange();r.selectNodeContents(cell);const sel=window.getSelection();sel.removeAllRanges();sel.addRange(r);
    if(name==='indent'||name==='outdent'){changeTextIndent(name==='outdent');}
    else if(listCommands.has(name))applyListCommand(name);
    else {document.execCommand('styleWithCSS',false,false);document.execCommand(name,false,value);}
  }
  restoreFormattingSelection(ctx);changed();return true;
}
function styleShortcut(e){
  if(e.isComposing||!(e.ctrlKey||e.metaKey)||e.altKey)return null;
  const key=e.key.toLowerCase();
  if(!e.shiftKey)return ({b:'bold',i:'italic',u:'underline'})[key]||null;
  return ({x:'strikeThrough',s:'strikeThrough',l:'justifyLeft',e:'justifyCenter',r:'justifyRight','7':'insertOrderedList','8':'insertUnorderedList','&':'insertOrderedList','*':'insertUnorderedList'})[key]||null;
}
function updateTools() {
  if(headerIsTarget()){
    const st=getComputedStyle(heading);
    const state={bold:Number(st.fontWeight)>=600,italic:st.fontStyle!=='normal',strikeThrough:st.textDecorationLine.includes('line-through'),underline:st.textDecorationLine.includes('underline'),justifyCenter:true,justifyLeft:false,justifyRight:false,insertChecklist:false,insertUnorderedList:false,insertOrderedList:false};
    for(const b of document.querySelectorAll('[data-command]'))if(b.dataset.command in state)b.setAttribute('aria-pressed',String(state[b.dataset.command]));
    return;
  }
  const range=editorRange();if(!inNotes(range))return;
  const runs = range.collapsed ? [] : selectedTextRuns(range);
  const nodes = runs.length ? runs.map(r=>r.first.parentElement) : [(range.startContainer.nodeType===1?range.startContainer:range.startContainer.parentElement)];
  const context=formattingSelection(),parts=formattingParts(context);
  const alignment = !context.cells.length&&isFullNotebookRange(range)?wholeNotebookAlignmentValues():(context.cells.length?context.cells:nodes).map(n=>getComputedStyle(n).textAlign.replace(/^-(webkit|moz)-/,''));
  const listDetails={plain:false},listItems=itemsInListSelection(range,listDetails);
  const checklist=!listDetails.plain&&listItems.length>0&&listItems.every(item=>item.hasAttribute('data-checklist'));
  for (const b of document.querySelectorAll('[data-command]')) {
    if (textAlignCommands[b.dataset.command]) b.setAttribute('aria-pressed', String(alignment.every(a=>a===textAlignCommands[b.dataset.command] || (a==='start' && textAlignCommands[b.dataset.command]==='left'))));
    else if (inlineStyleCommands.has(b.dataset.command)){b.setAttribute('aria-pressed',String(parts.length?parts.every(p=>isInlineStyle(p.n,b.dataset.command)):document.queryCommandState(b.dataset.command)));}
    else if (listCommands.has(b.dataset.command)){
      const on=b.dataset.command==='insertChecklist'?checklist:!checklist&&document.queryCommandState(b.dataset.command);
      b.setAttribute('aria-pressed',String(on));
    }
  }
}
function command(name, value = null) {
  if(headerIsTarget() && (listCommands.has(name)||headerCommand(name)))return;
  const ctx=formattingSelection();
  if(textAlignCommands[name]&&isFullNotebookRange(ctx.range)){
    alignWholeNotebookPage(textAlignCommands[name]);return;
  }
  if(inlineStyleCommands.has(name)&&applyInlineStyle(name,ctx))return;
  if(applyCellCommand(name,value,ctx))return;
  if (name === 'indent' || name === 'outdent') { restoreSelection(); changeTextIndent(name === 'outdent'); return; }
  restoreSelection();
  if (textAlignCommands[name]) {
    const sel = window.getSelection(), r = sel.rangeCount ? sel.getRangeAt(0) : null;
    if (inNotes(r) && !r.collapsed) { alignSelectedText(r,textAlignCommands[name]); return; }
    const fragment = inNotes(r) && textBlock(r.startContainer);
    if (fragment && fragmentAlignment(fragment)) { setFragmentAlignment(fragment,textAlignCommands[name]); capture(); changed(); return; }
  }
  if(listCommands.has(name))applyListCommand(name);
  else {document.execCommand('styleWithCSS', false, false); document.execCommand(name, false, value);}
  capture(); changed();
}
document.addEventListener('selectionchange',()=>{capture();scheduleViewRefresh({tools:true,typing:true});});
notes.addEventListener('input',onNotesInput);
document.addEventListener('paste',e=>{
  const target=e.target,active=document.activeElement;
  if(notes.contains(target)||((target===document||target===document.body||target===document.documentElement)&&notes.contains(active)))handleNotebookPaste(e);
},true);
notes.addEventListener('drop', e => { e.preventDefault(); const text = e.dataTransfer.getData('text/plain'); if (text) { const range = document.caretRangeFromPoint?.(e.clientX,e.clientY); if (inNotes(range)) { savedRange = range; command('insertText',text); } } });
heading.addEventListener('input',()=>{
  // The tab caption follows the title immediately without reserializing the
  // notes body (which may contain several megabytes of embedded artwork).
  const sheet=activeSheet();if(sheet)sheet.heading=heading.value;
  refreshTabs();scheduleViewRefresh({header:true,headerEnd:true,tools:true,typing:true});queueAutoSave();
});
heading.addEventListener('focus',updateTools);
heading.addEventListener('keydown',e=>{if(e.key==='Tab'&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&!e.isComposing){e.preventDefault();changeHeaderIndent(e.shiftKey);return;}const name=styleShortcut(e);if(name&&inlineStyleCommands.has(name)){e.preventDefault();headerCommand(name);}});
notes.addEventListener('keydown',e=>{const name=styleShortcut(e);if(name){e.preventDefault();e.stopImmediatePropagation();capture();command(name);}},true);
notes.addEventListener('beforeinput',e=>{const name=({formatBold:'bold',formatItalic:'italic',formatUnderline:'underline',formatStrikeThrough:'strikeThrough'})[e.inputType];if(name&&e.cancelable&&!e.isComposing){e.preventDefault();capture();command(name);}},true);
for (const b of document.querySelectorAll('.toolbox button:is([data-command],#removeFormat,#textSize,#fontFamily,#textColor,#textHighlight,#link,#table,#tableDesign,#resizeImage,#rotateImageLeft,#rotateImageRight,#applyImageRotation,#resetImageRotation,#addImage,#pasteImage,#pasteCutItem,#copyRichSelection,#addDrawing,#pasteDrawing)')) b.addEventListener('pointerdown',e=>{if(e.pointerType==='mouse'&&e.button===0)e.preventDefault();});
for (const b of document.querySelectorAll('[data-command]')) b.addEventListener('click', () => command(b.dataset.command));
$('removeFormat').addEventListener('click', () => { if(headerIsTarget()){headerCommand('removeFormat');return;} const cell=cellAt(savedRange?.startContainer)||formattingCells()[0];command('removeFormat');if(!cell)command('formatBlock','p'); });
let editingLink=null;
function openDialog(type, anchor=null) {
  editingLink=type==='link'&&anchor&&notes.contains(anchor)?{anchor,sheet:activeSheet()}:null;
  hideLinkPreview();
  capture(); dialogType = type;
  $('dialogTitle').textContent=type==='link'?(editingLink?'Edit link':'Insert link'):'Insert table';
  $('submitInsertDialog').textContent=editingLink?'Save changes':'Insert';
  $('dialogFields').innerHTML = type === 'link' ? `
    <label>Link text<input id="linkText" type="text" required></label>
    <label>Link to<select id="linkType"><option value="web">Web address</option><option value="notepad">Notepad page</option></select></label>
    <label id="linkWebField">Web address<input id="linkURL" type="text" placeholder="https://example.com" required></label>
    <label id="linkTabField" hidden>Select tab<select id="linkTab" disabled></select></label>
    <label id="linkPageField" hidden>Select page<select id="linkPage" disabled></select></label>` : '<label>Rows (including header)<input id="tableRows" type="number" min="1" max="20" value="3" required></label><label>Columns<input id="tableCols" type="number" min="1" max="8" value="3" required></label>';
  if (type === 'link') {
    holdEditorSelection();
    snapshotPage();
    const tabPicker=$('linkTab'), pagePicker=$('linkPage'), typePicker=$('linkType'), textField=$('linkText'), urlField=$('linkURL');
    const oldURL=editingLink?.anchor.getAttribute('href')||'';
    const internalRef=parseNotebookLink(oldURL), destination=internalRef?notebookLinkTarget(oldURL):null;
    textField.value=editingLink?editingLink.anchor.textContent:(savedRange?.toString()||'');
    typePicker.value=internalRef?'notepad':'web';
    urlField.value=editingLink&&!internalRef?oldURL:'';
    tabPicker.add(new Option('Choose a tab',''));
    for(const tab of pages)tabPicker.add(new Option(pageLabel(tab),tab.id));
    tabPicker.value=internalRef?(pages.some(t=>t.id===internalRef.tabId)?internalRef.tabId:''):activeTabId;
    function populatePages(){
      const tab=pages.find(p=>p.id===tabPicker.value);
      pagePicker.replaceChildren(new Option('Choose a page',''));
      if(tab){
        tab.sheets.forEach((_,i)=>pagePicker.add(new Option(sheetLinkLabel(tab,i),String(i))));
        pagePicker.value=String(tab.sheetIndex);
      }
      updatePlaceholder();
    }
    function updatePlaceholder(){
      const tab=pages.find(p=>p.id===tabPicker.value);
      const index=Number(pagePicker.value);
      textField.placeholder=typePicker.value==='notepad'&&pagePicker.value!==''&&tab?.sheets[index]?sheetLinkLabel(tab,index):'';
    }
    function updateLinkType(){
      const internal=typePicker.value==='notepad';
      $('linkWebField').hidden=internal; urlField.disabled=internal; urlField.required=!internal;
      urlField.setCustomValidity('');
      $('linkTabField').hidden=$('linkPageField').hidden=!internal;
      tabPicker.disabled=pagePicker.disabled=!internal;
      tabPicker.required=pagePicker.required=internal;
      textField.required=!internal;
      updatePlaceholder();
    }
    tabPicker.addEventListener('change',populatePages);
    pagePicker.addEventListener('change',updatePlaceholder);
    typePicker.addEventListener('change',updateLinkType);
    urlField.addEventListener('input',()=>urlField.setCustomValidity(''));
    populatePages();
    // A deleted destination is deliberately left unselected so editing
    // cannot silently redirect the link to the first remaining page.
    if(internalRef)pagePicker.value=destination?String(destination.index):'';
    updateLinkType();
  }
  dialog.showModal();
}
$('link').addEventListener('click', () => {
  const r=headerIsTarget()?null:editorRange();
  const start=noteLink(r?.startContainer),end=noteLink(r?.endContainer);
  openDialog('link',start&&start===end?start:null);
});

$('cancelDialog').addEventListener('click', () => { editingLink=null;dialog.close();restoreSelection(); });
dialog.addEventListener('cancel', () => {editingLink=null;setTimeout(restoreSelection,0);});
// Edit the actual anchor, not the browser's current caret or a replacement
// selection. Keep its formatting and surrounding document intact.
function updateExistingLink(anchor,text,url){
  if(anchor.getAttribute('href')!==url)anchor.setAttribute('href',url);
  if(anchor.textContent!==text){
    const walker=document.createTreeWalker(anchor,NodeFilter.SHOW_TEXT),runs=[];
    while(walker.nextNode())runs.push(walker.currentNode);
    if(runs.length){
      // New text inherits the first nonempty text run's existing style.
      const first=runs.find(node=>node.data.length)||runs[0];
      first.data=text;
      for(const node of runs)if(node!==first)node.data='';
    }else anchor.append(document.createTextNode(text));
  }
  const range=document.createRange();
  range.setStartAfter(anchor);range.collapse(true);
  savedRange=range;restoreSelection();changed();
}
$('insertForm').addEventListener('submit', async e => {
  e.preventDefault();
  if (dialogType === 'link') {
    let text=$('linkText').value, url;
    if(editingLink&&(editingLink.sheet!==activeSheet()||!notes.contains(editingLink.anchor))){
      editingLink=null;dialog.close();alert('The linked text changed while the editor was open. Select it again to edit the link.');return;
    }
    if($('linkType').value==='notepad'){
      const tab=pages.find(p=>p.id===$('linkTab').value), index=Number($('linkPage').value);
      if(!tab||$('linkPage').value===''||!Number.isInteger(index)||!tab.sheets[index])return;
      if(store.isRef(tab.sheets[index])&&!tab.sheets[index].linkId){
        try{const body=await store.readSheet(tab.sheets[index]);if(validSheetLinkId(body.linkId))tab.sheets[index].linkId=body.linkId;if(body.heading)tab.sheets[index].heading=body.heading;}
        catch(err){alert('Could not read that page. Try again.');return;}
      }
      url=makeNotebookLink(tab,index);
      if(!text.trim())text=sheetLinkLabel(tab,index);
    }else{
      url=$('linkURL').value.trim();
      if(!validURL(url)){ $('linkURL').setCustomValidity('Use a URL beginning with https://, http:// or mailto:.'); $('linkURL').reportValidity(); return; }
    }
    const target=editingLink?.anchor;
    editingLink=null;
    dialog.close();
    if(target)updateExistingLink(target,text,url);
    else command('insertHTML', `<a href="${escapeHTML(url)}">${escapeHTML(text)}</a>`);
  } else {
    const rows = Number($('tableRows').value), cols = Number($('tableCols').value);
    dialog.close(); insertTable(rows, cols);
  }
});
// Insert a real tab at the selection start, never a paragraph-wide indent.
// Use the browser editing command so ordinary undo and rich formatting survive.
const indentBoundary = el => el === notes || /^(DIV|P|H[1-6]|LI|TD|TH|BLOCKQUOTE|UL|OL|TABLE|TR|THEAD|TBODY|TFOOT)$/.test(el.tagName || '');
function precedingTab(start) {
  let node = start.startContainer, offset = start.startOffset;
  // Walk backwards through adjacent inline text only; never cross a line,
  // paragraph, table cell, image or other visible non-tab character.
  while (node && notes.contains(node)) {
    if (node.nodeType === Node.TEXT_NODE && offset > 0) {
      if (node.data[offset - 1] !== '\t') return null;
      const r = document.createRange(); r.setStart(node, offset - 1); r.setEnd(node, offset); return r;
    }
    if (node.nodeType === Node.ELEMENT_NODE && offset > 0) {
      node = node.childNodes[offset - 1];
      if (node.nodeType === Node.ELEMENT_NODE && (indentBoundary(node) || /^(BR|IMG|HR)$/.test(node.tagName))) return null;
      offset = node.nodeType === Node.TEXT_NODE ? node.length : node.childNodes.length;
      continue;
    }
    if (indentBoundary(node)) return null;
    const parent = node.parentNode; if (!parent || !notes.contains(parent)) return null;
    offset = Array.prototype.indexOf.call(parent.childNodes, node); node = parent;
  }
  return null;
}
function changeTextIndent(remove = false) {
  const sel = window.getSelection();
  if (!sel.rangeCount || !inNotes(sel.getRangeAt(0))) return;
  const original = sel.getRangeAt(0).cloneRange(), wasSelected = !original.collapsed;
  const edit = remove ? precedingTab(original) : original.cloneRange();
  if (!edit) return;
  if (!remove) edit.collapse(true);
  sel.removeAllRanges(); sel.addRange(edit);
  const ok = document.execCommand(remove ? 'delete' : 'insertText', false, remove ? null : '\t');
  if (ok && wasSelected && sel.rangeCount && inNotes(original)) {
    const caret = sel.getRangeAt(0);
    const result = original.cloneRange();
    result.setStart(caret.endContainer, caret.endOffset);
    sel.removeAllRanges(); sel.addRange(result);
  } else if (!ok) {
    sel.removeAllRanges(); sel.addRange(original);
  }
  capture(); changed();
}
notes.addEventListener('keydown', e => {
  if (e.key !== 'Tab' || e.ctrlKey || e.altKey || e.metaKey || e.isComposing) return;
  const sel = window.getSelection();
  if (!sel.rangeCount || !inNotes(sel.getRangeAt(0))) return;
  const node = sel.anchorNode; const cell = (node?.nodeType === 1 ? node : node?.parentElement)?.closest('td,th');
  // With a caret in a table, preserve the existing table navigation. A
  // selected text fragment inside a table can still be indented normally.
  if (sel.isCollapsed && cell && notes.contains(cell)) {
    const cells = [...cell.closest('table').querySelectorAll('td,th')], next = cells[cells.indexOf(cell) + (e.shiftKey ? -1 : 1)];
    if (next) { e.preventDefault(); const r = document.createRange(); r.selectNodeContents(next); r.collapse(true); sel.removeAllRanges(); sel.addRange(r); capture(); }
    return;
  }
  e.preventDefault(); changeTextIndent(e.shiftKey);
});
// Convert the rich editor into portable Markdown rather than exporting HTML or plain text.
const mdEscape = s => s.replace(/([\`*_[\]~<>|])/g,'\\$1').replace(/^(\s*)(#{1,6}\s|[-+]\s)/gm, '$1\\$2').replace(/^(\s*\d+)([.)])(?=\s)/gm, '$1\\$2');
function wrapped(s, mark) { return s.replace(/^(\s*)([\s\S]*?)(\s*)$/, (_,a,b,c) => b ? a + mark + b + mark + c : s); }
function inline(n) {
  if (n.nodeType === Node.TEXT_NODE) return mdEscape(n.nodeValue).replace(/\t/g, '&nbsp;&nbsp;&nbsp;&nbsp;');
  if (n.nodeType !== Node.ELEMENT_NODE) return '';
  const s = [...n.childNodes].map(inline).join('');
  switch(n.tagName) {
    case 'IMG': {const src=n.getAttribute('src')||'';if(!validImage(src))return '';return (imageWidth(n)!==null||imageAlignment(n)||imagePlacement(n)!=='block')?cleanHTML(n.outerHTML):`![${mdEscape(n.getAttribute('alt')||'Image')}](${src})`;}
    case 'BR': return '\n'; case 'B': case 'STRONG': return wrapped(s,'**'); case 'I': case 'EM': return wrapped(s,'*'); case 'S': case 'STRIKE': case 'DEL': return wrapped(s,'~~');
    case 'A': { const url = n.getAttribute('href') || ''; return validNoteURL(url) ? `[${s}](${url.replace(/ /g,'%20').replace(/\(/g,'%28').replace(/\)/g,'%29')})` : s; }
    default: return s;
  }
}
function exportHTML(html) {
  const t = document.createElement('template'); t.innerHTML = cleanHTML(html);
  const walker = document.createTreeWalker(t.content, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) walker.currentNode.data = walker.currentNode.data.replace(/\t/g, '\u00a0'.repeat(4));
  return t.innerHTML;
}
const blockTags = new Set('DIV P H1 H2 H3 H4 H5 H6 UL OL BLOCKQUOTE TABLE'.split(' '));
function listMD(n, depth = 0) {
  let i = 1; const out = [];
  for (const li of [...n.children].filter(x => x.tagName === 'LI')) {
    const marker = li.dataset.checklist==='checked'?'- [x] ':li.dataset.checklist==='unchecked'?'- [ ] ':n.tagName === 'OL' ? `${i++}. ` : '- ', pad = ' '.repeat(depth * 4);
    const kids = [...li.childNodes], children = kids.filter(x => !['UL','OL'].includes(x.tagName));
    const body = children.map(x => blockTags.has(x.tagName) ? block(x) : inline(x)).join('').trim();
    out.push(pad + marker + body.replace(/\n/g,'\n' + pad + ' '.repeat(marker.length)));
    for (const nested of kids.filter(x => ['UL','OL'].includes(x.tagName))) out.push(listMD(nested,depth+1));
  }
  return out.join('\n');
}
function tableMD(n) {
  if (n.querySelector('[data-text-alignment]')) return exportHTML(n.outerHTML);
  const rows = [...n.rows].map(r => [...r.cells].map(c => [...c.childNodes].map(inline).join('').trim().replace(/\n/g,'<br>')));
  if (!rows.length) return '';
  const width = Math.max(...rows.map(r => r.length)); const line = r => '| ' + Array.from({length:width}, (_,i) => r[i] || '').join(' | ') + ' |';
  const cellAlignment = cell => explicitAlignment(cell) || explicitAlignment(cell.firstElementChild || cell) || '';
  const alignmentRows = [...n.rows].map(r => [...r.cells].map(cellAlignment));
  const alignments = Array.from({length:width}, (_,i) => alignmentRows[0][i] || '');
  // Markdown supports column alignment, but not different alignment per cell.
  if (alignmentRows.some(r => r.some((a,i) => a !== alignments[i]))) return exportHTML(n.outerHTML);
  const separators = alignments.map(a => ({left:':---',center:':---:',right:'---:'}[a] || '---'));
  return [line(rows[0]), line(separators), ...rows.slice(1).map(line)].join('\n');
}
function block(n) {
  const tag = n.tagName;
  if (tag !== 'TABLE' && (n.querySelector('[data-text-alignment]') || explicitAlignment(n) || (['UL','OL','BLOCKQUOTE'].includes(tag) && [...n.querySelectorAll('*')].some(explicitAlignment)))) {
    return exportHTML(n.outerHTML);
  }
  if (/^H[1-6]$/.test(tag)) return '#'.repeat(Number(tag[1])) + ' ' + [...n.childNodes].map(inline).join('').trim();
  if (tag === 'UL' || tag === 'OL') return listMD(n);
  if (tag === 'TABLE') return tableMD(n);
  if (tag === 'BLOCKQUOTE') return blocks(n).split('\n').map(l => '> ' + l).join('\n');
  return blocks(n);
}
function blocks(root) {
  // Inline-aligned runs need HTML, including their neighboring text; keep
  // the whole inline group in one HTML block for Markdown round trips.
  let htmlGroup = [];
  const directRuns = [...root.childNodes].some(n => n.nodeType===1 && !blockTags.has(n.tagName) && (fragmentAlignment(n) || n.querySelector('[data-text-alignment]')));
  if (directRuns) {
    const parts = [];
    function flushGroup() { if(!htmlGroup.length)return; const div=document.createElement('div'); for(const n of htmlGroup)div.append(n.cloneNode(true)); parts.push(exportHTML(div.outerHTML)); htmlGroup=[]; }
    for (const n of root.childNodes) { if(blockTags.has(n.tagName)){flushGroup();parts.push(block(n));}else htmlGroup.push(n); }
    flushGroup(); return parts.join('\n\n');
  }
  let output = '', buffer = '';
  function append(s, separated) { if (output && !output.endsWith('\n')) output += separated ? '\n\n' : '\n'; output += s; }
  function flush() { if (buffer) { append(buffer,false); buffer = ''; } }
  for (const n of root.childNodes) {
    if (blockTags.has(n.tagName)) { flush(); const special = /^(H[1-6]|UL|OL|TABLE|BLOCKQUOTE)$/.test(n.tagName) || !!explicitAlignment(n) || !!n.querySelector('[data-text-alignment]'); append(block(n) || '\n',special); if (special && !output.endsWith('\n\n')) output += '\n\n'; }
    else buffer += inline(n);
  }
  flush(); return output;
}
// Open Markdown locally; no server, network fetch or external image loading.
const markdownFile = $('markdownFile'), uploadMarkdown = $('uploadMarkdown');
function parseMarkdownPage(source, filename) {
  // The parser's output is kept inert in a template until it is sanitized.
  const template = document.createElement('template');
  template.innerHTML = marked.parse(source.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n'), {
    gfm:true, breaks:true, headerIds:false, mangle:false
  });
  const fragment = template.content;
  const exportedTitle = fragment.querySelector('h1[data-spiral-notepad-header="18"]');
  const exportedNotes = fragment.querySelector('div[data-spiral-notepad-export="18"]');
  if (exportedTitle?.parentNode === fragment && exportedNotes?.parentNode === fragment) {
    let missingImages = 0;
    for (const img of exportedNotes.querySelectorAll('img')) {
      const src = img.getAttribute('src') || '';
      if (!validImage(src) || sourceBytes(src) > IMAGE_LIMIT) {
        img.replaceWith(document.createTextNode(`[${img.getAttribute('alt') || 'Image'} — image not embedded or exceeds 10 MiB]`));
        missingImages++;
      }
    }
    return {heading:exportedTitle.textContent,html:cleanHTML(exportedNotes.innerHTML,exportedNotes.dataset.spiralTextFormat==='31'),missingImages,headerStyle:safeHeaderStyle(readTextStyle(exportedTitle,exportedNotes.dataset.spiralTextFormat==='31')),headerSize:checkedFontSize(exportedTitle.dataset.fontSize,true),noteSize:checkedFontSize(exportedNotes.dataset.fontSize),noteFamily:checkedFontFamily(exportedNotes.dataset.noteFamily),ink:NotebookInk.sanitize((()=>{try{return JSON.parse(exportedNotes.dataset.pageInk||'[]');}catch{return [];}})())};
  }
  // Ignore unsafe active content, including embedded documents and SVG.
  for (const el of fragment.querySelectorAll('script,style,iframe,object,embed,svg,math,template,link,meta,base,form,video,audio,source')) el.remove();
  let title = filename.replace(/\.(md|markdown)$/i, '');
  const first = fragment.firstElementChild;
  if (first && /^H[1-6]$/.test(first.tagName) &&
      !Array.from(fragment.childNodes).slice(0, Array.from(fragment.childNodes).indexOf(first)).some(n=>n.nodeType===Node.TEXT_NODE && n.textContent.trim())) {
    title = first.textContent.trim() || title;
    first.remove();
  }
  let missingImages = 0;
  for (const img of fragment.querySelectorAll('img')) {
    const src = img.getAttribute('src') || '';
    if (!validImage(src) || sourceBytes(src)>IMAGE_LIMIT) {
      const label = img.getAttribute('alt') || 'Image';
      img.replaceWith(document.createTextNode(`[${label} — image not embedded or exceeds 10 MiB]`));
      missingImages++;
    }
  }
  // Keep the existing editor's supported HTML only. All attributes are
  // filtered by cleanHTML, including event handlers and unsafe link URLs.
  // Convert Markdown indentation entities back to the editor's real tabs.
  const walker = document.createTreeWalker(fragment, NodeFilter.SHOW_TEXT);
  const textNodes = [];
  while(walker.nextNode()) textNodes.push(walker.currentNode);
  for (const n of textNodes) {
    if (n.parentElement?.closest('pre,code')) continue;
    n.data = n.data.replace(/\u00a0{4}/g, '\t');
    // Marked emits pretty-print newlines between block tags and after <br>.
    // The notebook uses pre-wrap, so remove those extra layout-only newlines.
    const prev=n.previousSibling, next=n.nextSibling;
    const isBlock=x=>x?.nodeType===1 && /^(P|DIV|H[1-6]|UL|OL|LI|BLOCKQUOTE|TABLE|THEAD|TBODY|TFOOT|TR|TH|TD|PRE)$/.test(x.tagName);
    if (/^\s*$/.test(n.data) && n.data.includes('\n') && (isBlock(prev)||isBlock(next)||!prev||!next)) n.remove();
    else if(prev?.nodeName==='BR') n.data=n.data.replace(/^\n/,'');
  }
  // Imported code remains editable as plain preformatted text, and unsupported
  // horizontal rules become a line of dashes rather than disappearing.
  for(const el of fragment.querySelectorAll('pre')) {
    const block=document.createElement('div');block.textContent=el.textContent.replace(/\n$/,'');el.replaceWith(block);
  }
  for(const el of fragment.querySelectorAll('hr')) {const block=document.createElement('div');block.textContent='────────';el.replaceWith(block);}
  return {heading:title,html:cleanHTML(template.innerHTML),missingImages};
}
const optionalFeatures=new Map();
function loadOptionalFeature(name,source){
 if(globalThis[name])return Promise.resolve(globalThis[name]);
 if(optionalFeatures.has(name))return optionalFeatures.get(name);
 const promise=new Promise((resolve,reject)=>{
  const el=document.createElement('script');el.src=source;el.onload=()=>globalThis[name]?resolve(globalThis[name]):reject(Error(name+' unavailable.'));
  el.onerror=()=>reject(Error('Could not load '+name+'. Try again.'));document.head.append(el);
 }).catch(err=>{optionalFeatures.delete(name);throw err;});
 optionalFeatures.set(name,promise);return promise;
}
// PDFs created here carry the original editable notebook page. External PDFs
// can be opened as page images or as editable extracted text.
function choosePDFImport(){
  const dialog=$('pdfImportDialog');
  if(!dialog.showModal)return Promise.resolve(confirm('Keep the original PDF appearance as images? Choose Cancel for editable text.')?'image':'text');
  dialog.returnValue='cancel';
  return new Promise(resolve=>{dialog.addEventListener('close',()=>resolve(dialog.returnValue||'cancel'),{once:true});dialog.showModal();});
}
function sanitizePDFPage(page){
  const template=document.createElement('template');template.innerHTML=cleanHTML(page.html);
  let missingImages=0;
  for(const img of template.content.querySelectorAll('img'))if(sourceBytes(img.getAttribute('src')||'')>IMAGE_LIMIT){img.replaceWith(document.createTextNode('[Image exceeds 10 MiB]'));missingImages++;}
  return {heading:page.heading,html:template.innerHTML,headerSize:checkedFontSize(page.headerSize,true),headerStyle:safeHeaderStyle(page.headerStyle),noteSize:checkedFontSize(page.noteSize),noteFamily:checkedFontFamily(page.noteFamily),ink:NotebookInk.sanitize(page.ink),headerMedia:sanitizeHeaderMedia(page.headerMedia),missingImages};
}
uploadMarkdown.addEventListener('click',()=>{markdownFile.value='';markdownFile.click();});
markdownFile.addEventListener('change',async()=>{
  const file=markdownFile.files[0];if(!file)return;
  const message=$('importMessage');message.hidden=false;
  const tab=activePage(),sheet=activeSheet(),isPDF=/\.pdf$/i.test(file.name)||file.type==='application/pdf';
  if(!storageReady||syncApplying||externalChange||deletedHere||!tab||!sheet){message.textContent='Wait for the notebook to finish loading, then choose the file again.';markdownFile.value='';return;}
  if(!isPDF&&!/\.(md|markdown)$/i.test(file.name)){message.textContent='Choose a PDF file, or an older Markdown backup.';return;}
  if(file.size>64*1024*1024){message.textContent='This file is larger than 64 MiB. Split it into smaller files first.';return;}
  uploadMarkdown.disabled=true;message.textContent='Opening '+(isPDF?'PDF':'Markdown backup')+'…';
  let pdf;
  try{
    let imported=[],description='';
    if(isPDF){
      await loadOptionalFeature('NotebookPDF','notebook-pdf-fullbleed.js?v=pdf-top-bottom-margins-1');
      pdf=await NotebookPDF.openPDF(file);
      let embedded=null;try{embedded=await NotebookPDF.readSource(pdf);}catch(error){console.warn('Optional notebook attachment could not be read.',error);}
      if(embedded){imported=[sanitizePDFPage(embedded)];description='Editable notebook page restored.';}
      else{
        if(pdf.numPages>100)throw new Error('PDF exceeds 100 pages. Split it into smaller documents first.');
        const mode=await choosePDFImport();if(mode==='cancel'){message.textContent='Import canceled.';return;}
        const title=file.name.replace(/\.pdf$/i,'');
        for(let n=1;n<=pdf.numPages;n++){
          message.textContent='Opening PDF page '+n+' of '+pdf.numPages+'…';
          const result=await NotebookPDF.importPage(pdf,n,mode);
          const h=pdf.numPages===1?title:title+' – '+n;
          if(mode==='image')imported.push({heading:h,html:'<div><img src="'+result.image+'" alt="PDF page '+n+'" style="width:100%" data-image-align="center"></div>'});
          else imported.push({heading:h,html:escapeHTML(result.text||'[No extractable text on this page. Import with Keep original appearance to view it.]').replace(/\n/g,'<br>')});
        }
        description=imported.length+' PDF page(s) imported '+(mode==='image'?'as images.':'as editable text.');
      }
    }else{await loadOptionalFeature('marked','markdown-parser.js');imported=[parseMarkdownPage(await file.text(),file.name)];description='Markdown backup opened.';}
    if(activePage()!==tab||activeSheet()!==sheet||syncApplying||externalChange||deletedHere){message.textContent='The notebook changed. Please upload the file again.';return;}
    snapshotPage();
    const occupied=Boolean(heading.value.trim()||notes.innerText.trim()||notes.querySelector('img,table')||sheet.ink?.length||sheet.headerMedia?.length);
    const targets=imported.map(({heading,html,headerSize,headerStyle,noteSize,noteFamily,ink,headerMedia})=>({heading,html,headerSize,headerStyle,noteSize,noteFamily,...(ink?.length?{ink}: {}),...(headerMedia?.length?{headerMedia}:{})}));
    const index=tab.sheetIndex+(occupied?1:0);
    if(!occupied&&validSheetLinkId(sheet.linkId)&&targets.length)targets[0].linkId=sheet.linkId;
    tab.sheets.splice(index,occupied?0:1,...targets);tab.sheetIndex=index;loadPage(tab);
    message.textContent=description+(occupied?' Added after the current page.':'');
    const missing=imported.reduce((sum,p)=>sum+(p.missingImages||0),0);
    if(missing)message.textContent+=' '+missing+' image(s) exceeded the import limit.';
    await drainScheduledWrites();
    if(unsavedSubject)message.textContent+=' Could not save locally. Download the page before closing.';
  }catch(err){console.error(err);message.textContent='Unable to open this file. '+(err.message||'')+' Your existing notes were not replaced.';}
  finally{if(pdf)try{await pdf.destroy();}catch{} uploadMarkdown.disabled=false;markdownFile.value='';}
});

// Layout-preserving Markdown: retain the actual rich-text structure rather
// than rebuilding paragraphs, lists and tables as lossy Markdown tokens.
// The HTML is still valid Markdown. Viewers must permit inline HTML/CSS.
function exportMarkdownPage() {
  layout();
  const noteStyle = getComputedStyle(notes), headerStyle = getComputedStyle(heading),
    headerBox = getComputedStyle(heading.closest('.paper-header')), paperStyle = getComputedStyle(notes.closest('.paper')),
    paperWidth = Math.ceil(notesViewport.getBoundingClientRect().width);
  const body = document.createElement('div');
  body.dataset.spiralNotepadExport = '18';
  body.dataset.spiralTextFormat = '31';
  if(activeSheet()?.ink?.length)body.dataset.pageInk=JSON.stringify(activeSheet().ink);
  const pageFamily=checkedFontFamily(notes.style.fontFamily);if(pageFamily)body.dataset.noteFamily=pageFamily;
  if(checkedFontSize(notes.dataset.fontSize)!==null)body.dataset.fontSize=notes.dataset.fontSize;
  body.innerHTML = cleanHTML(notes.innerHTML);
  const originals = [...notes.querySelectorAll('*')], copies = [...body.querySelectorAll('*')];
  const sameStructure = originals.length === copies.length && originals.every((el,i)=>el.tagName===copies[i].tagName || (el.tagName==='FONT'&&copies[i].tagName==='SPAN'));
  const copyProperties = (el, computed, props) => {
    for (const prop of props) {
      const value = computed.getPropertyValue(prop);
      if (value) el.style.setProperty(prop,value);
    }
  };
  const typography = ['font-family','font-size','font-weight','font-style','line-height','white-space','tab-size','overflow-wrap','text-decoration-line'];
  const blockSpacing = ['display','margin-top','margin-bottom','margin-left','margin-right','padding-top','padding-bottom','padding-left','padding-right'];
  for (let i=0;i<copies.length;i++) {
    const el=copies[i], live=sameStructure?originals[i]:null, computed=live?getComputedStyle(live):null;
    // Store the editable style before adding computed display CSS. Reimport
    // uses this metadata, so inherited font sizes and theme bolding do not
    // become permanent per-cell overrides.
    const explicit=readTextStyle(el);
    if(Object.keys(explicit).length)el.dataset.spiralTextStyle=JSON.stringify(explicit);
    if(explicit['background-color']){el.style.printColorAdjust='exact';el.style.setProperty('-webkit-print-color-adjust','exact');}
    if (computed) {
      copyProperties(el,computed,typography);
      if (el.matches('div,p,h1,h2,h3,h4,h5,h6,ul,ol,li,blockquote,span[data-text-alignment]')) copyProperties(el,computed,blockSpacing);
      if (el.matches('ul,ol,li')) copyProperties(el,computed,['list-style-type','list-style-position']);
    }
    // Explicit alignment attributes are a useful fallback in HTML-capable renderers.
    const align=explicitAlignment(el);
    if(align && el.matches('div,p,h1,h2,h3,h4,h5,h6,td,th')) el.setAttribute('align',align);
    if(el.matches('a')){if(!explicit.color)el.style.color='#2b6594';el.style.textDecoration='underline';}
    if(el.matches('table')) {el.style.cssText+=';width:100%;table-layout:fixed;border-collapse:collapse;border-spacing:0;margin:0;print-color-adjust:exact;-webkit-print-color-adjust:exact;';if(computed)el.style.marginBottom=computed.marginBottom;}
    if(el.matches('td,th')) {
      el.style.padding='0 5px';el.style.height=noteStyle.lineHeight;el.style.verticalAlign='top';
      el.style.overflowWrap='anywhere';
      el.style.printColorAdjust='exact';
    }
    if(el.matches('img')) {
      const width=imageWidth(el), alignment=imageAlignment(el);
      el.style.maxWidth='100%';el.style.maxHeight='640px';el.style.height='auto';el.style.objectFit='contain';el.style.verticalAlign='middle';
      if(width!==null){el.style.width=width+'%';el.setAttribute('width',width+'%');}
      else el.style.width='auto';
      if(imagePlacement(el)!=='block')applyImagePlacementStyle(el);
      else if(alignment)setImageAlignment(el,alignment);
      else if(computed){el.style.display=computed.display;if(live.parentElement!==notes&&live.parentElement.matches('div')&&live.parentElement.childNodes.length===1){const a=explicitAlignment(live.parentElement);if(a)setImageAlignment(el,a);}}
      el.removeAttribute('draggable');
    }
  }
  for(const table of body.querySelectorAll('table')) paintTable(table,true);
  const shared = `box-sizing:border-box;width:100%;max-width:${paperWidth}px;margin:0 auto;background-color:${paperStyle.backgroundColor};color:${noteStyle.color};`;
  body.style.cssText=shared;
  if(body.querySelector('img[data-image-layout]')){
    body.style.position='relative';body.style.isolation='isolate';body.style.display='flow-root';
    for(const img of body.querySelectorAll('img[data-image-layout="front"],img[data-image-layout="behind"]')){
      if(img.parentElement!==body&&img.parentElement.matches('div,p,li,td,th'))img.parentElement.style.position='relative';
    }
  }
  copyProperties(body,noteStyle,['font-family','font-size','font-weight','font-style','line-height','white-space','tab-size','overflow-wrap','padding-top','padding-bottom','padding-left','padding-right','text-align','min-height']);
  body.style.backgroundImage=getComputedStyle(notes.parentElement).backgroundImage;
  body.style.backgroundOrigin='border-box';
  body.style.printColorAdjust='exact';
  const title=document.createElement('h1');title.dataset.spiralNotepadHeader='18';if(checkedFontSize(heading.dataset.fontSize,true)!==null)title.dataset.fontSize=heading.dataset.fontSize;title.setAttribute('align','center');title.textContent=heading.value;
  title.style.cssText=shared;
  title.dataset.spiralTextStyle=JSON.stringify(safeHeaderStyle(readTextStyle(heading)));
  copyProperties(title,headerStyle,['font-family','font-size','font-weight','font-style','text-decoration-line','line-height','color']);
  if(checkedTextColor(heading.style.backgroundColor)&&heading.value){const marker=document.createElement('span');marker.textContent=heading.value;marker.style.backgroundColor=heading.style.backgroundColor;marker.style.printColorAdjust='exact';marker.style.setProperty('-webkit-print-color-adjust','exact');title.replaceChildren(marker);}
  title.style.textAlign='center';title.style.whiteSpace='pre-wrap';title.style.overflowWrap='anywhere';
  title.style.display='flex';title.style.justifyContent='center';title.style.alignItems='center';
  title.style.minHeight=headerBox.height;title.style.padding=headerBox.padding;title.style.borderBottom=headerBox.borderBottom;title.style.printColorAdjust='exact';
  // A raw HTML block in Markdown ends at a literal blank line. Numeric
  // entities preserve genuine tabs/newlines without breaking that block.
  const encodeWhitespace=s=>s.replace(/\r/g,'&#13;').replace(/\n/g,'&#10;').replace(/\t/g,'&#9;');
  return encodeWhitespace(title.outerHTML)+'\n\n'+encodeWhitespace(body.outerHTML)+'\n';
}
$('download').addEventListener('click', async () => {
  const button=$('download'),message=$('importMessage'),clickedSheet=activeSheet();button.disabled=true;message.hidden=false;message.textContent='Creating PDF…';
  try{
    await loadOptionalFeature('NotebookPDF','notebook-pdf-fullbleed.js?v=pdf-top-bottom-margins-1');
    if(activeSheet()!==clickedSheet)throw Error('Page changed while loading the PDF tools. Try again.');
    const tab=activePage();cancelScheduledView();
    for(const table of notes.querySelectorAll('table'))paintTable(table);
    layout();updateWordCount();snapshotPage();
    const source={format:'spiral-notepad-pdf-1',page:{...activeSheet()}};
    const name=heading.value.trim().replace(/[<>:"/\\|?*\u0000-\u001f]/g,'-').replace(/[. ]+$/g,'').slice(0,80);
    const suffix=tab.sheets.length>1?'-page-'+(tab.sheetIndex+1):'';
    const filename=(name||pageLabel(tab).replace(/[^a-z0-9 _-]/gi,'-')||'spiral-notes')+suffix+'.pdf';
    const blob=await NotebookPDF.renderPDF(notes,heading,source,(clone,step)=>{
      for(const table of clone.querySelectorAll('table'))paintTable(table,true);
      // Saved HTML deliberately omits transient grid spacers. Rebuild those
      // on the decoded PDF copy, using independent state (never the editor).
      syncRuledFlowGrid(step,clone,new Map(),new Set());
    });
    const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=filename;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
    message.textContent='PDF ready. Upload this PDF to restore its editable notes.';
  }catch(err){console.error(err);message.textContent='Could not create the PDF. Your notebook is unchanged.';}
  finally{button.disabled=false;}
});
$('clear').addEventListener('click', () => {
  if ((heading.value || notes.innerText.trim() || notes.querySelector('table,img') || activeSheet()?.ink?.length || activeSheet()?.headerMedia?.length) && !confirm('Clear the header and notes on this page only? This cannot be undone.')) return;
  selectImage(null); globalThis.NotebookPageInk?.clearPage(); globalThis.NotebookHeaderMedia?.clear(); heading.value = ''; notes.innerHTML = ''; savedRange = null; activeCell = null; clearTableSelection(); closeTableMenu(); changed(); heading.focus();
});
// Notepad-style table picker and contextual table editing.
const tableMenu = $('tableMenu'), tableButton = $('table'), tableGrid = $('tableGrid');
let activeCell = null, selectedCells = [], selectedKind = '', cellAnchor = null, explicitTableRange = null, preservedTouchSelection = null, rangeSelectionAnchor = null;
let tableInsertionRange = null, gridGesture = null, lastGridTouch = null;
// Keep the chosen cell while the menu itself has focus (especially on touch).
let tableMenuCell = null;
let copiedTableHTML = null, clipboardLocalOnly = false, clipboardRequest = 0, clipboardWriting = false;
const clipboardStatus = $('tableClipboardStatus');
function refreshPasteButton(){ $('pasteTable').disabled = clipboardWriting || !copiedTableHTML; }
async function loadTableClipboard(){
  const request=++clipboardRequest;
  if(clipboardWriting||clipboardLocalOnly){refreshPasteButton();return;}
  $('pasteTable').disabled=true;
  try{
    const html=await store.readTableClipboard();
    if(request!==clipboardRequest)return;
    copiedTableHTML=html;
    clipboardStatus.textContent=html?'A copied table is ready to paste.':'Copy a table to reuse it on another page.';
  }catch{
    if(request!==clipboardRequest)return;
    clipboardStatus.textContent=copiedTableHTML?'A copied table is ready in this window.':'Table clipboard is unavailable until you copy a table.';
  }
  refreshPasteButton();
}
function cellAt(node) {
  const cell = (node?.nodeType === 1 ? node : node?.parentElement)?.closest('td,th');
  return cell && notes.contains(cell) ? cell : null;
}
// Blank formatting wrappers and browser placeholder BRs are not content.
function isBlankTableCell(cell){
  return Boolean(cell&&notes.contains(cell)&&!cell.textContent.replace(/[\u200b\ufeff]/g,'').trim()&&!cell.querySelector('img,table'));
}
function currentCell() {
  const s = window.getSelection();
  if(holdIsCurrent())return selectedCells.find(c=>notes.contains(c))||cellAt(savedRange?.startContainer)||(activeCell&&notes.contains(activeCell)?activeCell:null);
  return cellAt(s.anchorNode) || selectedCells.find(c=>notes.contains(c)) || (activeCell && notes.contains(activeCell) ? activeCell : null);
}
function clearTableSelection() {
  for (const cell of selectedCells) cell.classList.remove('table-selected');
  selectedCells = []; selectedKind = ''; cellAnchor = null; explicitTableRange = null; preservedTouchSelection=null;rangeSelectionAnchor=null;
  refreshSelectionActions();
}
function rectangularCells(a,b) {
  if(!a || !b || a.closest('table')!==b.closest('table'))return b?[b]:[];
  const table=a.closest('table'), r0=Math.min(a.parentElement.rowIndex,b.parentElement.rowIndex), r1=Math.max(a.parentElement.rowIndex,b.parentElement.rowIndex), c0=Math.min(a.cellIndex,b.cellIndex),c1=Math.max(a.cellIndex,b.cellIndex);
  return [...table.rows].slice(r0,r1+1).flatMap(r=>[...r.cells].slice(c0,c1+1));
}
function nativeCellSelection(cell) {
  const sel=window.getSelection();
  const r=sel.rangeCount&&inNotes(sel.getRangeAt(0))?sel.getRangeAt(0):savedRange;
  if(!r||!inNotes(r))return [cell];
  const a=cellAt(r.startContainer), b=cellAt(r.endContainer);
  return a&&b&&a.closest('table')===cell.closest('table')&&b.closest('table')===cell.closest('table')?rectangularCells(a,b):[cell];
}
function markCells(cells,anchor,kind='cells') {
  clearTableSelection();selectedCells=[...new Set(cells)];selectedKind=kind;cellAnchor=anchor;
  for(const c of selectedCells)c.classList.add('table-selected');
  selectNativeTableRange();refreshSelectionActions();
}
// Keep a real browser selection as well as the blue cell selection. Native
// phone Copy and desktop keyboard copy otherwise see only a collapsed caret.
function selectNativeTableRange(){
  if(!selectedCells.length)return;
  const cells=[...selectedCells].sort((a,b)=>a.parentElement.rowIndex-b.parentElement.rowIndex||a.cellIndex-b.cellIndex);
  const r=document.createRange();
  if(selectedKind==='table')r.selectNode(cells[0].closest('table'));
  // Keep a single blank cell's native range inside the cell. Typing or
  // ordinary text paste must never replace the table structure.
  else if(cells.length===1&&isBlankTableCell(cells[0]))r.selectNodeContents(cells[0]);
  else {r.setStartBefore(cells[0]);r.setEndAfter(cells.at(-1));}
  explicitTableRange=r.cloneRange();
  const sel=window.getSelection();sel.removeAllRanges();sel.addRange(r);savedRange=r.cloneRange();
}
function sameSelectionRange(a,b){return a&&b&&a.startContainer===b.startContainer&&a.startOffset===b.startOffset&&a.endContainer===b.endContainer&&a.endOffset===b.endOffset;}
function nativeTableObject(includePartial=false){
  const r=editorRange();if(!inNotes(r)||r.collapsed)return null;
  // A browser selection around a table or cell is already structural.
  if(r.startContainer===r.endContainer&&r.startContainer.nodeType===1&&r.endOffset===r.startOffset+1){
    const node=r.startContainer.childNodes[r.startOffset];if(node?.tagName==='TABLE')return {kind:'table',node};
    if(node?.matches?.('td,th'))return {kind:'cells',node:node.closest('table'),cells:[node]};
  }
  const a=cellAt(r.startContainer),b=cellAt(r.endContainer);
  if(a&&b&&a===b){
    // Highlighting every word of a cell copies the cell; a partial word or
    // phrase remains ordinary text, so text formatting still works normally.
    const full=document.createRange();full.selectNodeContents(a);
    if(includePartial||isBlankTableCell(a)||(r.toString()&&r.toString()===full.toString()))return {kind:'cells',node:a.closest('table'),cells:[a]};
    return null;
  }
  const tableAt=n=>(n?.nodeType===1?n:n?.parentElement)?.closest('table');
  const table=tableAt(r.startContainer);
  if(!table||table!==tableAt(r.endContainer)||!notes.contains(table))return null;
  const all=Array.from(table.rows).flatMap(row=>Array.from(row.cells));
  const cells=a&&b?rectangularCells(a,b):all.filter(c=>r.intersectsNode(c));
  if(!cells.length)return null;
  if(cells.length===all.length){
    const dims=tableDimensions(table);
    if(cells.length>1&&dims.rows===1)return {kind:'cells',node:table,cells,axis:'row'};
    if(cells.length>1&&dims.cols===1)return {kind:'cells',node:table,cells,axis:'column'};
    return {kind:'table',node:table};
  }
  return {kind:'cells',node:table,cells};
}
function focusCell(cell) {
  if (!cell || !notes.contains(cell)) return;
  releaseEditorHold();editorTarget='notes';notes.focus({preventScroll:true});
  const r = document.createRange(); r.selectNodeContents(cell); r.collapse(true);
  const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(r);
  activeCell = cell; savedRange = r.cloneRange();
}
function positionTableMenu() {
  if (tableMenu.hidden) return;
  const view=window.visualViewport,r=tableButton.getBoundingClientRect(),vx=view?.offsetLeft||0,vy=view?.offsetTop||0,vw=view?.width||window.innerWidth,vh=view?.height||window.innerHeight;
  tableMenu.style.maxWidth=Math.max(120,vw-16)+'px';tableMenu.style.maxHeight=Math.max(120,vh-16)+'px';
  const w=tableMenu.offsetWidth,h=tableMenu.offsetHeight;
  const left=r.left>=vx+w+20&&vw>650?r.left-w-8:Math.min(r.left,vx+vw-w-8);
  tableMenu.style.left=Math.max(vx+8,left)+'px';
  tableMenu.style.top=Math.max(vy+8,Math.min(r.top,vy+vh-h-8))+'px';
}
function setExpanded(button, panel, open) { button.setAttribute('aria-expanded',String(open)); panel.hidden = !open; }
function resetCategories() {
  for (const b of tableMenu.querySelectorAll('[data-category]')) setExpanded(b,$('table-'+b.dataset.category),false);
}
function updateTableMenu() {
  const inside = !!currentCell();
  $('editTable').disabled = !inside;
  $('copyTable').disabled = !inside || clipboardWriting;
  refreshPasteButton();
  $('customTable').disabled = inside;
  for (const b of tableGrid.children) b.disabled = inside;
  $('tableHint').textContent = inside ? 'Choose an edit for the current table cell.' : 'Click a cell in an existing table to edit it.';
  if (!inside) { setExpanded($('editTable'),$('tableEditOptions'),false); resetCategories(); }
}
function closeTableMenu() { tableMenu.hidden = true; tableButton.setAttribute('aria-expanded','false'); gridGesture = null; tableInsertionRange = null; tableMenuCell = null; }
function previewGrid(rows,cols) {
  for (const b of tableGrid.children) b.classList.toggle('grid-preview',Number(b.dataset.row)<=rows && Number(b.dataset.col)<=cols);
  $('tableSize').textContent = rows && cols ? `${cols} × ${rows} — ${cols} column${cols===1?'':'s'}, ${rows} row${rows===1?'':'s'}` : 'Choose rows and columns';
}
// Keep the editor caret separate from the menu's temporary touch focus.
function chooseGridSize(button) {
  if (!button || button.disabled || tableMenu.hidden) return;
  const range = tableInsertionRange;
  const rows = Number(button.dataset.row), cols = Number(button.dataset.col);
  closeTableMenu();
  savedRange = inNotes(range) ? range.cloneRange() : null;
  activeCell = null;
  insertTable(rows, cols);
}
function gridButtonAt(x,y) {
  const button = document.elementFromPoint(x,y)?.closest('#tableGrid button');
  return button && !button.disabled ? button : null;
}
for (let row=1;row<=5;row++) for (let col=1;col<=5;col++) {
  const b=document.createElement('button'); b.type='button'; b.dataset.row=row; b.dataset.col=col;
  b.setAttribute('aria-label',`Insert ${col} columns, ${row} rows`);
  b.addEventListener('pointerenter',e=>{if(e.pointerType==='mouse'&&!b.disabled&&!gridGesture)previewGrid(row,col);});
  b.addEventListener('focus',()=>{if(!b.disabled&&!gridGesture)previewGrid(row,col);});
  b.addEventListener('click',()=>chooseGridSize(b));
  tableGrid.append(b);
}
// Touch/pen do not depend on hover or a synthesized mouse click. Capture the
// pointer and insert once on release; moving outside or cancellation aborts.
tableGrid.addEventListener('pointerdown',e=>{
  if(e.pointerType==='mouse'||!e.isPrimary||tableMenu.hidden)return;
  const b=e.target.closest('button');if(!b||b.disabled)return;
  e.preventDefault();
  gridGesture={id:e.pointerId,button:b};
  previewGrid(Number(b.dataset.row),Number(b.dataset.col));
  try{tableGrid.setPointerCapture(e.pointerId);}catch{}
});
tableGrid.addEventListener('pointermove',e=>{
  if(gridGesture?.id!==e.pointerId)return;
  const b=gridButtonAt(e.clientX,e.clientY);gridGesture.button=b;
  previewGrid(b?Number(b.dataset.row):0,b?Number(b.dataset.col):0);
});
tableGrid.addEventListener('pointerup',e=>{
  if(gridGesture?.id!==e.pointerId)return;
  e.preventDefault();
  const b=gridButtonAt(e.clientX,e.clientY);gridGesture=null;
  if(b){lastGridTouch={x:e.clientX,y:e.clientY,time:performance.now()};chooseGridSize(b);}else previewGrid(0,0);
});
// A browser may dispatch a compatibility click after pointerup, even though
// the picker has closed. Do not let it activate a control behind the grid.
document.addEventListener('click',e=>{
  if(!lastGridTouch)return;
  const t=lastGridTouch;
  if(performance.now()-t.time>650){lastGridTouch=null;return;}
  if((e.detail>0||e.pointerType==='touch'||e.pointerType==='pen')&&Math.hypot(e.clientX-t.x,e.clientY-t.y)<30){lastGridTouch=null;e.preventDefault();e.stopImmediatePropagation();}
},true);
// A fresh physical press is a new interaction, not a compatibility click.
document.addEventListener('pointerdown',()=>{lastGridTouch=null;},true);
function cancelGridGesture(e){if(gridGesture?.id===e.pointerId){gridGesture=null;previewGrid(0,0);}}
tableGrid.addEventListener('pointercancel',cancelGridGesture);
tableGrid.addEventListener('lostpointercapture',cancelGridGesture);
tableGrid.addEventListener('pointerleave',e=>{if(e.pointerType==='mouse'&&!gridGesture)previewGrid(0,0);});
// Preserve selection for mouse clicks without canceling native touch menu taps.
tableMenu.addEventListener('pointerdown', e => { if(e.pointerType==='mouse'&&e.target.closest('button')) e.preventDefault(); });
tableButton.addEventListener('click',()=>{
  if(!tableMenu.hidden){closeTableMenu();return;}
  capture(); activeCell=currentCell(); tableMenuCell=activeCell;
  tableInsertionRange=inNotes(savedRange)?savedRange.cloneRange():null;
  previewGrid(0,0); resetCategories();
  updateTableMenu(); setExpanded($('editTable'),$('tableEditOptions'),!!activeCell);
  tableMenu.hidden=false;tableButton.setAttribute('aria-expanded','true');positionTableMenu();loadTableClipboard();
});
$('closeTableMenu').addEventListener('click',()=>{closeTableMenu();tableButton.focus({preventScroll:true});});
$('customTable').addEventListener('click',()=>{closeTableMenu();openDialog('table');});
$('editTable').addEventListener('click',()=>{setExpanded($('editTable'),$('tableEditOptions'),$('tableEditOptions').hidden);positionTableMenu();});
for(const b of tableMenu.querySelectorAll('[data-category]')) b.addEventListener('click',()=>{
  const panel=$('table-'+b.dataset.category), open=panel.hidden;resetCategories();setExpanded(b,panel,open);positionTableMenu();
});
document.addEventListener('pointerdown', e=>{if(!tableMenu.contains(e.target)&&!tableButton.contains(e.target)) closeTableMenu();});
document.addEventListener('keydown', e=>{if(e.key==='Escape'){closeTableMenu();clearTableSelection();}});
window.addEventListener('resize',positionTableMenu);window.addEventListener('scroll',positionTableMenu,{passive:true});
window.visualViewport?.addEventListener('resize',positionTableMenu);window.visualViewport?.addEventListener('scroll',positionTableMenu,{passive:true});
let blankCellDrag=null;
notes.addEventListener('pointerdown',e=>{
  const cell=cellAt(e.target);
  if(rangeSelectionAnchor&&cell?.closest('table')===rangeSelectionAnchor.closest('table')){blankCellDrag=null;return;}
  if(e.pointerType==='touch'||e.pointerType==='pen'){
    pendingTouchEditor={cell,range:inNotes(savedRange)?savedRange.cloneRange():null,sheet:activeSheet(),image:selectedImage,x:e.clientX,y:e.clientY,moved:false,id:e.pointerId};
    if(cell&&selectedCells.includes(cell))preservedTouchSelection={cell,started:performance.now()};
    else preservedTouchSelection=null;
    blankCellDrag=null;return;
  }
  pendingTouchEditor=null;
  // Long-pressing an already selected row/column must not clear the app
  // selection before the phone's native Copy menu has a chance to open.
  if((e.pointerType==='touch'||e.pointerType==='pen'||e.button===2)&&cell&&selectedCells.includes(cell)){
    preservedTouchSelection={cell,started:performance.now()};blankCellDrag=null;return;
  }
  preservedTouchSelection=null;
  blankCellDrag=e.pointerType==='mouse'&&e.button===0&&!e.shiftKey&&!e.ctrlKey&&!e.metaKey&&cell?{cell,x:e.clientX,y:e.clientY}:null;
  if(cell&&e.button===0&&(e.shiftKey||e.ctrlKey||e.metaKey)&&!e.target.closest('a')){
    const anchor=cellAnchor||currentCell()||cell;
    if(anchor.closest('table')===cell.closest('table')){
      e.preventDefault();
      let cells;
      // Extend a selected row/column as complete rows/columns, not just the
      // rectangle between the two clicked cells.
      const axis=['row','column'].includes(selectedKind)?selectedKind:'';
      if(axis&&selectedCells.length){
        const table=cell.closest('table'),all=[...table.rows].flatMap(r=>[...r.cells]);
        const index=c=>axis==='row'?c.parentElement.rowIndex:c.cellIndex;
        const a=index(anchor),b=index(cell),chosen=new Set(selectedCells.map(index));
        if(e.shiftKey){chosen.clear();for(let n=Math.min(a,b);n<=Math.max(a,b);n++)chosen.add(n);}
        else if(chosen.has(b))chosen.delete(b);else chosen.add(b);
        focusCell(cell);markCells(all.filter(c=>chosen.has(index(c))),anchor,axis);return;
      }
      if(e.shiftKey)cells=rectangularCells(anchor,cell);
      else {const previous=selectedCells.filter(c=>c.closest('table')===cell.closest('table'));cells=previous.length?(previous.includes(cell)?previous.filter(c=>c!==cell):[...previous,cell]):[...new Set([anchor,cell])];}
      focusCell(cell);markCells(cells,anchor);return;
    }
  }
  clearTableSelection();activeCell=cell;cellAnchor=cell;
});
// A blank cell has no words to highlight. Select it directly on click/tap,
// and allow a mouse drag over blank cells to select a rectangular group.
// Touch scrolling is left alone; Select Row/Column and the toolbar also work.
notes.addEventListener('pointerup',e=>{
  const start=blankCellDrag;blankCellDrag=null;
  if(!start||Math.hypot(e.clientX-start.x,e.clientY-start.y)<6)return;
  const end=cellAt(e.target);
  if(!end||!notes.contains(start.cell)||end===start.cell||end.closest('table')!==start.cell.closest('table'))return;
  const cells=rectangularCells(start.cell,end);
  // A drag from one cell to another is a structural selection, including
  // filled and empty cells. A drag within one cell is still normal text.
  const table=start.cell.closest('table'),item={kind:'cells',node:table,cells};
  const axis=copiedCellAxis(item),dims=tableDimensions(table);
  const all=[...table.rows].reduce((n,r)=>n+r.cells.length,0);
  const kind=axis||(cells.length===all?(dims.rows===1?'row':dims.cols===1?'column':'table'):'cells');
  focusCell(start.cell);markCells(cells,start.cell,kind);
});
notes.addEventListener('pointermove',e=>{
  const touch=pendingTouchEditor;if(touch?.id===e.pointerId&&Math.hypot(e.clientX-touch.x,e.clientY-touch.y)>8)touch.moved=true;
},{passive:true});
notes.addEventListener('pointercancel',()=>{
  blankCellDrag=null;const touch=pendingTouchEditor;pendingTouchEditor=null;
  // A native pan cancels the pointer. Keep the remembered highlight rather
  // than treating the pan as an instruction to change/delete a selection.
  if(touch?.moved&&touch.sheet===activeSheet()&&inNotes(touch.range)&&!touch.range.collapsed){
    const sel=window.getSelection();
    if(!sel?.rangeCount||sel.isCollapsed){savedRange=touch.range;editorHold={sheet:activeSheet(),target:'notes'};refreshRememberedHighlight();}
  }
});
notes.addEventListener('click',e=>{
  if(!rangeSelectionAnchor)return;
  const end=cellAt(e.target),start=rangeSelectionAnchor;
  if(!end||!notes.contains(start)||end.closest('table')!==start.closest('table')){rangeSelectionAnchor=null;clearTableSelection();return;}
  e.preventDefault();e.stopImmediatePropagation();pendingTouchEditor=null;
  const cells=rectangularCells(start,end),table=start.closest('table'),axis=copiedCellAxis({kind:'cells',node:table,cells});
  const all=[...table.rows].reduce((sum,r)=>sum+r.cells.length,0);
  selectImage(null);focusCell(start);markCells(cells,start,axis||(cells.length===all&&cells.length>1?'table':cells.length===1?'cell':'cells'));
},true);
notes.addEventListener('click',e=>{
  if(pendingTouchEditor){
    const cell=cellAt(e.target);pendingTouchEditor=null;
    if(!preservedTouchSelection){clearTableSelection();activeCell=cell;cellAnchor=cell;}
  }
  if(preservedTouchSelection){
    const held=preservedTouchSelection,cell=cellAt(e.target);
    // A normal tap resumes editing; a long press keeps the structural
    // selection for Copy. A different cell always becomes the new target.
    if(cell===held.cell&&performance.now()-held.started>=450)return;
    clearTableSelection();if(cell)focusCell(cell);
  }
  if(e.button!==0||e.shiftKey||e.ctrlKey||e.metaKey||e.altKey||selectedCells.length)return;
  const cell=cellAt(e.target);
  if(!isBlankTableCell(cell))return;
  const selection=window.getSelection();
  if(selection?.rangeCount&&!selection.isCollapsed&&selection.toString().trim())return;
  focusCell(cell);markCells([cell],cell,'cell');
});
heading.addEventListener('focus',()=>{clearTableSelection();activeCell=null;});
document.addEventListener('selectionchange',()=>{
  if(holdIsCurrent())return;const s=window.getSelection();if(s.rangeCount&&inNotes(s.getRangeAt(0)))activeCell=cellAt(s.anchorNode)||selectedCells[0]||null;
});
function insertTable(rows,cols) {
  if (!Number.isInteger(rows)||!Number.isInteger(cols)||rows<1||rows>20||cols<1||cols>8) return;
  clearTableSelection();restoreSelection();if(currentCell())return;
  const before=new Set(notes.querySelectorAll('table'));
  const html='<table><tbody>'+Array.from({length:rows},(_,r)=>'<tr>'+Array.from({length:cols},()=>r===0?'<th><br></th>':'<td><br></td>').join('')+'</tr>').join('')+'</tbody></table><div><br></div>';
  command('insertHTML',html);const table=[...notes.querySelectorAll('table')].find(t=>!before.has(t));
  if(table)focusCell(table.rows[0].cells[0]);changed();
}
// Inherit persistent cell formatting, not computed banding or the temporary
// blue selection highlight. The table design repaints positional styles.
function blankCell(row,index,source=null,header=false) {
  const c=header?document.createElement('th'):row.insertCell(index);
  if(header)row.insertBefore(c,row.cells[index]||null);
  if(source){
    if(validColor(source.dataset.cellShade))c.dataset.cellShade=source.dataset.cellShade;
    writeCellBorders(c,readCellBorders(source));
    const alignment=explicitAlignment(source);if(alignment)c.style.textAlign=alignment;
    const size=checkedFontSize(source.dataset.fontSize);if(size!==null)setFontSize(c,size);
    const style=readTextStyle(source);delete style['font-size'];applyTextStyle(c,style);
  }
  c.append(document.createElement('br'));return c;
}
function normalizeHeaders(table) {
  for(const [i,row] of [...table.rows].entries()) for(const cell of [...row.cells]) {
    const tag=i===0?'TH':'TD';if(cell.tagName===tag)continue;
    const replacement=document.createElement(tag);while(cell.firstChild)replacement.append(cell.firstChild);if(explicitAlignment(cell))replacement.style.textAlign=explicitAlignment(cell);if(validColor(cell.dataset.cellShade))replacement.dataset.cellShade=cell.dataset.cellShade;const size=checkedFontSize(cell.dataset.fontSize);if(size!==null)setFontSize(replacement,size);writeCellBorders(replacement,readCellBorders(cell));const style=readTextStyle(cell);delete style['font-size'];applyTextStyle(replacement,style);cell.replaceWith(replacement);
  }
}
function removeWholeTable(table) {
  const paragraph=document.createElement('div');paragraph.append(document.createElement('br'));table.replaceWith(paragraph);
  notes.focus({preventScroll:true});const range=document.createRange();range.selectNodeContents(paragraph);range.collapse(true);
  const s=window.getSelection();s.removeAllRanges();s.addRange(range);savedRange=range.cloneRange();activeCell=null;
}
// A quantity operation keeps the original cell reference while the modal
// has focus. No table mutations happen until the user confirms the count.
const quantityDialog=$('tableQuantityDialog'), quantityInput=$('tableQuantity');
let quantityTarget=null;
const quantityActions=new Set(['column-left','column-right','row-above','row-below','delete-row','delete-column','select-rows','select-columns']);
function tableDimensions(table) {
  return {rows:table.rows.length,cols:Math.max(0,...Array.from(table.rows,r=>r.cells.length))};
}
function quantityBounds(action,cell,direction='forward') {
  const dims=tableDimensions(cell.closest('table'));
  const isRow=action.includes('row'), deleting=action.startsWith('delete-'), selecting=action.startsWith('select-');
  const index=isRow?cell.parentElement.rowIndex:cell.cellIndex;
  const total=isRow?dims.rows:dims.cols;
  return {dims,isRow,deleting,selecting,index,total,max:deleting||selecting?(direction==='backward'?index+1:total-index):(isRow?100:50)};
}
function refreshQuantity() {
  if(!quantityTarget)return;
  const {action,cell}=quantityTarget;
  if(!notes.contains(cell))return;
  const direction=$('tableQuantityDirection').value;
  const {dims,isRow,deleting,selecting,index,total,max}=quantityBounds(action,cell,direction);
  quantityInput.max=String(max);
  const n=quantityInput.valueAsNumber, valid=Number.isInteger(n)&&n>=1&&n<=max;
  const unit=isRow?'row':'column', units=unit+(n===1?'':'s');
  $('tableQuantityContext').textContent=`Current table: ${dims.rows} rows × ${dims.cols} columns. Selected ${unit}: ${index+1}.`;
  let message=`Enter a whole number from 1 to ${max}.`;
  const removesAll=valid&&deleting&&n===total;
  if(valid){
    if(removesAll)message='This will delete the entire table and all its contents.';
    else if(deleting){
      const first=direction==='backward'?index-n+1:index, last=first+n-1;
      message=`Delete ${units} ${first+1}${first===last?'':'–'+(last+1)}. Their contents will be removed. ${total-n} ${unit}${total-n===1?'':'s'} will remain.`;
    }else if(selecting){
      const first=direction==='backward'?index-n+1:index,last=first+n-1;
      message=`Select ${units} ${first+1}${first===last?'':'–'+(last+1)}.`;
    }else{
      const where=action.split('-')[1];
      message=`Insert ${n} ${units} ${where==='left'||where==='right'?'to the '+where+' of':where} the selected ${unit}. The table will have ${total+n} ${unit}s.`;
    }
  }
  const summary=$('tableQuantitySummary');summary.textContent=message;summary.dataset.danger=String(valid&&deleting);
  const apply=$('applyTableQuantity');apply.disabled=!valid;apply.textContent=removesAll?'Delete table':(deleting?'Delete':selecting?'Select':'Insert')+(valid?' '+n+' '+units:'');
}
function openQuantity(action,cell) {
  closeTableMenu();hideLinkPreview();
  quantityTarget={action,cell};
  const isRow=action.includes('row'), deleting=action.startsWith('delete-'), selecting=action.startsWith('select-'), unit=isRow?'row':'column';
  const direction=$('tableQuantityDirection');
  direction.options[0].textContent=isRow?'Selected row and below':'Selected column and right';
  direction.options[1].textContent=isRow?'Selected row and above':'Selected column and left';
  direction.value='forward';$('tableQuantityDirectionLabel').hidden=!deleting&&!selecting;
  $('tableQuantityTitle').textContent=deleting?'Delete '+unit+'s':selecting?'Select '+unit+'s':'Insert '+unit+'s '+action.split('-')[1];
  $('tableQuantityLabel').textContent='Number of '+unit+'s';quantityInput.value='1';refreshQuantity();
  quantityDialog.showModal();quantityInput.focus();quantityInput.select();
}
function cancelQuantity(){
  const cell=quantityTarget?.cell;quantityTarget=null;quantityDialog.close();if(cell)focusCell(cell);
}
$('cancelTableQuantity').addEventListener('click',cancelQuantity);
quantityDialog.addEventListener('cancel',e=>{e.preventDefault();cancelQuantity();});
quantityInput.addEventListener('input',refreshQuantity);
$('tableQuantityDirection').addEventListener('change',refreshQuantity);
$('tableQuantityForm').addEventListener('submit',e=>{
  e.preventDefault();if(!quantityTarget)return;
  const {action,cell}=quantityTarget, n=quantityInput.valueAsNumber, direction=$('tableQuantityDirection').value;
  if(!notes.contains(cell)){cancelQuantity();return;}
  const {max}=quantityBounds(action,cell,direction);
  if(!Number.isInteger(n)||n<1||n>max){refreshQuantity();return;}
  quantityTarget=null;quantityDialog.close();tableAction(action,n,cell,direction);
});
// Copy only the app's safe persistent HTML, not transient selection styling.
// Clipboard is shared across windows on this browser, not across devices.
$('copyTable').addEventListener('click',()=>{
  const cell=tableMenuCell&&notes.contains(tableMenuCell)?tableMenuCell:currentCell();
  const table=cell?.closest('table');
  if(table&&copySelected(null,{kind:'table',node:table})){
    clipboardStatus.textContent='Table copied, including its design. Paste on any page or notepad on this device.';
  }
});
function tableBlankLine(){const div=document.createElement('div');div.append(document.createElement('br'));return div;}
$('pasteTable').addEventListener('click',()=>{
  if(!copiedTableHTML||clipboardWriting)return;
  const template=document.createElement('template');template.innerHTML=cleanHTML(copiedTableHTML);
  const copy=template.content.firstElementChild;
  if(!copy||copy.tagName!=='TABLE'||!copy.rows.length)return;
  const r=inNotes(tableInsertionRange)?tableInsertionRange.cloneRange():null;
  const cell=tableMenuCell&&notes.contains(tableMenuCell)?tableMenuCell:null;
  // Insert at a block boundary rather than inside another table, and never
  // replace selected text or existing cells. Empty paragraphs are reused.
  let anchor=cell?.closest('table') || (r?.startContainer===notes?null:r?.startContainer);
  while(anchor&&anchor.parentNode!==notes)anchor=anchor.parentNode;
  const offset=r?.startContainer===notes?r.startOffset:null;
  clearTableSelection();closeTableMenu();selectImage(null);
  const blank=tableBlankLine();
  if(anchor&&anchor.parentNode===notes){
    if(anchor.nodeType===1&&anchor.matches('div,p')&&!anchor.textContent.trim()&&!anchor.querySelector('img,table'))anchor.replaceWith(copy,blank);
    else anchor.after(tableBlankLine(),copy,blank);
  }else if(offset!==null){notes.insertBefore(copy,notes.childNodes[offset]||null);copy.after(blank);}
  else {notes.append(copy,blank);}
  focusCell(copy.rows[0]?.cells[0]);changed();copy.scrollIntoView({block:'nearest',inline:'nearest'});
});
// Copy the DOM, not the clipboard's plain text: all table theme metadata,
// cell borders/shading and nested rich text remain independently editable.
function duplicateWholeTable(table) {
  if (!table || !notes.contains(table)) return;
  const copy=table.cloneNode(true);
  for (const el of copy.querySelectorAll('.table-selected,.image-selected')) {
    el.classList.remove('table-selected','image-selected');
    if (!el.className) el.removeAttribute('class');
  }
  const blank=()=>{const div=document.createElement('div');div.append(document.createElement('br'));return div;};
  const next=table.nextElementSibling;
  table.after(blank(),copy);
  if (!next || next.matches('table')) copy.after(blank());
  selectImage(null);
  focusCell(copy.rows[0]?.cells[0]);
  changed();
  copy.scrollIntoView({block:'nearest',inline:'nearest'});
}
function tableAction(action,quantity=1,cell=currentCell(),direction='forward') {
  if(!cell||!notes.contains(cell)){closeTableMenu();return;}
  const table=cell.closest('table'), row=cell.parentElement, ri=row.rowIndex, ci=cell.cellIndex;
  const rows=[...table.rows];clearTableSelection();closeTableMenu();
  if(action==='select-rows'||action==='select-columns'){
    const axis=action==='select-rows'?'row':'column',isRow=axis==='row',index=isRow?ri:ci;
    const {max}=quantityBounds(action,cell,direction);
    if(!Number.isInteger(quantity)||quantity<1||quantity>max)return;
    const first=direction==='backward'?index-quantity+1:index,last=first+quantity-1;
    const selected=rows.flatMap(r=>[...r.cells]).filter(c=>{const n=isRow?c.parentElement.rowIndex:c.cellIndex;return n>=first&&n<=last;});
    focusCell(cell);markCells(selected,cell,axis);return;
  }
  if(action==='select-range'){
    selectImage(null);focusCell(cell);markCells([cell],cell,'cell');rangeSelectionAnchor=cell;refreshSelectionActions();return;
  }
  if(action.startsWith('select-')) {
    selectedKind=action.slice(7);
    selectedCells=selectedKind==='cell'?[cell]:selectedKind==='table'?rows.flatMap(r=>[...r.cells]):selectedKind==='row'?[...row.cells]:rows.map(r=>r.cells[ci]).filter(Boolean);
    selectImage(null);focusCell(cell);cellAnchor=cell;for(const c of selectedCells)c.classList.add('table-selected');selectNativeTableRange();refreshSelectionActions();return;
  }
  if(action==='duplicate-table'){duplicateWholeTable(table);return;}
  const {total,max}=quantityBounds(action,cell,direction);
  if(!Number.isInteger(quantity)||quantity<1||quantity>max)return;
  if(action==='delete-table'||(action.startsWith('delete-')&&quantity===total)){
    removeWholeTable(table);changed();return;
  }
  let newRow=ri,newCol=ci;
  switch(action){
    case 'column-left':case 'column-right':
      newCol=ci+(action==='column-right'?1:0);
      for(const r of rows){const source=r.cells[ci]||r.cells[r.cells.length-1];const at=Math.min(newCol,r.cells.length);for(let i=0;i<quantity;i++)blankCell(r,at+i,source);}
      break;
    case 'row-above':case 'row-below':
      newRow=ri+(action==='row-below'?1:0);
      for(let i=0;i<quantity;i++){const r=table.insertRow(newRow+i);for(const source of [...row.cells])blankCell(r,-1,source);}
      break;
    case 'delete-row': {
      const at=direction==='backward'?ri-quantity+1:ri;
      for(let i=0;i<quantity;i++)table.deleteRow(at);
      newRow=Math.min(at,table.rows.length-1);break;
    }
    case 'delete-column': {
      const at=direction==='backward'?ci-quantity+1:ci;
      for(const r of rows){for(let i=0;i<quantity&&r.cells[at];i++)r.deleteCell(at);if(!r.cells.length)blankCell(r,-1);}
      newCol=at;break;
    }
    default:return;
  }
  normalizeHeaders(table);const targetRow=table.rows[newRow];focusCell(targetRow.cells[Math.min(newCol,targetRow.cells.length-1)]);changed();
}
for(const b of tableMenu.querySelectorAll('[data-table-action]'))b.addEventListener('click',()=>{
  const action=b.dataset.tableAction,cell=tableMenuCell&&notes.contains(tableMenuCell)?tableMenuCell:currentCell();
  if(quantityActions.has(action)&&cell)openQuantity(action,cell);else tableAction(action,1,cell);
});
notes.addEventListener('keydown',e=>{
  if(selectedCells.length&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&e.key!=='Shift'&&e.key!=='Control')clearTableSelection();
});
notes.addEventListener('input',clearTableSelection);
// Tab controls and keyboard navigation.
// Reorder the actual page objects by id, preserving every sheet and its formatting.
const tabStrip=$('notebookTabs'),tabScrollbar=$('tabScrollbar');
let tabGesture=null, suppressTabClick=false, tabMomentumFrame=0,tabBarGesture=null;
const TAB_BAR_STEPS=10000,TAB_BAR_THUMB=36;
function tabScrollLimit(){return Math.max(0,tabStrip.scrollWidth-tabStrip.clientWidth);}
function syncTabScrollbar(){
  const max=tabScrollLimit(),value=max?Math.round(TAB_BAR_STEPS*tabStrip.scrollLeft/max):0;
  tabScrollbar.hidden=max<=1;
  tabScrollbar.value=String(Math.max(0,Math.min(TAB_BAR_STEPS,value)));
  tabScrollbar.setAttribute('aria-valuetext',Math.round(value/100)+'%');
}
function tabBarRatio(clientX,offset=0){
  const r=tabScrollbar.getBoundingClientRect(),thumb=Math.min(TAB_BAR_THUMB,r.width),travel=Math.max(1,r.width-thumb);
  return Math.max(0,Math.min(1,(clientX-offset-r.left-thumb/2)/travel));
}
function scrollTabsFromBar(clientX,offset=0){
  tabStrip.scrollLeft=tabScrollLimit()*tabBarRatio(clientX,offset);
  syncTabScrollbar();
}
function finishTabBar(e,update){
  const g=tabBarGesture;if(!g||e.pointerId!==g.id)return;
  if(update)scrollTabsFromBar(e.clientX,g.offset);
  tabBarGesture=null;
  try{if(tabScrollbar.hasPointerCapture(e.pointerId))tabScrollbar.releasePointerCapture(e.pointerId);}catch{}
}
// A direct full-range track: a tap or drag immediately maps to the entire
// scrollable width, regardless of how many tabs are in the notebook.
tabScrollbar.addEventListener('pointerdown',e=>{
  if(!e.isPrimary||e.button!==0||tabScrollbar.hidden)return;
  stopTabMomentum();cancelTabGesture();
  const r=tabScrollbar.getBoundingClientRect(),thumb=Math.min(TAB_BAR_THUMB,r.width);
  const center=r.left+thumb/2+(r.width-thumb)*(Number(tabScrollbar.value)/TAB_BAR_STEPS);
  const offset=Math.abs(e.clientX-center)<=thumb/2?e.clientX-center:0;
  tabBarGesture={id:e.pointerId,offset};
  e.preventDefault();
  try{tabScrollbar.setPointerCapture(e.pointerId);}catch{}
  scrollTabsFromBar(e.clientX,offset);
});
tabScrollbar.addEventListener('pointermove',e=>{
  if(tabBarGesture?.id!==e.pointerId)return;
  e.preventDefault();scrollTabsFromBar(e.clientX,tabBarGesture.offset);
},{passive:false});
tabScrollbar.addEventListener('pointerup',e=>finishTabBar(e,true));
tabScrollbar.addEventListener('pointercancel',e=>finishTabBar(e,false));
tabScrollbar.addEventListener('lostpointercapture',e=>finishTabBar(e,false));
tabScrollbar.addEventListener('input',()=>{
  stopTabMomentum();tabStrip.scrollLeft=tabScrollLimit()*Number(tabScrollbar.value)/TAB_BAR_STEPS;
  syncTabScrollbar();
});
tabStrip.addEventListener('scroll',syncTabScrollbar,{passive:true});
window.addEventListener('resize',syncTabScrollbar,{passive:true});
if(window.ResizeObserver)new ResizeObserver(syncTabScrollbar).observe(tabStrip);

const TAB_SWIPE_GAIN=3.0, TAB_MAX_SPEED=5.5;
function stopTabMomentum(){
  if(tabMomentumFrame)cancelAnimationFrame(tabMomentumFrame);
  tabMomentumFrame=0;
}
function startTabMomentum(velocity){
  stopTabMomentum();
  if(window.matchMedia('(prefers-reduced-motion: reduce)').matches||Math.abs(velocity)<.12)return;
  let speed=Math.max(-TAB_MAX_SPEED,Math.min(TAB_MAX_SPEED,velocity)),last=performance.now(),position=tabStrip.scrollLeft;
  function tick(now){
    const dt=Math.min(40,Math.max(0,now-last));last=now;
    const limit=Math.max(0,tabStrip.scrollWidth-tabStrip.clientWidth);
    position=Math.max(0,Math.min(limit,position+speed*dt));
    tabStrip.scrollLeft=position;
    speed*=Math.exp(-dt/170);
    if(Math.abs(speed)<.045||position<=0||position>=limit){tabMomentumFrame=0;return;}
    tabMomentumFrame=requestAnimationFrame(tick);
  }
  tabMomentumFrame=requestAnimationFrame(tick);
}
function moveNotebookTab(id, index){
  const from=pages.findIndex(p=>p.id===id);
  if(from<0||!Number.isInteger(index)||index<0||index>=pages.length||from===index)return false;
  snapshotPage();
  const [moved]=pages.splice(from,1); pages.splice(index,0,moved);
  renderTabs(false); save(false);
  $('tabOrderStatus').textContent=`Moved ${pageLabel(moved)} to position ${index+1} of ${pages.length}.`;
  return true;
}
function clearTabDropMarker(){
  for(const el of tabStrip.querySelectorAll('.tab-drop-before,.tab-drop-after'))el.classList.remove('tab-drop-before','tab-drop-after');
}
function cancelTabGesture(){
  stopTabMomentum();
  const g=tabGesture;if(!g)return;
  tabGesture=null;clearTimeout(g.hold);cancelAnimationFrame(g.frame);
  clearTabDropMarker();g.button.classList.remove('tab-dragging');tabStrip.classList.remove('tab-reordering');
  if(g.button.hasPointerCapture(g.pointerId))try{g.button.releasePointerCapture(g.pointerId);}catch{}
}
function updateTabDrop(g){
  clearTabDropMarker();
  const others=[...tabStrip.querySelectorAll('.notebook-tab')].filter(b=>b!==g.button);
  let index=others.findIndex(b=>{const r=b.getBoundingClientRect();return g.x<r.left+r.width/2;});
  if(index<0)index=others.length;
  g.index=index;
  if(others[index])others[index].classList.add('tab-drop-before');
  else others.at(-1)?.classList.add('tab-drop-after');
}
function tabAutoScroll(g){
  if(tabGesture!==g||g.mode!=='drag')return;
  const r=tabStrip.getBoundingClientRect(),edge=Math.min(52,r.width/4);
  if(g.y>=r.top-48&&g.y<=r.bottom+48){
    const maxSpeed=g.touch?38:18,acceleration=g.touch?.72:.35;
    const speed=g.x<r.left+edge?-Math.min(maxSpeed,Math.max(0,(r.left+edge-g.x)*acceleration)):g.x>r.right-edge?Math.min(maxSpeed,Math.max(0,(g.x-r.right+edge)*acceleration)):0;
    if(speed){tabStrip.scrollLeft+=speed;updateTabDrop(g);}
  }
  g.frame=requestAnimationFrame(()=>tabAutoScroll(g));
}
function startTabDrag(g){
  if(tabGesture!==g||g.mode!=='pending'||pages.length<2)return;
  clearTimeout(g.hold);g.mode='drag';suppressTabClick=true;
  g.button.classList.add('tab-dragging');tabStrip.classList.add('tab-reordering');
  updateTabDrop(g);g.frame=requestAnimationFrame(()=>tabAutoScroll(g));
}
tabStrip.addEventListener('pointerdown',e=>{
  stopTabMomentum();
  const b=e.target.closest('.notebook-tab');
  if(!b||e.button!==0||!e.isPrimary||tabGesture||!storageReady||syncApplying)return;
  suppressTabClick=false;
  const g={button:b,id:b.dataset.page,pointerId:e.pointerId,touch:e.pointerType!=='mouse',startX:e.clientX,startY:e.clientY,x:e.clientX,y:e.clientY,scroll:tabStrip.scrollLeft,velocity:0,lastX:e.clientX,lastMove:performance.now(),mode:'pending',index:pages.findIndex(p=>p.id===b.dataset.page),hold:0,frame:0};
  tabGesture=g;try{b.setPointerCapture(e.pointerId);}catch{}
  // On touchscreens, swipe immediately to scroll, or hold briefly to reorder.
  if(g.touch&&pages.length>1)g.hold=setTimeout(()=>startTabDrag(g),300);
});
tabStrip.addEventListener('pointermove',e=>{
  const g=tabGesture;if(!g||g.pointerId!==e.pointerId)return;
  g.x=e.clientX;g.y=e.clientY;
  const dx=g.x-g.startX,dy=g.y-g.startY;
  if(g.mode==='pending'&&Math.hypot(dx,dy)>(g.touch?5:8)){
    clearTimeout(g.hold);
    if(g.touch){
      suppressTabClick=true;
      if(Math.abs(dy)>Math.abs(dx)){g.mode='vertical';return;}
      g.mode='scroll';
    }else if(pages.length>1)startTabDrag(g);
  }
  if(g.mode==='scroll'){
    e.preventDefault();
    const now=performance.now(),dt=Math.max(1,now-g.lastMove);
    const v=Math.max(-TAB_MAX_SPEED,Math.min(TAB_MAX_SPEED,-(g.x-g.lastX)*TAB_SWIPE_GAIN/dt));
    g.velocity=dt>100?v:g.velocity*.25+v*.75;g.lastX=g.x;g.lastMove=now;
    tabStrip.scrollLeft=Math.max(0,Math.min(tabStrip.scrollWidth-tabStrip.clientWidth,g.scroll-dx*TAB_SWIPE_GAIN));
    // Rebase at either edge so reversing direction responds immediately.
    if(tabStrip.scrollLeft<=0||tabStrip.scrollLeft>=tabStrip.scrollWidth-tabStrip.clientWidth){g.scroll=tabStrip.scrollLeft;g.startX=g.x;}
  }
  if(g.mode==='drag'){e.preventDefault();updateTabDrop(g);}
},{passive:false});
tabStrip.addEventListener('pointerup',e=>{
  const g=tabGesture;if(!g||g.pointerId!==e.pointerId)return;
  const rect=tabStrip.getBoundingClientRect();
  if(g.mode==='drag'){g.x=e.clientX;g.y=e.clientY;updateTabDrop(g);}
  const drop=g.mode==='drag'&&g.y>=rect.top-48&&g.y<=rect.bottom+48;
  const tap=g.touch&&g.mode==='pending';
  const fling=g.touch&&g.mode==='scroll'&&performance.now()-g.lastMove<100?g.velocity:0;
  if(g.mode!=='pending'||tap)suppressTabClick=true;
  cancelTabGesture();
  if(drop)moveNotebookTab(g.id,g.index);
  else if(tap)switchTab(g.id);
  else if(fling)startTabMomentum(fling);
});
for(const event of ['pointercancel','lostpointercapture'])tabStrip.addEventListener(event,e=>{
  if(tabGesture?.pointerId===e.pointerId){suppressTabClick=true;cancelTabGesture();}
});
tabStrip.addEventListener('click',e=>{
  if(suppressTabClick&&e.detail!==0){e.preventDefault();e.stopImmediatePropagation();suppressTabClick=false;}
},true);
tabStrip.addEventListener('contextmenu',e=>{if(tabGesture?.touch||e.target.closest('.notebook-tab'))e.preventDefault();});
tabStrip.addEventListener('dragstart',e=>e.preventDefault());
tabStrip.addEventListener('wheel',stopTabMomentum,{passive:true});
tabStrip.addEventListener('keydown',stopTabMomentum);
window.addEventListener('blur',()=>{cancelTabGesture();if(tabBarGesture)finishTabBar({pointerId:tabBarGesture.id},false);});
$('addTab').addEventListener('click',()=>{
  snapshotPage(); const number=tabSerial+1; const page=newPage('Tab '+number,tabPalette[(number-1)%tabPalette.length]);
  const index=pages.findIndex(p=>p.id===activeTabId);
  pages.splice(index<0?pages.length:index+1,0,page); activeTabId=page.id; renderTabs(); loadPage(page); heading.focus({preventScroll:true});
});
$('deleteTab').addEventListener('click',()=>{
  if(pages.length<=1)return;
  const page=activePage(); if(!confirm('Delete tab “'+pageLabel(page)+'” and all its pages? This cannot be undone.'))return;
  const index=pages.indexOf(page); pages.splice(index,1); const next=pages[Math.min(index,pages.length-1)];
  activeTabId=next.id; renderTabs(); loadPage(next); $('tab-'+next.id).focus({preventScroll:true});
});
$('notebookTabs').addEventListener('keydown',e=>{
  if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;
  e.preventDefault();
  if(e.altKey&&['ArrowLeft','ArrowRight'].includes(e.key)){
    const id=e.target.closest('.notebook-tab')?.dataset.page||activeTabId;
    const index=pages.findIndex(p=>p.id===id),next=index+(e.key==='ArrowLeft'?-1:1);
    if(moveNotebookTab(id,next))$('tab-'+id)?.focus({preventScroll:true});return;
  }
  const index=pages.findIndex(p=>p.id===activeTabId);
  const next=e.key==='Home'?0:e.key==='End'?pages.length-1:(index+(e.key==='ArrowLeft'?-1:1)+pages.length)%pages.length;
  switchTab(pages[next].id); $('tab-'+pages[next].id).focus({preventScroll:true});
});
const colorDialog=$('colorDialog'), customColor=$('customTabColor');
const colorNames=['Rose','Sky blue','Yellow','Green','Lavender','Peach','Teal','Pink','Slate','Cream'];
function previewColor(color) {
  customColor.value=color;
  for(const b of $('colorPalette').children){const selected=b.dataset.color===color;b.setAttribute('aria-pressed',String(selected));b.textContent=selected?'✓':'';}
}
for(const [index,color] of tabPalette.entries()){
  const b=document.createElement('button');b.type='button';b.dataset.color=color;b.style.setProperty('--swatch',color);b.style.setProperty('--swatch-ink',inkFor(color));b.title=colorNames[index];b.setAttribute('aria-label',colorNames[index]);b.addEventListener('click',()=>previewColor(color));$('colorPalette').append(b);
}
$('tabColor').addEventListener('click',()=>{previewColor(activePage().color);colorDialog.showModal();});
customColor.addEventListener('input',()=>previewColor(customColor.value));
$('cancelColor').addEventListener('click',()=>colorDialog.close());
$('colorForm').addEventListener('submit',e=>{e.preventDefault();if(validColor(customColor.value)){activePage().color=customColor.value;save();}colorDialog.close();});
// A preview is kept outside notes so it cannot be saved or exported as text.
const linkPreview = $('linkPreview'), previewURL = $('previewURL'), linkHint = $('linkPreviewHint');
let previewAnchor = null, previewTimer = null;
function noteLink(node) {
  const a = (node?.nodeType === Node.ELEMENT_NODE ? node : node?.parentElement)?.closest('a[href]');
  return a && notes.contains(a) && validNoteURL(a.getAttribute('href') || '') ? a : null;
}
function cancelPreviewHide() { clearTimeout(previewTimer); previewTimer = null; }
function hideLinkPreview() {
  cancelPreviewHide(); previewAnchor = null; linkPreview.hidden = true; previewURL.removeAttribute('href');
}
function schedulePreviewHide() { cancelPreviewHide(); previewTimer = setTimeout(hideLinkPreview, 250); }
function positionLinkPreview() {
  if (!previewAnchor || linkPreview.hidden) return;
  if (!notes.contains(previewAnchor)) { hideLinkPreview(); return; }
  const r = previewAnchor.getBoundingClientRect();
  if (r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth) { hideLinkPreview(); return; }
  const w = linkPreview.offsetWidth, h = linkPreview.offsetHeight;
  const top = r.bottom + 5 + h <= innerHeight - 8 ? r.bottom + 5 : r.top - h - 5;
  linkPreview.style.left = Math.max(8, Math.min(r.left, innerWidth - w - 8)) + 'px';
  linkPreview.style.top = Math.max(8, Math.min(top, innerHeight - h - 8)) + 'px';
}
function showLinkPreview(a, touch = false) {
  if (!a) return;
  cancelPreviewHide(); previewAnchor = a;
  const url = a.getAttribute('href');
  const internal=!!parseNotebookLink(url), target=internal?notebookLinkTarget(url):null;
  previewURL.textContent=internal?(target?notebookTargetLabel(target.tab,target.index):'Page no longer available'):url;
  previewURL.setAttribute('href',url);
  linkHint.textContent=internal&&!target?'The linked tab or page was deleted or is not in this notepad.':
    touch?(internal?'Tap to open this page':'Tap the address to follow link'):
    (/Mac|iPhone|iPad/.test(navigator.platform)?'⌘+Click to follow link':'Ctrl+Click to follow link');
  linkPreview.hidden = false; positionLinkPreview();
}
async function followNoteLink(a) {
  if (!a) return;
  const url = a.getAttribute('href');
  if(parseNotebookLink(url)){
    let target=notebookLinkTarget(url);
    if(!target&&lowMemory){
      const ref=parseNotebookLink(url),tab=pages.find(p=>p.id===ref.tabId);
      if(tab)for(let i=0;i<tab.sheets.length;i++)if(store.isRef(tab.sheets[i])){
        try{const sh=await store.readSheet(tab.sheets[i]);if(sh.linkId===ref.sheetId){tab.sheets[i].linkId=sh.linkId;tab.sheets[i].heading=sh.heading;target={tab,index:i,sheet:tab.sheets[i]};break;}}catch{}
      }
    }
    if(!target){alert('This linked page is no longer available in this notepad.');return;}
    if(target.tab!==activePage()||target.index!==target.tab.sheetIndex){
      snapshotPage();
      target.tab.sheetIndex=target.index;
      loadPage(target.tab);
    }
    hideLinkPreview();
    notebook.scrollIntoView({block:'start',inline:'nearest'});
    return;
  }
  if (!validURL(url)) return;
  window.open(url, '_blank', 'noopener,noreferrer');
}
notes.addEventListener('pointerover', e => {
  if (e.pointerType === 'touch') return;
  const a = noteLink(e.target);
  if (a) showLinkPreview(a);
});
notes.addEventListener('pointerout', e => {
  if (e.pointerType === 'touch') return;
  const a = noteLink(e.target);
  if (a && a === previewAnchor && !a.contains(e.relatedTarget) && !linkPreview.contains(e.relatedTarget)) schedulePreviewHide();
});
linkPreview.addEventListener('pointerenter', cancelPreviewHide);
linkPreview.addEventListener('pointerleave', e => { if (!previewAnchor?.contains(e.relatedTarget)) schedulePreviewHide(); });
let touchLink = false;
notes.addEventListener('pointerdown', e => { touchLink = e.pointerType === 'touch' || e.pointerType === 'pen'; });
notes.addEventListener('click', e => {
  const a = noteLink(e.target); if (!a) return;
  e.preventDefault(); // Ordinary clicks remain available for editing.
  if (e.ctrlKey || e.metaKey) { followNoteLink(a); hideLinkPreview(); }
  else showLinkPreview(a, touchLink);
});
notes.addEventListener('keydown', e => {
  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
    const a = noteLink(window.getSelection()?.anchorNode);
    if (a) { e.preventDefault(); followNoteLink(a); hideLinkPreview(); }
  } else hideLinkPreview();
});
notes.addEventListener('input', hideLinkPreview);
document.addEventListener('pointerdown', e => { if (!linkPreview.contains(e.target) && !noteLink(e.target)) hideLinkPreview(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') hideLinkPreview(); });
$('editNoteLink').addEventListener('click',()=>{
  const anchor=previewAnchor;
  if(anchor&&notes.contains(anchor))openDialog('link',anchor);
});
previewURL.addEventListener('click', e => {
  if(parseNotebookLink(previewURL.getAttribute('href'))){
    e.preventDefault();followNoteLink(previewAnchor);hideLinkPreview();return;
  }
  setTimeout(hideLinkPreview, 0);
});
for(const el of [notes,previewURL])el.addEventListener('auxclick',e=>{
  const a=el===notes?noteLink(e.target):previewAnchor;
  if(a&&parseNotebookLink(a.getAttribute('href'))){e.preventDefault();if(e.button===1){followNoteLink(a);hideLinkPreview();}}
});
linkPreview.addEventListener('focusin', cancelPreviewHide);
linkPreview.addEventListener('focusout', schedulePreviewHide);
window.addEventListener('resize', positionLinkPreview);
window.addEventListener('scroll', positionLinkPreview, {capture:true, passive:true});
// Page management: every tab remembers its own current page.
$('addPage').addEventListener('click',()=>{const tab=activePage();snapshotPage();tab.sheets.push({heading:'',html:''});tab.sheetIndex=tab.sheets.length-1;loadPage(tab);heading.focus({preventScroll:true});});
$('deletePage').addEventListener('click',()=>{const tab=activePage();if(tab.sheets.length<=1||!confirm(`Delete page ${tab.sheetIndex+1} of this tab? This cannot be undone.`))return;tab.sheets.splice(tab.sheetIndex,1);tab.sheetIndex=Math.min(tab.sheetIndex,tab.sheets.length-1);loadPage(tab);});
$('prevPage').addEventListener('click',()=>movePage(activePage().sheetIndex-1));
$('nextPage').addEventListener('click',()=>movePage(activePage().sheetIndex+1));
// Local images: display width and optional file compression are separate.
const imageFile=$('imageFile'), imageDialog=$('imageDialog'), imagePreview=$('imageSizePreview');
const IMAGE_LIMIT=10*1024*1024;
let imageTarget=null, selectedImage=null, imageDraft=null, imageBusy=false, chosenImageAlignment='left',chosenImagePlacement='block',imagePickerKey='';
function refreshPageImagePicker(){
  const picker=$('pageImageSelect'),images=[...notes.querySelectorAll('img')];
  const labels=images.map((img,i)=>`${i+1}. ${(img.alt||'Image').slice(0,70)}${imagePlacement(img)==='behind'?' (behind text)':''}`);
  const key=JSON.stringify(labels);
  if(imagePickerKey!==key||picker.options.length!==images.length+1){
    imagePickerKey=key;picker.replaceChildren(new Option('Choose image or drawing',''));
    labels.forEach((label,i)=>picker.add(new Option(label,String(i))));
  }
  const value=selectedImage&&images.includes(selectedImage)?String(images.indexOf(selectedImage)):'';
  if(picker.value!==value)picker.value=value;
  if(picker.disabled!==!images.length)picker.disabled=!images.length;
}
$('pageImageSelect').addEventListener('change',e=>{
  if(e.target.value==='')return;
  const img=[...notes.querySelectorAll('img')][Number(e.target.value)];
  if(img){selectNotebookImage(img);img.scrollIntoView({block:'nearest',inline:'nearest'});}
});
// Fit an image into the genuinely unused area alongside the chosen line.
// Never insert spacers, float text, or push an adjacent table aside.
function besideSlot(rects,area,y,side,wanted,ratio){
  const gap=7,minimum=Math.min(24,Math.max(4,wanted)),left=area.left,right=area.right,bottom=area.bottom;
  const max=Math.min(wanted,right-left,Math.max(0,bottom-y)*ratio);
  const fit=width=>{
    const height=width/ratio;
    const blockers=rects.filter(r=>r.bottom>y-1&&r.top<y+height+1);
    const start=side==='beside-right'?Math.max(left,...blockers.map(r=>r.right+gap)):left;
    const end=side==='beside-left'?Math.min(right,...blockers.map(r=>r.left-gap)):right;
    return end-start>=width?{x:side==='beside-left'?end-width:start,y,width,height}:null;
  };
  if(max<minimum)return null;
  let best=fit(minimum);if(!best)return null;
  const full=fit(max);if(full)return full;
  let low=minimum,high=max;
  // The occupied vertical band grows monotonically with width.
  for(let n=0;n<12;n++){
    const mid=(low+high)/2,slot=fit(mid);
    if(slot){best=slot;low=mid;}else high=mid;
  }
  return best;
}
function nextTextSlot(rects,area,x,y,wanted,ratio,side='right'){
  // Text and table occupancy must not reduce the requested artwork size.
  // If the text anchor is too close to an edge, slide the full-size overlay
  // inward. Only the physical paper dimensions constrain the image.
  const width=Math.min(wanted,area.right-area.left,area.bottom*ratio);
  if(width<=0)return null;
  const height=width/ratio,gap=4,desired=side==='left'?x-gap-width:x+gap;
  return {x:Math.max(area.left,Math.min(area.right-width,desired)),y:Math.max(0,Math.min(area.bottom-height,y)),width,height};
}
function artworkTextOffset(range,after=false){
  if(!inNotes(range))return null;
  try{const r=document.createRange();r.selectNodeContents(notes);r.setEnd(after?range.endContainer:range.startContainer,after?range.endOffset:range.startOffset);return Math.min(10000000,r.toString().length);}catch{return null;}
}
function artworkRangeAtOffset(offset){
  if(offset===null)return null;
  const walker=document.createTreeWalker(notes,NodeFilter.SHOW_TEXT);let n,total=0;
  while((n=walker.nextNode())){
    if(total+n.length>=offset){const r=document.createRange();r.setStart(n,Math.max(0,offset-total));r.collapse(true);return r;}
    total+=n.length;
  }
  return null;
}
// Store both selection endpoints even when the image is aligned to the page.
// The same selected words can then be used again when the user switches back.
function rememberImageTextRange(img,range){
  const start=artworkTextOffset(range),end=artworkTextOffset(range,true);
  if(start!==null&&end!==null){img.dataset.imageAnchorStart=String(start);img.dataset.imageAnchorEnd=String(end);}
}
function rememberedImageRange(img){
  const old=imageNumber(img,'data-image-anchor',10000000);
  const start=artworkRangeAtOffset(imageNumber(img,'data-image-anchor-start',10000000)??old);
  const end=artworkRangeAtOffset(imageNumber(img,'data-image-anchor-end',10000000)??old);
  if(start&&end){try{start.setEnd(end.endContainer,end.endOffset);}catch{}}
  return start||end;
}
function besideGeometry(img,range,alignment,ratio,preferredTop=null,requestedWidth=null){
  const root=notes.getBoundingClientRect(),rects=[];
  if(!root.width||!root.height)return null;
  const add=r=>{if(r.width>0&&r.height>0)rects.push({left:r.left-root.left,right:r.right-root.left,top:r.top-root.top,bottom:r.bottom-root.top});};
  if(!nextAlignment(alignment)){
  const walker=document.createTreeWalker(notes,NodeFilter.SHOW_TEXT);let node;
  while((node=walker.nextNode())){
    if(!node.data.trim()||node.parentElement?.closest('table'))continue;
    const r=document.createRange();
    r.selectNodeContents(node);for(const b of r.getClientRects())add(b);
  }
  for(const t of notes.querySelectorAll('table,img'))if(t!==img)add(t.getBoundingClientRect());
  }
  const line=inNotes(range)?range.cloneRange():null;
  if(line)line.collapse(alignment!=='next-text');
  let lineRect=line?.getBoundingClientRect();
  if(nextAlignment(alignment)&&!lineRect?.height&&inNotes(range)){
    const boxes=range.getClientRects();lineRect=boxes.length?boxes[alignment==='next-text-left'?0:boxes.length-1]:lineRect;
  }
  const y=Math.max(0,Math.min(root.height-1,lineRect?.height?lineRect.top-root.top:preferredTop??0));
  // Keep a small margin on each edge. Legacy beside-line placements use
  // occupied rectangles; exact next-to-text placements keep their size.
  const margins=getComputedStyle(notes),left=Math.min(root.width/2,parseFloat(margins.paddingLeft)||0),right=Math.max(left,root.width-(parseFloat(margins.paddingRight)||0));
  const area={left,right,bottom:root.height};
  const wanted=root.width*(requestedWidth??imageWidth(img)??25)*notebookViewScale()/100,aspect=Math.max(.05,Math.min(100,ratio||1));
  const existingX=imageNumber(img,'data-image-x',100);
  const anchor=lineRect?.height?(alignment==='next-text-left'?lineRect.left:lineRect.right)-root.left:existingX!==null?(existingX/100*root.width+(alignment==='next-text-left'?wanted+4:-4)):alignment==='next-text-left'?area.left:area.right;
  const slot=nextAlignment(alignment)?nextTextSlot(rects,area,anchor,y,wanted,aspect,alignment==='next-text-left'?'left':'right'):besideSlot(rects,area,y,alignment,wanted,aspect);
  if(!slot)return null;
  return {top:Math.round(slot.y),x:Math.round(slot.x/root.width*10000)/100,fit:Math.floor(slot.width/root.width*10000)/100};
}
function storeBesideGeometry(img,slot,range,ratio){
  img.setAttribute('data-image-top',String(slot.top));
  img.setAttribute('data-image-x',String(slot.x));
  img.setAttribute('data-image-fit',String(slot.fit));
  img.setAttribute('data-image-ratio',String(Math.max(.05,Math.min(100,ratio||1))));
  rememberImageTextRange(img,range);
  const anchor=artworkTextOffset(range,imageAlignment(img)==='next-text');
  if(anchor!==null)img.setAttribute('data-image-anchor',String(anchor));
  applyImagePlacementStyle(img);
}
function refreshBesideArtwork(){
  for(const img of notes.querySelectorAll(':scope > img[data-image-x]')){
    if(!besideAlignment(imageAlignment(img)))continue;
    const ratio=imageNumber(img,'data-image-ratio',100)||img.naturalWidth/Math.max(1,img.naturalHeight)||1;
    let range=rememberedImageRange(img);
    if(range?.collapsed){
      const step=parseFloat(getComputedStyle(notes).lineHeight)||32;
      if(imagePaperRow(range)!==Math.max(0,Math.floor((fixedImageTop(img)??0)/step)))range=null;
    }
    const slot=besideGeometry(img,range,imageAlignment(img),ratio,fixedImageTop(img));
    applyImagePlacementStyle(img);
    if(slot){
      img.style.left=slot.x+'%';img.style.maxWidth=nextAlignment(imageAlignment(img))?slot.fit+'%':'min('+slot.fit+'%, var(--notebook-content-width,100%))';
      img.style.top='min('+slot.top+'px, max(0px, calc(100% - 4px)))';
      img.style.maxHeight='max(1px, calc(100% - min('+slot.top+'px, max(0px, calc(100% - 4px)))))';
    }else{
      // A narrower phone may not have the original blank margin. Keep the
      // image behind text, inside the paper, instead of shifting text.
      img.style.zIndex='-1';
    }
  }
}
// Regular alignment uses the actual writing-area edges, not text-anchor
// geometry. Recalculate after page resize, reload, and image-size changes.
function refreshPageAlignedArtwork(){
  const root=notes.getBoundingClientRect();
  if(!root.width||!root.height)return;
  const cs=getComputedStyle(notes),left=parseFloat(cs.paddingLeft)||0,right=parseFloat(cs.paddingRight)||0,available=Math.max(1,root.width-left-right);
  for(const img of notes.querySelectorAll(':scope > img[data-image-top]')){
    const alignment=imageAlignment(img);
    if(!pageAlignment(alignment)||!['front','behind'].includes(imagePlacement(img)))continue;
    applyImagePlacementStyle(img);
    const ratio=img.naturalWidth/Math.max(1,img.naturalHeight);
    // Do not leave an image cropped off the writing area, even at 100%.
    img.style.maxWidth=Math.min(available,ratio>0?root.height*ratio:available)+'px';
    img.style.maxHeight=root.height+'px';
    const height=Math.min(root.height,img.offsetHeight||0);
    const top=Math.max(0,Math.min(fixedImageTop(img),root.height-height));
    img.style.top=top+'px';
    if(alignment==='left'){img.style.left=left+'px';img.style.right='auto';}
    else if(alignment==='center'){img.style.left=(left+available/2)+'px';img.style.right='auto';}
    else{img.style.left='auto';img.style.right=right+'px';}
    paintArtworkRotation(img);
  }
}
// Flowing images live in the editable document, so their real size reserves
// space for the image and automatically pushes subsequent text downward.
function flowImageAnchor(img,preferred=null){
  const remembered=rememberedImageRange(img);
  // Character counts do not distinguish blank paragraphs. Keep an existing
  // flowing picture at its own DOM location unless real text was selected.
  if(remembered&&inNotes(remembered)&&!remembered.collapsed)return remembered;
  if(fixedImageTop(img)===null&&notes.contains(img)){
    const r=document.createRange();r.setStartBefore(img);r.collapse(true);return r;
  }
  // Older overlays may lack an anchor. Find the nearest existing line by
  // its saved page position rather than inserting the picture at page end.
  const top=notes.getBoundingClientRect().top+(fixedImageTop(img)??0);
  const candidates=[...notes.childNodes].filter(n=>n!==img&&!(n.nodeType===1&&n.matches('img[data-image-top]')));
  let best=null,distance=Infinity;
  for(const n of candidates){
    const r=document.createRange();r.selectNode(n);const b=r.getBoundingClientRect();
    if(!b.height)continue;
    const d=Math.abs(b.top-top);if(d<distance){best=n;distance=d;}
  }
  if(best){const r=document.createRange();r.setStartBefore(best);r.collapse(true);return r;}
  if(inNotes(preferred))return preferred.cloneRange();
  const r=document.createRange();r.selectNodeContents(notes);r.collapse(false);return r;
}
function detachFlowImage(img){
  const parent=img.parentElement;
  if(parent&&parent!==notes&&parent.matches('div,p')&&parent.childNodes.length===1)parent.remove();
  else img.remove();
  if(parent?.matches('td,th')&&!parent.childNodes.length)parent.append(document.createElement('br'));
}
// Resolve a physical line only while placing the caret on the paper,
// or migrating a legacy overlay. New image insertion uses the frozen caret.
function imagePaperRow(range){
  if(!inNotes(range))return 0;
  const root=notes.getBoundingClientRect(),step=parseFloat(getComputedStyle(notes).lineHeight)||32;
  const r=range.cloneRange();r.collapse(true);
  let box=r.getBoundingClientRect();
  if(!box.height&&r.startContainer.nodeType===1){
    const n=r.startContainer;
    if(n===notes){
      const child=n.childNodes[r.startOffset];
      if(child){const q=document.createRange();q.selectNode(child);box=q.getBoundingClientRect();}
      else {const tail=[...notes.children].reverse().find(el=>!el.matches('img[data-image-top]'));if(tail){return Math.max(0,Math.min(1000,Math.round((tail.getBoundingClientRect().bottom-root.top)/step)));}}
    }else box=n.getBoundingClientRect();
  }
  return box.height?Math.max(0,Math.min(1000,Math.floor((box.top+Math.min(step,box.height)/2-root.top)/step))):0;
}
function imageRowFromBox(box,root,step){
  return box&&box.height>0?Math.max(0,Math.floor((box.top+Math.min(step,box.height)/2-root.top)/step)):-1;
}
function rangeAtImagePaperRow(row,preferred=null){
  if(!Number.isInteger(row)||row<0||row>1000)return null;
  // Clicking a table cell intentionally keeps the image in that cell.
  if(inNotes(preferred)&&imagePaperRow(preferred)===row&&cellAt(preferred.startContainer))return preferred.cloneRange();
  const root=notes.getBoundingClientRect(),step=parseFloat(getComputedStyle(notes).lineHeight)||32;
  const at=(node,offset=0)=>{const r=document.createRange();r.setStart(node,offset);r.collapse(true);return r;};
  for(const child of notes.children){
    if(plainBlankPaperLine(child)&&imageRowFromBox(child.getBoundingClientRect(),root,step)===row)return at(child);
  }
  // Find the beginning of the rendered line, including lines that wrap in a
  // single paragraph. Searching character rectangles avoids dialog hit-testing.
  const walker=document.createTreeWalker(notes,NodeFilter.SHOW_TEXT|NodeFilter.SHOW_ELEMENT);
  let node;
  while((node=walker.nextNode())){
    if(cellAt(node)&&!cellAt(preferred?.startContainer))continue;
    if(node.nodeType===1){
      if(node.tagName==='BR'&&imageRowFromBox(node.getBoundingClientRect(),root,step)===row){
        const r=document.createRange();r.setStartBefore(node);r.collapse(true);return r;
      }
      continue;
    }
    if(!node.length)continue;
    const measure=document.createRange();measure.selectNodeContents(node);
    const rects=[...measure.getClientRects()];
    if(!rects.some(box=>imageRowFromBox(box,root,step)===row))continue;
    let low=0,high=node.length-1;
    while(low<high){
      const mid=(low+high)>>1;measure.setStart(node,mid);measure.setEnd(node,mid+1);
      const y=imageRowFromBox(measure.getBoundingClientRect(),root,step);
      if(y>=row)high=mid;else low=mid+1;
    }
    measure.setStart(node,low);measure.setEnd(node,low+1);
    if(imageRowFromBox(measure.getBoundingClientRect(),root,step)===row)return at(node,low);
  }
  // A clicked empty region is a real paper line even if no paragraph exists.
  // Materialize only the missing blank lines, and undo the probe on failure.
  const created=[];let line=tableBlankLine();notes.append(line);created.push(line);
  let current=Math.round((line.getBoundingClientRect().top-root.top)/step);
  while(current<row&&created.length<=1000){
    line=tableBlankLine();notes.append(line);created.push(line);
    const next=Math.round((line.getBoundingClientRect().top-root.top)/step);
    if(next<=current){created.forEach(el=>el.remove());return null;}
    current=next;
  }
  if(current!==row){created.forEach(el=>el.remove());return null;}
  return at(line);
}
function insertFlowImage(img,range,placement=imagePlacement(img),alignment=imageAlignment(img)){
  if(!inNotes(range))return null;
  const r=range.cloneRange();
  for(const attr of ['data-image-anchor','data-image-anchor-start','data-image-anchor-end'])img.removeAttribute(attr);
  rememberImageTextRange(img,r);
  r.collapse(placement==='block'||alignment==='next-text-left'||alignment==='beside-left');
  let caret;
  if(placement==='block'){
    const wrapper=document.createElement('div');wrapper.append(img);
    const n=r.startContainer,entry=n.nodeType===1?n:n.parentElement;
    const cell=entry?.closest('td,th'),list=entry?.closest('li');
    if((cell&&notes.contains(cell))||(list&&notes.contains(list))){
      r.insertNode(img); // existing table/list structure and words are retained
      caret=document.createRange();caret.setStartAfter(img);
    }else{
      let anchor=n;
      while(anchor&&anchor!==notes&&anchor.parentNode!==notes)anchor=anchor.parentNode;
      if(n===notes){const at=notes.childNodes[r.startOffset];if(plainBlankPaperLine(at))at.replaceWith(wrapper);else notes.insertBefore(wrapper,at||null);}
      else if(anchor?.parentNode===notes){
        if(plainBlankPaperLine(anchor))anchor.replaceWith(wrapper);
        else if(anchor.nodeType===3&&n===anchor){
          if(r.startOffset===0)notes.insertBefore(wrapper,anchor);
          else if(r.startOffset===anchor.length)anchor.after(wrapper);
          else{const tail=anchor.splitText(r.startOffset);notes.insertBefore(wrapper,tail);}
        }else if(anchor.nodeType===1){
          // Split ANY enclosing root element at the exact cursor, including
          // rich-text spans that may cover several wrapped notebook lines.
          // Preserve the prefix, including its line breaks and formatting.
          const prefix=document.createRange();prefix.selectNodeContents(anchor);prefix.setEnd(r.startContainer,r.startOffset);
          const hasPrefix=prefix.toString().length>0||!!prefix.cloneContents().querySelector('br,img,table,ul,ol');
          if(!hasPrefix)notes.insertBefore(wrapper,anchor);
          else{
            const tailRange=document.createRange();tailRange.selectNodeContents(anchor);tailRange.setStart(r.startContainer,r.startOffset);
            const tail=anchor.cloneNode(false);tail.append(tailRange.extractContents());
            anchor.after(wrapper);if(tail.textContent.length||tail.querySelector('br,img,table,ul,ol'))wrapper.after(tail);
          }
        }else notes.insertBefore(wrapper,anchor);
      }else notes.append(wrapper);
      caret=document.createRange();
      let next=wrapper.nextSibling;
      // A root-boundary caret can be rendered in the previous image's box.
      // Give it an actual editable paragraph (or the following text node).
      if(next?.nodeType===3){caret.setStart(next,0);}
      else if(next?.nodeType===1&&!next.matches('img,table,ul,ol,br')&&!next.querySelector('img,table,ul,ol')){
        caret.selectNodeContents(next);
      }else{
        const blank=tableBlankLine();wrapper.after(blank);caret.selectNodeContents(blank);
      }
      caret.collapse(true);
    }
  }else{
    r.insertNode(img);
    // A terminal inline image needs a legal caret stop after it. A BR is
    // an editable line-end, not an invisible character in the saved text.
    if(placement==='inline'&&!img.nextSibling)img.parentNode.append(document.createElement('br'));
    caret=document.createRange();caret.setStartAfter(img);
  }
  caret.collapse(true);return caret;
}
function convertImageToFlow(img,placement=flowPlacementForAlignment(imageAlignment(img)),alignment=imageAlignment(img),preferred=null){
  let r=flowImageAnchor(img,preferred);
  const oldFixed=fixedImageTop(img)!==null;
  if(placement==='block'&&oldFixed){
    const row=Math.max(0,Math.min(1000,Math.round(fixedImageTop(img)/(parseFloat(getComputedStyle(notes).lineHeight)||32)))),resolved=rangeAtImagePaperRow(row,r);
    if(resolved)r=resolved;
  }
  detachFlowImage(img);
  setImageAlignment(img,alignment==='free'?'left':alignment||'left');
  setImagePlacement(img,placement);
  return insertFlowImage(img,r,placement,imageAlignment(img));
}
function placeImageAtRange(img,range,ratio=1){
  const placement=imagePlacement(img),alignment=imageAlignment(img);
  // All new flow and overlay images use the exact caret/selection supplied
  // by the caller. Never substitute the nearest visual row or page end.
  if(!inNotes(range))return false;
  if(['front','behind'].includes(placement)){
    const rootRect=notes.getBoundingClientRect(),r=inNotes(range)?range.cloneRange():null;
    // Measure the selected line before insertion. Do not modify the range,
    // split a text node, create a paragraph, or insert into a table cell.
    if(r)r.collapse(true);
    const line=r?.getBoundingClientRect(),target=line&&line.height>0?line.top-rootRect.top:imagePaperRow(range)*(parseFloat(getComputedStyle(notes).lineHeight)||32);
    img.setAttribute('data-image-top',String(Math.max(0,Math.min(1000000,Math.round(target)))));
    if(imageWidth(img)===null)img.style.width='25%';
    for(const attr of ['data-image-anchor','data-image-anchor-start','data-image-anchor-end'])img.removeAttribute(attr);
    rememberImageTextRange(img,range);
    if(besideAlignment(imageAlignment(img))){
      const slot=besideGeometry(img,range,imageAlignment(img),ratio,target);
      if(!slot)return false;
      storeBesideGeometry(img,slot,range,ratio);
    }
    setImagePlacement(img,imagePlacement(img),nextImageLayer(imagePlacement(img)));
    clearTableSelection();selectImage(null);closeTableMenu();
    notes.append(img);artworkChanged();selectImage(img);return true;
  }
  clearTableSelection();selectImage(null);closeTableMenu();
  const r=insertFlowImage(img,range);if(!r)return false;
  notes.focus({preventScroll:true});const selection=window.getSelection();selection.removeAllRanges();selection.addRange(r);savedRange=r.cloneRange();activeCell=cellAt(r.startContainer);
  changed();img.scrollIntoView({block:'nearest',inline:'nearest'});return true;
}
// Move an isolated, old-style image block beside the nearest text when its
// wrapping/layer mode changes. Never remove words, tables, or another image.
function moveImageBesideText(img,placement){
  if(placement==='block'||fixedImageTop(img)!==null)return;
  const wrapper=img.parentElement;
  if(wrapper===notes||wrapper.parentElement!==notes||!wrapper.matches('div,p')||wrapper.childNodes.length!==1)return;
  function adjacent(direction){
    let n=wrapper[direction];
    while(n){
      if(n.nodeType===3){if(n.textContent.trim())return n;}
      else if(n.nodeType===1){
        if(n.matches('table,ul,ol')||n.querySelector('img,table'))return null;
        if(n.textContent.trim())return n.matches('div,p,h1,h2,h3,h4,h5,h6,blockquote')?n:null;
      }
      n=n[direction];
    }
    return null;
  }
  const next=adjacent('nextSibling'),previous=adjacent('previousSibling');
  if(next){
    if(next.nodeType===3)next.before(img);else next.prepend(img);
  }else if(previous){
    if(previous.nodeType===3){if(placement==='inline')previous.after(img);else previous.before(img);}
    else if(placement==='inline')previous.append(img);else previous.prepend(img);
  }else return;
  wrapper.remove();
}
function changeSelectedImageLayer(placement){
  const img=selectedImage;
  if(!img||!notes.contains(img)||!storageReady||syncApplying||externalChange||deletedHere)return;
  const wasFlow=!overlayPlacement(imagePlacement(img))||fixedImageTop(img)===null;
  if(wasFlow){
    const range=flowImageAnchor(img),ratio=img.naturalWidth/Math.max(1,img.naturalHeight)||1;
    const top=Math.max(0,Math.round(img.getBoundingClientRect().top-notes.getBoundingClientRect().top));
    rememberImageTextRange(img,range);
    detachFlowImage(img);notes.append(img);img.dataset.imageTop=String(top);
    if(besideAlignment(imageAlignment(img))){
      const slot=besideGeometry(img,range,imageAlignment(img),ratio,top);
      if(slot)storeBesideGeometry(img,slot,range,ratio);
    }
  }
  setImagePlacement(img,placement,nextImageLayer(placement));img.dataset.imageOverlayExplicit='1';
  if(wasFlow)changed();else artworkChanged();selectNotebookImage(img);
}
function rotateSelectedImage(value,relative=false){
  const img=selectedImage;
  if(!img||!notes.contains(img)||!storageReady||syncApplying||externalChange||deletedHere)return;
  if(!Number.isFinite(Number(value)))return;
  setImageRotation(img,relative?imageRotation(img)+Number(value):Number(value));
  artworkChanged();selectNotebookImage(img);
}
function selectImage(img){
  if(selectedImage)selectedImage.classList.remove('image-selected');
  selectedImage=img&&notes.contains(img)?img:null;
  if(selectedImage){globalThis.NotebookHeaderMedia?.selectAt(-1);selectedImage.classList.add('image-selected');}
  $('resizeImage').disabled=!selectedImage;
  $('imageRotationControls').hidden=!selectedImage;
  $('moveBodyArtwork').disabled=!selectedImage;
  $('resizeBodyArtwork').disabled=!selectedImage;
  $('imageRotationAngle').value=selectedImage?imageRotation(selectedImage):0;
  refreshPageImagePicker();
  refreshSelectionActions();
  globalThis.NotebookCaret?.refresh();
}
notes.addEventListener('click',e=>{if(e.target.tagName==='IMG')selectNotebookImage(e.target);else selectImage(null);});
notes.addEventListener('input',()=>{if(selectedImage&&!notes.contains(selectedImage))selectImage(null);});
heading.addEventListener('focus',()=>selectImage(null));
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!imageDialog.open)selectImage(null);});
notes.addEventListener('dblclick',e=>{if(e.target.tagName==='IMG'){selectImage(e.target);openResizeImage();}});
function readImage(file){return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(file);});}
function sourceBytes(src){const data=src.slice(src.indexOf(',')+1);return Math.floor(data.length*3/4)-(data.endsWith('==')?2:data.endsWith('=')?1:0);}
function prettyBytes(n){return n>=1024*1024?`${(n/(1024*1024)).toFixed(2)} MB`:`${Math.max(1,Math.round(n/1024))} KB`;}
function chosenWidth(){const v=$('imageSizeSelect').value;return v==='original'?null:v==='custom'?Number($('customImageWidth').value):Number(v);}
function refreshImageDialog(){
  if(!imageDraft)return;
  for(const option of $('imagePlacement').options){option.disabled=false;option.hidden=false;}
  const header=!!imageDraft.header,max=100,min=header?5:1;
  for(const option of $('imageSizeSelect').options)option.disabled=header&&option.value==='original';
  $('customImageWidth').min=String(min);$('customImageWidth').max=String(max);
  if(header&&(chosenWidth()===null||chosenWidth()>max)){
    $('imageSizeSelect').value='custom';$('customImageWidth').value=String(Math.min(max,25));
  }
  const width=chosenWidth(), isCustom=$('imageSizeSelect').value==='custom';
  $('customImageWidthLabel').hidden=!isCustom; $('customImageWidth').required=isCustom;
  const valid=(!header&&width===null)||(Number.isInteger(width)&&width>=min&&width<=max);
  imagePreview.style.width=width===null?'auto':(valid?width:50)+'%';
  imagePreview.parentElement.style.justifyContent=({left:'flex-start',center:'center',right:'flex-end','beside-left':'flex-start','beside-right':'flex-end','next-text':'flex-end','next-text-left':'flex-start',free:'center'})[chosenImageAlignment];
  imagePreview.style.objectPosition=(chosenImageAlignment==='next-text'?'right':chosenImageAlignment==='next-text-left'?'left':chosenImageAlignment==='free'?'center':chosenImageAlignment.replace('beside-',''))+' center';
  // The two groups are always available for body images. Each is an
  // alternative positioning mode; neither control changes the text alignment.
  const canAlign=!header;
  for(const b of document.querySelectorAll('#imageAlignOptions button,#imageBesideChoices button')){b.setAttribute('aria-pressed',String(b.dataset.imageAlignChoice===chosenImageAlignment));b.hidden=false;b.disabled=imageBusy||header;}
  $('imageAlignOptions').hidden=!canAlign;$('imageAlignLabel').hidden=!canAlign;
  $('imageBesideChoices').hidden=!canAlign;$('imageBesideLabel').hidden=!canAlign;
  $('imagePlacement').hidden=header;$('bodyImagePlacementLabel').hidden=header;
  $('imagePlacement').disabled=imageBusy||header;
  $('headerImagePlacement').hidden=!header;$('headerImagePlacementLabel').hidden=!header;
  $('headerImagePlacement').disabled=imageBusy||!header;
  const hints={block:'The image gets its own line. Enlarging it automatically pushes the text below it down.',inline:'The image stays beside the selected words when it fits. Enlarging it pushes text down instead of overlapping it.', 'wrap-left':'Text flows to the right of the image.', 'wrap-right':'Text flows to the left of the image.', front:'Place the image over the page without moving text or tables.', behind:'Place behind text without moving it. Select the image again from Notebook tools.'};
  $('imagePlacementHint').textContent=header?'Keep the chosen width (5–100% of paper). Artwork can overlap the title and notes without shifting them.':overlayPlacement(chosenImagePlacement)&&nextAlignment(chosenImageAlignment)?'Place immediately '+(chosenImageAlignment==='next-text-left'?'before':'after')+' the selected words or caret. Keeps the chosen size. May overlap text or tables without moving them.':overlayPlacement(chosenImagePlacement)&&besideAlignment(chosenImageAlignment)?'Fits into unused space without moving words or tables.':pageAlignment(chosenImageAlignment)&&['front','behind'].includes(chosenImagePlacement)?'Align to the '+(chosenImageAlignment==='center'?'center of the paper':chosenImageAlignment+' edge of the writing area')+' without moving text.':hints[chosenImagePlacement];
  const bytes=imageDraft.bytes, tooBig=bytes>IMAGE_LIMIT;
  $('imageDetails').textContent=`${imageDraft.pixelWidth} × ${imageDraft.pixelHeight} px · ${prettyBytes(bytes)}`;
  $('imageCompression').hidden=imageDraft.mode==='resize'||!tooBig;
  const compressible=/^data:image\/(?:jpeg|png|bmp);/i.test(imageDraft.src);
  $('imageCompressionMessage').textContent='This file exceeds the 10 MiB limit.';
  $('imageCompressionHint').textContent=compressible?'Reduce resolution and compress to fit offline storage. This may reduce quality and flatten any animation.':'Choose a smaller file. GIF, WebP and AVIF are not compressed here to avoid removing animation.';
  $('compressImage').hidden=!compressible;
  $('compressImage').disabled=imageBusy;
  $('applyImageSize').disabled=imageBusy||!valid||(imageDraft.mode==='insert'&&tooBig);
  $('imageSizeSelect').disabled=imageBusy; $('customImageWidth').disabled=imageBusy;
}
function openImageSize(draft,width,alignment='left',placement='block'){
  hideLinkPreview(); closeTableMenu(); imageDraft=draft; imageBusy=false; chosenImageAlignment=alignment;chosenImagePlacement=placement;$('imagePlacement').value=placement;
  $('imageDialogTitle').textContent=draft.mode==='resize'?'Image size and layout':draft.header?'Add image to header':'Add image';
  $('headerImagePlacement').value=draft.header?'next':'right';
  $('applyImageSize').textContent=draft.mode==='resize'?'Apply changes':draft.header?'Insert in header':'Insert image';
  const value=width===null?'original':String(width);
  $('imageSizeSelect').value=['25','50','75','100','original'].includes(value)?value:'custom';
  $('customImageWidth').value=width??50;
  $('imageSizeError').hidden=true; imagePreview.src=draft.src;
  refreshImageDialog(); imageDialog.showModal();
}
function openResizeImage(){
  if(!selectedImage||!notes.contains(selectedImage))return;
  const img=selectedImage,src=img.getAttribute('src');
  openImageSize({mode:'resize',img,sheet:activeSheet(),range:inNotes(savedRange)?savedRange.cloneRange():null,src,bytes:sourceBytes(src),pixelWidth:img.naturalWidth,pixelHeight:img.naturalHeight},imageWidth(img),imageAlignment(img)||explicitAlignment(img.parentElement)||'left',legacyFlowResize(img)?flowPlacementForAlignment(imageAlignment(img)):imagePlacement(img));
}
$('resizeImage').addEventListener('click',openResizeImage);
$('imageLayoutSelection').addEventListener('click',openResizeImage);
for(const id of ['rotateImageLeft','rotateImageLeftSelection'])$(id).addEventListener('click',()=>rotateSelectedImage(-90,true));
for(const id of ['rotateImageRight','rotateImageRightSelection'])$(id).addEventListener('click',()=>rotateSelectedImage(90,true));
$('applyImageRotation').addEventListener('click',()=>rotateSelectedImage($('imageRotationAngle').value));
$('resetImageRotation').addEventListener('click',()=>rotateSelectedImage(0));
$('bringImageFront').addEventListener('click',()=>changeSelectedImageLayer('front'));
$('sendImageBack').addEventListener('click',()=>changeSelectedImageLayer('behind'));
$('imagePlacement').addEventListener('change',()=>{
  chosenImagePlacement=$('imagePlacement').value;
  if(chosenImagePlacement==='block'&&besideAlignment(chosenImageAlignment))chosenImageAlignment=chosenImageAlignment==='next-text-left'||chosenImageAlignment==='beside-left'?'left':'right';
  if(chosenImagePlacement==='inline'&&!besideAlignment(chosenImageAlignment))chosenImageAlignment='next-text';
  if(chosenImagePlacement==='wrap-left')chosenImageAlignment='left';
  if(chosenImagePlacement==='wrap-right')chosenImageAlignment='right';
  if(['wrap-left','wrap-right'].includes(chosenImagePlacement)&&(chosenWidth()===null||chosenWidth()>65)){
    $('imageSizeSelect').value='custom';$('customImageWidth').value='40';
  }
  refreshImageDialog();
});
for(const b of document.querySelectorAll('#imageAlignOptions button,#imageBesideChoices button'))b.addEventListener('click',()=>{
  chosenImageAlignment=b.dataset.imageAlignChoice;
  if(!overlayPlacement(chosenImagePlacement))chosenImagePlacement=flowPlacementForAlignment(chosenImageAlignment);
  $('imagePlacement').value=chosenImagePlacement;
  $('imageSizeError').hidden=true;
  refreshImageDialog();
});
$('headerImagePlacement').addEventListener('change',refreshImageDialog);
$('imageSizeSelect').addEventListener('change',refreshImageDialog);
$('customImageWidth').addEventListener('input',refreshImageDialog);
$('cancelImageSize').addEventListener('click',()=>imageDialog.close());
imageDialog.addEventListener('close',()=>{
  const draft=imageDraft;imageDraft=null;imageBusy=false;imagePreview.removeAttribute('src');
  if(draft?.mode==='insert')discardImageBookmark(draft,!draft.committed);
});
const imageCaretMessage='Place the blinking cursor on a notebook line before adding or pasting an image.';
let imageButtonPress=null;
for(const id of ['addImage','pasteImage']){
  $(id).addEventListener('pointerdown',e=>{
    if(e.isPrimary&&e.button===0)imageButtonPress={id,sheet:activeSheet(),target:imageCursorTarget()};
  },true);
}
function imageButtonTarget(id,e){
  const press=imageButtonPress;imageButtonPress=null;
  const target=e.detail!==0&&press?.id===id&&press.sheet===activeSheet()?press.target:imageCursorTarget();
  return pinImageTarget(target);
}
$('addImage').addEventListener('click',e=>{
  if(imageDialog.open)return;
  discardImageBookmark(imageTarget);
  imageTarget=imageButtonTarget('addImage',e);
  if(!imageTarget.header&&!imageTarget.bookmark){alert(imageCaretMessage);return;}
  imageFile.value='';imageFile.click();
});
imageFile.addEventListener('cancel',()=>{discardImageBookmark(imageTarget,true);imageTarget=null;});
notes.addEventListener('pointerdown',()=>{if(imageTarget&&!imageDialog.open){discardImageBookmark(imageTarget);imageTarget=null;}});
// Clipboard images use the same pinned caret and layout workflow as uploads.
const clipboardImageType = /^image\/(png|jpeg|gif|webp|bmp|avif)$/i;
let clipboardImagePending = false;
function pasteImageTarget(range=undefined){
  const target=pinImageTarget(imageCursorTarget(range));
  return Object.assign(target,{fromClipboard:true,selectedText:target.range&&!target.range.collapsed?target.range.toString():''});
}
function clipboardImageSource(html){
  if(!html)return null;
  const t=document.createElement('template');t.innerHTML=html;
  const img=t.content.querySelector('img[src]');
  return img?{src:img.getAttribute('src'),alt:img.getAttribute('alt')||'Pasted image'}:null;
}
async function prepareNotebookImage(file,target,alt='Pasted image'){
  if(!clipboardImageType.test(file.type))throw Error('Use a PNG, JPEG, GIF, WebP, BMP or AVIF image.');
  if(target.fromClipboard&&file.size>40*1024*1024)throw Error('This image is too large to open. Choose a smaller image.');
  const src=await readImage(file);if(!validImage(src))throw Error('Unsupported image data.');
  const probe=new Image();probe.src=src;await probe.decode();
  if(activeSheet()!==target.sheet)throw Error('The active page changed. Please paste or choose the image again.');
  if(!target.header&&!imageBookmarkRange(target.bookmark))throw Error(imageCaretMessage);
  if(document.querySelector('dialog[open]'))throw Error('Close the open dialog and try again.');
  openImageSize({mode:'insert',...target,src,bytes:file.size,alt,pixelWidth:probe.naturalWidth,pixelHeight:probe.naturalHeight},50,'left','block');
}
async function prepareClipboardImage(file,source,target){
  if(clipboardImagePending||imageDialog.open){discardImageBookmark(target);return;}
  clipboardImagePending=true;
  try{
    if(!file&&source){
      if(validImage(source.src)){
        if(sourceBytes(source.src)>40*1024*1024)throw Error('The copied image is too large.');
        file=await (await fetch(source.src)).blob();
      }else{
        let url;try{url=new URL(source.src,location.href);}catch{throw Error('Invalid copied image address.');}
        if(url.protocol!=='https:')throw Error('Copy the actual image, not its link.');
        const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),15000);
        try{
          const res=await fetch(url.href,{mode:'cors',credentials:'omit',referrerPolicy:'no-referrer',signal:controller.signal});
          if(!res.ok||!clipboardImageType.test(res.headers.get('content-type')?.split(';')[0]||''))throw Error('Image unavailable');
          if(Number(res.headers.get('content-length'))>40*1024*1024)throw Error('Image too large');
          file=await res.blob();
        }catch{throw Error('This site blocks image retrieval. Open the image and choose Copy Image (not Copy Link), then paste again. You can also paste a screenshot.');}
        finally{clearTimeout(timer);}
      }
    }
    if(!file)throw Error('No image found. Copy the actual image, not its link.');
    await prepareNotebookImage(file,target,source?.alt||'Pasted image');
  }catch(err){discardImageBookmark(target,true);alert(err.message||'Unable to paste that image.');}
  finally{clipboardImagePending=false;}
}
const spiralClipboardType='application/x-spiral-notepad-html';
function clipboardDataText(data,type){try{return data.getData(type)||'';}catch{return '';}}
function handleNotebookPaste(e){
  const data=e.clipboardData||e.dataTransfer;if(!data||!e.cancelable||e.defaultPrevented)return;
  e.preventDefault();
  if(preservedTouchSelection&&notes.contains(preservedTouchSelection.cell)){
    const target=preservedTouchSelection.cell;clearTableSelection();focusCell(target);
  }
  // Freeze the destination before clipboard parsing, a confirmation dialog
  // or an asynchronous read can move the browser selection.
  const native=window.getSelection();
  const destination=notes.contains(document.activeElement)&&native?.rangeCount&&inNotes(native.getRangeAt(0))?native.getRangeAt(0):editorRange();
  const range=inNotes(destination)?destination.cloneRange():null, sheet=activeSheet(),caret=freezeImageCaret(range);
  if(range){savedRange=range.cloneRange();releaseEditorHold();editorTarget='notes';}
  const html=clipboardDataText(data,'text/html'),text=clipboardDataText(data,'text/plain');
  const payload=parseCutHTML(clipboardDataText(data,spiralClipboardType))||parseCutHTML(html);
  if(payload){if(payload.kind==='rich')payload.plain=text;pasteCutPayload(payload,range,true);return;}
  if(imageClipboardMarker(text)||inkClipboardMarker(text)){
    const apply=saved=>{if(activeSheet()!==sheet||saved?.plain!==text)return;const exact=saved.kind==='image'?restoreImageCaret(caret):range;if(saved.kind==='image'&&!exact){alert(imageCaretMessage);return;}pasteCutPayload(saved,exact,true);};
    if(cutItem?.plain===text)apply(cutItem);else store.readCutClipboard().then(apply,()=>{});
    return;
  }
  // Only use the structural fallback when the browser provided no HTML.
  // Real HTML always takes precedence over the app's earlier clipboard.
  const plainPaste=()=>{if(activeSheet()!==sheet)return;if(text&&text!==emptyCellClipboardMarker)pasteCutPayload({kind:'words',plain:text},range);};
  const localFallback=saved=>{
    if(activeSheet()!==sheet)return;
    if(matchingStructuredClipboard(saved,text)){
      if(confirm(saved.kind==='rich'?'Paste the matching notebook selection with its original formatting? Choose Cancel for plain text.':'Paste the copied cells or table with its design? Choose Cancel to paste words only.'))pasteCutPayload(saved,range,true);
      else plainPaste();
    }else plainPaste();
  };
  const files=[...Array.from(data.items||[]).filter(i=>i.kind==='file'&&i.type.startsWith('image/')).map(i=>i.getAsFile()).filter(Boolean),...Array.from(data.files||[]).filter(f=>f.type.startsWith('image/'))];
  const file=files.find(f=>clipboardImageType.test(f.type))||files[0];
  if(html){
    const t=document.createElement('template');t.innerHTML=html;
    const meaningful=t.content.cloneNode(true);
    meaningful.querySelectorAll('script,style,meta,link').forEach(n=>n.remove());
    const imgs=meaningful.querySelectorAll('img'),tables=meaningful.querySelectorAll('table');
    // Image-only external clipboard uses the same upload/size dialog; a
    // mixed selection must not discard its text or tables.
    if(imgs.length===1&&!tables.length&&!meaningful.textContent.trim()){
      void prepareClipboardImage(file,clipboardImageSource(html),pasteImageTarget(range));return;
    }
    const table=ordinaryTableClipboard(html);
    if(table&&pasteCutPayload(table,range,true))return;
    const safe=cleanHTML(html);
    if(safe&&pasteCutPayload({kind:'rich',html:safe,plain:text},range,true))return;
  }
  if(file){void prepareClipboardImage(file,null,pasteImageTarget(range));return;}
  if(matchingStructuredClipboard(cutItem,text)){localFallback(cutItem);return;}
  if(structuredClipboardEligible&&!cutItem&&text){store.readCutClipboard().then(localFallback,plainPaste);return;}
  plainPaste();
}
$('pasteImage').addEventListener('click',async e=>{
  if(clipboardImagePending||imageDialog.open)return;
  const target=Object.assign(imageButtonTarget('pasteImage',e),{fromClipboard:true});
  if(target.header){void globalThis.NotebookHeaderMedia?.pasteButton();return;}
  if(!target.bookmark){alert(imageCaretMessage);return;}
  const fallback=()=>{
    discardImageBookmark(target,true);
    alert('Copy an actual image first. Then click or tap the notebook and use Ctrl+V, Command+V, or the phone Paste menu.');
  };
  if(!navigator.clipboard?.read){fallback();return;}
  let entries;clipboardImagePending=true;
  try{entries=await navigator.clipboard.read();}
  catch{fallback();return;}
  finally{clipboardImagePending=false;}
  try{
    for(const item of entries){const type=item.types.find(t=>clipboardImageType.test(t));if(type){await prepareClipboardImage(await item.getType(type),null,target);return;}}
    for(const item of entries){if(item.types.includes('text/html')){const src=clipboardImageSource(await (await item.getType('text/html')).text());if(src){await prepareClipboardImage(null,src,target);return;}}}
    fallback();
  }catch{fallback();}
});
imageFile.addEventListener('change',async()=>{
  const file=imageFile.files[0],target=imageTarget;imageTarget=null;if(!file||!target){discardImageBookmark(target,true);return;}
  try{await prepareNotebookImage(file,target,file.name.replace(/\.[^.]+$/,''));}
  catch(err){discardImageBookmark(target,true);alert(err.message||'Unable to open that image.');}
});
$('compressImage').addEventListener('click',async()=>{
  const draft=imageDraft;if(!draft||imageBusy||!/^data:image\/(?:jpeg|png|bmp);/i.test(draft.src))return;
  imageBusy=true;refreshImageDialog();$('imageSizeError').hidden=true;
  try{
    const img=new Image();img.src=draft.src;await img.decode();
    const canvas=document.createElement('canvas');const ctx=canvas.getContext('2d');
    let scale=Math.min(1,2000/Math.max(img.naturalWidth,img.naturalHeight)), result='';
    for(let i=0;i<9;i++){
      canvas.width=Math.max(1,Math.round(img.naturalWidth*scale));canvas.height=Math.max(1,Math.round(img.naturalHeight*scale));
      ctx.drawImage(img,0,0,canvas.width,canvas.height);
      result=canvas.toDataURL('image/webp',.85);
      if(validImage(result)&&sourceBytes(result)<=IMAGE_LIMIT)break;
      result='';scale*=.72;
    }
    if(!result)throw Error('Compression failed');
    if(imageDraft!==draft||!imageDialog.open)return;
    Object.assign(draft,{src:result,bytes:sourceBytes(result),pixelWidth:canvas.width,pixelHeight:canvas.height});imagePreview.src=result;
  }catch{if(imageDraft===draft){$('imageSizeError').textContent='Could not reduce this image. Choose a smaller file.';$('imageSizeError').hidden=false;}}
  finally{if(imageDraft===draft){imageBusy=false;refreshImageDialog();}}
});
$('imageSizeForm').addEventListener('submit',async e=>{
  e.preventDefault();const d=imageDraft,w=chosenWidth();
  if(!d||imageBusy||activeSheet()!==d.sheet||(w!==null&&(!Number.isInteger(w)||w<1||w>100)))return;
  if(d.mode==='resize'){
    if(!notes.contains(d.img))return;
    const fixed=fixedImageTop(d.img)!==null,overlay=overlayPlacement(chosenImagePlacement),previous=imagePlacement(d.img);
    if(!overlay){
      const img=d.img,oldAlignment=imageAlignment(img);
      img.style.width=w===null?'':w+'%';
      if(overlayPlacement(previous)||previous!==chosenImagePlacement||chosenImagePlacement==='inline'&&oldAlignment!==chosenImageAlignment){
        convertImageToFlow(img,chosenImagePlacement,chosenImageAlignment,d.range);
      }else{
        setImageAlignment(img,chosenImageAlignment);setImagePlacement(img,chosenImagePlacement);
      }
      imageDialog.close();changed();selectNotebookImage(img);return;
    }
    const convert=!fixed&&overlay&&(pageAlignment(chosenImageAlignment)||besideAlignment(chosenImageAlignment));
    const ratio=d.pixelWidth/Math.max(1,d.pixelHeight);
    const top=fixedImageTop(d.img)??Math.max(0,Math.round(d.img.getBoundingClientRect().top-notes.getBoundingClientRect().top));
    // Restore the original selection (both endpoints), not the incidental
    // collapsed caret left by selecting the image or opening this dialog.
    const remembered=rememberedImageRange(d.img);
    const sideRange=!fixed?flowImageAnchor(d.img,d.range):remembered&&!remembered.collapsed?remembered:null;
    let sideSlot=null;
    if(overlay&&besideAlignment(chosenImageAlignment)){
      sideSlot=besideGeometry(d.img,sideRange,chosenImageAlignment,ratio,top,w??25);
      if(!sideSlot){$('imageSizeError').textContent='Unable to measure the paper. Try again.';$('imageSizeError').hidden=false;return;}
    }
    const original=imagePlacement(d.img),order=original===chosenImagePlacement?imageLayerOrder(d.img):nextImageLayer(chosenImagePlacement);
    if(overlay)rememberImageTextRange(d.img,sideRange);
    d.img.style.width=w===null?'':w+'%';setImageAlignment(d.img,chosenImageAlignment);
    if(convert){detachFlowImage(d.img);d.img.dataset.imageTop=String(top);notes.append(d.img);}
    setImagePlacement(d.img,chosenImagePlacement,order);d.img.dataset.imageOverlayExplicit='1';
    if(sideSlot)storeBesideGeometry(d.img,sideSlot,sideRange,ratio);
    if(!convert&&original!==chosenImagePlacement)moveImageBesideText(d.img,chosenImagePlacement);
    imageDialog.close();if(fixed&&!convert)artworkChanged();else changed();selectNotebookImage(d.img);return;
  }
  if(d.bytes>IMAGE_LIMIT)return;
  if(d.header){
    const position=$('headerImagePlacement').value,max=100;
    if(!Number.isInteger(w)||w<5||w>max)return;
    if(globalThis.NotebookHeaderMedia?.add(d.src,d.alt,position,w,'behind',position==='next-left'?d.headerAnchorLeft:d.headerAnchor)){imageDialog.close();return;}
    $('imageSizeError').textContent='Unable to add the header image. Check the image format and header item limit.';$('imageSizeError').hidden=false;return;
  }
  const exact=imageBookmarkRange(d.bookmark);
  if(!exact){$('imageSizeError').textContent='Your original cursor location changed. Cancel, click the desired line, then add the image again.';$('imageSizeError').hidden=false;return;}
  savedRange=exact.cloneRange();selectImage(null);
  const img=document.createElement('img');img.src=d.src;img.alt=d.alt;img.draggable=false;
  if(w!==null)img.style.width=w+'%';setImageAlignment(img,chosenImageAlignment);
  const layer=chosenImagePlacement;
  setImagePlacement(img,layer,nextImageLayer(layer));
  if(overlayPlacement(layer))img.dataset.imageOverlayExplicit='1';
  // Remove the invisible comments AFTER obtaining the live DOM range. The
  // range stays exactly where the comments were, including between empty BRs.
  const destination=takeImageBookmark(d.bookmark);d.bookmark=null;
  if(!placeImageAtRange(img,destination,d.pixelWidth/Math.max(1,d.pixelHeight))){
    d.bookmark=pinImageCaret(destination);
    $('imageSizeError').textContent='Could not insert at the original cursor. Cancel and select the desired line again.';$('imageSizeError').hidden=false;return;
  }
  d.committed=true;
  const nextCaret=!overlayPlacement(layer)&&inNotes(savedRange)?savedRange.cloneRange():null;
  imageDialog.close();
  if(nextCaret){savedRange=nextCaret;restoreSelection();}
  await drainScheduledWrites();
  if(unsavedSubject)alert('The image was inserted, but browser storage is full or unavailable. Download this page before closing the notebook.');
});
notes.addEventListener('load',e=>{if(e.target.tagName==='IMG'){updateViewImageWidth(e.target);if(fixedImageTop(e.target)===null)scheduleViewRefresh({layout:true,checkTables:true});else {refreshBesideArtwork();refreshPageAlignedArtwork();globalThis.NotebookArtworkMove?.refresh();refreshArtworkRotations();}}},true);

// Table design metadata is intentionally restricted to known presets, flags and
// hex colors, rather than allowing arbitrary imported CSS or attributes.
const designPresets = [
  {id:'soft',label:'Soft blue',borders:'grid',flags:['header','rows']},
  {id:'plain',label:'Plain grid',borders:'grid',flags:[]},
  {id:'accent',label:'Accent header',borders:'grid',flags:['header','rows']},
  {id:'outline',label:'Outline',borders:'outline',flags:['header']},
  {id:'horizontal',label:'Horizontal',borders:'horizontal',flags:['header','rows']},
  {id:'minimal',label:'Minimal',borders:'none',flags:['header']},
  {id:'columns',label:'Banded columns',borders:'grid',flags:['header','cols']},
  {id:'strong',label:'Strong grid',borders:'grid',flags:['header','first']}
];
const designFlags = ['header','first','total','last','rows','cols'];
const borderPatterns = [
  ['grid','All borders'],['bottom','Bottom border'],['top','Top border'],['left','Left border'],['right','Right border'],
  ['outline','Outside borders'],['inside','Inside borders'],['inside-horizontal','Inside horizontal'],['inside-vertical','Inside vertical'],['none','No borders'],
  ['horizontal','All horizontal'],['vertical','All vertical']
];
const designBorders=borderPatterns.map(([id])=>id);
const borderWeights=[.25,.5,.75,1,1.5,2.25,3,4.5,6];
const borderStyles=['solid','dashed','dotted','double'];
const borderSides=['top','right','bottom','left'];
const oppositeSide={top:'bottom',bottom:'top',left:'right',right:'left'};
function validBorderSpec(v){
  if(v===false)return false;
  if(!v || !borderWeights.includes(v.weight)||!borderStyles.includes(v.style)||!validColor(v.color))return undefined;
  return {weight:v.weight,style:v.style,color:v.color};
}
function readCellBorders(cell){
  const result={};let raw;try{raw=JSON.parse(cell.dataset.cellBorders||'{}');}catch{return result;}
  if(!raw||typeof raw!=='object')return result;
  for(const side of borderSides){const v=validBorderSpec(raw[side]);if(v!==undefined)result[side]=v;}
  return result;
}
function writeCellBorders(cell,edges){
  const result={};for(const side of borderSides){const v=validBorderSpec(edges[side]);if(v!==undefined)result[side]=v;}
  if(Object.keys(result).length)cell.dataset.cellBorders=JSON.stringify(result);else delete cell.dataset.cellBorders;
}
function readDesign(table) {
  const preset=designPresets.find(p=>p.id===table.dataset.tableStyle)||designPresets[0];
  const borders=designBorders.includes(table.dataset.tableBorders)?table.dataset.tableBorders:preset.borders;
  const w=Number(table.dataset.borderWeight);
  return {style:preset.id,color:validColor(table.dataset.tableColor)?table.dataset.tableColor:'#527d9c',borders,
    borderWeight:borderWeights.includes(w)?w:null,
    borderStyle:borderStyles.includes(table.dataset.borderStyle)?table.dataset.borderStyle:'solid',
    borderColor:validColor(table.dataset.borderColor)?table.dataset.borderColor:'',
    flags:table.hasAttribute('data-table-flags')?(table.dataset.tableFlags||'').split(',').filter(f=>designFlags.includes(f)):[...preset.flags]};
}
function writeDesign(table,d) {
  table.dataset.tableStyle=d.style;table.dataset.tableColor=d.color;table.dataset.tableBorders=d.borders;table.dataset.tableFlags=d.flags.join(',');
  if(borderWeights.includes(d.borderWeight))table.dataset.borderWeight=d.borderWeight;else delete table.dataset.borderWeight;
  if(borderStyles.includes(d.borderStyle))table.dataset.borderStyle=d.borderStyle;else delete table.dataset.borderStyle;
  if(validColor(d.borderColor))table.dataset.borderColor=d.borderColor;else delete table.dataset.borderColor;
}
function defaultBorder(d){return {weight:d.borderWeight??(d.borders==='outline'?1.5:.75),style:d.borderStyle||'solid',color:d.borderColor||(d.style==='strong'?d.color:d.style==='plain'?'#9cabb8':tint(d.color,.59))};}
function neighborCell(table,cell,side){
  const r=cell.parentElement.rowIndex,c=cell.cellIndex;
  if(side==='top')return table.rows[r-1]?.cells[c]||null;
  if(side==='bottom')return table.rows[r+1]?.cells[c]||null;
  return cell.parentElement.cells[c+(side==='left'?-1:1)]||null;
}
function matchesBorder(pattern,side,inside){
  const horizontal=side==='top'||side==='bottom';
  switch(pattern){case 'grid':return true;case 'none':return false;case 'outline':return !inside;
    case 'inside':return inside;case 'horizontal':return horizontal;case 'vertical':return !horizontal;
    case 'inside-horizontal':return inside&&horizontal;case 'inside-vertical':return inside&&!horizontal;
    default:return pattern===side&&!inside;}
}
function edgeCSS(spec){return spec?`${spec.weight}pt ${spec.style} ${spec.color}`:'0 none';}
function tint(color,amount) {
  return '#'+[1,3,5].map(i=>Math.round(255+(parseInt(color.slice(i,i+2),16)-255)*amount).toString(16).padStart(2,'0')).join('');
}
function paintTable(table,forExport=false) {
  const d=readDesign(table), rows=[...table.rows], flags=new Set(d.flags);
  const border=defaultBorder(d);
  const overrides=new Map(rows.flatMap(r=>[...r.cells]).map(c=>[c,readCellBorders(c)]));
  const soft=d.color.toLowerCase()==='#527d9c'?'#dce8f2':tint(d.color,.24);
  const stripe=d.color.toLowerCase()==='#527d9c'?'#f0f4f7':tint(d.color,.105);
  table.style.borderCollapse='collapse';
  table.style.border='none';
  for (let ri=0;ri<rows.length;ri++) {
    const cells=[...rows[ri].cells];
    for(let ci=0;ci<cells.length;ci++) {
      const c=cells[ci];
      const emphasized=(flags.has('header')&&ri===0)||(flags.has('total')&&ri===rows.length-1)||(flags.has('first')&&ci===0)||(flags.has('last')&&ci===cells.length-1);
      let fill='#ffffff';
      if((flags.has('rows')&&ri%2===1)||(flags.has('cols')&&ci%2===1))fill=stripe;
      if(emphasized)fill=['accent','strong'].includes(d.style)?d.color:soft;
      if(validColor(c.dataset.cellShade))fill=c.dataset.cellShade;
      c.style.backgroundColor=fill;c.style.color=inkFor(fill);
      // Theme weight is a default, not an override of the user's formatting.
      // Export needs an inline fallback because it has no notebook stylesheet.
      c.dataset.tableThemeWeight=emphasized?'700':'400';
      if(forExport && !c.style.fontWeight)c.style.fontWeight=c.dataset.tableThemeWeight;
      for(const side of borderSides){
        const neighbor=neighborCell(table,c,side), own=overrides.get(c)[side], other=neighbor?overrides.get(neighbor)?.[oppositeSide[side]]:undefined;
        // Shared edges are painted on both cells, including an explicit removal.
        const reverse=side==='top'||side==='left';
        const override=reverse?(other??own):(own??other);
        const spec=override!==undefined?override:(matchesBorder(d.borders,side,Boolean(neighbor))?border:false);
        c.style.setProperty('border-'+side,edgeCSS(spec));
      }
      if(forExport){c.setAttribute('bgcolor',fill);c.style.printColorAdjust='exact';}
    }
  }
}
const designDialog=$('tableDesignDialog');
let designDraft=null, designTarget=null, shadeDraft=new Map(), designCell=null, designSelection=[], borderDraft=new Map();
// Alignment is a staged table-wide operation. Existing individual cell
// formatting is untouched unless the user explicitly chooses an alignment.
let tableAlignmentDraft = null;
let tableFontSizeDraft=null;
let tableFontFamilyDraft=null;
function tableTextCells(table) { return [...table.rows].flatMap(row=>[...row.cells]); }
function alignTableText(table, alignment) {
  for (const cell of tableTextCells(table)) {
    cell.style.textAlign=alignment;
    cell.removeAttribute('align');
    for (const el of cell.querySelectorAll('*')) {
      if (el.closest('table')!==table || el.tagName==='IMG') continue;
      // Keep separate image positioning intact, but override text-specific
      // alignment on paragraphs and selection-only text fragments.
      if (el.children.length===1 && el.firstElementChild.tagName==='IMG' && !el.textContent.trim()) continue;
      if (fragmentAlignment(el)) setFragmentAlignment(el,alignment);
      else if (explicitAlignment(el)) {el.style.textAlign=alignment;el.removeAttribute('align');}
    }
  }
}
function existingTableAlignment(table) {
  const values=new Set();
  const normalize=value=>({start:'left',end:'right','-webkit-center':'center','-webkit-left':'left','-webkit-right':'right'}[value]||value);
  for (const cell of tableTextCells(table)) {
    values.add(normalize(getComputedStyle(cell).textAlign));
    for (const el of cell.querySelectorAll('[style],[align],[data-text-alignment]')) {
      if(el.closest('table')===table && el.textContent.trim() && explicitAlignment(el)) values.add(explicitAlignment(el));
    }
  }
  return values.size===1?[...values][0]:null;
}
function refreshTableAlignment() {
  const current=tableAlignmentDraft||existingTableAlignment(designTarget);
  for(const b of $('tableAlignmentTools').querySelectorAll('button')) b.setAttribute('aria-pressed',String(b.dataset.tableAlign===current));
  $('tableAlignmentHint').textContent=tableAlignmentDraft?`All ${tableTextCells(designTarget).length} cells will be aligned ${tableAlignmentDraft}. Click Apply design to save.`:current?`Current alignment: ${current}. Choose an option to align every cell.`:'Mixed alignment. Choose an option to align every cell.';
}
$('tableAlignmentTools').addEventListener('click',e=>{
  const b=e.target.closest('[data-table-align]');if(!b||!designTarget)return;
  tableAlignmentDraft=b.dataset.tableAlign;refreshDesign();
});
function sampleTable(rows=4,cols=4) {
  const t=document.createElement('table');const body=t.createTBody();
  for(let r=0;r<rows;r++){const row=body.insertRow();for(let c=0;c<cols;c++){const cell=row.insertCell();cell.textContent=rows===4&&cols===4?['Header','Sample','Sample','Total'][r]:'—';}}
  return t;
}
function refreshDesign() {
  if(!designDraft)return;
  refreshTableAlignment();
  $('tableFontSize').value=tableFontSizeDraft===null?'':String(tableFontSizeDraft);
  $('tableFontFamily').value=tableFontFamilyDraft||'';
  $('designColor').value=designDraft.color;$('designBorders').value=designDraft.borders;
  for(const b of $('designFlags').querySelectorAll('input'))b.checked=designDraft.flags.includes(b.dataset.designFlag);
  for(const b of $('designGallery').querySelectorAll('button')) {
    const preset=designPresets.find(p=>p.id===b.dataset.style);
    b.setAttribute('aria-pressed',String(preset.id===designDraft.style));
    writeDesign(b.querySelector('table'),{style:preset.id,color:designDraft.color,borders:preset.borders,flags:preset.flags});paintTable(b.querySelector('table'));
  }
  // Preview uses a small sample of the actual table, including draft shading.
  const t=document.createElement('table'), body=t.createTBody();
  for(const [ri,row] of [...designTarget.rows].entries()) {
    const r=body.insertRow();for(const [ci,cell] of [...row.cells].entries()){
      const c=r.insertCell();c.textContent=cell.textContent.trim().slice(0,45)||`Cell ${ri+1}, ${ci+1}`;
      c.style.textAlign=tableAlignmentDraft||getComputedStyle(cell).textAlign;
      applyTextStyle(c,readTextStyle(cell));
      c.style.fontSize=tableFontSizeDraft!==null?tableFontSizeDraft+'px':getComputedStyle(cell).fontSize;
      c.style.fontFamily=tableFontFamilyDraft||getComputedStyle(cell).fontFamily;
      const fill=shadeDraft.has(cell)?shadeDraft.get(cell):cell.dataset.cellShade;if(validColor(fill))c.dataset.cellShade=fill;
      writeCellBorders(c,borderDraft.has(cell)?borderDraft.get(cell):readCellBorders(cell));
    }
  }
  writeDesign(t,designDraft);paintTable(t);$('designPreview').replaceChildren(t);updateShadeContext();
}
for(const preset of designPresets){
  const b=document.createElement('button');b.type='button';b.dataset.style=preset.id;b.setAttribute('aria-pressed','false');
  const t=sampleTable(3,3);t.setAttribute('aria-hidden','true');const label=document.createElement('span');label.textContent=preset.label;b.append(t,label);
  b.addEventListener('click',()=>{designDraft={...designDraft,style:preset.id,borders:preset.borders,flags:[...preset.flags]};$('borderPattern').value=preset.borders;loadBorderControls();refreshDesign();});$('designGallery').append(b);
}
function openTableDesign(){
  capture();const cell=currentCell();if(!cell){alert('Click inside a table first, then choose Table design.');return;}
  hideLinkPreview();closeTableMenu();designCell=cell;designPreviewAnchor=cell;designTarget=cell.closest('table');
  designSelection=selectedCells.filter(c=>c.closest('table')===designTarget);if(!designSelection.length)designSelection=nativeCellSelection(cell);designDraft=readDesign(designTarget);shadeDraft=new Map();borderDraft=new Map();tableAlignmentDraft=null;tableFontSizeDraft=null;tableFontFamilyDraft=null;
  $('borderScope').value=selectedCells.length||designSelection.length>1?'selection':'table';$('borderScope').querySelector('[value=selection]').disabled=!designSelection.length;
  $('borderPattern').value=designDraft.borders;$('borderReplace').checked=true;loadBorderControls();
  $('shadeTarget').value=designSelection.length>1?'selection':'cell';$('shadeTarget').querySelector('[value="selection"]').disabled=false;
  $('shadeColor').value=validColor(cell.dataset.cellShade)?cell.dataset.cellShade:'#fff0b8';$('designMessage').textContent='';refreshDesign();updateShadeContext();designDialog.showModal();
}
$('tableDesign').addEventListener('click',openTableDesign);
$('tableFontSize').addEventListener('change',e=>{tableFontSizeDraft=checkedFontSize(e.target.value);refreshDesign();});
populateFontOptions($('tableFontFamily'),'Keep existing fonts');
$('tableFontFamily').addEventListener('change',e=>{tableFontFamilyDraft=checkedFontFamily(e.target.value)||null;refreshDesign();});
let designPreviewAnchor=null;
$('designPreview').addEventListener('click',e=>{
  const p=e.target.closest('td,th');if(!p||!designTarget)return;
  const c=designTarget.rows[p.parentElement.rowIndex]?.cells[p.cellIndex];if(!c)return;
  const old=designPreviewAnchor||designCell;
  if(e.shiftKey){designSelection=rectangularCells(old,c);$('shadeTarget').value='selection';}
  else if(e.ctrlKey||e.metaKey||$('shadeTarget').value==='selection'){
    designSelection=designSelection.includes(c)?designSelection.filter(x=>x!==c):[...designSelection,c];
    if(!designSelection.length)designSelection=[c];$('shadeTarget').value='selection';designPreviewAnchor=c;
  }else{designSelection=[c];designPreviewAnchor=c;}
  designCell=c;updateShadeContext();
});

$('designColor').addEventListener('input',e=>{designDraft.color=e.target.value;loadBorderControls();refreshDesign();});
$('designBorders').addEventListener('change',e=>{designDraft.borders=e.target.value;$('borderPattern').value=e.target.value;loadBorderControls();refreshDesign();});
$('designFlags').addEventListener('change',()=>{designDraft.flags=[...$('designFlags').querySelectorAll('input:checked')].map(b=>b.dataset.designFlag);refreshDesign();});
function shadeScopeCells(){
  if(!designTarget||!designCell)return [];
  const scope=$('shadeTarget').value,rows=[...designTarget.rows], ri=designCell.parentElement.rowIndex, ci=designCell.cellIndex;
  const row=[...designCell.parentElement.cells];
  const column=rs=>rs.map(r=>r.cells[ci]).filter(Boolean);
  switch(scope){
    case 'selection':return designSelection.length?designSelection:[designCell];
    case 'row-right':return row.slice(ci);
    case 'row-left':return row.slice(0,ci+1);
    case 'column-down':return column(rows.slice(ri));
    case 'column-up':return column(rows.slice(0,ri+1));
    case 'row':return row;
    case 'column':return column(rows);
    case 'table':return rows.flatMap(r=>[...r.cells]);
    default:return [designCell];
  }
}
function updateShadeContext(){
  if(!designCell)return;
  const cells=shadeScopeCells(),ri=designCell.parentElement.rowIndex+1,ci=designCell.cellIndex+1;
  $('shadeContext').textContent=`Starting cell: row ${ri}, column ${ci}. ${cells.length} cell${cells.length===1?'':'s'} will be affected.`;
  const targetSet=new Set(cells),preview=$('designPreview').querySelector('table');
  if(preview)for(const [r,row] of [...designTarget.rows].entries())for(const [c,cell] of [...row.cells].entries()){
    const target=preview.rows[r]?.cells[c];if(target){target.classList.toggle('shade-target-preview',targetSet.has(cell));target.setAttribute('aria-selected',String(targetSet.has(cell)));}
  }
}
$('shadeTarget').addEventListener('change',updateShadeContext);
function shadeCells(remove){
  const cells=shadeScopeCells();
  for(const c of cells)shadeDraft.set(c,remove?'':$('shadeColor').value);
  $('designMessage').textContent=`${remove?'Removed custom shading from':'Set shading for'} ${cells.length} cell${cells.length===1?'':'s'} in preview. Click Apply design to save.`;refreshDesign();
}
// Word-inspired border picker. Apply a layout to the chosen region, or leave
// other edges untouched for individual edge edits. Shared edges are mirrored.
function draftEdges(cell){return borderDraft.get(cell)||readCellBorders(cell);}
function borderScopeCells(){
  const scope=$('borderScope').value,rows=[...designTarget.rows];
  if(scope==='selection')return designSelection;
  if(scope==='row')return [...designCell.parentElement.cells];
  if(scope==='column')return rows.map(r=>r.cells[designCell.cellIndex]).filter(Boolean);
  if(scope==='cell')return [designCell];return rows.flatMap(r=>[...r.cells]);
}
function loadBorderControls(){
  if(!designDraft)return;
  const base=defaultBorder(designDraft);const edges=designCell?draftEdges(designCell):{};
  const local=$('borderScope').value!=='table'?borderSides.map(s=>edges[s]).find(v=>v):null;
  const spec=local||base;
  $('borderWeight').value=String(spec.weight);$('borderStyle').value=spec.style;$('borderColor').value=spec.color;
  updateBorderPicker();
}
function updateBorderPicker(){
  const pattern=$('borderPattern').value;
  for(const b of $('borderGallery').querySelectorAll('button'))b.setAttribute('aria-pressed',String(b.dataset.borderPattern===pattern));
  const sample=$('borderLinePreview');sample.style.borderTop=`${$('borderWeight').value}pt ${$('borderStyle').value} ${$('borderColor').value}`;
}
for(const [id,label] of borderPatterns){
  const option=document.createElement('option');option.value=id;option.textContent=label;$('borderPattern').append(option);
  const button=document.createElement('button');button.type='button';button.dataset.borderPattern=id;button.title=label;button.setAttribute('aria-label',label);button.setAttribute('aria-pressed','false');
  const icon=document.createElement('span');icon.className='border-icon';icon.setAttribute('aria-hidden','true');
  for(const side of borderSides){const line=document.createElement('i');line.className='edge-'+side+(matchesBorder(id,side,false)?' drawn':'');icon.append(line);}
  for(const [side,css] of [['top','inner-h'],['left','inner-v']]){const line=document.createElement('i');line.className=css+(matchesBorder(id,side,true)?' drawn':'');icon.append(line);}
  const title=document.createElement('span');title.textContent=label;button.append(icon,title);button.addEventListener('click',()=>{$('borderPattern').value=id;updateBorderPicker();});$('borderGallery').append(button);
}
for(const [id,label] of borderPatterns)if(![...$('designBorders').options].some(o=>o.value===id))$('designBorders').add(new Option(label,id));
for(const id of ['borderPattern','borderWeight','borderStyle','borderColor'])$(id).addEventListener('input',updateBorderPicker);
$('borderScope').addEventListener('change',loadBorderControls);
$('setBorders').addEventListener('click',()=>{
  if(!designTarget)return;
  const scope=$('borderScope').value,pattern=$('borderPattern').value,replace=$('borderReplace').checked||pattern==='none';
  const spec=validBorderSpec({weight:Number($('borderWeight').value),style:$('borderStyle').value,color:$('borderColor').value});
  if(!spec||!designBorders.includes(pattern))return;
  const cells=borderScopeCells(),selected=new Set(cells);
  if(scope==='table'&&replace){
    Object.assign(designDraft,{borders:pattern,borderWeight:spec.weight,borderStyle:spec.style,borderColor:spec.color});
    for(const c of cells)borderDraft.set(c,{});
  }else{
    for(const c of cells)for(const side of borderSides){
      const neighbor=neighborCell(designTarget,c,side),inside=selected.has(neighbor),draw=matchesBorder(pattern,side,inside);
      if(!draw&&!replace)continue;
      const value=draw?spec:false;
      borderDraft.set(c,{...draftEdges(c),[side]:value});
      if(neighbor)borderDraft.set(neighbor,{...draftEdges(neighbor),[oppositeSide[side]]:value});
    }
  }
  $('designMessage').textContent=`Borders updated for ${cells.length} cell${cells.length===1?'':'s'} in preview. Click Apply design to save.`;refreshDesign();
});
$('resetBorders').addEventListener('click',()=>{
  designDraft.borderWeight=null;designDraft.borderStyle='solid';designDraft.borderColor='';
  for(const row of designTarget.rows)for(const c of row.cells)borderDraft.set(c,{});
  $('borderPattern').value=designDraft.borders;loadBorderControls();refreshDesign();$('designMessage').textContent='Custom border formatting cleared in preview. Click Apply design to save.';
});
$('setShade').addEventListener('click',()=>shadeCells(false));$('resetShade').addEventListener('click',()=>shadeCells(true));
$('closeDesign').addEventListener('click',()=>designDialog.close());$('cancelDesign').addEventListener('click',()=>designDialog.close());
$('tableDesignForm').addEventListener('submit',e=>{
  e.preventDefault();if(!designTarget||!notes.contains(designTarget))return;
  if(tableAlignmentDraft)alignTableText(designTarget,tableAlignmentDraft);
  if(tableFontSizeDraft!==null)sizeWholeTable(designTarget,tableFontSizeDraft);
  if(tableFontFamilyDraft)fontWholeTable(designTarget,tableFontFamilyDraft);
  writeDesign(designTarget,designDraft);for(const [c,fill] of shadeDraft)if(designTarget.contains(c)){if(validColor(fill))c.dataset.cellShade=fill;else delete c.dataset.cellShade;}
  for(const [c,edges] of borderDraft)if(designTarget.contains(c))writeCellBorders(c,edges);
  const cell=designCell;clearTableSelection();designDialog.close();focusCell(cell);changed();
});
designDialog.addEventListener('close',()=>{designDraft=null;designTarget=null;designCell=null;designSelection=[];designPreviewAnchor=null;tableAlignmentDraft=null;tableFontSizeDraft=null;tableFontFamilyDraft=null;shadeDraft.clear();borderDraft.clear();});

// Font sizing: keep individual runs editable and preserve the fixed paper grid.
function sizeCell(cell,size) {
  setFontSize(cell,size);
  for(const el of cell.querySelectorAll('*')){
    if(el.closest('table')!==cell.closest('table')||el.matches('img,table'))continue;
    if(el.hasAttribute('data-font-size')||el.style.fontSize)clearFontSize(el);
    if(el.matches('h1,h2,h3,h4,h5,h6'))setFontSize(el,size);
  }
}
function sizeWholeTable(table,size){for(const cell of tableTextCells(table))sizeCell(cell,size);}
function formatSelectedRange(range,apply){
  if(!inNotes(range)||range.collapsed)return null;
  const walker=document.createTreeWalker(notes,NodeFilter.SHOW_TEXT), parts=[];
  while(walker.nextNode()){
    const n=walker.currentNode;if(!n.length||n.parentElement?.matches('table,thead,tbody,tfoot,tr')||!range.intersectsNode(n))continue;
    const start=n===range.startContainer?range.startOffset:0,end=n===range.endContainer?range.endOffset:n.length;
    if(end>start)parts.push({n,start,end});
  }
  const spans=[];
  for(const {n,start,end} of parts.reverse()){
    if(end<n.length)n.splitText(end);
    const selected=start?n.splitText(start):n;
    const span=document.createElement('span');apply(span);selected.replaceWith(span);span.append(selected);spans.unshift(span);
  }
  if(!spans.length)return null;
  const result=document.createRange();result.setStart(spans[0],0);result.setEnd(spans.at(-1),spans.at(-1).childNodes.length);return result;
}
function sizeSelectedRange(range,size){return formatSelectedRange(range,span=>setFontSize(span,size));}
const sizeDialog=$('textSizeDialog'),sizeTarget=$('textSizeTarget'),sizeValue=$('textSizeValue');
let sizeContext=null;
function updateSizePreview(){
  const isHeader=sizeTarget.value==='header', n=checkedFontSize(sizeValue.value,isHeader);
  const preview=$('textSizePreview');preview.textContent=isHeader?'Sample header':'Sample text';preview.style.fontFamily=isHeader?'Georgia, serif':'';preview.style.fontWeight=isHeader?'600':'400';
  if(n!==null)preview.style.fontSize=(n*notebookViewScale())+'px';
}
function configureSizeTarget(){
  const scope=sizeTarget.value, isHeader=scope==='header';
  sizeValue.min=isHeader?'12':'10';sizeValue.max=isHeader?'64':'26';
  const ctx=sizeContext;
  let el=scope==='header'?heading:scope==='notes'?notes:scope==='cell'||scope==='table'?ctx.cell:ctx.range?.startContainer;
  if(el?.nodeType===3)el=el.parentElement;
  sizeValue.value=String(Math.max(Number(sizeValue.min),Math.min(Number(sizeValue.max),savedFontSize(el||notes))));
  $('textSizeHelp').textContent=isHeader?'Header sizes: 12–64 px (saved laptop sizes; phone view is 25% smaller).':'Text sizes: 10–26 px (saved laptop sizes; phone view is 25% smaller). Only the chosen area changes.';
  $('textSizePresets').replaceChildren();
  for(const n of isHeader?[18,24,30,36,42,48,56,64]:[10,12,14,16,18,20,22,24,26]){
    const b=document.createElement('button');b.type='button';b.textContent=n+' px';b.addEventListener('click',()=>{sizeValue.value=n;updateSizePreview();});$('textSizePresets').append(b);
  }
  updateSizePreview();
}
$('textSize').addEventListener('click',()=>{
  const headerFocused=headerIsTarget();capture();
  const range=inNotes(savedRange)?savedRange.cloneRange():null, cell=headerFocused?null:currentCell();
  sizeContext={sheet:activeSheet(),range,cell,selection:formattingSelection()};
  sizeTarget.querySelector('[value=selection]').disabled=headerFocused||(!formattingCells().length&&(!range||range.collapsed||!range.toString()));
  for(const scope of ['cell','table'])sizeTarget.querySelector(`[value=${scope}]`).disabled=!cell;
  sizeTarget.value=headerFocused?'header':!sizeTarget.querySelector('[value=selection]').disabled?'selection':cell?'cell':'notes';
  configureSizeTarget();sizeDialog.showModal();
});
sizeTarget.addEventListener('change',configureSizeTarget);sizeValue.addEventListener('input',updateSizePreview);
$('cancelTextSize').addEventListener('click',()=>sizeDialog.close());
$('textSizeForm').addEventListener('submit',e=>{
  e.preventDefault();const ctx=sizeContext, scope=sizeTarget.value, size=checkedFontSize(sizeValue.value,scope==='header');
  if(size===null||!ctx||activeSheet()!==ctx.sheet)return;
  let result=null;
  if(scope==='header')setFontSize(heading,size);
  else if(scope==='notes'){
    setFontSize(notes,size);
    for(const el of notes.querySelectorAll('[data-font-size],[style],h1,h2,h3,h4,h5,h6'))if(!el.closest('table')){
      clearFontSize(el);if(el.matches('h1,h2,h3,h4,h5,h6'))setFontSize(el,size);
    }
  }else if(scope==='selection'){if(ctx.selection.cells.length){for(const c of ctx.selection.cells)if(notes.contains(c))sizeCell(c,size);}else result=sizeSelectedRange(ctx.range,size);}
  else if(ctx.cell&&notes.contains(ctx.cell)){
    if(scope==='cell')sizeCell(ctx.cell,size);else if(scope==='table')sizeWholeTable(ctx.cell.closest('table'),size);
  }
  sizeDialog.close();
  if(scope==='header')heading.focus({preventScroll:true});
  else if(scope==='selection'&&ctx.selection.cells.length)restoreFormattingSelection(ctx.selection);
  else if(result){releaseEditorHold();editorTarget='notes';notes.focus({preventScroll:true});const sel=window.getSelection();sel.removeAllRanges();sel.addRange(result);savedRange=result.cloneRange();}
  else if(ctx.cell&&notes.contains(ctx.cell)&&['cell','table'].includes(scope))focusCell(ctx.cell);
  changed();
});
sizeDialog.addEventListener('close',()=>{sizeContext=null;});

// Font family changes never modify size, weight, alignment, or table colors.
function fontCell(cell,family){
  setFontFamily(cell,family);
  for(const el of cell.querySelectorAll('[style]'))if(el.closest('table')===cell.closest('table')&&!el.matches('img,table'))setFontFamily(el,'');
}
function fontWholeTable(table,family){
  setFontFamily(table,family);
  for(const el of table.querySelectorAll('[style]'))if(el.closest('table')===table&&!el.matches('img'))setFontFamily(el,'');
  // Store on cells too, so inserting and converting header cells copies the font.
  for(const cell of tableTextCells(table))fontCell(cell,family);
}
function fontRegularNotes(family){
  setFontFamily(notes,family);
  for(const el of notes.querySelectorAll('[style]'))if(!el.closest('table')&&!el.matches('img'))setFontFamily(el,'');
}
const familyDialog=$('fontFamilyDialog'),familyTarget=$('fontFamilyTarget'),familyValue=$('fontFamilyValue');
let familyContext=null;
populateFontOptions(familyValue,'Default font');
function refreshFamilyPreview(){
  const scope=familyTarget.value,preview=$('fontFamilyPreview');
  const value=familyValue.value;
  preview.style.fontFamily=value||(scope==='header'?'Georgia, serif':'"Segoe UI", Arial, sans-serif');
  preview.style.fontWeight=scope==='header'?'600':'400';
  preview.textContent=scope==='header'?'Sample header':'The quick brown fox jumps over the lazy dog. 0123456789';
  familyValue.style.fontFamily=preview.style.fontFamily;
}
function configureFamilyTarget(){
  const scope=familyTarget.value,ctx=familyContext;
  let el=scope==='header'?heading:scope==='notes'||scope==='page'?notes:scope==='cell'||scope==='table'?ctx.cell:ctx.range?.startContainer;
  if(el?.nodeType===3)el=el.parentElement;
  familyValue.value=checkedFontFamily(getComputedStyle(el||notes).fontFamily);
  refreshFamilyPreview();
}
$('fontFamily').addEventListener('click',()=>{
  const headerFocused=headerIsTarget();capture();
  const range=inNotes(savedRange)?savedRange.cloneRange():null,cell=headerFocused?null:currentCell();
  familyContext={sheet:activeSheet(),range,cell,selection:formattingSelection()};
  familyTarget.querySelector('[value=selection]').disabled=headerFocused||(!formattingCells().length&&(!range||range.collapsed||!range.toString()));
  for(const scope of ['cell','table'])familyTarget.querySelector(`[value=${scope}]`).disabled=!cell;
  familyTarget.value=headerFocused?'header':!familyTarget.querySelector('[value=selection]').disabled?'selection':cell?'cell':'notes';
  configureFamilyTarget();familyDialog.showModal();
});
familyTarget.addEventListener('change',configureFamilyTarget);familyValue.addEventListener('change',refreshFamilyPreview);
$('cancelFontFamily').addEventListener('click',()=>familyDialog.close());
$('fontFamilyForm').addEventListener('submit',e=>{
  e.preventDefault();const ctx=familyContext,scope=familyTarget.value;
  if(!ctx||activeSheet()!==ctx.sheet)return;
  // For selected runs and cells, a default choice uses an explicit default
  // stack to override any surrounding custom font.
  const family=checkedFontFamily(familyValue.value),fallback='"Segoe UI", Arial, sans-serif';
  let result=null;
  if(scope==='header')setFontFamily(heading,family);
  else if(scope==='notes')fontRegularNotes(family);
  else if(scope==='page'){
    setFontFamily(heading,family);fontRegularNotes(family);
    for(const table of notes.querySelectorAll('table'))fontWholeTable(table,family||fallback);
  }else if(scope==='selection'){if(ctx.selection.cells.length)for(const c of ctx.selection.cells){if(notes.contains(c))fontCell(c,family||fallback);}else result=formatSelectedRange(ctx.range,span=>setFontFamily(span,family||fallback));}
  else if(ctx.cell&&notes.contains(ctx.cell)){
    if(scope==='cell')fontCell(ctx.cell,family||fallback);
    else if(scope==='table')fontWholeTable(ctx.cell.closest('table'),family||fallback);
  }
  familyDialog.close();
  if(scope==='header')heading.focus({preventScroll:true});
  else if(scope==='selection'&&ctx.selection.cells.length)restoreFormattingSelection(ctx.selection);
  else if(result){releaseEditorHold();editorTarget='notes';notes.focus({preventScroll:true});const sel=window.getSelection();sel.removeAllRanges();sel.addRange(result);savedRange=result.cloneRange();}
  else if(ctx.cell&&notes.contains(ctx.cell)&&['cell','table'].includes(scope))focusCell(ctx.cell);
  changed();
});
familyDialog.addEventListener('close',()=>{familyContext=null;});

// Selected text color: use a saved range, never recolor a whole paragraph
// or a cell background. The title input supports whole-header formatting.
function checkedTextColor(value){
  if(typeof value!=='string')return '';
  const v=value.trim();
  if(!/^(?:#[0-9a-f]{3,8}|rgba?\([0-9.,%\s]+\)|[a-z]+)$/i.test(v)||/^(inherit|initial|unset|revert|currentcolor|transparent)$/i.test(v))return '';
  const probe=document.createElement('span');probe.style.color=v;return probe.style.color;
}
function colorToHex(value){
  const c=checkedTextColor(value);if(/^#[0-9a-f]{6}$/i.test(c))return c.toLowerCase();
  const m=/^rgb\(\s*(\d+),\s*(\d+),\s*(\d+)\s*\)$/.exec(c);
  return m?'#'+m.slice(1).map(n=>Number(n).toString(16).padStart(2,'0')).join(''):'#243449';
}
const textColorDialog=$('textColorDialog'),textColorValue=$('customTextColor');
let textColorContext=null;
const textColors=[['Black','#000000'],['Dark gray','#404040'],['Gray','#808080'],['White','#ffffff'],['Dark blue','#243449'],['Red','#c00000'],['Orange','#ed7d31'],['Gold','#bf9000'],['Green','#008000'],['Teal','#008080'],['Blue','#0070c0'],['Navy','#002060'],['Purple','#7030a0'],['Pink','#c64c80'],['Brown','#843c0c']];
function refreshTextColor(){
  const value=textColorValue.value;
  $('textColorPreview').style.color=value;
  for(const b of $('textColorPalette').children){const active=b.dataset.color===value;b.setAttribute('aria-pressed',String(active));b.textContent=active?'✓':'';}
}
for(const [name,color] of textColors){
  const b=document.createElement('button');b.type='button';b.dataset.color=color;b.style.setProperty('--swatch',color);b.style.setProperty('--swatch-ink',inkFor(color));b.title=name;b.setAttribute('aria-label',name);
  b.addEventListener('click',()=>{textColorValue.value=color;refreshTextColor();});$('textColorPalette').append(b);
}
$('textColor').addEventListener('click',()=>{
  const isHeader=headerIsTarget();capture();hideLinkPreview();
  const range=!isHeader&&inNotes(savedRange)&&!savedRange.collapsed&&savedRange.toString()?savedRange.cloneRange():null;
  textColorContext={sheet:activeSheet(),range,isHeader,selection:formattingSelection()};
  const valid=isHeader||!!range||!!textColorContext.selection.cells.length;
  $('textColorHelp').textContent=isHeader?'Changes the entire notebook header.':range?'Changes only the selected text (not cell shading).':'Highlight the text you want to color, then open Text color again.';
  $('applyTextColor').disabled=!valid;
  const node=range?.startContainer, el=isHeader?heading:node?.nodeType===3?node.parentElement:node;
  textColorValue.value=colorToHex(getComputedStyle(el||notes).color);
  $('textColorPreview').textContent=isHeader?(heading.value||'Sample header'):range?range.toString().slice(0,150):'Sample text';
  refreshTextColor();textColorDialog.showModal();
});
textColorValue.addEventListener('input',refreshTextColor);
$('cancelTextColor').addEventListener('click',()=>textColorDialog.close());
$('textColorForm').addEventListener('submit',e=>{
  e.preventDefault();const ctx=textColorContext,color=textColorValue.value;
  if(!ctx||activeSheet()!==ctx.sheet||!validColor(color)||(!ctx.isHeader&&!inNotes(ctx.range)&&!ctx.selection.cells.length))return;
  let result=null;
  if(ctx.isHeader)heading.style.color=color;
  else if(ctx.selection.cells.length){for(const c of ctx.selection.cells)if(notes.contains(c)){const r=document.createRange();r.selectNodeContents(c);formatSelectedRange(r,span=>{span.style.color=color;});}}else result=formatSelectedRange(ctx.range,span=>{span.style.color=color;});
  textColorDialog.close();
  if(ctx.isHeader)heading.focus({preventScroll:true});
  else if(ctx.selection.cells.length)restoreFormattingSelection(ctx.selection);
  else if(result){releaseEditorHold();editorTarget='notes';notes.focus({preventScroll:true});const sel=window.getSelection();sel.removeAllRanges();sel.addRange(result);savedRange=result.cloneRange();}
  changed();
});
textColorDialog.addEventListener('close',()=>{textColorContext=null;});


// Marker formatting stays independent from foreground color and table fill.
// View-only horizontal scrolling. These controls are outside the saved note HTML.
const headingViewport=$('headingViewport'), headingScroll=$('headingScroll'),headingScrollStrip=$('headingScrollStrip');
const notesViewport=$('notesViewport'), notesScroll=$('notesScroll'), notesScrollStrip=$('notesScrollStrip');
const headerMeasure=document.createElement('canvas').getContext('2d');
function syncOverflowBar(view,bar,visibility=bar){
  const max=Math.max(0,view.scrollWidth-view.clientWidth);
  visibility.hidden=max<=1;
  bar.max=String(max);bar.value=String(Math.round(view.scrollLeft));
  const usable=bar.clientWidth||view.clientWidth;
  const thumb=Math.max(28,Math.min(usable,usable*view.clientWidth/Math.max(1,view.scrollWidth)));
  bar.style.setProperty('--scroll-thumb',`${thumb}px`);
  bar.setAttribute('aria-valuetext',`${Math.round(max?100*view.scrollLeft/max:0)}%`);
}
for(const [view,bar,strip] of [[headingViewport,headingScroll,headingScrollStrip],[notesViewport,notesScroll,notesScrollStrip]]){
  view.addEventListener('scroll',()=>syncOverflowBar(view,bar,strip),{passive:true});
  bar.addEventListener('input',()=>{view.scrollLeft=Number(bar.value);});
  // A mouse drag on the scrollbar should not discard the editor's selection.
  bar.addEventListener('pointerdown',()=>holdEditorSelection());
  bar.addEventListener('focus',()=>holdEditorSelection());
}
function refreshNotesOverflow(checkTables=true){
  const cs=getComputedStyle(notes);
  const available=Math.max(0,notesViewport.clientWidth-parseFloat(cs.paddingLeft)-parseFloat(cs.paddingRight));
  notesViewport.style.setProperty('--notebook-content-width',`${available}px`);
  notes.style.setProperty('--artwork-left-margin',cs.paddingLeft);notes.style.setProperty('--artwork-right-margin',cs.paddingRight);
  // A body-text keystroke outside tables does not change fixed column
  // widths. Recheck cells on table edits, structural changes, or a resize.
  if(checkTables){
    const tables=[...notes.querySelectorAll('table')];
    for(const t of tables)t.classList.remove('needs-horizontal-room');
    const overflow=tables.filter(t=>getComputedStyle(t).tableLayout==='fixed'&&[...t.querySelectorAll('td,th')].some(c=>c.scrollWidth>c.clientWidth+1));
    for(const t of overflow)t.classList.add('needs-horizontal-room');
  }
}
function refreshHeaderHighlight(){
  const color=checkedTextColor(heading.style.backgroundColor);
  heading.style.setProperty('--header-highlight',color||'transparent');
  globalThis.NotebookHeaderMedia?.reserveMobileTitleSpace();
  const cs=getComputedStyle(heading);
  if(headerMeasure)headerMeasure.font=`${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
  const textWidth=Math.ceil(headerMeasure?headerMeasure.measureText(headerTabDisplay(heading.value)).width:headerTabDisplay(heading.value).length*parseFloat(cs.fontSize)*.6);
  const available=headingViewport.clientWidth;
  if(available>0){
    const width=textWidth+6>available?textWidth+6:available;
    heading.style.setProperty('--heading-display-width',`${width}px`);
  }
  heading.style.setProperty('--header-highlight-width',color&&heading.value?`${Math.min(heading.clientWidth,textWidth+2)}px`:'0px');
  heading.style.setProperty('--header-highlight-height',cs.lineHeight);
  syncOverflowBar(headingViewport,headingScroll,headingScrollStrip);
  globalThis.NotebookHeaderMedia?.fitSides();
  globalThis.NotebookPageInk?.refresh();
  globalThis.NotebookCaret?.refresh();
}
// Resolve nested highlights to leaf text runs so No highlight actually removes
// a partial selection from an older highlight, rather than showing its parent.
function normalizeHighlights(){
  const markers=[...notes.querySelectorAll('span')].filter(el=>el.hasAttribute('data-highlight-action')||checkedTextColor(el.style.backgroundColor));
  if(!markers.length)return;
  const set=new Set(markers),walker=document.createTreeWalker(notes,NodeFilter.SHOW_TEXT),runs=[];
  while(walker.nextNode()){
    const n=walker.currentNode;if(!n.length)continue;
    let el=n.parentElement;
    while(el&&el!==notes&&!set.has(el))el=el.parentElement;
    if(!set.has(el))continue;
    const color=el.dataset.highlightAction==='none'?'':checkedTextColor(el.style.backgroundColor);
    if(color)runs.push([n,color]);
  }
  for(const el of markers){el.style.removeProperty('background-color');delete el.dataset.highlightAction;if(!el.style.length)el.removeAttribute('style');}
  for(const [n,color] of runs){
    let span=n.parentElement;
    if(!span.matches('span')||span.childNodes.length!==1||span.hasAttribute('data-text-alignment')){
      span=document.createElement('span');n.replaceWith(span);span.append(n);
    }
    span.style.backgroundColor=color;
  }
}
function highlightRange(range,color){
  const result=formatSelectedRange(range,span=>{span.dataset.highlightAction=color?'set':'none';if(color)span.style.backgroundColor=color;});
  if(result)normalizeHighlights();
  return result;
}
const highlightDialog=$('textHighlightDialog'),highlightTarget=$('highlightTarget'),highlightValue=$('customHighlightColor');
let highlightContext=null;
const highlightColors=[['Yellow','#fff176'],['Lemon','#fff59d'],['Lime','#ccff90'],['Green','#a5d6a7'],['Mint','#a7ffeb'],['Cyan','#80deea'],['Blue','#90caf9'],['Lavender','#d1c4e9'],['Purple','#ce93d8'],['Pink','#f8bbd0'],['Coral','#ffab91'],['Orange','#ffcc80'],['Peach','#ffe0b2'],['Gray','#e0e0e0'],['White','#ffffff']];
function refreshHighlight(){
  const color=highlightValue.value,scope=highlightTarget.value,ctx=highlightContext;
  const sample=$('highlightPreview').firstElementChild;
  sample.style.backgroundColor=color;
  sample.textContent=scope==='selection'?ctx?.range?.toString().slice(0,150)||'Sample highlighted text':scope==='header'?heading.value||'Sample header':'Sample highlighted text';
  for(const b of $('highlightPalette').children){const active=b.dataset.color===color;b.setAttribute('aria-pressed',String(active));b.textContent=active?'✓':'';}
  $('highlightHelp').textContent=({selection:'Only the highlighted words will change.',notes:'Highlights all note and table text on this page, not the paper or cell backgrounds.',table:'Highlights text in every cell of the current table, without changing cell shading.',header:'Applies to the entire centered header.',page:'Highlights the header and all note and table text on this page.'})[scope];
}
for(const [name,color] of highlightColors){
  const b=document.createElement('button');b.type='button';b.dataset.color=color;b.style.setProperty('--swatch',color);b.style.setProperty('--swatch-ink',inkFor(color));b.title=name;b.setAttribute('aria-label',name);b.addEventListener('click',()=>{highlightValue.value=color;refreshHighlight();});$('highlightPalette').append(b);
}
$('textHighlight').addEventListener('click',()=>{
  const headerFocused=headerIsTarget();capture();hideLinkPreview();
  const range=!headerFocused&&inNotes(savedRange)&&!savedRange.collapsed&&savedRange.toString()?savedRange.cloneRange():null;
  const table=headerFocused?null:currentCell()?.closest('table');
  highlightContext={sheet:activeSheet(),range,table,selection:formattingSelection()};
  highlightTarget.querySelector('[value=selection]').disabled=!range&&!highlightContext.selection.cells.length;
  highlightTarget.querySelector('[value=table]').disabled=!table;
  highlightTarget.value=headerFocused?'header':range||highlightContext.selection.cells.length?'selection':table?'table':'notes';
  refreshHighlight();highlightDialog.showModal();
});
highlightTarget.addEventListener('change',refreshHighlight);highlightValue.addEventListener('input',refreshHighlight);
$('cancelHighlight').addEventListener('click',()=>highlightDialog.close());
function applyHighlight(color){
  const ctx=highlightContext,scope=highlightTarget.value;
  if(!ctx||activeSheet()!==ctx.sheet||(color&&!validColor(color)))return;
  let result=null;
  if(scope==='header'||scope==='page'){
    if(color)heading.style.backgroundColor=color;else heading.style.removeProperty('background-color');
  }
  if(scope==='selection'){if(ctx.selection.cells.length){for(const c of ctx.selection.cells)if(notes.contains(c)){const r=document.createRange();r.selectNodeContents(c);highlightRange(r,color);}}else result=highlightRange(ctx.range,color);}
  else if(['notes','table','page'].includes(scope)){
    const root=scope==='table'?ctx.table:notes;
    if(root&&notes.contains(root)){const r=document.createRange();r.selectNodeContents(root);highlightRange(r,color);}
  }
  highlightDialog.close();
  if(scope==='header')heading.focus({preventScroll:true});
  else if(result){releaseEditorHold();editorTarget='notes';notes.focus({preventScroll:true});const sel=window.getSelection();sel.removeAllRanges();sel.addRange(result);savedRange=result.cloneRange();}
  else if(scope==='selection'&&ctx.selection.cells.length)restoreFormattingSelection(ctx.selection);
  else {savedRange=null;window.getSelection()?.removeAllRanges();}
  changed();
}
$('textHighlightForm').addEventListener('submit',e=>{e.preventDefault();applyHighlight(highlightValue.value);});
$('removeHighlight').addEventListener('click',()=>applyHighlight(''));
highlightDialog.addEventListener('close',()=>{highlightContext=null;});

const workspace=document.querySelector('.workspace');
workspace.inert=true;
status.textContent='Opening notebook storage…';
// Explicit object selection actions. Keep these separate from ordinary text selection.
let cutItem = null, cutClipboardRevision = 0, cutWrite = Promise.resolve(), cutMemoryOnly = false, notebookOwnsClipboard = false;
// Leaving the window allows an external copy to replace the system clipboard.
window.addEventListener('blur',()=>{notebookOwnsClipboard=false;});
const selectionActions = $('selectionActions');
function objectSelection(){
  if(selectedImage && notes.contains(selectedImage))return {kind:'image',node:selectedImage};
  const cells=selectedCells.filter(c=>notes.contains(c));
  if(!cells.length)return null;
  const table=cells[0].closest('table');
  return selectedKind==='table'?{kind:'table',node:table}:{kind:'cells',cells,node:table,axis:['row','column'].includes(selectedKind)?selectedKind:undefined};
}
function copyTarget(includePartial=false){return objectSelection()||nativeTableObject(includePartial);}
// Recognize complete highlighted rows/columns as well as explicit menu
// selections. A single cell or ambiguous whole-table highlight stays generic.
function copiedCellAxis(item){
  if(item?.kind!=='cells'||!item.cells.length)return '';
  if(['row','column'].includes(item.axis))return item.axis;
  if(item.cells.length<2)return '';
  const chosen=new Set(item.cells),table=item.node;
  const rowIds=new Set(item.cells.map(c=>c.parentElement.rowIndex)),colIds=new Set(item.cells.map(c=>c.cellIndex));
  const fullRows=[...rowIds].every(r=>[...table.rows[r].cells].every(c=>chosen.has(c)));
  const fullCols=[...table.rows].every(r=>[...colIds].every(ci=>!r.cells[ci]||chosen.has(r.cells[ci])));
  return fullRows&&!fullCols?'row':fullCols&&!fullRows?'column':'';
}
function axisDescription(item,axis){
  const count=new Set(item.cells.map(c=>axis==='row'?c.parentElement.rowIndex:c.cellIndex)).size;
  return {count,noun:axis+(count===1?'':'s')};
}
function isNotebookDrawing(img){return img?.tagName==='IMG'&&img.alt==='Notebook drawing'&&/^data:image\/png;base64,/i.test(img.getAttribute('src')||'');}
function drawingClipboardMarker(text){return /^Spiral drawing \[[-a-z0-9]+\]$/i.test(text);}
function imageClipboardMarker(text){return drawingClipboardMarker(text)||/^Spiral image \[[-a-z0-9]+\]$/i.test(text);}
function inkClipboardMarker(text){return /^Spiral annotation \[[-a-z0-9]+\]$/i.test(text);}
// Both browser-highlighted text and explicit blue cell selections have
// table actions. Never confuse deleting a cell with deleting its words.
function selectionTableCells(item){
  if(!item||!['table','cells'].includes(item.kind)||!notes.contains(item.node))return [];
  const cells=item.kind==='table'?[...item.node.rows].flatMap(row=>[...row.cells]):item.cells||[];
  return [...new Set(cells)].filter(cell=>notes.contains(cell)&&cell.closest('table')===item.node);
}
function tableSelectionHasWords(item,explicit){
  const range=explicit?null:editorRange();
  if(inNotes(range)&&!range.collapsed)return !!range.toString().replace(/[\u200b\ufeff]/g,'').trim();
  return selectionTableCells(item).some(cell=>cell.textContent.replace(/[\u200b\ufeff]/g,'').trim());
}
let selectionActionsEmpty=false;
function refreshSelectionActions(){
  const explicit=objectSelection(),item=explicit||nativeTableObject(true);
  const empty=!item&&!rangeSelectionAnchor;
  if(empty&&selectionActionsEmpty)return;
  selectionActionsEmpty=empty;
  selectionActions.hidden=!item;
  const drawing=item?.kind==='image'&&isNotebookDrawing(item.node);
  $('editDrawing').disabled=!drawing;
  $('editSelectedDrawing').hidden=!drawing;
  for(const id of ['imageLayoutSelection','resizeArtworkSelection','bringImageFront','sendImageBack','rotateImageLeftSelection','rotateImageRightSelection','moveArtworkSelection'])$(id).hidden=item?.kind!=='image';
  const axis=copiedCellAxis(item),desc=axis?axisDescription(item,axis):null;
  $('selectionActionLabel').textContent=rangeSelectionAnchor?'Tap the last cell of the selection':!item?'':item.kind==='image'?(drawing?'Drawing selected':'Image selected'):item.kind==='table'?'Table selected':desc?`${desc.count} ${desc.noun} selected`:`${item.cells.length} cell${item.cells.length===1?'':'s'} selected`;
  $('copySelection').textContent=item?.kind==='table'?'Copy table':item?.kind==='cells'?'Copy '+(desc?.noun||'cells'):drawing?'Copy drawing':'Copy image';
  $('copySelection').hidden=!!rangeSelectionAnchor;
  $('copyWordsSelection').hidden=!!rangeSelectionAnchor||!item||item.kind==='image'||(item.kind==='cells'&&item.cells.every(isBlankTableCell));
  const tableSelection=item?.kind==='cells'||item?.kind==='table';
  $('cutSelection').hidden=!!rangeSelectionAnchor||!explicit;
  $('deleteSelection').hidden=!!rangeSelectionAnchor||!item||(!tableSelection&&!explicit);
  $('deleteSelection').textContent=item?.kind==='table'?'Delete table':item?.kind==='cells'?'Delete cell'+(item.cells.length===1?'':'s'):'Delete';
  $('deleteSelection').title=tableSelection?'Remove the selected cell(s) or table, including contents':'Delete selected item';
  const wordsButton=$('deleteWordsSelection');
  wordsButton.hidden=!!rangeSelectionAnchor||!tableSelection;
  wordsButton.disabled=tableSelection&&!tableSelectionHasWords(item,explicit);
}
function selectedWords(item){
  const range=editorRange();
  if(!objectSelection()&&inNotes(range)&&!range.collapsed)return range.toString();
  return cutPlain(item);
}
function copyWords(event=null){
  const item=copyTarget(true);if(!item||item.kind==='image'||!storageReady)return false;
  const range=editorRange();
  let payload=null;
  if(!objectSelection()&&inNotes(range)&&!range.collapsed)payload=richRangePayload(range);
  else {
    const cells=selectionTableCells(item), parts=[];
    for(const cell of cells){const r=document.createRange();r.selectNodeContents(cell);const part=richRangePayload(r);if(part)parts.push(part);}
    if(parts.length)payload={kind:'rich',html:parts.map(p=>p.html).join('<br>'),plain:parts.map(p=>p.plain).join('\n')};
  }
  if(!payload)return false;
  if(!writeRichClipboard(payload,event))return false;
  $('selectionActionLabel').textContent='Words copied with text formatting';return true;
}
function selectNotebookImage(img){
  releaseEditorHold();editorTarget='notes';clearTableSelection();closeTableMenu();selectImage(img);
  notes.focus({preventScroll:true});const r=document.createRange();
  if(fixedImageTop(img)!==null){
    const remembered=inNotes(savedRange)?savedRange.cloneRange():null;
    if(remembered){remembered.collapse(true);r.setStart(remembered.startContainer,remembered.startOffset);}
    else {r.selectNodeContents(notes);r.collapse(true);}
    r.collapse(true);
  }else r.selectNode(img);
  const s=window.getSelection();s.removeAllRanges();s.addRange(r);savedRange=r.cloneRange();
  refreshSelectionActions();
}
// Clipboard fragments are actual editable HTML, not flattened words or screenshots.
function richRangePayload(range){
  if(!inNotes(range)||range.collapsed)return null;
  const box=document.createElement('div');box.append(range.cloneContents());
  // cloneContents omits common ancestors (for example a selection inside
  // one bold/highlight span). Reconstruct that formatting and list context.
  let parent=range.commonAncestorContainer;
  if(parent.nodeType!==1)parent=parent.parentElement;
  while(parent&&parent!==notes&&!parent.matches('td,th,table,thead,tbody,tfoot,tr')){
    const block=parent.matches('div,p,h1,h2,h3,h4,h5,h6,blockquote,li');
    const list=parent.matches('ol,ul'),containsItem=!!box.querySelector(':scope > li');
    const entire=range.toString()===parent.textContent&&(!parent.querySelector('img,table')||box.querySelector('img,table'));
    let shell;
    if(list&&!containsItem){parent=parent.parentElement;continue;}
    if(block&&!entire&&!explicitAlignment(parent)&&!box.querySelector('div,p,ul,ol,li,table,blockquote,h1,h2,h3,h4,h5,h6')){
      // A few highlighted letters should paste at the caret, not create a
      // new paragraph/list item. Keep explicit styles on an inline shell.
      shell=document.createElement('span');applyTextStyle(shell,readTextStyle(parent));
      if(checkedFontSize(parent.dataset.fontSize)!==null)setFontSize(shell,Number(parent.dataset.fontSize));
    }else shell=parent.cloneNode(false);
    shell.append(...box.childNodes);box.append(shell);
    parent=parent.parentElement;
  }
  // Preserve the source page/cell's inherited font when the destination
  // has a different default. Explicit descendants still take precedence.
  const inherited=parent&&parent!==notes?parent:notes;
  const base=getComputedStyle(inherited);
  const font=checkedFontFamily(base.fontFamily);
  const size=checkedFontSize(savedFontSize(inherited));
  const applyBase=el=>{
    if(font&&!el.style.fontFamily&&!el.matches('table,img'))el.style.fontFamily=font;
    if(size!==null&&!el.dataset.fontSize&&!el.style.fontSize&&!el.matches('table,img'))setFontSize(el,size);
    if(!el.matches('table,img')){
      if(!el.style.fontWeight&&!el.matches('b,strong,h1,h2,h3,h4,h5,h6'))el.style.fontWeight=base.fontWeight;
      if(!el.style.fontStyle&&!el.matches('i,em'))el.style.fontStyle=base.fontStyle;
      if(!el.style.color)el.style.color=base.color;
      if(!el.style.textDecorationLine&&base.textDecorationLine!=='none')el.style.textDecorationLine=base.textDecorationLine;
    }
  };
  for(const child of [...box.childNodes]){
    if(child.nodeType===3){const span=document.createElement('span');child.replaceWith(span);span.append(child);applyBase(span);}
    else if(child.nodeType===1)applyBase(child);
  }
  const html=cleanHTML(box.innerHTML);
  return html?{kind:'rich',html,plain:range.toString()}:null;
}
function richHeaderPayload(){
  const held=holdIsCurrent()&&editorHold.target==='header'?editorHold:null;
  const start=held?.headerStart??heading.selectionStart,end=held?.headerEnd??heading.selectionEnd;
  const plain=heading.value.slice(start,end);if(!plain)return null;
  const span=document.createElement('span'),cs=getComputedStyle(heading),headerSize=checkedFontSize(savedFontSize(heading),true);
  const headerStyle=safeHeaderStyle({'font-family':cs.fontFamily,'font-weight':cs.fontWeight,'font-style':cs.fontStyle,'text-decoration-line':cs.textDecorationLine,color:cs.color,'background-color':heading.style.backgroundColor});
  span.textContent=plain;applyTextStyle(span,headerStyle);
  if(headerSize!==null)setFontSize(span,Math.min(26,headerSize));
  return {kind:'rich',html:cleanHTML(span.outerHTML),plain,headerSize,headerStyle};
}
function writeRichClipboard(payload,event=null){
  if(!payload)return false;
  const html=cutHTML(payload);
  if(event?.clipboardData){
    try{event.clipboardData.setData('text/plain',payload.plain||'');}catch{}
    try{event.clipboardData.setData('text/html',html);}catch{}
    try{event.clipboardData.setData(spiralClipboardType,html);}catch{}
  }else if(navigator.clipboard?.write&&typeof ClipboardItem==='function'){
    try{navigator.clipboard.write([new ClipboardItem({'text/plain':new Blob([payload.plain||''],{type:'text/plain'}),'text/html':new Blob([html],{type:'text/html'})})]).catch(()=>{});}catch{}
  }
  rememberCut(payload,'Copied');
  $('cutClipboardStatus').textContent='Selection copied with formatting. Paste it into the notebook.';
  return true;
}
function copyRichSelection(event=null,header=false){
  if(!storageReady||syncApplying||externalChange||deletedHere)return false;
  return writeRichClipboard(header?richHeaderPayload():richRangePayload(editorRange()),event);
}
function pasteRichHeader(payload){
  if(payload?.kind!=='rich')return false;
  const t=document.createElement('template');t.innerHTML=cleanHTML(payload.html);
  // The header is a single-line input, not a rich-text document. Only
  // uniform title formatting can be represented there.
  const plain=(payload.plain??t.content.textContent).replace(/[\r\n]+/g,' ');
  if(!plain)return false;
  const held=holdIsCurrent()&&editorHold.target==='header'?editorHold:null;
  const start=held?.headerStart??heading.selectionStart,end=held?.headerEnd??heading.selectionEnd;
  const room=Math.max(0,heading.maxLength-heading.value.length+(end-start));
  if(!room)return false;
  releaseEditorHold();heading.focus({preventScroll:true});heading.setRangeText(plain.slice(0,room),start,end,'end');
  if(payload.headerStyle){restoreHeaderStyle(payload.headerStyle);if(checkedFontSize(payload.headerSize,true)!==null)setFontSize(heading,payload.headerSize);}
  heading.dispatchEvent(new Event('input',{bubbles:true}));updateTools();return true;
}
function pasteRichPayload(payload,range){
  const safe=cleanHTML(payload.html||'');if(!safe)return false;
  savedRange=inNotes(range)?range.cloneRange():null;
  clearTableSelection();selectImage(null);closeTableMenu();restoreSelection();
  const sel=window.getSelection(),r=sel?.rangeCount?sel.getRangeAt(0):null;if(!inNotes(r))return false;
  const template=document.createElement('template');template.innerHTML=safe;
  const fragment=template.content;
  const complex=!!fragment.querySelector('table,img,[data-text-alignment],ul,ol');
  // A single copied paragraph is commonly represented by a DIV/P wrapper,
  // even when the user copied only its words. Insert that run inline rather
  // than asking the browser to insert a new paragraph after the chosen line.
  // Retain every sanitized text style on the wrapper and its descendants.
  let insertionHTML=safe;
  if(!complex&&typeof payload.plain==='string'&&payload.plain.length){
    if(!/^\s/.test(payload.plain))while(fragment.firstChild?.nodeType===3&&!fragment.firstChild.textContent.trim())fragment.firstChild.remove();
    if(!/\s$/.test(payload.plain))while(fragment.lastChild?.nodeType===3&&!fragment.lastChild.textContent.trim())fragment.lastChild.remove();
    insertionHTML=template.innerHTML;
  }
  const significant=[...fragment.childNodes].filter(n=>n.nodeType!==3||n.textContent.trim());
  if(!complex&&significant.length===1&&significant[0].nodeType===1){
    const original=significant[0];
    if(original.matches('div,p')&&!explicitAlignment(original)&&
       !original.querySelector('div,p,blockquote,h1,h2,h3,h4,h5,h6,br')){
      const span=document.createElement('span');
      for(const a of original.attributes)span.setAttribute(a.name,a.value);
      span.append(...[...original.childNodes].map(n=>n.cloneNode(true)));
      insertionHTML=span.outerHTML;
    }
  }
  // Normal inline content uses native rich insertion, retaining browser undo.
  if(!complex&&document.execCommand('insertHTML',false,insertionHTML)){capture();changed();return true;}
  // Structural groups retain their DOM metadata verbatim. Inserting at a
  // top-level block boundary avoids nesting a copied table inside a span,
  // paragraph or other table. Split a normal paragraph at the actual caret.
  const block=!!fragment.querySelector('table,ul,ol,div,p,blockquote,h1,h2,h3,h4,h5,h6,[data-text-alignment]');
  const overlays=[...fragment.querySelectorAll('img')].filter(i=>fixedImageTop(i)!==null);
  const startRect=r.getBoundingClientRect(),destTop=Math.max(0,startRect.top-notes.getBoundingClientRect().top);
  const oldTop=overlays.length?Math.min(...overlays.map(fixedImageTop)):0;
  for(const img of overlays){img.remove();const top=Math.max(0,Math.min(1000000,Math.round((startRect.height?destTop:0)+fixedImageTop(img)-oldTop)));img.dataset.imageTop=String(top);for(const attr of ['data-image-anchor','data-image-anchor-start','data-image-anchor-end'])img.removeAttribute(attr);}
  r.deleteContents();r.collapse(true);
  let last=fragment.lastChild;
  if(last&&block&&r.startContainer!==notes){
    let anchor=r.startContainer;while(anchor.parentNode&&anchor.parentNode!==notes)anchor=anchor.parentNode;
    if(anchor.parentNode===notes){
      // A caret in plain top-level text can be split directly.
      if(anchor.nodeType===3){const offset=r.startContainer===anchor?r.startOffset:anchor.length;const right=anchor.splitText(offset);notes.insertBefore(fragment,right);}
      else if(anchor.matches('div,p,h1,h2,h3,h4,h5,h6,blockquote,span')&&!anchor.querySelector('table,ul,ol')){
        const tail=document.createRange();tail.setStart(r.startContainer,r.startOffset);tail.setEnd(anchor,anchor.childNodes.length);
        const rest=anchor.cloneNode(false);rest.append(tail.extractContents());
        anchor.after(fragment);
        if(rest.textContent||rest.querySelector('br,img'))last.after(rest);
        if(!anchor.textContent&&!anchor.querySelector('img,table,br'))anchor.remove();
      }else anchor.after(fragment);
    }else notes.append(fragment);
  }else if(last)r.insertNode(fragment);
  for(const img of overlays){
    const placement=imagePlacement(img);setImagePlacement(img,placement,nextImageLayer(placement));notes.append(img);
    rememberImageTextRange(img,r);if(besideAlignment(imageAlignment(img))){const offset=artworkTextOffset(r);if(offset!==null)img.dataset.imageAnchor=String(offset);}
  }
  if(last&&notes.contains(last)){r.setStartAfter(last);r.collapse(true);}
  else if(!inNotes(r)){r.selectNodeContents(notes);r.collapse(false);}
  sel.removeAllRanges();sel.addRange(r);capture();changed();return true;
}
function encodeCut(item,copy=false){
  if(item.kind==='image'||item.kind==='table')return {kind:item.kind,html:cleanHTML(item.node.outerHTML)};
  const r0=Math.min(...item.cells.map(c=>c.parentElement.rowIndex)),c0=Math.min(...item.cells.map(c=>c.cellIndex));
  const axis=copy?copiedCellAxis(item):'';
  const indexes=axis?[...new Set(item.cells.map(c=>axis==='row'?c.parentElement.rowIndex:c.cellIndex))].sort((a,b)=>a-b):[];
  const compact=new Map(indexes.map((n,i)=>[n,i]));
  const dims=axis?tableDimensions(item.node):null;
  const shell=item.node.cloneNode(false);
  const cells=item.cells.map(c=>{
    const clone=c.cloneNode(true);const rgb=c.style.backgroundColor.match(/\d+/g);
    if(rgb&&rgb.length>=3)clone.dataset.cellShade='#'+rgb.slice(0,3).map(n=>Number(n).toString(16).padStart(2,'0')).join('');
    const design=readDesign(item.node),edges=readCellBorders(c);
    for(const side of borderSides){const neighbor=neighborCell(item.node,c,side),other=neighbor?readCellBorders(neighbor)[oppositeSide[side]]:undefined;const own=edges[side];const override=(side==='top'||side==='left')?(other??own):(own??other);edges[side]=override!==undefined?override:(matchesBorder(design.borders,side,!!neighbor)?defaultBorder(design):false);}
    writeCellBorders(clone,edges);
    if(!clone.style.fontWeight&&c.dataset.tableThemeWeight)clone.style.fontWeight=c.dataset.tableThemeWeight;
    return {r:axis==='row'?compact.get(c.parentElement.rowIndex):axis==='column'?c.parentElement.rowIndex:c.parentElement.rowIndex-r0,c:axis==='column'?compact.get(c.cellIndex):axis==='row'?c.cellIndex:c.cellIndex-c0,html:cleanHTML(c.innerHTML),cellHTML:cleanHTML('<table><tbody><tr>'+clone.outerHTML+'</tr></tbody></table>')};
  });
  return {kind:'cells',cells,tableDesign:cleanHTML(shell.outerHTML),...(copy&&!axis?{pasteChoice:true}:{}),...(axis?{axis,axisRows:axis==='row'?indexes.length:dims.rows,axisCols:axis==='column'?indexes.length:dims.cols}:{})};
}
function clipboardCellDimensions(payload){
  let rows=0,cols=0;
  for(const c of payload.cells||[]){rows=Math.max(rows,c.r+1);cols=Math.max(cols,c.c+1);}
  if(['row','column'].includes(payload.axis)){
    if(Number.isSafeInteger(payload.axisRows)&&payload.axisRows>=rows)rows=payload.axisRows;
    if(Number.isSafeInteger(payload.axisCols)&&payload.axisCols>=cols)cols=payload.axisCols;
  }
  return {rows,cols};
}
function cellFragmentTable(payload){
  const template=document.createElement('template');template.innerHTML=cleanHTML(payload.tableDesign||'<table></table>');
  const table=template.content.querySelector('table')||document.createElement('table');table.replaceChildren();
  const body=table.createTBody(),{rows,cols}=clipboardCellDimensions(payload);
  if(!Number.isInteger(rows)||!Number.isInteger(cols)||rows<1||cols<1||rows*cols>20000)return null;
  const map=new Map(payload.cells.map(c=>[c.r+':'+c.c,c]));
  for(let r=0;r<rows;r++){
    const row=body.insertRow();for(let c=0;c<cols;c++){
      const data=map.get(r+':'+c);const t=document.createElement('template');t.innerHTML=cleanHTML(data?.cellHTML||'');
      const cell=t.content.querySelector('td,th')||document.createElement(r===0?'th':'td');
      cell.innerHTML=data?cleanHTML(data.html)||'<br>':'<br>';row.append(cell);
    }
  }
  return table;
}
function cutPlain(item){
  if(item.kind==='image')return item.node.alt||'Image';
  if(item.kind==='table')return Array.from(item.node.rows,r=>Array.from(r.cells,c=>c.innerText).join('\t')).join('\n');
  const rows=new Map();for(const c of item.cells){const r=c.parentElement.rowIndex;if(!rows.has(r))rows.set(r,[]);rows.get(r).push(c);}
  return [...rows.entries()].sort((a,b)=>a[0]-b[0]).map(([,cells])=>cells.sort((a,b)=>a.cellIndex-b.cellIndex).map(c=>c.innerText).join('\t')).join('\n');
}
function cutHTML(payload){
  const wrapper=document.createElement('div');wrapper.dataset.spiralCut=payload.kind;
  if(payload.kind==='cells'){
    if(payload.pasteChoice)wrapper.dataset.spiralPasteChoice='1';
    if(['row','column'].includes(payload.axis)){wrapper.dataset.spiralAxis=payload.axis;wrapper.dataset.spiralRows=payload.axisRows;wrapper.dataset.spiralCols=payload.axisCols;}
    const table=cellFragmentTable(payload);if(!table)return '';
    table.dataset.spiralCut='cells';if(payload.pasteChoice)table.dataset.spiralPasteChoice='1';
    if(payload.axis){table.dataset.spiralAxis=payload.axis;table.dataset.spiralRows=payload.axisRows;table.dataset.spiralCols=payload.axisCols;}
    for(const c of payload.cells){const el=table.rows[c.r].cells[c.c];el.dataset.spiralRow=c.r;el.dataset.spiralCol=c.c;el.dataset.spiralCellDesign='1';}
    wrapper.append(table);
  }else if(payload.kind==='ink'){wrapper.dataset.spiralInk=JSON.stringify(payload.ink);wrapper.textContent=payload.plain||'Annotation';}
  else {wrapper.innerHTML=payload.html||'';if(payload.kind==='image'&&payload.headerArtwork)wrapper.dataset.spiralHeaderArtwork=JSON.stringify(payload.headerArtwork);if(payload.kind==='rich'&&payload.headerStyle){wrapper.dataset.spiralHeaderStyle=JSON.stringify(payload.headerStyle);if(payload.headerSize!=null)wrapper.dataset.spiralHeaderSize=String(payload.headerSize);}}
  return wrapper.outerHTML;
}
function parseCutHTML(html){
  if(!html||!html.includes('data-spiral-cut'))return null;
  const t=document.createElement('template');t.innerHTML=html;const wrapper=t.content.querySelector('[data-spiral-cut]');if(!wrapper)return null;
  const kind=wrapper.dataset.spiralCut;
  if(kind==='image'){
    const safe=cleanHTML(wrapper.innerHTML),fragment=document.createElement('template');fragment.innerHTML=safe;
    const img=fragment.content.querySelector('img');if(!img)return null;
    let headerArtwork;
    try{
      if(wrapper.dataset.spiralHeaderArtwork){
        const meta=JSON.parse(wrapper.dataset.spiralHeaderArtwork);
        const entry=sanitizeHeaderMedia([{...meta,src:img.getAttribute('src'),alt:img.getAttribute('alt')||'Header image'}])[0];
        if(entry){const {src,alt,...artwork}=entry;headerArtwork=artwork;}
      }
    }catch{}
    return {kind,html:safe,...(headerArtwork?{headerArtwork}:{})};
  }
  if(kind==='table')return {kind,html:cleanHTML(wrapper.innerHTML)};
  if(kind==='rich'){
    let headerStyle;try{if(wrapper.dataset.spiralHeaderStyle)headerStyle=safeHeaderStyle(JSON.parse(wrapper.dataset.spiralHeaderStyle));}catch{}
    return {kind,html:cleanHTML(wrapper.innerHTML),...(headerStyle?{headerStyle,headerSize:checkedFontSize(wrapper.dataset.spiralHeaderSize,true)}:{})};
  }
  if(kind==='ink'){try{const ink=JSON.parse(wrapper.dataset.spiralInk);return ink?{kind,ink,plain:wrapper.textContent}:null;}catch{return null;}}
  if(kind==='cells'){
    // Also accept the old clipboard format (direct div children).
    const table=wrapper.tagName==='TABLE'?wrapper:wrapper.firstElementChild?.tagName==='TABLE'?wrapper.firstElementChild:null;
    const elements=(table?Array.from(table.rows).flatMap(r=>Array.from(r.cells)):[...wrapper.children]).filter(el=>el.hasAttribute('data-spiral-row')&&el.hasAttribute('data-spiral-col'));
    const axis=wrapper.dataset.spiralAxis||table?.dataset.spiralAxis;
    const pasteChoice=(wrapper.dataset.spiralPasteChoice||table?.dataset.spiralPasteChoice)==='1';
    let cells=elements.map(el=>({r:Number(el.dataset.spiralRow),c:Number(el.dataset.spiralCol),html:cleanHTML(el.innerHTML),...(el.dataset.spiralCellDesign==='1'?{cellHTML:cleanHTML('<table><tbody><tr>'+el.outerHTML+'</tr></tbody></table>')}:{})}));
    // The axis clipboard represents a full rectangle, so even if a mobile
    // serializer removes cell markers, the remaining table is sufficient.
    if(table&&(['row','column'].includes(axis)||(pasteChoice&&!elements.length))&&elements.length!==Array.from(table.rows).reduce((n,r)=>n+r.cells.length,0)){
      cells=Array.from(table.rows,(row,r)=>Array.from(row.cells,(el,c)=>({r,c,html:cleanHTML(el.innerHTML),cellHTML:cleanHTML('<table><tbody><tr>'+el.outerHTML+'</tr></tbody></table>')}))).flat();
    }
    if(cells.length&&cells.every(c=>Number.isInteger(c.r)&&Number.isInteger(c.c)&&c.r>=0&&c.c>=0&&c.r<1000&&c.c<1000))return {kind,cells,tableDesign:table?cleanHTML(table.cloneNode(false).outerHTML):undefined,...(pasteChoice?{pasteChoice:true}:{}),...(['row','column'].includes((wrapper.dataset.spiralAxis||table?.dataset.spiralAxis))?{axis:wrapper.dataset.spiralAxis||table.dataset.spiralAxis,axisRows:Number(wrapper.dataset.spiralRows||table?.dataset.spiralRows),axisCols:Number(wrapper.dataset.spiralCols||table?.dataset.spiralCols)}:{})};
  }
  return null;
}
// Some clipboard implementations (notably mobile WebKit) strip custom data
// attributes or expose only plain text. Match the exact copied text to our
// local structured clipboard, never substitute an unrelated earlier copy.
let structuredClipboardEligible=true;
function clipboardTextKey(text){return String(text||'').replace(/\r\n?/g,'\n').replace(/\u00a0/g,' ').replace(/[\t\n ]+/g,' ').trim();}
function matchingStructuredClipboard(payload,plain){return structuredClipboardEligible&&payload&&['table','cells','rich'].includes(payload.kind)&&clipboardTextKey(plain)!==''&&clipboardTextKey(plain)===clipboardTextKey(payload.plain);}
function ordinaryTableClipboard(html){
  if(!html||!/<table[\s>]/i.test(html))return null;
  const t=document.createElement('template');t.innerHTML=html;
  const table=t.content.querySelector('table');if(!table||!table.rows.length)return null;
  const other=t.content.cloneNode(true);other.querySelectorAll('table,style,meta,link,script').forEach(n=>n.remove());
  if(other.textContent.trim()||other.querySelector('img')||t.content.querySelectorAll('table').length!==1)return null;
  return {kind:'table',html:cleanHTML(table.outerHTML)};
}
function rememberCut(payload,operation='Cut'){
  cutItem=payload;structuredClipboardEligible=true;notebookOwnsClipboard=true;const revision=++cutClipboardRevision;cutMemoryOnly=false;
  $('cutClipboardStatus').textContent=operation==='Copied'?(payload.axis==='row'?'Rows copied. Tap a destination cell, then paste below.':payload.axis==='column'?'Columns copied. Tap a destination cell, then paste to the right.':'Copied item is ready to paste.'):'Cut item is ready to paste.';
  if(payload.kind==='table'){
    ++clipboardRequest;copiedTableHTML=payload.html;clipboardLocalOnly=true;refreshPasteButton();
  }
  cutWrite=cutWrite.catch(()=>{}).then(async()=>{
    try{
      await store.writeCutClipboard(payload);
      if(payload.kind==='table')await store.writeTableClipboard(payload.html);
      if(revision===cutClipboardRevision&&payload.kind==='table'){clipboardLocalOnly=false;refreshPasteButton();}
    }catch{if(revision===cutClipboardRevision){cutMemoryOnly=true;$('cutClipboardStatus').textContent='Clipboard item is available in this window only. Paste before closing.';}}
  });
}
// A structural delete shifts the surviving cells in each affected row.
// This is explicit button behavior; Delete/Backspace on filled cells retains
// the existing clear-contents behavior.
function removeSelectedTableCells(item){
  if(!storageReady||syncApplying||externalChange||deletedHere)return false;
  const cells=selectionTableCells(item);if(!cells.length)return false;
  const table=item.node;
  const tableCellCount=[...table.rows].reduce((sum,row)=>sum+row.cells.length,0);
  const removesTable=cells.length===tableCellCount;
  let prompt;
  if(removesTable)prompt='Delete the selected table and all of its contents?';
  else prompt='Delete the selected '+(cells.length===1?'cell and its contents':'cells and their contents')+'? Cells to the right will shift left. A row with no remaining cells will be removed.';
  // Returning handled even on Cancel prevents a native Backspace from
  // deleting the browser range or replacing the table instead.
  if(!confirm(prompt))return true;
  const first=[...cells].sort((a,b)=>a.parentElement.rowIndex-b.parentElement.rowIndex||a.cellIndex-b.cellIndex)[0];
  const r0=first.parentElement.rowIndex,c0=first.cellIndex;
  const rows=new Set(cells.map(c=>c.parentElement));
  clearTableSelection();selectImage(null);
  if(removesTable)removeWholeTable(table);
  else{
    const firstRow=table.rows[0];
    for(const cell of cells)cell.remove();
    for(const row of rows)if(!row.cells.length)row.remove();
    if(!table.rows.length)removeWholeTable(table);
    else{
      if(firstRow!==table.rows[0])normalizeHeaders(table);
      const row=table.rows[Math.min(r0,table.rows.length-1)];
      focusCell(row.cells[Math.min(c0,row.cells.length-1)]);
    }
  }
  closeTableMenu();refreshSelectionActions();changed();return true;
}
function removeEmptySelectedCells(cells){
  return removeSelectedTableCells({kind:'cells',node:cells[0]?.closest('table'),cells});
}
// Gather only the selected character spans, never the DOM cells, borders,
// non-text artwork or the unselected words on either side of the highlight.
function selectedTableTextEdits(item,explicit,range){
  let cells=selectionTableCells(item);
  if(!explicit&&inNotes(range)&&!range.collapsed){
    // Native text selections crossing rows are linear, not rectangular.
    // Include all cells the real range crosses; individual text-node
    // boundaries below prevent deletion of any unhighlighted characters.
    cells=[...item.node.rows].flatMap(row=>[...row.cells]).filter(cell=>range.intersectsNode(cell));
  }
  const edits=[];
  for(const cell of cells){
    const walker=document.createTreeWalker(cell,NodeFilter.SHOW_TEXT);
    for(let node=walker.nextNode();node;node=walker.nextNode()){
      if(cellAt(node)!==cell||!node.length)continue;
      if(!explicit&&inNotes(range)&&!range.collapsed&&!range.intersectsNode(node))continue;
      const start=!explicit&&range?.startContainer===node?range.startOffset:0;
      const end=!explicit&&range?.endContainer===node?range.endOffset:node.length;
      if(end>start)edits.push({cell,node,start,end});
    }
  }
  return edits;
}
function deleteSelectedWords(){
  if(!storageReady||syncApplying||externalChange||deletedHere||rangeSelectionAnchor)return false;
  const explicit=objectSelection(),item=explicit||nativeTableObject(true);
  if(!item||item.kind==='image')return false;
  const range=explicit?null:editorRange()?.cloneRange();
  if(!explicit&&(!inNotes(range)||range.collapsed))return false;
  const edits=selectedTableTextEdits(item,explicit,range);
  if(!edits.length)return false;
  const first=edits[0],affected=new Set(edits.map(e=>e.cell));
  clearTableSelection();selectImage(null);
  for(const {node,start,end} of edits)node.deleteData(start,end-start);
  // Restore a caret-sized placeholder only in a truly empty cell, never
  // detach an image or discard styles/content from a surviving cell.
  for(const cell of affected){
    if(!cell.textContent.length&&!cell.querySelector('img,table'))cell.replaceChildren(document.createElement('br'));
  }
  focusCell(first.cell);
  if(!explicit&&notes.contains(first.node)){
    const caret=document.createRange();caret.setStart(first.node,Math.min(first.start,first.node.length));caret.collapse(true);
    const selection=window.getSelection();selection.removeAllRanges();selection.addRange(caret);savedRange=caret.cloneRange();
  }
  closeTableMenu();refreshSelectionActions();changed();return true;
}
function deleteSelectedStructure(){
  if(rangeSelectionAnchor)return false;
  const item=copyTarget(true);if(!item)return false;
  return item.kind==='image'?removeSelectionItem(item):removeSelectedTableCells(item);
}
function removeSelectionItem(item,removeEmpty=true){
  if(!item||!storageReady||syncApplying||externalChange||deletedHere)return false;
  if(item.kind==='image'){
    const img=item.node;if(!notes.contains(img))return false;
    if(fixedImageTop(img)!==null&&img.parentElement===notes){
      selectImage(null);clearTableSelection();img.remove();closeTableMenu();
      refreshSelectionActions();artworkChanged();return true;
    }
    // Do not remove a wrapper if it contains any other text, table or image.
    const parent=img.parentElement, onlyImage=parent!==notes&&parent.matches('div,p')&&parent.childNodes.length===1;
    const r=document.createRange();releaseEditorHold();editorTarget='notes';selectImage(null);clearTableSelection();
    if(onlyImage){clearRuledFlowBlock(parent);parent.style.removeProperty('padding-bottom');parent.replaceChildren(document.createElement('br'));r.selectNodeContents(parent);r.collapse(true);}
    else {r.setStartBefore(img);r.collapse(true);img.remove();if(parent.matches('td,th')&&!parent.childNodes.length)parent.append(document.createElement('br'));}
    notes.focus({preventScroll:true});const s=window.getSelection();s.removeAllRanges();s.addRange(r);savedRange=r.cloneRange();activeCell=cellAt(r.startContainer);
  }else if(item.kind==='table'){
    if(!notes.contains(item.node))return false;
    clearTableSelection();selectImage(null);removeWholeTable(item.node);
  }else{
    const cells=item.cells.filter(c=>notes.contains(c));if(!cells.length)return false;
    if(removeEmpty&&cells.every(isBlankTableCell))return removeEmptySelectedCells(cells);
    clearTableSelection();selectImage(null);
    for(const c of cells)c.replaceChildren(document.createElement('br'));
    focusCell(cells[0]);
  }
  closeTableMenu();refreshSelectionActions();changed();return true;
}
// A nonprinting marker lets a plain-text-only clipboard refer to an all-blank
// structured copy. Never insert the marker as ordinary notebook text.
const emptyCellClipboardMarker='\u2063\u200b\u2063';
function writeSelectionClipboard(item,payload,event){
  const words=cutPlain(item);
  const plain=item.kind==='image'?(isNotebookDrawing(item.node)?'Spiral drawing [':'Spiral image [')+makeSubjectId()+']':item.kind==='cells'&&item.cells.every(isBlankTableCell)&&!clipboardTextKey(words)?emptyCellClipboardMarker:words;
  const html=cutHTML(payload);payload.plain=plain;
  if(event?.clipboardData){
    try{event.clipboardData.setData('text/plain',plain);}catch{}
    try{event.clipboardData.setData('text/html',html);}catch{}
    // Optional redundancy; unsupported platforms still use standard HTML.
    try{event.clipboardData.setData(spiralClipboardType,html);}catch{}
  }
  else if(navigator.clipboard?.write&&typeof ClipboardItem==='function'){
    try{
      const data={'text/plain':new Blob([plain],{type:'text/plain'}),'text/html':new Blob([html],{type:'text/html'})};
      if(isNotebookDrawing(item.node)){
        const raw=atob(item.node.src.split(',')[1]);data['image/png']=new Blob([Uint8Array.from(raw,c=>c.charCodeAt(0))],{type:'image/png'});
      }
      navigator.clipboard.write([new ClipboardItem(data)]).catch(()=>{});
    }catch{}
  }
}
function copySelected(event=null,item=objectSelection()||nativeTableObject()){
  if(!item||!storageReady||syncApplying||externalChange||deletedHere)return false;
  const payload=encodeCut(item,true);
  writeSelectionClipboard(item,payload,event);rememberCut(payload,'Copied');
  $('selectionActionLabel').textContent=item.kind==='table'?'Table copied':item.kind==='cells'?payload.axis?(payload.axis==='row'?'Rows copied — paste below':'Columns copied — paste right'):'Cells copied — paste to add':isNotebookDrawing(item.node)?'Drawing copied':'Image copied';
  return true;
}
function cutSelected(event=null){
  const item=objectSelection();if(!item||!storageReady||syncApplying||externalChange||deletedHere)return false;
  const payload=encodeCut(item);writeSelectionClipboard(item,payload,event);
  rememberCut(payload);return removeSelectionItem(item,false);
}
// Extend the destination only as far as needed. Keep all existing cells
// in place, and construct just the missing cells using the normal table
// insertion formatting rules (including the header and table theme).
function expandTableForPaste(table,rows,cols){
  const existing=[...table.rows];
  for(const row of existing){
    const source=row.cells[row.cells.length-1]||null;
    const header=row.rowIndex===0&&row.cells[0]?.tagName==='TH';
    while(row.cells.length<cols)blankCell(row,-1,source,header);
  }
  const source=existing[existing.length-1];
  while(table.rows.length<rows){
    const row=table.insertRow(-1);
    for(let c=0;c<cols;c++)blankCell(row,-1,source?.cells[c]||null);
  }
}
function applyClipboardCell(cell,data){
  if(data.cellHTML){
    const template=document.createElement('template');template.innerHTML=cleanHTML(data.cellHTML);
    const source=template.content.querySelector('td,th');
    if(source){
      for(const name of ['data-font-size','data-cell-shade','data-cell-borders','style'])cell.removeAttribute(name);
      for(const a of source.attributes)cell.setAttribute(a.name,a.value);
    }
  }
  cell.innerHTML=cleanHTML(data.html)||'<br>';
}
// Full rows and columns are inserted, never overwritten. Align to the
// entire table, using the currently tapped cell only to pick the position.
function insertCopiedAxis(table,anchor,payload){
  const {rows,cols}=clipboardCellDimensions(payload),dims=tableDimensions(table);
  if(!Number.isSafeInteger(rows)||!Number.isSafeInteger(cols)||rows<1||cols<1||rows*cols>20000)return false;
  const rowMode=payload.axis==='row',existing=[...table.rows],r0=anchor.parentElement.rowIndex,c0=anchor.cellIndex;
  const width=Math.max(dims.cols,cols),height=Math.max(dims.rows,rows);
  const added=rowMode?rows*width+(cols>dims.cols?existing.reduce((n,r)=>n+width-r.cells.length,0):0):
    (height-dims.rows)*dims.cols+height*cols+existing.reduce((n,r)=>n+Math.max(0,(rows>dims.rows?dims.cols:c0+1)-r.cells.length),0);
  if(!Number.isSafeInteger(added)||added>20000){alert('This paste would add too many cells at once. Please paste a smaller selection.');return false;}
  clearTableSelection();selectImage(null);
  const map=new Map(payload.cells.map(c=>[c.r+':'+c.c,c]));
  let first=null;
  if(rowMode){
    if(cols>dims.cols)expandTableForPaste(table,dims.rows,width);
    const source=anchor.parentElement;
    for(let r=0;r<rows;r++){
      const row=table.insertRow(r0+1+r);
      for(let c=0;c<width;c++){
        const cell=blankCell(row,-1,source.cells[c]||null),data=map.get(r+':'+c);
        if(data)applyClipboardCell(cell,data);
        if(!first)first=cell;
      }
    }
  }else{
    if(rows>dims.rows)expandTableForPaste(table,height,dims.cols);
    for(const [r,row] of [...table.rows].entries()){
      const source=row.cells[c0]||row.cells[row.cells.length-1]||null;
      const header=r===0&&row.cells[0]?.tagName==='TH';
      while(row.cells.length<c0+1)blankCell(row,-1,source,header);
      for(let c=0;c<cols;c++){
        const cell=blankCell(row,c0+1+c,source,header),data=map.get(r+':'+c);
        if(data)applyClipboardCell(cell,data);
        if(!first)first=cell;
      }
    }
  }
  focusCell(first);closeTableMenu();changed();return true;
}
function alignCellCopyForInsertion(payload,anchor,axis){
  const {rows,cols}=clipboardCellDimensions(payload);
  const ri=anchor.parentElement.rowIndex,ci=anchor.cellIndex;
  return {...payload,pasteChoice:false,axis,
    axisRows:axis==='row'?rows:ri+rows,
    axisCols:axis==='column'?cols:ci+cols,
    cells:payload.cells.map(c=>({...c,r:c.r+(axis==='column'?ri:0),c:c.c+(axis==='row'?ci:0)}))};
}
const cellPasteDialog=$('cellPasteDialog');
let pendingCellPaste=null;
function chooseCellPaste(payload,cell){
  if(cellPasteDialog.open)return false;
  pendingCellPaste={payload,cell,sheet:activeSheet()};
  const {rows,cols}=clipboardCellDimensions(payload);
  $('cellPasteSummary').textContent=payload.cells.length===1?'Add the copied cell to a new row or column, or replace the selected cell.':`Add the copied ${rows} × ${cols} cell group as new rows or columns, or paste into existing cells.`;
  cellPasteDialog.showModal();return true;
}
function finishCellPaste(mode){
  const pending=pendingCellPaste;pendingCellPaste=null;
  if(cellPasteDialog.open)cellPasteDialog.close();
  if(!pending||activeSheet()!==pending.sheet||!notes.contains(pending.cell)||!storageReady||syncApplying||externalChange||deletedHere)return;
  const {cell,payload}=pending;
  clearTableSelection();selectImage(null);focusCell(cell);
  if(mode==='cancel')return;
  let ok=false;
  if(mode==='row'||mode==='column')ok=insertCopiedAxis(cell.closest('table'),cell,alignCellCopyForInsertion(payload,cell,mode));
  else if(mode==='replace')ok=pasteCutPayload({...payload,pasteChoice:false},savedRange);
  if(ok)$('cutClipboardStatus').textContent=mode==='row'?'Copied cells inserted below.':mode==='column'?'Copied cells inserted to the right.':'Copied cells pasted.';
}
for(const b of cellPasteDialog.querySelectorAll('[data-cell-paste]'))b.addEventListener('click',()=>finishCellPaste(b.dataset.cellPaste));
cellPasteDialog.addEventListener('cancel',e=>{e.preventDefault();finishCellPaste('cancel');});
function pasteCutPayload(payload,range=savedRange,preservePlacement=false){
  if(!payload||!storageReady||syncApplying||externalChange||deletedHere)return false;
  if(payload.kind==='rich')return pasteRichPayload(payload,range);
  if(payload.kind==='ink')return !!globalThis.NotebookPageInk?.pastePayload(payload);
  if(payload.kind==='words'){savedRange=inNotes(range)?range.cloneRange():null;clearTableSelection();selectImage(null);restoreSelection();document.execCommand('insertText',false,payload.plain||'');capture();changed();return true;}
  if(payload.kind==='cells'){
    let cell=selectedKind!=='table'&&selectedCells.length?selectedCells[0]:(inNotes(range)?cellAt(range.startContainer):currentCell());
    // If the copied group is still selected, a direct Paste duplicates it
    // after the last selected row/column. A newly tapped cell remains the
    // destination as usual.
    if(payload.axis&&selectedKind===payload.axis&&selectedCells.length){
      const index=c=>payload.axis==='row'?c.parentElement.rowIndex:c.cellIndex;
      cell=selectedCells.reduce((last,c)=>index(c)>index(last)?c:last,selectedCells[0]);
    }
    if(!cell){const table=cellFragmentTable(payload);return table?pasteCutPayload({kind:'table',html:table.outerHTML},range):false;}
    const table=cell.closest('table'),r0=cell.parentElement.rowIndex,c0=cell.cellIndex;
    if(!Array.isArray(payload.cells)||!payload.cells.length||!payload.cells.every(c=>c&&Number.isSafeInteger(c.r)&&Number.isSafeInteger(c.c)&&c.r>=0&&c.c>=0))return false;
    if(['row','column'].includes(payload.axis))return insertCopiedAxis(table,cell,payload);
    if(payload.pasteChoice)return chooseCellPaste(payload,cell);
    const dims=tableDimensions(table);
    let rows=dims.rows,cols=dims.cols;
    const targets=payload.cells.map(c=>{
      const r=r0+c.r,col=c0+c.c;
      rows=Math.max(rows,r+1);cols=Math.max(cols,col+1);
      return {r,col,cell:table.rows[r]?.cells[col],html:c.html,cellHTML:c.cellHTML};
    });
    const needsGrowth=targets.some(t=>!t.cell);
    if(needsGrowth){
      const added=(rows-dims.rows)*cols+[...table.rows].reduce((sum,row)=>sum+Math.max(0,cols-row.cells.length),0);
      if(!Number.isSafeInteger(added)||added>20000){alert('This paste would add too many cells at once. Please paste a smaller selection.');return false;}
    }
    // Ask before any mutation, so cancelling does not leave extra empty cells.
    if(targets.some(t=>t.cell&&(t.cell.textContent.trim()||t.cell.querySelector('img,table')))&&!confirm('Replace the contents of the destination cells? Copied cell formatting will be applied.'+(needsGrowth?' Missing rows or columns will be added automatically.':' The table structure will be kept.')))return false;
    clearTableSelection();selectImage(null);
    if(needsGrowth)expandTableForPaste(table,rows,cols);
    for(const t of targets){
      t.cell=table.rows[t.r].cells[t.col];
      applyClipboardCell(t.cell,t);
    }
    focusCell(cell);closeTableMenu();changed();return true;
  }
  const t=document.createElement('template');t.innerHTML=cleanHTML(payload.html);
  const el=t.content.firstElementChild;if(!el||el.tagName!==(payload.kind==='table'?'TABLE':'IMG'))return false;
  if(payload.kind==='image'&&!preservePlacement){
    const alignment=imageAlignment(el)||'left';
    const placement=legacyFlowResize(el)?flowPlacementForAlignment(alignment):imagePlacement(el);
    el.removeAttribute('data-image-top');if(alignment==='free')setImageAlignment(el,'right');if(!imageWidth(el))el.style.width='25%';
    if(!imageAlignment(el))setImageAlignment(el,'left');
    setImagePlacement(el,placement,nextImageLayer(placement));
    return placeImageAtRange(el,range);
  }
  if(payload.kind==='image'&&preservePlacement&&fixedImageTop(el)!==null){
    const placement=imagePlacement(el);if(placement==='front'||placement==='behind'){el.removeAttribute('data-image-top');return placeImageAtRange(el,range);}
  }
  if(payload.kind==='image'){
    const placement=imagePlacement(el);
    if(placement==='front'||placement==='behind')setImagePlacement(el,placement,nextImageLayer(placement));
    return placeImageAtRange(el,range);
  }
  const r=inNotes(range)?range.cloneRange():null;
  let anchor=r&&r.endContainer!==notes?r.endContainer:null;
  while(anchor&&anchor.parentNode!==notes)anchor=anchor.parentNode;
  const offset=r?.endContainer===notes?r.endOffset:null;
  const block=payload.kind==='image'?document.createElement('div'):el;if(block!==el)block.append(el);
  const blank=tableBlankLine();clearTableSelection();selectImage(null);closeTableMenu();
  if(anchor&&anchor.parentNode===notes){
    if(anchor.nodeType===1&&anchor.matches('div,p')&&!anchor.textContent.trim()&&!anchor.querySelector('img,table'))anchor.replaceWith(block,blank);
    else anchor.after(block,blank);
  }else if(offset!==null){notes.insertBefore(block,notes.childNodes[offset]||null);block.after(blank);}else notes.append(block,blank);
  notes.focus({preventScroll:true});const nr=document.createRange();nr.selectNodeContents(blank);nr.collapse(true);const s=window.getSelection();s.removeAllRanges();s.addRange(nr);savedRange=nr.cloneRange();activeCell=null;
  changed();block.scrollIntoView({block:'nearest',inline:'nearest'});return true;
}
function pasteNotebookSelection(payload,target=artworkTarget()){
  if(!payload||activeSheet()!==target.sheet)return false;
  const {sheet,header}=target;let range=target.range;
  if(header&&payload.kind==='rich')return pasteRichHeader(payload);
  if(header&&payload.kind==='words')return pasteRichHeader({kind:'rich',html:escapeHTML(payload.plain||''),plain:payload.plain||''});
  if(header&&['table','cells'].includes(payload.kind)){$('cutClipboardStatus').textContent='Select a location in the notes to paste a table or cells.';return false;}
  if(header&&payload.kind==='image'){
    const ok=!!globalThis.NotebookHeaderMedia?.pastePayload(payload,sheet);
    if(ok)$('cutClipboardStatus').textContent='Image or drawing pasted into header.';
    return ok;
  }
  if(payload.kind==='image'){globalThis.NotebookArtworkResize?.cancel();range=restoreImageCaret(target.caret);if(!range){alert(imageCaretMessage);return false;}}
  if(inNotes(range)){savedRange=range;restoreSelection();}
  const ok=pasteCutPayload(payload,range,true);
  if(ok&&payload.kind==='image'&&selectedImage)globalThis.NotebookArtworkResize?.selectNotes?.(selectedImage);
  if(ok)$('cutClipboardStatus').textContent=cellPasteDialog.open?'Choose how to add the copied cells.':'Clipboard item pasted.';
  return ok;
}
$('pasteCutItem').addEventListener('click',async()=>{
  const target=artworkTarget();
  await cutWrite;let payload=cutItem;
  if(!cutMemoryOnly)try{payload=await store.readCutClipboard()||payload;}catch{}
  if(activeSheet()!==target.sheet)return;
  if(!payload){$('cutClipboardStatus').textContent='Copy or cut a selection first.';return;}
  pasteNotebookSelection(payload,target);
});
for(const b of selectionActions.querySelectorAll('button'))b.addEventListener('pointerdown',e=>{if(e.isPrimary&&e.button===0&&e.pointerType==='mouse')e.preventDefault();});
$('copySelection').addEventListener('click',()=>copySelected(null,copyTarget(true)));
$('copyWordsSelection').addEventListener('click',()=>copyWords());
$('cutSelection').addEventListener('click',()=>cutSelected());
$('deleteSelection').addEventListener('click',deleteSelectedStructure);
$('deleteWordsSelection').addEventListener('click',deleteSelectedWords);
$('cancelSelection').addEventListener('click',()=>{releaseEditorHold();selectImage(null);clearTableSelection();const s=window.getSelection();if(s.rangeCount&&inNotes(s.getRangeAt(0)))s.collapseToEnd();if(inNotes(savedRange))savedRange.collapse(false);capture();});
// Capture before the editor's regular text/indent handlers. Only explicit object
// selections are affected, not ordinary highlighted text or a caret in a cell.
let keyboardCopyItem=null,keyboardCopyHandled=false,keyboardHeaderCopy=false;
function clipboardObject(){
  const explicit=objectSelection(),r=editorRange();
  const native=window.getSelection();
  if(explicit?.kind==='image'&&native?.rangeCount&&inNotes(native.getRangeAt(0))&&!native.isCollapsed&&native.toString().length)return nativeTableObject();
  if(!explicit&&inNotes(r)&&!r.collapsed&&r.toString()&&cellAt(r.startContainer)&&cellAt(r.startContainer)===cellAt(r.endContainer))return null;
  return explicit||nativeTableObject();
}
function copyWithKeyboard(item,header=false){
  keyboardCopyItem=item;keyboardHeaderCopy=header;keyboardCopyHandled=false;
  try{document.execCommand('copy');}catch{}
  const handled=keyboardCopyHandled;
  keyboardCopyItem=null;keyboardHeaderCopy=false;keyboardCopyHandled=false;
  return handled||(header?!!globalThis.NotebookHeaderMedia?.copySelected():copySelected(null,item));
}
function notebookShortcutTarget(target){
  if(!target||document.querySelector('dialog[open]')||$('pageInkToggle').getAttribute('aria-pressed')==='true')return false;
  if(target===heading||notes.contains(target))return true;
  if(target.matches?.('textarea,input:not([type=range]),[contenteditable=true]'))return false;
  if(target.matches?.('select')&&!target.closest?.('.header-media-tools,.artwork-select-bar'))return false;
  return target===document||target===document.body||target===document.documentElement||
    !!target.closest?.('.paper,.artwork-select-bar,.header-media-tools,#selectionActions,.toolbox');
}
function activeHeaderClipboardTarget(target){
  return target!==heading&&!notes.contains(target)&&notebookShortcutTarget(target)&&!!globalThis.NotebookHeaderMedia?.selected();
}
// Artwork selection deliberately focuses the paper or a resize handle, not
// necessarily #notes. Handle deletion in capture phase so Backspace cannot
// delete a character at the previously remembered cursor instead.
let consumedObjectDeleteKey=null;
function isItemDeleteKey(e){return e.key==='Backspace'||e.key==='Delete';}
function consumeItemDelete(e){
  consumedObjectDeleteKey=e.key;e.preventDefault();e.stopImmediatePropagation();
}
function selectedItemDeleteShortcut(e){
  if(e.defaultPrevented||e.isComposing||!isItemDeleteKey(e))return;
  // Holding Backspace after deleting one object must not begin deleting
  // surrounding text when focus returns to the editable page.
  if(e.repeat&&consumedObjectDeleteKey===e.key){consumeItemDelete(e);return;}
  if(e.ctrlKey||e.metaKey||e.altKey||e.shiftKey||e.target===heading||!notebookShortcutTarget(e.target))return;
  if(!storageReady||syncApplying||externalChange||deletedHere)return;
  const header=activeHeaderClipboardTarget(e.target);
  if(header){
    const index=(activeSheet()?.headerMedia||[]).indexOf(globalThis.NotebookHeaderMedia?.selected());
    if(index<0)return;
    consumeItemDelete(e);
    globalThis.NotebookArtworkMove?.cancel();globalThis.NotebookArtworkResize?.cancel();
    globalThis.NotebookHeaderMedia?.removeAt(index,false);return;
  }
  const item=objectSelection();
  if(!item||rangeSelectionAnchor)return;
  consumeItemDelete(e);
  if(item.kind==='image'){
    globalThis.NotebookArtworkMove?.cancel();globalThis.NotebookArtworkResize?.cancel();
  }
  removeSelectionItem(item);
}
document.addEventListener('keydown',selectedItemDeleteShortcut,true);
document.addEventListener('keyup',e=>{if(e.key===consumedObjectDeleteKey)consumedObjectDeleteKey=null;},true);
window.addEventListener('blur',()=>{consumedObjectDeleteKey=null;});
document.addEventListener('keydown',e=>{
  if(e.defaultPrevented||e.isComposing||(!e.ctrlKey&&!e.metaKey)||e.altKey||!notebookShortcutTarget(e.target))return;
  const key=e.key.toLowerCase();
  const header=activeHeaderClipboardTarget(e.target),body=(!header&&e.target!==heading&&!notes.contains(e.target))?objectSelection():null;
  if(key==='a'&&!e.shiftKey&&e.target!==heading&&!header&&(notes.contains(e.target)||editorTarget==='notes'||body)){
    if(selectNotebookPage()){e.preventDefault();e.stopImmediatePropagation();}
    return;
  }
  if(key==='c'&&(header||body)){
    // Selection may be on the paper, the artwork picker or a resize handle,
    // not on the image itself. Use the synchronous native copy event first.
    if(copyWithKeyboard(body,header)){e.preventDefault();e.stopImmediatePropagation();}
    return;
  }
  if(key==='x'&&header){
    if(copyWithKeyboard(null,true)&&globalThis.NotebookHeaderMedia?.cutCopied()){
      e.preventDefault();e.stopImmediatePropagation();
    }
    return;
  }
  if(key==='x'&&body){if(cutSelected()){e.preventDefault();e.stopImmediatePropagation();}return;}
  if(key==='v'&&!e.shiftKey&&notebookOwnsClipboard&&cutItem){
    // The most recent copy was made here. Preserve the complete item even
    // when clipboard permissions are blocked or the focused artwork is not
    // editable. External copy/paste and Ctrl+Shift+V still use browser events.
    const editableDestination=e.target===heading||notes.contains(e.target);
    const rememberedTextTarget=holdIsCurrent()&&editorHold.target==='notes'&&inNotes(savedRange);
    if(editableDestination||header||body||rememberedTextTarget){
      const target=cutItem.kind==='image'?imageCursorTarget():artworkTarget();
      if(header)target.header=true;
      if(body)target.header=false;
      e.preventDefault();e.stopImmediatePropagation();pasteNotebookSelection(cutItem,target);
    }
  }
},true);
// Native paste can be dispatched to a selected artwork, a resize handle or
// the paper instead of to a text field. Route it to the chosen area.
document.addEventListener('paste',e=>{
  if(e.defaultPrevented||e.target===heading||notes.contains(e.target)||!notebookShortcutTarget(e.target))return;
  if(activeHeaderClipboardTarget(e.target)){globalThis.NotebookHeaderMedia?.handlePaste(e);return;}
  if(objectSelection()||(holdIsCurrent()&&editorHold.target==='notes'&&inNotes(savedRange)))handleNotebookPaste(e);
},true);
notes.addEventListener('keydown',e=>{
  const explicit=objectSelection();if(e.isComposing)return;
  const copying=(e.ctrlKey||e.metaKey)&&!e.altKey&&e.key.toLowerCase()==='c';
  const item=copying?clipboardObject():explicit;if(!item)return;
  const blank=item.kind==='cells'&&item.cells.every(isBlankTableCell);
  // Native browser copying a column can otherwise include unrelated cells
  // between its first and last selected cell. Route the keyboard command
  // to the structural selection, including blank cells.
  if(copying){
    if(copyWithKeyboard(item)){e.preventDefault();e.stopImmediatePropagation();}return;
  }
  if(blank&&item.cells.length===1&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&(e.key.length===1||['Enter','Tab','ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End'].includes(e.key))){
    const cell=item.cells[0];clearTableSelection();focusCell(cell);return;
  }
  if(isItemDeleteKey(e)){
    // Plain deletion is handled once by selectedItemDeleteShortcut above.
    if(e.ctrlKey||e.metaKey||e.altKey||e.shiftKey)return;
  }else if((e.ctrlKey||e.metaKey)&&!e.altKey&&e.key.toLowerCase()==='x'){
    if(cutSelected()){e.preventDefault();e.stopImmediatePropagation();}
  }else if(!e.ctrlKey&&!e.metaKey&&!e.altKey&&['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End'].includes(e.key)){
    selectImage(null);clearTableSelection();
  }
},true);
document.addEventListener('copy',e=>{
  if(e.defaultPrevented)return;
  const headerArtwork=keyboardHeaderCopy||activeHeaderClipboardTarget(e.target);
  if(headerArtwork&&globalThis.NotebookHeaderMedia?.copySelected(e)){
    if(keyboardHeaderCopy)keyboardCopyHandled=true;
    e.preventDefault();e.stopImmediatePropagation();return;
  }
  const inside=Boolean(keyboardCopyItem)||notes.contains(e.target)||selectionActions.contains(e.target)||((e.target===document.body||e.target===document.documentElement||e.target===document)&&notes.contains(document.activeElement))||(notebookShortcutTarget(e.target)&&!!objectSelection()&&e.target!==heading);
  const item=inside?(keyboardCopyItem||(!notes.contains(e.target)?objectSelection():clipboardObject())):null;
  const header=e.target===heading;
  if((item&&copySelected(e,item))||((inside||header)&&copyRichSelection(e,header))){
    if(keyboardCopyItem)keyboardCopyHandled=true;
    e.preventDefault();e.stopImmediatePropagation();
  }else if(!globalThis.NotebookPageInk?.isSelected?.()){structuredClipboardEligible=false;notebookOwnsClipboard=false;}
},true);
notes.addEventListener('cut',e=>{
  if(objectSelection()&&cutSelected(e)){e.preventDefault();e.stopImmediatePropagation();return;}
  const range=editorRange();
  if(inNotes(range)&&!range.collapsed&&copyRichSelection(e)){
    e.preventDefault();e.stopImmediatePropagation();savedRange=range.cloneRange();restoreSelection();document.execCommand('delete',false);capture();changed();
  }
},true);
heading.addEventListener('cut',e=>{
  if(!copyRichSelection(e,true))return;
  e.preventDefault();heading.setRangeText('',heading.selectionStart,heading.selectionEnd,'end');heading.dispatchEvent(new Event('input',{bubbles:true}));
});
$('copyRichSelection').addEventListener('click',()=>{
  if(globalThis.NotebookHeaderMedia?.selected()&&globalThis.NotebookHeaderMedia.copySelected())return;
  const header=headerIsTarget();
  const item=header?null:clipboardObject();
  if(!(item?copySelected(null,item):copyRichSelection(null,header)))$('cutClipboardStatus').textContent='Select text, a table, cells, an image or a drawing first.';
});
notes.addEventListener('beforeinput',e=>{
  // Some touch keyboards expose the clipboard via beforeinput rather than
  // a standalone paste event. A handled paste is cancelled, so it does
  // not also perform this default insertion.
  if(e.inputType==='insertFromPaste'&&e.cancelable){
    if(e.dataTransfer){handleNotebookPaste(e);return;}
    if(typeof e.data==='string'&&e.data){handleNotebookPaste({clipboardData:{getData:type=>type==='text/plain'?e.data:''},cancelable:true,preventDefault:()=>e.preventDefault()});return;}
  }
  const item=objectSelection();if(!item)return;
  // Virtual keyboards and IMEs can insert without a keydown. Release a
  // one-cell blank selection to an internal caret before entering text.
  if(item.kind==='cells'&&item.cells.length===1&&isBlankTableCell(item.cells[0])&&e.inputType.startsWith('insert')&&e.inputType!=='insertFromPaste'){
    const cell=item.cells[0];clearTableSelection();focusCell(cell);return;
  }
  if(!e.cancelable||e.isComposing)return;
  if(e.inputType==='deleteByCut'?cutSelected():['deleteContentBackward','deleteContentForward'].includes(e.inputType)&&removeSelectionItem(objectSelection())){e.preventDefault();e.stopImmediatePropagation();}
},true);
// Once normal text editing resumes, old object selection must not delete it.
notes.addEventListener('input',()=>{if(selectedImage)selectImage(null);});
notes.addEventListener('pointerdown',e=>{if(selectedImage&&e.pointerType==='mouse'&&e.target.tagName!=='IMG')selectImage(null);},true);
document.addEventListener('selectionchange',()=>{
  if(holdIsCurrent()){refreshRememberedHighlight();return;}
  const s=window.getSelection();if(s?.rangeCount&&sameSelectionRange(explicitTableRange,s.getRangeAt(0)))return;
  if(rangeSelectionAnchor)return;
  // Genuine native text selection in a different cell takes precedence over
  // an old structural item selection. Touch pans alone do not clear it.
  if(pendingTouchEditor&&!preservedTouchSelection&&s?.rangeCount&&!s.isCollapsed&&inNotes(s.getRangeAt(0))&&s.toString().length){
    selectImage(null);clearTableSelection();
  }
  if(preservedTouchSelection&&selectedCells.includes(preservedTouchSelection.cell))return;
  // Browser selection ranges may be normalized across row boundaries.
  // Preserve an explicit row/column unless a normal pointer gesture,
  // input or navigation actually cleared it.
  if(explicitTableRange&&selectedCells.length)return;
  if(s?.rangeCount&&inNotes(s.getRangeAt(0))&&!s.isCollapsed&&s.toString().length){
    selectImage(null);clearTableSelection();
  }
  refreshSelectionActions();
});

function setupMobilePicker(){
 if(!lowMemory)return;
 mobilePicker=document.createElement('section');mobilePicker.id='mobilePagePicker';
 mobilePicker.className='mobile-page-picker';mobilePicker.innerHTML=`<h1>Spiral Notepad</h1><p class="mobile-picker-subtitle">Open one page at a time to keep memory use low.</p><label>Notepad<select id="mobileSubjectPicker"></select></label><label>Tab<select id="mobileTabPicker"></select></label><label>Page<select id="mobileSheetPicker"></select></label><button id="mobileOpenPage" type="button">Open Page</button><button class="ds-open" type="button">Device Sync</button><p id="mobilePageMessage" role="status">Opening notebook library…</p>`;
 document.body.prepend(mobilePicker);workspace.style.display='none';mobilePickerVisible=true;
 const back=document.createElement('button');back.type='button';back.textContent='Choose Page';back.className='mobile-choose-page';
 const pageActions=document.querySelector('.artwork-select-bar');
 pageActions.classList.add('has-mobile-page-button');pageActions.prepend(back);
 back.onclick=async()=>{
  await save();if(unsavedSubject){alert('Your latest edits could not be saved. Back them up before leaving this page.');return;}
  if(lastStoredRaw?.pages)for(const p of pages){const saved=lastStoredRaw.pages.find(x=>x.id===p.id);if(saved&&saved.sheets.length===p.sheets.length)p.sheets=saved.sheets.map(sh=>store.isRef(sh)?{...sh}:sh);}
  lastPayload=currentState();observedSheet=null;cancelScheduledView();releaseEditorHold();selectImage(null);clearTableSelection();ruledFlowBlocks.clear();ruledInlineImages.clear();notes.replaceChildren();heading.value='';globalThis.NotebookHeaderMedia?.load();globalThis.NotebookPageInk?.load();showMobilePicker();
 };
 $('mobileSubjectPicker').onchange=()=>{
  const id=$('mobileSubjectPicker').value;if(id===subjectId)return;const opt=$('mobileSubjectPicker').selectedOptions[0];history.replaceState(null,'',subjectURL(id,opt.dataset.name||opt.textContent));location.reload();
 };
 $('mobileTabPicker').onchange=()=>fillMobileSheets();
 $('mobileOpenPage').onclick=async()=>{
  const p=pages.find(p=>p.id===$('mobileTabPicker').value);if(!p)return;
  const i=Number($('mobileSheetPicker').value);if(!Number.isInteger(i)||i<0||i>=p.sheets.length)return;
  p.sheetIndex=i;$('mobileOpenPage').disabled=true;
  try{await loadPage(p);}finally{$('mobileOpenPage').disabled=false;}
 };
 $('mobileOpenPage').disabled=true;
}
function fillMobileSheets(){
 const p=pages.find(p=>p.id===$('mobileTabPicker').value),list=$('mobileSheetPicker');list.replaceChildren();
 if(p){p.sheets.forEach((sh,i)=>list.add(new Option('Page '+(i+1)+(sh.heading?' — '+sh.heading:''),String(i))));list.value=String(p.sheetIndex);}
 $('mobileOpenPage').disabled=!p;
}
function showMobilePicker(message='Choose a tab and page. Your other pages stay in storage.'){
 if(!mobilePicker)return;
 mobilePickerVisible=true;workspace.style.display='none';mobilePicker.hidden=false;
 // Do not retain decoded images in a hidden editor after a restore.
 if(!unsavedSubject){
  cancelScheduledView();releaseEditorHold();observedSheet=null;savedRange=null;
  ruledFlowBlocks.clear();ruledInlineImages.clear();notes.replaceChildren();heading.value='';
  for(const id of ['headerMediaLeft','headerMediaRight','headerMediaNext','headerMediaBelow','pageInkLayer'])$(id)?.replaceChildren();
 }

 const subjects=$('mobileSubjectPicker');subjects.replaceChildren();
 for(const entry of [{id:subjectId,name:subjectName},...listSubjects()]){const opt=new Option(entry.name,entry.id);opt.dataset.name=entry.name;subjects.add(opt);}
 subjects.value=subjectId;
 const tabs=$('mobileTabPicker');tabs.replaceChildren();
 pages.forEach((p,i)=>tabs.add(new Option((p.label||'Tab '+(i+1))+(p.sheets[p.sheetIndex]?.heading?' — '+p.sheets[p.sheetIndex].heading:''),p.id)));
 tabs.value=activeTabId;fillMobileSheets();$('mobilePageMessage').textContent=message;
}
setupMobilePicker();
const bootReady=(async()=>{
  try{await store.init();storageReady=true;if(isDeleted()){openRemainingSubject();return;}restore();configureSubjects();
    const resizeView=()=>scheduleViewRefresh({layout:true,header:true,checkTables:true});
    window.addEventListener('resize',resizeView);
    if(window.ResizeObserver)new ResizeObserver(resizeView).observe(notebook);
    if(document.fonts)document.fonts.ready.then(resizeView);
    workspace.inert=false;}
  catch(err){storageFailure=err;status.textContent='Could not open notebook storage. Your previous data has not been intentionally removed. Reload or check browser storage permissions.';console.error(err);if(lowMemory&&mobilePicker){$('mobilePageMessage').textContent='Could not open notebook storage. Your notes have not been erased. Close other Spiral Notepad tabs and reload.';}workspace.inert=false;heading.disabled=true;notes.contentEditable='false';document.querySelectorAll('.toolbox button,.page-navigation button').forEach(b=>b.disabled=true);}
})();

// Sync all notepad subjects, including deletion markers. No other site storage is read.
let parsedSyncRecords=new Map(), cachedSyncSnapshot=null;
let lastEditorTouch=0,composingNotes=false;
for(const el of [heading,notes]){
 el.addEventListener('input',()=>{lastEditorTouch=Date.now();},true);
 el.addEventListener('compositionstart',()=>{composingNotes=true;lastEditorTouch=Date.now();});
 el.addEventListener('compositionend',()=>{composingNotes=false;lastEditorTouch=Date.now();});
}

function sameStoredEntries(a,b){return a.size===b.size&&[...a].every(([k,v])=>b.get(k)===v);}
function sameNotebookValue(a,b){
 if(a===b)return true;
 if(store.isRef(a)||store.isRef(b))return store.isRef(a)&&store.isRef(b)&&store.refOf(a)===store.refOf(b)&&a.heading===b.heading&&a.linkId===b.linkId;
 if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false;
 const keys=Object.keys(a),other=Object.keys(b);
 return keys.length===other.length&&keys.every(k=>Object.prototype.hasOwnProperty.call(b,k)&&sameNotebookValue(a[k],b[k]));
}
window.syncAdapter={
 id:'spiral-notepad',lowMemory,readSheet:sheet=>store.readSheet(sheet),isRef:sheet=>store.isRef(sheet),knownHash:sheet=>store.knownHash(sheet),refOf:sheet=>store.refOf(sheet),
 async snapshot(){
   return (await this.capture()).data;
 },
 async capture({allowUnsaved=false}={}){
   await bootReady;if(!storageReady)throw Error('Notebook storage is unavailable.');
   if(allowUnsaved)await drainScheduledWrites();else await flushSaves();
   let unsavedState=null;
   if(allowUnsaved&&unsavedSubject&&!deletedHere){snapshotPage();unsavedState=currentState();}
   const before=await store.refresh();
   if(cachedSyncSnapshot&&sameStoredEntries(before,cachedSyncSnapshot.before))return {...cachedSyncSnapshot,unsavedState};

   const entries={},records=new Map();
   for(const [k,raw] of before){
     let entry=parsedSyncRecords.get(k);
     if(!entry||entry.raw!==raw){
       const data=k.startsWith(deletedPrefix)?'1':Object.fromEntries(Object.entries(raw).filter(([k])=>k!=='updatedAt'));entry={raw,data};
     }
     records.set(k,entry);entries[k]=entry.data;
   }
   parsedSyncRecords=records;cachedSyncSnapshot={before,data:{entries}};return {...cachedSyncSnapshot,unsavedState};
 },
 async unchanged(s){
   if(s.unsavedState){await drainScheduledWrites();snapshotPage();if(!sameNotebookValue(s.unsavedState,currentState()))return false;}
   else await flushSaves();
   return sameStoredEntries(s.before,await store.refresh());
 },
 async backupSnapshot(){
   await bootReady;if(!storageReady)throw Error('Notebook storage is unavailable.');await drainScheduledWrites();
   const entries={};for(const [k,raw] of await store.refresh()){if(k.startsWith(deletedPrefix))entries[k]='1';else{const {updatedAt,...v}=raw;entries[k]=v;}}
   if(unsavedSubject&&!deletedHere){snapshotPage();entries[storageKey]=currentState();delete entries[deletedPrefix+subjectId];}
   return {entries};
 },
 validate(data){
   if(!data||!data.entries||typeof data.entries!=='object'||Array.isArray(data.entries))throw Error('Invalid notepad snapshot.');
   for(const [k,v] of Object.entries(data.entries)){
     const id=k.startsWith(subjectPrefix)?k.slice(subjectPrefix.length):k.startsWith(deletedPrefix)?k.slice(deletedPrefix.length):'';
     if(k!==mainStorageKey&&!/^[a-zA-Z0-9-]{1,80}$/.test(id))throw Error('Invalid notepad key.');
     if(k.startsWith(deletedPrefix)){if(v!=='1')throw Error('Invalid deletion marker.');continue;}
     if(!v||typeof v!=='object'||!Array.isArray(v.pages)||typeof v.subjectName!=='string')throw Error('Invalid notepad data.');
     for(const p of v.pages){if(!p||typeof p.id!=='string'||!Array.isArray(p.sheets)||!p.sheets.length||p.sheets.some(s=>!s||typeof s.heading!=='string'||(!store.isRef(s)&&typeof s.html!=='string')))throw Error('Invalid notebook page.');}
   }
 },
 empty(d){const keys=Object.keys(d.entries);if(!keys.length)return true;if(keys.length!==1||keys[0]!==mainStorageKey)return false;const v=d.entries[mainStorageKey],p=v.pages[0],s=p?.sheets[0];return v.subjectName==='Main notepad'&&v.pages.length===1&&p.sheets.length===1&&p.label==='Header'&&p.color===tabPalette[0]&&p.id==='page-1'&&v.tabSerial===1&&!s.heading&&!s.html&&!store.isRef(s)&&Object.keys(s).length===2;},
 interacting(){return globalThis.NotebookToolPanels?.isDragging()||mobileLoading||!!tabGesture||composingNotes||Date.now()-lastEditorTouch<3000||Date.now()-lastNavigationTouch<1000||[...document.querySelectorAll('dialog[open]')].some(d=>d.id!=='ds-dialog');},
 async beginStagedRestore(expected){
   await bootReady;
   if(!await this.unchanged(expected))throw Error('Notebook changed. Try again.');
   syncApplying=true;workspace.inert=true;
   try{
     const tx=await store.beginRestore(expected.before);
     return {
       put:(sheet,verifiedHash)=>tx.put(sheet,verifiedHash),
       commit:async next=>{
         if(!await this.unchanged(expected))throw Error('Notebook changed during restore. Try again.');
         await tx.commit(next);cachedSyncSnapshot=null;parsedSyncRecords.clear();
         // Keep editing disabled until the clean reload drops old page objects.
         unsavedSubject=false;clearQueuedAutoSave();externalChange=false;
       },
       abort:async()=>{try{await tx.abort();}finally{syncApplying=false;workspace.inert=false;}}
     };
   }catch(e){syncApplying=false;workspace.inert=false;throw e;}
 },
 async reopenAfterStage(){
   if(!lowMemory)return false;
   try{
     await store.refresh(true);pages=[];activeTabId='';tabSerial=0;lastStoredRaw=null;lastPayload=null;externalChange=false;unsavedSubject=false;deletedHere=false;
     if(isDeleted()){openRemainingSubject();return true;}
     restore();refreshSubjectList();return true;
   }finally{syncApplying=false;workspace.inert=false;}
 },
 async apply(data,expected,{preserveNavigation=false,progress=()=>{}}={}){
   this.validate(data);await bootReady;
   if(!await this.unchanged(expected))throw Error('Notebook changed during download. Try again.');
   syncApplying=true;workspace.inert=true;
   try{
     const before=expected.before,next=new Map(),now=new Date().toISOString();
     const entries=Object.entries(data.entries);
     for(let i=0;i<entries.length;i++){
       const [k,v]=entries[i],old=before.get(k),prior=expected.data.entries[k];
       if(k.startsWith(deletedPrefix)){next.set(k,'1');continue;}
       // Navigation is device-specific. Preserve the currently selected tab/page
       // when receiving cloud edits, but use the saved selection on backup restore.
       let value=v;
       if(preserveNavigation&&prior&&typeof prior==='object'){
         const selected=new Map(prior.pages.map(p=>[p.id,p.sheetIndex]));
         value={...v,activeTabId:v.pages.some(p=>p.id===prior.activeTabId)?prior.activeTabId:v.activeTabId,
           pages:v.pages.map(p=>({...p,sheetIndex:Math.max(0,Math.min(p.sheets.length-1,selected.get(p.id)??p.sheetIndex??0))}))};
       }
       if(prior&&sameNotebookValue(prior,value))next.set(k,old);
       else next.set(k,{...value,updatedAt:now});
       progress(i+1,entries.length);if(i%4===0)await new Promise(r=>setTimeout(r,0));
     }
     await store.replace(before,next);
     cachedSyncSnapshot=null;parsedSyncRecords.clear();
     if(isDeleted()||(!next.has(storageKey)&&before.has(storageKey))){externalChange=true;deletedHere=true;markDeletedElsewhere();refreshSubjectList();status.textContent='Synced: this notepad no longer exists. Open another saved notepad.';return;}
     if(next.has(storageKey)&&(next.get(storageKey)!==before.get(storageKey)||expected.unsavedState)){
       pages=[];activeTabId='';tabSerial=0;lastStoredRaw=null;lastPayload=null;externalChange=false;unsavedSubject=false;deletedHere=false;
       restore();browserStatus('Saved','Saved on this device');
     }
     refreshSubjectList();
   }finally{syncApplying=false;workspace.inert=false;}

 }

};

// Storage manager reports the browser's origin-wide estimate, not a promised quota.
const storageDialog=document.createElement('dialog');storageDialog.id='storage-dialog';storageDialog.className='storage-manager';
storageDialog.innerHTML=`<div class="ds-head"><h2>Storage Manager</h2><button id="sm-close" type="button" aria-label="Close">×</button></div><p><strong>Notebook storage:</strong> IndexedDB</p><p id="sm-book">Calculating…</p><p id="sm-quota"></p><progress id="sm-progress" max="100" value="0" hidden></progress><p id="sm-persistent"></p><div class="ds-grid"><button id="sm-refresh" type="button">Refresh usage</button><button id="sm-persist" type="button">Protect storage</button><button id="sm-backup" type="button">Download all notepads</button><button id="sm-retry" type="button">Retry local save</button></div><p id="sm-status" role="status" aria-live="polite"></p><small>Usage and quota are estimates for this website origin, which may include your other GitHub Pages apps. Storage can still be removed by clearing browser data. Keep private backups.</small>`;
document.body.append(storageDialog);
function storageBytes(n){return n>=1073741824?(n/1073741824).toFixed(2)+' GiB':n>=1048576?(n/1048576).toFixed(2)+' MiB':Math.round(n/1024)+' KiB';}
async function refreshStorageManager(){
 try{const data=await store.refresh();let bytes=0,count=0;for(const [k,v] of data){if(!k.startsWith(deletedPrefix)){bytes+=new Blob([JSON.stringify({...v,pages:[]})]).size;for(const p of v.pages||[]){bytes+=new Blob([JSON.stringify({...p,sheets:[]})]).size;for(const sh of p.sheets||[]){bytes+=store.isRef(sh)?(sh.size||0):new Blob([JSON.stringify(sh)]).size;}}count++;}}$('sm-book').textContent=`${count} saved notepad${count===1?'':'s'} · ${storageBytes(bytes)} of serialized content`;
 const e=await navigator.storage?.estimate?.();if(e&&Number.isFinite(e.quota)&&e.quota>0){$('sm-quota').textContent=`Browser estimate: ${storageBytes(e.usage||0)} used / ${storageBytes(e.quota)} quota (${storageBytes(Math.max(0,e.quota-(e.usage||0)))} estimated available)`;$('sm-progress').hidden=false;$('sm-progress').value=Math.min(100,100*(e.usage||0)/e.quota);}else{$('sm-quota').textContent='Browser quota estimate is not available.';}
 const persistent=await navigator.storage?.persisted?.();$('sm-persistent').textContent=persistent?'Persistent storage: granted':'Persistent storage: not granted or unsupported';$('sm-persist').disabled=typeof navigator.storage?.persist!=='function';
 }catch(e){$('sm-status').textContent='Could not read storage usage: '+e.message;}
}
$('storageManager').onclick=()=>{storageDialog.showModal();refreshStorageManager();};$('sm-close').onclick=()=>storageDialog.close();$('sm-refresh').onclick=refreshStorageManager;
$('sm-persist').onclick=async()=>{try{const ok=await navigator.storage.persist();$('sm-status').textContent=ok?'Browser granted persistent storage.':'Browser did not grant persistent storage. Back up regularly.';await refreshStorageManager();}catch{$('sm-status').textContent='Persistent storage request is not available.';}};
$('sm-retry').onclick=async()=>{await save();$('sm-status').textContent=unsavedSubject?'Changes remain unsaved. Download a backup before closing.':'Save completed.';await refreshStorageManager();};
$('sm-backup').onclick=()=>{storageDialog.close();document.querySelector('.ds-open').click();$('ds-backup').click();};


// Scroll only the viewport, never save or re-render the editor.
const backToTop = $('backToTop');
const goToBottom = $('goToBottom');
const notebookScrollActions = $('notebookScrollActions');
let scrollSelection = null;
let scrollActionsFrame = 0;

function notebookBottomTarget() {
  const scrolling = document.scrollingElement || document.documentElement;
  const viewport = scrolling.clientHeight;
  const y = window.scrollY || scrolling.scrollTop || 0;
  // Leave a small gap below the paper so the final line clears the controls.
  // On mobile the tools can extend below the paper: don't scroll to those.
  const end = y + notebook.getBoundingClientRect().bottom;
  return Math.max(0, Math.min(scrolling.scrollHeight - viewport, end - viewport + 76));
}
function updateNotebookScrollActions() {
  scrollActionsFrame = 0;
  const scrolling = document.scrollingElement || document.documentElement;
  const y = window.scrollY || scrolling.scrollTop || 0;
  const bottom = notebook.getBoundingClientRect().bottom;
  backToTop.hidden = y < 240;
  goToBottom.hidden = bottom <= scrolling.clientHeight + 24 ||
    notebookBottomTarget() <= y + 24;
  notebookScrollActions.hidden = backToTop.hidden && goToBottom.hidden;
}
function scheduleNotebookScrollActions() {
  if (!scrollActionsFrame) scrollActionsFrame = requestAnimationFrame(updateNotebookScrollActions);
}
window.addEventListener('scroll', scheduleNotebookScrollActions, {passive:true});
window.addEventListener('resize', scheduleNotebookScrollActions, {passive:true});
window.addEventListener('pageshow', scheduleNotebookScrollActions);
if ('ResizeObserver' in window) {
  const observer = new ResizeObserver(scheduleNotebookScrollActions);
  observer.observe(notebook);
  observer.observe(document.querySelector('.notebook-column'));
  observer.observe(workspace);
}
for (const button of [backToTop, goToBottom]) {
  button.addEventListener('pointerdown', e => {
    if (!e.isPrimary || e.button !== 0) return;
    capture();
    const sel = window.getSelection();
    const remembered=editorRange();
    const range=inNotes(remembered)?remembered.cloneRange():null;
    scrollSelection = {button, sheet:activeSheet(), pointerType:e.pointerType, range, anchor:sel?.anchorNode, anchorOffset:sel?.anchorOffset,
      focus:sel?.focusNode, focusOffset:sel?.focusOffset,
      header:document.activeElement===heading ? [heading.selectionStart,heading.selectionEnd,heading.selectionDirection] : null};
    // Keep the original Back to top selection behavior for both directions.
    if(e.pointerType==='mouse')e.preventDefault();
  });
  button.addEventListener('pointercancel', () => {scrollSelection=null;});
  button.addEventListener('click', e => {
    const previous = e.detail && scrollSelection?.button===button ? scrollSelection : null;
    scrollSelection=null;
    if(previous && previous.sheet===activeSheet()) {
      if(inNotes(previous.range)) {
        const sel=window.getSelection();
        if(previous.pointerType==='mouse'&&sel && (!sel.rangeCount || sel.anchorNode!==previous.anchor || sel.anchorOffset!==previous.anchorOffset || sel.focusNode!==previous.focus || sel.focusOffset!==previous.focusOffset)) {
          try {if(!notes.contains(previous.anchor)||!notes.contains(previous.focus))throw Error('Remembered range');sel.setBaseAndExtent(previous.anchor,previous.anchorOffset,previous.focus,previous.focusOffset);}
          catch {sel.removeAllRanges();sel.addRange(previous.range);}
        }
        savedRange=previous.range.cloneRange();refreshRememberedHighlight();
      } else if(previous.header) {
        heading.setSelectionRange(...previous.header);
      }
    }
    window.scrollTo({top:button===backToTop ? 0 : notebookBottomTarget(),left:window.scrollX,behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
  });
}
updateNotebookScrollActions();
