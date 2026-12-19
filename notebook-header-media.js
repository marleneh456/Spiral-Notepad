/* Per-page header pictures and drawings, outside the editable title value. */
(() => {
  'use strict';
  const root=$('notebookHeader'), picker=$('headerMediaSelect'), actions=$('headerMediaActions');
  const position=$('headerMediaPosition'), size=$('headerMediaSize'), status=$('headerMediaStatus');
  const groups={left:$('headerMediaLeft'),right:$('headerMediaRight'),below:$('headerMediaBelow'),next:$('headerMediaNext')};
  let selected=-1,uploadSheet=null,pasteBusy=false;
  const list=()=>activeSheet()?.headerMedia||[];
  const editable=()=>storageReady&&!syncApplying&&!externalChange&&!deletedHere&&!!activeSheet();
  const drawing=item=>item?.alt==='Notebook drawing'&&/^data:image\/png;base64,/i.test(item.src);
  const message=text=>status.textContent=text;
  function select(index){
    selected=Number.isInteger(index)&&list()[index]?index:-1;
    picker.value=selected<0?'':String(selected);
    const item=list()[selected];
    actions.hidden=!item;
    for(const img of root.querySelectorAll('img[data-header-media]'))img.classList.toggle('header-media-selected',Number(img.dataset.headerMedia)===selected);
    if(!item)return;
    $('headerMediaLayer').value=item.layer||'behind';position.value=item.position;size.max=100;size.value=item.size;
    $('headerMediaSizeValue').textContent=item.size+'%';$('headerRotationAngle').value=normalizeArtworkRotation(item.rotation);
    $('editHeaderDrawing').hidden=!drawing(item);
  }
  const isNext=position=>position==='next'||position==='next-left'||position==='free';
  function headerNextSlot(anchor,size,position='next'){
    const box=root.getBoundingClientRect(),field=heading.getBoundingClientRect(),view=$('headingViewport').getBoundingClientRect();
    if(!box.width||!field.width||!view.width)return null;
    const text=heading.value||'',at=Math.max(0,Math.min(text.length,Number.isInteger(anchor)?anchor:text.length));
    const cs=getComputedStyle(heading),ctx=document.createElement('canvas').getContext('2d');if(!ctx)return null;
    ctx.font=[cs.fontStyle,cs.fontWeight,cs.fontSize,cs.fontFamily].join(' ');
    const measure=part=>ctx.measureText(headerTabDisplay(part)).width;
    const textLeft=field.left+(field.width-measure(text))/2-(heading.scrollLeft||0);
    const caret=textLeft+measure(text.slice(0,at));
    const hc=getComputedStyle(root),left=Math.min(box.width/2,parseFloat(hc.paddingLeft)||0),right=Math.max(left,box.width-(parseFloat(hc.paddingRight)||0));
    const w=Math.min(right-left,box.width*size*notebookViewScale()/100);
    const desired=position==='next-left'?caret-box.left-4-w:caret-box.left+4;
    return {x:Math.max(left,Math.min(right-w,desired)),w};
  }
  function reserveMobileTitleSpace(){
    const viewport=$('headingViewport'),scale=notebookViewScale();
    let left=0,right=0;
    if(scale<1){
      const box=root.getBoundingClientRect(),cs=getComputedStyle(root);
      const available=Math.max(0,box.width-(parseFloat(cs.paddingLeft)||0)-(parseFloat(cs.paddingRight)||0));
      const limit=heading.value.length;
      for(const item of list()){
        // Do not reserve space for intentionally overlapping interior anchors
        // or foreground artwork. Only keep edge pictures apart from the title.
        if(item.layer==='front')continue;
        const w=Math.min(available,box.width*(item.titleSpace??item.size)*scale/100)+4;
        if(item.position==='left'||item.position==='next-left'&&item.anchor===0)left=Math.max(left,w);
        if(item.position==='right'||item.position==='next'&&item.anchor>=limit)right=Math.max(right,w);
      }
      const max=Math.max(0,available-64),sum=left+right;
      if(sum>max&&sum>0){left*=max/sum;right*=max/sum;}
    }
    viewport.style.marginLeft=left?left+'px':'';
    viewport.style.marginRight=right?right+'px':'';
  }
  function fitNext(){
    for(const img of groups.next.querySelectorAll('img')){
      const item=list()[Number(img.dataset.headerMedia)];
      if(item.position==='free'){
        const box=root.getBoundingClientRect(),cs=getComputedStyle(root),left=parseFloat(cs.paddingLeft)||0,right=parseFloat(cs.paddingRight)||0;
        const w=Math.min(Math.max(0,box.width-left-right),box.width*item.size*notebookViewScale()/100);
        img.style.left=(left+Math.max(0,box.width-left-right-w)*(item.x||0)/100)+'px';img.style.right='auto';img.style.width=w+'px';img.style.top=(Math.max(0,box.height-4)*(item.y||0)/100)+'px';img.style.zIndex=item.layer==='front'?'2':'0';continue;
      }
      const slot=headerNextSlot(item.anchor,item.size,item.position);
      if(slot){img.style.left=slot.x+'px';img.style.right='auto';img.style.width=slot.w+'px';}
      else{img.style.left=item.position==='next-left'?'var(--header-art-left)':'auto';img.style.right=item.position==='next-left'?'auto':'var(--header-art-right)';img.style.width=(item.size*notebookViewScale())+'%';}
      img.style.zIndex=item.layer==='front'?'2':'0';
    }
  }
  function fitSides(){
    // Side groups are absolute overlays. Use requested sizes without measuring
    // blank margins around the title or changing the height of the header.
    const items=list();
    for(const side of ['left','right']){
      const widths=items.filter(item=>item.position===side).map(item=>item.size);
      if(widths.length)groups[side].style.width=(Math.max(...widths)*notebookViewScale())+'%';
    }
    for(const img of groups.below.querySelectorAll('img')){
      const item=items[Number(img.dataset.headerMedia)];
      if(item)img.style.width=(item.size*notebookViewScale())+'%';
    }
    fitNext();
    for(const img of root.querySelectorAll('img[data-header-media]'))fitRotatedArtwork(img,root,root.closest('.paper')||root);
  }
  function render(){
    const items=list();
    root.classList.toggle('has-header-media',items.length>0);
    picker.replaceChildren(new Option('Choose an item',''));
    for(const [where,group] of Object.entries(groups)){
      group.replaceChildren();
      const entries=items.map((item,i)=>({item,i})).filter(({item})=>where==='next'?isNext(item.position):item.position===where);
      group.hidden=!entries.length;
      const max=Math.max(1,...entries.map(({item})=>item.size));
      if(where!=='below'&&where!=='next')group.style.width=max+'%';
      for(const {item,i} of entries){
        const img=document.createElement('img');
        img.src=item.src;img.alt=item.alt;img.draggable=false;img.tabIndex=0;img.dataset.headerMedia=String(i);img.dataset.headerMediaLayer=item.layer||'behind';setImageRotation(img,item.rotation||0);
        img.style.width=(where==='below'||where==='next'?item.size:item.size/max*100)+'%';
        // Absolute image loading does not remeasure the header or table rows.
        img.addEventListener('load',()=>fitRotatedArtwork(img,root,root.closest('.paper')||root));
        img.addEventListener('click',()=>{selectImage(null);select(i);});
        img.addEventListener('focus',()=>{selectImage(null);select(i);});
        img.addEventListener('keydown',e=>{
          if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='c'){e.preventDefault();e.stopPropagation();copy();}
          if(e.key==='Delete'||e.key==='Backspace'){e.preventDefault();remove();}
        });
        img.addEventListener('dblclick',()=>{if(drawing(item))$('editHeaderDrawing').click();});
        group.append(img);
      }
    }
    items.forEach((item,i)=>picker.add(new Option((drawing(item)?'Drawing':item.alt||'Image')+' — '+(item.position==='next'?'Next to text — Right':item.position==='next-left'?'Next to text — Left':item.position==='free'?'Free position':item.position)+' ('+(i+1)+')',String(i))));
    select(selected);fitSides();
  }
  function load(){selected=-1;message('');render();}
  function assign(next,index){
    if(!editable())return false;
    if(next.length)activeSheet().headerMedia=next;else delete activeSheet().headerMedia;
    selected=index;render();artworkChanged();return true;
  }
  function add(src,alt='Header image',position='right',size=50,layer='behind',anchor=heading.selectionEnd??(heading.value||'').length,rotation=0){
    if(!editable())return false;
    if(list().length>=24){message('The header has reached its 24-item limit. Remove an item first.');return false;}
    const item=sanitizeHeaderMedia([{src,alt,position,size,layer,anchor,rotation}])[0];
    if(!item){message('Choose a supported image under 10 MiB.');return false;}
    if(assign([...list(),item],list().length)){message('Added to header. Choose its position and size below.');return true;}
    return false;
  }
  function replace(entry,src){
    const i=list().indexOf(entry);if(i<0||!editable())return false;
    const next=sanitizeHeaderMedia([{...entry,src}])[0];if(!next)return false;
    return assign(list().map((item,j)=>i===j?next:item),i);
  }
  function update(patch){
    const old=list()[selected];if(!old)return;
    const next=sanitizeHeaderMedia([{...old,...patch}])[0];
    if(next){assign(list().map((item,i)=>i===selected?next:item),selected);}
  }
  function resizeAt(index,width){
    const old=list()[index];if(!old||!editable()||!Number.isInteger(width)||width<5||width>100)return false;
    const next=sanitizeHeaderMedia([{...old,size:width,titleSpace:old.titleSpace??old.size}])[0];
    return !!next&&assign(list().map((item,i)=>i===index?next:item),index);
  }
  function rotateAt(index,angle){
    const old=list()[index];if(!old||!editable()||!Number.isFinite(Number(angle)))return false;
    const next=sanitizeHeaderMedia([{...old,rotation:normalizeArtworkRotation(angle)}])[0];
    return !!next&&assign(list().map((item,i)=>i===index?next:item),index);
  }
  function removeAt(index){
    if(!list()[index]||!editable())return false;
    if(!confirm('Remove this image or drawing from the header?'))return false;
    const ok=assign(list().filter((_,i)=>i!==index),-1);
    if(ok)message('Header item removed.');
    return ok;
  }
  function clear(){if(activeSheet())delete activeSheet().headerMedia;load();}
  function remove(){
    return removeAt(selected);
  }
  function copy(){
    const entry=list()[selected];if(!entry||!editable())return;
    const img=document.createElement('img');img.src=entry.src;img.alt=entry.alt;setImageRotation(img,entry.rotation||0);
    const item={kind:'image',node:img},payload=encodeCut(item,true);
    writeSelectionClipboard(item,payload,null);rememberCut(payload,'Copied');message('Copied. Paste into a header, notes or drawing editor.');
  }
  async function useFile(file,sheet,alt){
    if(!file||!clipboardImageType.test(file.type)||file.size>IMAGE_LIMIT){message('Choose a PNG, JPEG, GIF, WebP, BMP or AVIF under 10 MiB.');return;}
    try{
      const src=await readImage(file),probe=new Image();probe.src=src;await probe.decode();
      if(activeSheet()===sheet&&editable())add(src,alt||file.name?.replace(/\.[^.]+$/,'')||'Header image');
    }catch{if(activeSheet()===sheet)message('Unable to open this image. Try a different file.');}
  }
  function pastePayload(payload,sheet){
    if(activeSheet()!==sheet||payload?.kind!=='image')return false;
    const template=document.createElement('template');template.innerHTML=cleanHTML(payload.html);
    const img=template.content.querySelector('img');
    return !!img&&add(img.getAttribute('src'),img.alt||'Header image','right',50,'behind',undefined,imageRotation(img));
  }
  async function pasteButton(){
    if(!editable()||pasteBusy)return;
    const sheet=activeSheet();pasteBusy=true;
    try{
      await cutWrite;
      let payload=cutItem;if(!cutMemoryOnly)try{payload=await store.readCutClipboard()||payload;}catch{}
      if(pastePayload(payload,sheet))return;
      if(navigator.clipboard?.read){
        for(const item of await navigator.clipboard.read()){
          const type=item.types.find(t=>clipboardImageType.test(t));
          if(type){await useFile(await item.getType(type),sheet,'Pasted image');return;}
        }
      }
      message('Copy an image or drawing first, or use Add header image.');
    }catch{message('Clipboard access unavailable. Copy an item in the notebook or use Add header image.');}
    finally{pasteBusy=false;}
  }
  function pasteEvent(e){
    if(!editable())return;
    const data=e.clipboardData;if(!data)return;
    const sheet=activeSheet(),html=clipboardDataText(data,'text/html'),plain=clipboardDataText(data,'text/plain');
    const payload=parseCutHTML(clipboardDataText(data,spiralClipboardType))||parseCutHTML(html);
    const source=clipboardImageSource(html);
    const file=[...data.items].find(item=>item.kind==='file'&&clipboardImageType.test(item.type))?.getAsFile()||[...data.files].find(f=>clipboardImageType.test(f.type));
    if(payload?.kind==='image'){e.preventDefault();pastePayload(payload,sheet);return;}
    if(drawingClipboardMarker(plain)){
      e.preventDefault();
      if(cutItem?.plain===plain)pastePayload(cutItem,sheet);
      else store.readCutClipboard().then(saved=>{if(saved?.plain===plain)pastePayload(saved,sheet);}).catch(()=>{});
      return;
    }
    if(file){e.preventDefault();useFile(file,sheet,'Pasted image');}
    else if(source&&validImage(source.src)){e.preventDefault();add(source.src,source.alt);}
  }
  $('addHeaderImage').addEventListener('click',()=>{if(!editable())return;uploadSheet=activeSheet();$('headerImageFile').value='';$('headerImageFile').click();});
  $('headerImageFile').addEventListener('change',()=>{const file=$('headerImageFile').files[0];if(file&&activeSheet()===uploadSheet)useFile(file,uploadSheet);});
  $('pasteHeaderMedia').addEventListener('click',pasteButton);
  picker.addEventListener('change',()=>select(picker.value===''?-1:Number(picker.value)));
  position.addEventListener('change',()=>update({position:position.value,titleSpace:undefined,...(isNext(position.value)?{anchor:position.value==='next-left'?heading.selectionStart??0:heading.selectionEnd??(heading.value||'').length}:{})}));
  $('rotateHeaderLeft').addEventListener('click',()=>update({rotation:normalizeArtworkRotation((list()[selected]?.rotation||0)-90)}));
  $('rotateHeaderRight').addEventListener('click',()=>update({rotation:normalizeArtworkRotation((list()[selected]?.rotation||0)+90)}));
  $('applyHeaderRotation').addEventListener('click',()=>update({rotation:normalizeArtworkRotation($('headerRotationAngle').value)}));
  $('resetHeaderRotation').addEventListener('click',()=>update({rotation:0}));
  $('headerMediaLayer').addEventListener('change',()=>update({layer:$('headerMediaLayer').value}));
  size.addEventListener('input',()=>{$('headerMediaSizeValue').textContent=size.value+'%';});
  size.addEventListener('change',()=>resizeAt(selected,Number(size.value)));
  $('copyHeaderMedia').addEventListener('click',copy);
  $('removeHeaderMedia').addEventListener('click',remove);
  heading.addEventListener('paste',pasteEvent);
  $('headingViewport').addEventListener('scroll',fitSides,{passive:true});
  root.addEventListener('paste',e=>{if(e.target!==heading)pasteEvent(e);});
  function renderAfterMove(index=-1){selected=index;render();}
  globalThis.NotebookHeaderMedia={load,clear,add,replace,pastePayload,pasteButton,fitSides,reserveMobileTitleSpace,renderAfterMove,selectAt:select,resizeAt,rotateAt,removeAt,selected:()=>list()[selected],drawing};
  bootReady.then(()=>{load();layout();});
})();
