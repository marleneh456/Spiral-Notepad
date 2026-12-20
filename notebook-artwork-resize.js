/* Select any placed artwork regardless of its stacking layer. Temporary
   controls and resize previews are kept outside the editable document. */
(() => {
  'use strict';
  const header=$('notebookHeader'),paper=header.closest('.paper');
  const toggle=$('artworkSelectToggle'),controls=$('artworkSelectControls'),picker=$('artworkSelectAll'),width=$('artworkResizeWidth'),apply=$('artworkResizeApply'),moveButton=$('artworkResizeMove'),status=$('artworkSelectStatus');
  let active=false,listOpen=false,sheet=null,chosen=null,chosenNode=null,surface=null,handle=null,grab=null,rotateHandle=null,angleLabel=null,closeHandle=null,rotateGesture=null,rotateGhost=null,drag=null,moveGesture=null,moveGhost=null,ghost=null,raf=0,press=null;
  const safe=()=>storageReady&&!syncApplying&&!externalChange&&!deletedHere&&!!activeSheet();
  const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
  function items(){
    const h=(activeSheet()?.headerMedia||[]).map((entry,i)=>({region:'header',index:i,img:header.querySelector('img[data-header-media="'+i+'"]'),label:'Header — '+(entry.alt||'Image'),size:entry.size}));
    const n=[...notes.querySelectorAll('img')].map((img,i)=>({region:'notes',index:i,img,label:(img.closest('td,th')||readFreeCell(img)?'Table — ':'Notes — ')+(img.alt||'Image'),size:imageWidth(img)||Math.round(100*(img.offsetWidth||1)/Math.max(1,notes.clientWidth)/notebookViewScale())}));
    return [...h,...n].map(item=>({...item,key:item.region+':'+item.index}));
  }
  const current=()=>items().find(item=>item.region==='notes'&&chosenNode?item.img===chosenNode:item.key===chosen);
  function isFlow(item){return item.region==='notes'&&(fixedImageTop(item.img)===null||item.img.parentElement!==notes);}
  function visualBox(img){
    const box=img.getBoundingClientRect(),angle=imageRotation(img),radians=angle*Math.PI/180,w=img.offsetWidth||box.width,h=img.offsetHeight||box.height;
    const rotatedW=Math.abs(Math.cos(radians))*w+Math.abs(Math.sin(radians))*h,rotatedH=Math.abs(Math.sin(radians))*w+Math.abs(Math.cos(radians))*h;
    const scale=Math.min(box.width/Math.max(1,rotatedW),box.height/Math.max(1,rotatedH));
    return {box,cx:box.left+box.width/2,cy:box.top+box.height/2,w:w*scale,h:h*scale,angle};
  }
  function drawControls(g){
    const p=paper.getBoundingClientRect(),angle=g.angle*Math.PI/180,c=Math.cos(angle),s=Math.sin(angle),cx=g.cx-p.left,cy=g.cy-p.top;
    const point=(x,y)=>({x:cx+x*c-y*s,y:cy+x*s+y*c});
    const place=(el,q,radius=14,minY=radius)=>{el.style.left=clamp(q.x,radius,Math.max(radius,p.width-radius))+'px';el.style.top=clamp(q.y,minY,Math.max(minY,p.height-radius))+'px';};
    Object.assign(grab.style,{left:cx+'px',top:cy+'px',width:g.w+'px',height:g.h+'px',transform:'translate(-50%, -50%) rotate('+g.angle+'deg)'});
    // Corner positions follow the actual rotated rectangle. For small drawings,
    // keep the touch targets separated just beyond the appropriate corner.
    const small=g.w<48||g.h<48;
    const grip=point(g.w/2+(small?12:0),g.h/2+(small?12:0));
    const remove=point(g.w/2+(small?12:-12),-g.h/2+(small?-12:12));
    const knob=point(0,-g.h/2-(small?48:32));
    place(handle,grip,12);
    place(closeHandle,remove,14);
    place(rotateHandle,knob,15,40);
    angleLabel.style.left=rotateHandle.style.left;angleLabel.style.top=(parseFloat(rotateHandle.style.top)-25)+'px';
    angleLabel.textContent=normalizeArtworkRotation(g.angle)+'°';
    rotateHandle.setAttribute('aria-valuenow',String(normalizeArtworkRotation(g.angle)));
  }
  function positionHandle(){
    if(!active||!handle||drag||moveGesture||rotateGesture)return;
    const item=current(),box=item?.img?.getBoundingClientRect(),p=paper.getBoundingClientRect();
    const hidden=!box||box.width<=0||box.height<=0||box.right<p.left||box.left>p.right||box.bottom<p.top||box.top>p.bottom;
    for(const el of [handle,grab,rotateHandle,angleLabel,closeHandle])if(el)el.hidden=hidden;
    if(!hidden)drawControls(visualBox(item.img));
  }
  function refresh(){
    if(!active)return;
    if(sheet!==activeSheet()||!safe()){cancel();return;}
    const list=items();
    const key=list.map(i=>i.key+' '+i.label).join('|');
    if(picker.dataset.artworkKey!==key||picker.options.length!==list.length+1){
      picker.dataset.artworkKey=key;picker.replaceChildren(new Option('Choose artwork',''));list.forEach(i=>picker.add(new Option(i.label+' ('+(i.index+1)+')',i.key)));
    }
    const item=current();
    if(chosen&&!item){chosen=null;chosenNode=null;}
    if(item)chosen=item.key;
    picker.value=chosen||'';width.disabled=apply.disabled=moveButton.disabled=!item?.img;
    if(item?.img&&!drag&&document.activeElement!==width){width.min=item.region==='header'?'5':'1';width.value=clamp(item.size,Number(width.min),100);}
    if(!item)status.textContent=list.length?'Tap artwork or choose from the list.':'No images or drawings on this page.';
    if(raf)cancelAnimationFrame(raf);raf=requestAnimationFrame(()=>{raf=0;positionHandle();});
  }
  function select(key){
    clearRotation();clearMove();clearDrag();const item=items().find(i=>i.key===key&&i.img);
    chosen=item?.key||null;chosenNode=item?.region==='notes'?item.img:null;
    if(item?.region==='header'){selectImage(null);clearTableSelection();globalThis.NotebookHeaderMedia?.selectAt(item.index);}
    else if(item){globalThis.NotebookHeaderMedia?.selectAt(-1);releaseEditorHold();editorTarget='notes';clearTableSelection();selectImage(item.img);}
    else {selectImage(null);globalThis.NotebookHeaderMedia?.selectAt(-1);}
    refresh();
    if(item){
      pendingTouchEditor=null;notes.blur();heading.blur();
      // Focus a non-editable notebook surface so keyboard shortcuts target
      // the selected artwork, including pictures behind title/text.
      paper.tabIndex=-1;paper.focus({preventScroll:true});
      const native=window.getSelection?.();if(native&&!native.isCollapsed)native.removeAllRanges();
      width.min=item.region==='header'?'5':'1';width.value=clamp(item.size,Number(width.min),100);
      status.textContent=isFlow(item)?'Older inline artwork: resizing may shift text. Use an overlay to move it without reflow.':'Selected. Drag the highlighted artwork to move it, or drag the corner to resize.';
    }
  }
  function cancel(){
    if(raf)cancelAnimationFrame(raf);raf=0;clearRotation();clearMove();clearDrag();surface?.remove();surface=null;handle=null;grab=null;rotateHandle=null;angleLabel=null;closeHandle=null;active=false;chosen=null;chosenNode=null;sheet=null;listOpen=false;controls.hidden=true;toggle.setAttribute('aria-expanded','false');
  }
  function setList(open){
    listOpen=open;controls.hidden=!open;toggle.setAttribute('aria-expanded',String(open));
    if(active)refresh();
  }
  function start(key=null,showList=false){
    if(!safe())return;
    if(active&&sheet===activeSheet()){
      if(showList)setList(true);
      if(key!==null)select(key);
      return;
    }
    cancel();globalThis.NotebookArtworkMove?.cancel();
    if($('pageInkToggle').getAttribute('aria-pressed')==='true')$('pageInkToggle').click();
    active=true;sheet=activeSheet();setList(showList);
    surface=document.createElement('div');surface.className='artwork-select-surface';
    handle=document.createElement('button');handle.type='button';handle.className='artwork-resize-handle';handle.textContent='';handle.title='Drag to resize proportionally';handle.setAttribute('aria-label','Drag to resize selected artwork');handle.hidden=true;
    grab=document.createElement('div');grab.className='artwork-direct-grab';grab.hidden=true;grab.setAttribute('aria-label','Selected artwork. Drag to move.');grab.setAttribute('role','button');grab.tabIndex=0;
    rotateHandle=document.createElement('button');rotateHandle.type='button';rotateHandle.className='artwork-rotate-handle';rotateHandle.hidden=true;rotateHandle.title='Drag to rotate artwork';rotateHandle.setAttribute('aria-label','Rotate selected artwork');rotateHandle.setAttribute('role','slider');rotateHandle.setAttribute('aria-valuemin','0');rotateHandle.setAttribute('aria-valuemax','359');
    angleLabel=document.createElement('span');angleLabel.className='artwork-angle-label';angleLabel.hidden=true;angleLabel.textContent='0°';
    closeHandle=document.createElement('button');closeHandle.type='button';closeHandle.className='artwork-close-handle';closeHandle.hidden=true;closeHandle.textContent='×';closeHandle.title='Remove selected artwork';closeHandle.setAttribute('aria-label','Remove selected artwork');
    surface.append(grab,handle,rotateHandle,angleLabel,closeHandle);paper.append(surface);
    rotateHandle.addEventListener('pointerdown',rotateStart);rotateHandle.addEventListener('pointermove',rotateDrag);rotateHandle.addEventListener('pointerup',rotateEnd);rotateHandle.addEventListener('pointercancel',clearRotation);rotateHandle.addEventListener('lostpointercapture',clearRotation);
    rotateHandle.addEventListener('click',e=>{e.preventDefault();e.stopPropagation();});
    rotateHandle.addEventListener('keydown',e=>{if(['ArrowLeft','ArrowDown','ArrowRight','ArrowUp','Home'].includes(e.key)){e.preventDefault();const item=current();if(item)commitRotation(item,e.key==='Home'?0:imageRotation(item.img)+(['ArrowLeft','ArrowDown'].includes(e.key)?-5:5));}});
    closeHandle.addEventListener('pointerdown',e=>{e.stopPropagation();});
    closeHandle.addEventListener('click',e=>{e.preventDefault();e.stopPropagation();removeArtwork();});
    grab.addEventListener('pointerdown',moveStart);grab.addEventListener('pointermove',moveDrag);grab.addEventListener('pointerup',moveEnd);grab.addEventListener('pointercancel',clearMove);grab.addEventListener('lostpointercapture',clearMove);
    grab.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();const item=current();if(item){cancel();$(item.region==='header'?'moveHeaderArtwork':'moveBodyArtwork').click();}}});
    grab.addEventListener('dblclick',e=>{e.preventDefault();e.stopPropagation();const item=current();if(!item)return;if(item.img.alt==='Notebook drawing')$(item.region==='header'?'editHeaderDrawing':'editDrawing').click();else if(item.region==='notes')$('resizeImage').click();else setList(true);});
    grab.addEventListener('click',e=>{e.preventDefault();e.stopPropagation();if(performance.now()<suppressGrabClick)return;const hits=hitsAt(e.clientX,e.clientY);if(hits.length>1){const i=hits.findIndex(hit=>hit.key===chosen);select(hits[(i+1)%hits.length].key);}});

    handle.addEventListener('pointerdown',dragStart);handle.addEventListener('pointermove',dragMove);handle.addEventListener('pointerup',dragEnd);handle.addEventListener('pointercancel',abortDrag);handle.addEventListener('lostpointercapture',abortDrag);
    handle.addEventListener('click',e=>{e.preventDefault();e.stopPropagation();});
    handle.addEventListener('keydown',e=>{if(['ArrowUp','ArrowRight','ArrowDown','ArrowLeft'].includes(e.key)){e.preventDefault();const item=current();if(item)resize(clamp(Math.round(item.size)+(['ArrowUp','ArrowRight'].includes(e.key)?1:-1),item.region==='header'?5:1,100));}});
    select(key);
  }
  function isInkOrMove(target){
    return $('pageInkToggle').getAttribute('aria-pressed')==='true'||!!target.closest?.('.artwork-move-surface,.artwork-resize-handle,.artwork-direct-grab,.artwork-rotate-handle,.artwork-close-handle');
  }
  function hitsAt(x,y){
    const stack=document.elementsFromPoint(x,y);
    const hits=items().filter(item=>{
      if(!item.img)return false;
      const b=item.img.getBoundingClientRect();
      return b.width>0&&b.height>0&&x>=b.left&&x<=b.right&&y>=b.top&&y<=b.bottom;
    });
    return hits.sort((a,b)=>{
      const ai=stack.indexOf(a.img),bi=stack.indexOf(b.img);
      return (ai<0?100000:ai)-(bi<0?100000:bi)||Number(b.img.style.zIndex||0)-Number(a.img.style.zIndex||0);
    });
  }
  function textSelected(){
    const sel=window.getSelection?.();
    return !!(sel&&!sel.isCollapsed&&(notes.contains(sel.anchorNode)||notes.contains(sel.focusNode)))||
      (document.activeElement===heading&&heading.selectionStart!==heading.selectionEnd);
  }
  function deselect(){
    cancel();selectImage(null);globalThis.NotebookHeaderMedia?.selectAt(-1);
  }
  paper.addEventListener('pointerdown',e=>{
    if(e.button!==0||!e.isPrimary||isInkOrMove(e.target)){press=null;return;}
    press={id:e.pointerId,x:e.clientX,y:e.clientY,time:performance.now(),moved:false,hadSelection:textSelected()};
  },true);
  paper.addEventListener('pointermove',e=>{
    if(press&&e.pointerId===press.id&&Math.hypot(e.clientX-press.x,e.clientY-press.y)>8)press.moved=true;
  },true);
  paper.addEventListener('pointercancel',()=>{press=null;},true);
  paper.addEventListener('pointerup',e=>{
    if(press&&e.pointerId===press.id){
      if(Math.hypot(e.clientX-press.x,e.clientY-press.y)>8)press.moved=true;
      press.long=performance.now()-press.time>550;
      if(press.moved||press.long){if(active)deselect();}
    }
  },true);
  paper.addEventListener('click',e=>{
    if(!safe()||isInkOrMove(e.target))return;
    if(rangeSelectionAnchor||e.shiftKey||e.ctrlKey||e.metaKey||e.altKey){if(active)cancel();return;}
    const gesture=press;press=null;
    if(gesture&&(gesture.moved||gesture.long)){if(active)deselect();return;}
    const direct=e.target.closest?.('img');
    // Do not steal a selected text range or a double-click on words.
    if(!direct&&(e.target.closest?.('a[href]')||e.detail>1||textSelected()&&!gesture?.hadSelection)){if(active)deselect();return;}
    const hits=hitsAt(e.clientX,e.clientY);
    if(direct){
      const item=items().find(i=>i.img===direct);
      if(item&&!hits.some(i=>i.key===item.key))hits.unshift(item);
    }
    if(!hits.length){if(active)deselect();return;}
    e.preventDefault();e.stopPropagation();
    // Repeat a tap to cycle overlapping objects, even when one is behind text.
    const index=hits.findIndex(i=>i.key===chosen);
    start(hits[(index+1)%hits.length].key);
  },true);
  document.addEventListener('selectionchange',()=>{
    if(active&&!drag&&press&&press.moved&&textSelected())deselect();
  });
  let suppressGrabClick=0;
  function clearMove(){
    if(moveGesture?.item?.img)moveGesture.item.img.style.opacity=moveGesture.opacity;
    moveGhost?.remove();moveGhost=null;moveGesture=null;
    if(active&&grab){grab.classList.remove('dragging');positionHandle();}
  }
  function moveStart(e){
    if(!active||!safe()||drag||moveGesture||rotateGesture||e.button!==0)return;
    const item=current();if(!item?.img)return;
    e.preventDefault();e.stopPropagation();
    if(isFlow(item)){status.textContent='This older inline image cannot be moved without shifting the text. Reinsert it as an overlay.';return;}
    const b=item.img.getBoundingClientRect(),w=item.img.offsetWidth||b.width,h=item.img.offsetHeight||b.height,angle=imageRotation(item.img),rad=angle*Math.PI/180;
    const scale=Math.min(b.width/Math.max(1,Math.abs(Math.cos(rad))*w+Math.abs(Math.sin(rad))*h),b.height/Math.max(1,Math.abs(Math.sin(rad))*w+Math.abs(Math.cos(rad))*h));
    moveGesture={item,id:e.pointerId,sheet:activeSheet(),x:e.clientX,y:e.clientY,w:w*scale,h:h*scale,cx:b.left+b.width/2,cy:b.top+b.height/2,angle,moved:false,opacity:item.img.style.opacity};
    grab.setPointerCapture(e.pointerId);
  }
  function moveDrag(e){
    const d=moveGesture;if(!d||d.id!==e.pointerId)return;e.preventDefault();
    const dx=e.clientX-d.x,dy=e.clientY-d.y;
    if(!d.moved&&Math.hypot(dx,dy)<5)return;
    if(!d.moved){
      d.moved=true;moveGhost=document.createElement('img');moveGhost.src=d.item.img.src;moveGhost.alt='';moveGhost.draggable=false;moveGhost.className='artwork-move-ghost';
      document.body.append(moveGhost);d.item.img.style.opacity='.35';grab.classList.add('dragging');
    }
    Object.assign(moveGhost.style,{width:d.w+'px',height:d.h+'px',left:(d.cx+dx-d.w/2)+'px',top:(d.cy+dy-d.h/2)+'px',transform:'rotate('+d.angle+'deg)'});
  }
  function moveEnd(e){
    const d=moveGesture;if(!d||d.id!==e.pointerId)return;
    e.preventDefault();e.stopPropagation();moveDrag(e);const moved=d.moved;
    clearMove();if(!moved)return;
    suppressGrabClick=performance.now()+350;
    if(!safe()||d.sheet!==activeSheet())return;
    const x=d.cx+e.clientX-d.x-d.w/2,y=d.cy+e.clientY-d.y-d.h/2;
    const result=globalThis.NotebookArtworkMove?.directMove(d.item,x,y,e.clientX,e.clientY,{width:d.w,height:d.h});
    if(result){
      const key=result.region==='header'?'header:'+result.index:'notes:'+Array.from(notes.querySelectorAll('img')).indexOf(result.img);
      select(key);
    }else status.textContent='Artwork stays in its original position. Drop inside the notebook.';
  }
  function removeArtwork(){
    const item=current();if(!safe()||!item?.img)return;
    let removed=false;
    if(item.region==='header')removed=!!globalThis.NotebookHeaderMedia?.removeAt(item.index);
    else if(confirm(isFlow(item)?'Remove this inline artwork? Its line layout may change.':'Remove this image or drawing?'))removed=removeSelectionItem({kind:'image',node:item.img});
    if(removed)deselect();
  }
  function commitRotation(item,angle){
    if(!safe()||!item?.img||sheet!==activeSheet())return false;
    const value=normalizeArtworkRotation(angle);
    if(item.region==='header'){
      if(!globalThis.NotebookHeaderMedia?.rotateAt(item.index,value))return false;
    }else{
      setImageRotation(item.img,value);artworkChanged();selectImage(item.img);
    }
    status.textContent='Rotated to '+value+'°.';refresh();return true;
  }
  function clearRotation(){
    if(rotateGesture?.item?.img)rotateGesture.item.img.style.opacity=rotateGesture.opacity;
    rotateGhost?.remove();rotateGhost=null;rotateGesture=null;
    if(active)positionHandle();
  }
  function rotateStart(e){
    if(!active||!safe()||rotateGesture||moveGesture||drag||e.button!==0)return;
    const item=current();if(!item?.img)return;e.preventDefault();e.stopPropagation();
    const g=visualBox(item.img),pointerAngle=Math.atan2(e.clientY-g.cy,e.clientX-g.cx)*180/Math.PI;
    rotateGesture={...g,item,id:e.pointerId,original:g.angle,pointerAngle,sheet:activeSheet(),opacity:item.img.style.opacity};
    rotateGhost=document.createElement('img');rotateGhost.className='artwork-move-ghost';rotateGhost.src=item.img.src;rotateGhost.alt='';rotateGhost.draggable=false;document.body.append(rotateGhost);
    item.img.style.opacity='.25';rotateHandle.setPointerCapture(e.pointerId);rotateDrag(e);
  }
  function rotateDrag(e){
    const g=rotateGesture;if(!g||g.id!==e.pointerId)return;
    e.preventDefault();
    const angle=Math.atan2(e.clientY-g.cy,e.clientX-g.cx)*180/Math.PI;
    g.angle=normalizeArtworkRotation(g.original+angle-g.pointerAngle);
    Object.assign(rotateGhost.style,{width:g.w+'px',height:g.h+'px',left:(g.cx-g.w/2)+'px',top:(g.cy-g.h/2)+'px',transform:'rotate('+g.angle+'deg)'});
    drawControls(g);
  }
  function rotateEnd(e){
    const g=rotateGesture;if(!g||g.id!==e.pointerId)return;e.preventDefault();rotateDrag(e);
    const angle=g.angle,item=g.item,original=g.original;clearRotation();
    if(safe()&&g.sheet===activeSheet()&&angle!==original)commitRotation(item,angle);
  }
  function resize(value){
    const item=current(),n=Number(value);
    if(!active||!safe()||sheet!==activeSheet()||!item?.img||!Number.isInteger(n)||n<(item.region==='header'?5:1)||n>100){status.textContent='Enter a whole-number width within the allowed range.';return false;}
    if(isFlow(item)&&!confirm('This older inline picture takes up text space. Resizing it may change the line or table layout. Continue?')){refresh();return false;}
    if(item.region==='header'){
      if(!globalThis.NotebookHeaderMedia?.resizeAt(item.index,n))return false;
    }else{
      const img=item.img;img.style.width=n+'%';applyImagePlacementStyle(img);
      if(isFlow(item))changed();else artworkChanged();
      selectImage(img);
    }
    width.value=n;status.textContent='Resized to '+n+'%. '+(isFlow(item)?'Inline layout may change.':'Text and table content unchanged.');refresh();return true;
  }
  function clearDrag(){ghost?.remove();ghost=null;drag=null;if(active)positionHandle();}
  function abortDrag(){if(!drag)return;const old=drag.old;clearDrag();width.value=old;}
  function dragStart(e){
    if(!active||drag||moveGesture||rotateGesture||e.button!==0||!safe())return;const item=current();if(!item?.img)return;
    e.preventDefault();e.stopPropagation();const b=item.img.getBoundingClientRect();
    const g=visualBox(item.img),rad=g.angle*Math.PI/180;
    drag={id:e.pointerId,x:e.clientX,y:e.clientY,w:g.w*Math.cos(rad)-g.h*Math.sin(rad),h:g.w*Math.sin(rad)+g.h*Math.cos(rad),left:b.left,top:b.top,boxW:b.width,boxH:b.height,old:clamp(item.size,item.region==='header'?5:1,100),next:clamp(item.size,item.region==='header'?5:1,100),min:item.region==='header'?5:1,angle:imageRotation(item.img),rawW:g.w,rawH:g.h};
    ghost=document.createElement('img');ghost.className='artwork-move-ghost';ghost.src=item.img.src;ghost.alt='';ghost.draggable=false;document.body.append(ghost);handle.setPointerCapture(e.pointerId);dragMove(e);
  }
  function dragMove(e){
    if(!drag||e.pointerId!==drag.id)return;e.preventDefault();
    const d=drag,dx=e.clientX-d.x,dy=e.clientY-d.y,scale=1+(dx*d.w+dy*d.h)/(d.w*d.w+d.h*d.h);
    d.next=clamp(Math.round(d.old*scale),d.min,100);
    const factor=d.next/d.old,w=d.rawW*factor,h=d.rawH*factor;
    Object.assign(ghost.style,{width:w+'px',height:h+'px',left:(d.left+(d.boxW*factor-w)/2)+'px',top:(d.top+(d.boxH*factor-h)/2)+'px',transform:'rotate('+d.angle+'deg)'});
    width.value=d.next;
  }
  function dragEnd(e){
    if(!drag||e.pointerId!==drag.id)return;e.preventDefault();dragMove(e);const next=drag.next,old=drag.old;clearDrag();if(next!==old)resize(next);
  }
  toggle.addEventListener('click',()=>{if(active)setList(!listOpen);else start(null,true);});
  picker.addEventListener('change',()=>select(picker.value));
  apply.addEventListener('click',()=>resize(width.value));
  width.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();resize(width.value);}});
  moveButton.addEventListener('click',()=>{const item=current();if(!item)return;cancel();$(item.region==='header'?'moveHeaderArtwork':'moveBodyArtwork').click();});
  function startBody(){const index=[...notes.querySelectorAll('img')].indexOf(selectedImage);if(index>=0)start('notes:'+index,true);}
  $('resizeBodyArtwork').addEventListener('click',startBody);$('resizeArtworkSelection').addEventListener('click',startBody);
  $('resizeHeaderArtwork').addEventListener('click',()=>{const index=(activeSheet()?.headerMedia||[]).indexOf(globalThis.NotebookHeaderMedia?.selected());if(index>=0)start('header:'+index,true);});
  document.addEventListener('keydown',e=>{if(active&&e.key==='Escape'){e.preventDefault();deselect();}},true);
  $('pageInkToggle').addEventListener('click',()=>{if(active)cancel();});
  document.addEventListener('pointerdown',e=>{if(active&&!paper.contains(e.target)&&!e.target.closest?.('.artwork-select-bar,.toolbox,#selectionActions,#tableMenu,dialog,.notebook-overflow-bar'))deselect();},true);
  window.addEventListener('resize',refresh,{passive:true});window.addEventListener('scroll',positionHandle,{passive:true,capture:true});
  paper.addEventListener('load',refresh,true);
  globalThis.NotebookArtworkResize={refresh,cancel,selectHeader:index=>start('header:'+index),selectNotes:img=>{const index=[...notes.querySelectorAll('img')].indexOf(img);if(index>=0)start('notes:'+index);}};
})();
