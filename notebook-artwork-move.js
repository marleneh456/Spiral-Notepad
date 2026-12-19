/* Drag or tap to relocate existing, non-flowing artwork. Only coordinate
   metadata changes; table cells and text are never modified or reparented. */
(() => {
  'use strict';
  const paper=$('notebookHeader').closest('.paper'), header=$('notebookHeader');
  const status=$('artworkMoveStatus'),message=$('artworkMoveMessage');
  let mode=null,drag=null,surface=null,ghost=null;
  const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
  const safe=()=>storageReady&&!syncApplying&&!externalChange&&!deletedHere&&!!activeSheet();
  function margins(root){
    const r=root.getBoundingClientRect(),cs=getComputedStyle(root);
    const left=r.left+(parseFloat(cs.paddingLeft)||0),right=Math.max(left,r.right-(parseFloat(cs.paddingRight)||0));
    return {r,left,right};
  }
  function fraction(value,low,high){return high>low?Math.round(clamp((value-low)/(high-low),0,1)*10000)/100:0;}
  function tableCellAt(x,y){
    const cell=document.elementsFromPoint(x,y).map(el=>el.closest?.('td,th')).find(c=>c&&notes.contains(c));
    return cell||null;
  }
  function encodeCell(cell,x,y){
    if(!cell)return null;
    const t=cell.closest('table'),index=[...notes.querySelectorAll('table')].indexOf(t),r=cell.getBoundingClientRect();
    if(index<0||!r.width||!r.height)return null;
    return [index,cell.parentElement.rowIndex,cell.cellIndex,clamp((x-r.left)/r.width,0,1),clamp((y-r.top)/r.height,0,1)].map(v=>Math.round(v*10000)/10000);
  }
  function cellPosition(img){
    const a=readFreeCell(img);if(!a)return null;
    const cell=notes.querySelectorAll('table')[a[0]]?.rows[a[1]]?.cells[a[2]];
    if(!cell)return null;
    const r=cell.getBoundingClientRect();if(!r.width||!r.height)return null;
    return {x:r.left+r.width*a[3],y:r.top+r.height*a[4]};
  }
  function refresh(){
    const {r,left,right}=margins(notes);
    if(!r.width||!r.height)return;
    for(const img of notes.querySelectorAll(':scope > img[data-image-align="free"][data-image-top]')){
      // The layout box is limited to the writing area. Rotation is applied
      // separately by the existing rotation renderer.
      img.style.maxWidth=Math.max(1,right-left)+'px';
      img.style.maxHeight=Math.max(1,r.height)+'px';
      const width=Math.min(right-left,img.offsetWidth||0),height=Math.min(r.height,img.offsetHeight||0);
      const xPercent=imageNumber(img,'data-image-free-x',100)??0,cell=cellPosition(img);
      const x=clamp(cell?.x??(left+Math.max(0,right-left-width)*xPercent/100),left,Math.max(left,right-width));
      const y=clamp(cell?.y??(r.top+(fixedImageTop(img)||0)),r.top,Math.max(r.top,r.bottom-height));
      img.style.left=(x-r.left)+'px';img.style.right='auto';img.style.top=(y-r.top)+'px';
    }
  }
  function removeGhost(){ghost?.remove();ghost=null;}
  function cancel(){
    removeGhost();surface?.remove();surface=null;drag=null;mode=null;status.hidden=true;message.textContent='';
  }
  function sourceNode(){
    if(!mode||mode.sheet!==activeSheet())return null;
    if(mode.region==='notes')return notes.contains(mode.img)?mode.img:null;
    const index=(mode.sheet.headerMedia||[]).indexOf(mode.entry);
    return index<0?null:header.querySelector('img[data-header-media="'+index+'"]');
  }
  function begin(region){
    globalThis.NotebookArtworkResize?.cancel();cancel();if(!safe())return;
    const img=region==='notes'?selectedImage:null,entry=region==='header'?globalThis.NotebookHeaderMedia?.selected():null;
    if(region==='notes'&&(!img||!notes.contains(img)))return;
    if(region==='header'&&!entry)return;
    // Older line-flow images have occupied space in text or tables. Do not
    // silently remove that space in a feature intended to preserve layout.
    if(img&&(fixedImageTop(img)===null||img.parentElement!==notes)){
      status.hidden=false;message.textContent='This older inline image occupies text space. Add it again as an overlay before moving it without shifting text.';return;
    }
    mode={region,img,entry,sheet:activeSheet()};
    if(!sourceNode()){cancel();return;}
    status.hidden=false;message.textContent='Drag the artwork or tap its new position. Drop on a line, table cell or the header.';
    surface=document.createElement('div');surface.className='artwork-move-surface';surface.setAttribute('aria-label','Move artwork target area');surface.setAttribute('role','application');
    surface.addEventListener('pointerdown',down);surface.addEventListener('pointermove',move);surface.addEventListener('pointerup',up);surface.addEventListener('pointercancel',abortDrag);surface.addEventListener('lostpointercapture',abortDrag);
    paper.append(surface);
  }
  function down(e){
    if(!safe()||drag||e.button!==0)return;
    const img=sourceNode();if(!img){cancel();return;}
    e.preventDefault();e.stopPropagation();
    const box=img.getBoundingClientRect(),inside=e.clientX>=box.left&&e.clientX<=box.right&&e.clientY>=box.top&&e.clientY<=box.bottom;
    const width=img.offsetWidth||box.width,height=img.offsetHeight||box.height;
    drag={id:e.pointerId,offsetX:inside?e.clientX-box.left:box.width/2,offsetY:inside?e.clientY-box.top:box.height/2,inside,box,width,height,angle:imageRotation(img),x:e.clientX,y:e.clientY};
    ghost=document.createElement('img');ghost.className='artwork-move-ghost';ghost.src=img.src;ghost.alt='';ghost.draggable=false;
    Object.assign(ghost.style,{width:width+'px',height:height+'px',transform:'rotate('+drag.angle+'deg)'});
    document.body.append(ghost);surface.setPointerCapture(e.pointerId);move(e);
  }
  function move(e){
    if(!drag||e.pointerId!==drag.id)return;
    e.preventDefault();drag.x=e.clientX;drag.y=e.clientY;
    ghost.style.left=(e.clientX-drag.offsetX+(drag.box.width-drag.width)/2)+'px';
    ghost.style.top=(e.clientY-drag.offsetY+(drag.box.height-drag.height)/2)+'px';
  }
  function abortDrag(e){if(!drag||e.pointerId!==drag.id)return;removeGhost();drag=null;}
  function up(e){
    if(!drag||e.pointerId!==drag.id)return;
    e.preventDefault();const saved=drag;drag=null;removeGhost();
    if(!safe()||mode?.sheet!==activeSheet()||!sourceNode()){cancel();return;}
    const p=paper.getBoundingClientRect();
    if(e.clientX<p.left||e.clientX>p.right||e.clientY<p.top||e.clientY>p.bottom){message.textContent='Drop inside the notebook paper, or cancel.';return;}
    const x=e.clientX-saved.offsetX+(saved.box.width-saved.width)/2,y=e.clientY-saved.offsetY+(saved.box.height-saved.height)/2;
    const boundary=header.getBoundingClientRect().bottom;
    const region=(saved.inside?y:e.clientY)<boundary?'header':'notes';
    const cell=region==='notes'?tableCellAt(e.clientX,e.clientY):null;
    commit(region,x,y,cell,saved);
  }
  function commit(region,x,y,cell,geometry){
    const old=mode,source=sourceNode(),sheet=old?.sheet;if(!source||!sheet||!safe()||sheet!==activeSheet()){cancel();return;}
    const media=globalThis.NotebookHeaderMedia;
    const entry=old.entry,src=source.getAttribute('src'),alt=source.alt||'Notebook image';
    const size=old.region==='header'?entry.size:imageWidth(source)??50;
    let layer=old.region==='header'?entry.layer||'behind':imagePlacement(source)==='behind'?'behind':'front';
    const rotation=imageRotation(source);
    // A cell's opaque fill would hide a behind-text overlay. Keep a drop
    // visible on the table without changing its cell contents or dimensions.
    if(cell&&layer==='behind')layer='front';
    if(region==='header'){
      const items=sheet.headerMedia||[];
      if(old.region==='notes'&&items.length>=24){message.textContent='The header is full. Remove an item or drop on the notes instead.';return;}
      const {r,left,right}=margins(header),width=Math.min(right-left,r.width*size*notebookViewScale()/100);
      const item=sanitizeHeaderMedia([{src,alt,size,layer,rotation,position:'free',x:fraction(x,left,right-width),y:fraction(y,r.top,r.bottom-4)}])[0];
      if(!item){message.textContent='Unable to move this item. The original has not changed.';return;}
      const next=items.slice(),index=old.region==='header'?next.indexOf(entry):next.length;
      if(index<0){cancel();return;}
      if(old.region==='notes'){next.push(item);selectImage(null);source.remove();}else next[index]=item;
      sheet.headerMedia=next;cancel();media?.renderAfterMove(index);artworkChanged();return {region:"header",index};
    }
    const {r,left,right}=margins(notes);
    if(!r.width||!r.height){message.textContent='The note area is not ready. Try again.';return;}
    const width=Math.min(right-left,r.width*size*notebookViewScale()/100);
    const ratio=source.naturalWidth/Math.max(1,source.naturalHeight)||geometry.width/Math.max(1,geometry.height)||1;
    const height=Math.min(r.height,width/ratio);
    const anchor=encodeCell(cell,x,y);
    const posX=anchor?clamp(x,cell.getBoundingClientRect().left,cell.getBoundingClientRect().right):x;
    const posY=anchor?clamp(y,cell.getBoundingClientRect().top,cell.getBoundingClientRect().bottom):y;
    const img=old.region==='notes'?source:document.createElement('img');
    if(old.region==='header'){img.src=src;img.alt=alt;img.draggable=false;}
    img.style.width=size+'%';setImageAlignment(img,'free');img.setAttribute('data-image-top',String(Math.round(clamp(posY-r.top,0,Math.max(0,r.height-height)))));
    img.setAttribute('data-image-free-x',String(fraction(posX,left,right-width)));
    if(anchor)img.setAttribute('data-image-free-cell',anchor.join(','));else img.removeAttribute('data-image-free-cell');
    setImagePlacement(img,layer,nextImageLayer(layer));setImageRotation(img,rotation);
    if(old.region==='header'){
      const next=(sheet.headerMedia||[]).filter(item=>item!==entry);
      if(next.length)sheet.headerMedia=next;else delete sheet.headerMedia;
      notes.append(img);media?.renderAfterMove(-1);
    }
    cancel();artworkChanged();selectImage(img);return {region:"notes",img};
  }
  // The selected artwork itself can initiate a drag. Reuse the same
  // borderless relocation path without adding the full-paper move surface.
  function directMove(item,x,y,pointerX,pointerY,geometry){
    if(!safe()||!item?.img||!paper.contains(item.img))return null;
    const p=paper.getBoundingClientRect();
    if(pointerX<p.left||pointerX>p.right||pointerY<p.top||pointerY>p.bottom)return null;
    const sh=activeSheet(),entry=item.region==='header'?sh.headerMedia?.[item.index]:null;
    if(item.region==='header'&&!entry||item.region==='notes'&&(fixedImageTop(item.img)===null||item.img.parentElement!==notes))return null;
    cancel();
    mode={region:item.region,img:item.img,entry,sheet:sh};
    const region=pointerY<header.getBoundingClientRect().bottom?'header':'notes';
    const result=commit(region,x,y,region==='notes'?tableCellAt(pointerX,pointerY):null,geometry);
    if(!result)cancel();
    return result||null;
  }
  $('moveBodyArtwork').addEventListener('click',()=>begin('notes'));
  $('moveArtworkSelection').addEventListener('click',()=>begin('notes'));
  $('moveHeaderArtwork').addEventListener('click',()=>begin('header'));
  $('cancelArtworkMove').addEventListener('click',cancel);
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&mode){e.preventDefault();cancel();}},true);
  globalThis.NotebookArtworkMove={refresh,cancel,directMove};
})();
