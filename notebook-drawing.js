'use strict';
// Drawings are ordinary, transparent PNG notebook images, so the existing
// image storage, offline backups, device sync, and PDF export all support them.
(() => {
  const dialog=$('drawingDialog'), canvas=$('drawingCanvas'), ctx=canvas.getContext('2d');
  const color=$('drawingColor'), width=$('drawingWidth'), message=$('drawingStatus');
  const shapeSelect=$('drawingShape'), fill=$('drawingFill'), fillColor=$('drawingFillColor');
  const linearShapes=new Set(['line','arrow','double-arrow']);
  let target=null, tool='pen', pointer=null, lastPoint=null, gesture=null, history=[], index=-1, generation=0, busy=false;
  const MAX_HISTORY=16;
  function setBusy(value){
    busy=value;
    for(const id of ['drawingInsert','drawingCopy','drawingPaste','drawingClear'])$(id).disabled=value;
    refresh();
  }
  function refresh(){
    $('drawingUndo').disabled=busy||index<=0;
    $('drawingRedo').disabled=busy||index>=history.length-1;
    $('drawingPen').setAttribute('aria-pressed',String(tool==='pen'));
    $('drawingEraser').setAttribute('aria-pressed',String(tool==='eraser'));
    const shape=tool!=='pen'&&tool!=='eraser';
    shapeSelect.value=shape?tool:'';
    $('drawingFillControls').hidden=!shape||linearShapes.has(tool);
    $('drawingFillColorLabel').hidden=!fill.checked;
    $('drawingShapeHint').textContent=shape?'Drag on the canvas to size and place the shape.':'Choose a shape, then drag to resize it.';
    for(const control of [shapeSelect,fill,fillColor,$('drawingPen'),$('drawingEraser')])control.disabled=busy;
    $('drawingWidthValue').textContent=width.value+' px';
  }
  function checkpoint(){
    history=history.slice(0,index+1);
    history.push(ctx.getImageData(0,0,canvas.width,canvas.height));
    if(history.length>MAX_HISTORY)history.shift();
    index=history.length-1;refresh();
  }
  function step(delta){
    if(busy||pointer!==null||!history[index+delta])return;
    index+=delta;ctx.putImageData(history[index],0,0);refresh();
  }
  function point(event){
    const rect=canvas.getBoundingClientRect();
    return {x:Math.max(0,Math.min(canvas.width,(event.clientX-rect.left)*canvas.width/rect.width)),
            y:Math.max(0,Math.min(canvas.height,(event.clientY-rect.top)*canvas.height/rect.height))};
  }
  function stroke(a,b,style){
    ctx.globalCompositeOperation=style.tool==='pen'?'source-over':'destination-out';
    ctx.lineWidth=style.width;ctx.lineCap='round';ctx.lineJoin='round';
    ctx.strokeStyle=style.tool==='pen'?style.color:'#000';ctx.fillStyle=ctx.strokeStyle;
    ctx.beginPath();
    if(a.x===b.x&&a.y===b.y){ctx.arc(a.x,a.y,ctx.lineWidth/2,0,Math.PI*2);ctx.fill();}
    else {ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke();}
    ctx.globalCompositeOperation='source-over';
  }
  function polygon(points){
    ctx.moveTo(points[0][0],points[0][1]);
    for(const p of points.slice(1))ctx.lineTo(p[0],p[1]);
    ctx.closePath();
  }
  function shapePath(a,b,style){
    const kind=style.tool, dx=b.x-a.x, dy=b.y-a.y;
    if(linearShapes.has(kind)){
      const distance=Math.hypot(dx,dy);
      if(distance<2)return false;
      ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);
      function arrowhead(tip,angle){
        const length=Math.min(distance*.45,Math.max(13,style.width*3.5));
        for(const side of [-1,1]){
          ctx.moveTo(tip.x,tip.y);
          ctx.lineTo(tip.x-length*Math.cos(angle+side*Math.PI/6),tip.y-length*Math.sin(angle+side*Math.PI/6));
        }
      }
      const angle=Math.atan2(dy,dx);
      if(kind!=='line')arrowhead(b,angle);
      if(kind==='double-arrow')arrowhead(a,angle+Math.PI);
      return true;
    }
    let x=Math.min(a.x,b.x),y=Math.min(a.y,b.y),w=Math.abs(dx),h=Math.abs(dy);
    if(kind==='square'||kind==='circle'){
      const size=Math.min(w,h);
      x=dx<0?a.x-size:a.x;y=dy<0?a.y-size:a.y;w=h=size;
    }
    if(w<2||h<2)return false;
    const midX=x+w/2,midY=y+h/2;
    const p=(u,v)=>[x+u*w,y+v*h];
    switch(kind){
      case 'rectangle':case 'square':ctx.rect(x,y,w,h);break;
      case 'rounded-rectangle':{
        const r=Math.min(w,h)*.2;
        ctx.moveTo(x+r,y);ctx.lineTo(x+w-r,y);ctx.quadraticCurveTo(x+w,y,x+w,y+r);
        ctx.lineTo(x+w,y+h-r);ctx.quadraticCurveTo(x+w,y+h,x+w-r,y+h);
        ctx.lineTo(x+r,y+h);ctx.quadraticCurveTo(x,y+h,x,y+h-r);
        ctx.lineTo(x,y+r);ctx.quadraticCurveTo(x,y,x+r,y);ctx.closePath();break;
      }
      case 'ellipse':case 'circle':ctx.ellipse(midX,midY,w/2,h/2,0,0,Math.PI*2);ctx.closePath();break;
      case 'triangle':polygon([p(.5,0),p(1,1),p(0,1)]);break;
      case 'right-triangle':polygon([p(0,0),p(1,1),p(0,1)]);break;
      case 'diamond':polygon([p(.5,0),p(1,.5),p(.5,1),p(0,.5)]);break;
      case 'pentagon':case 'hexagon':case 'star':{
        const n=kind==='pentagon'?5:kind==='hexagon'?6:10;
        const points=Array.from({length:n},(_,i)=>{
          const angle=-Math.PI/2+2*Math.PI*i/n,r=kind==='star'&&i%2?0.42:1;
          return [Math.cos(angle)*r,Math.sin(angle)*r];
        });
        const xs=points.map(v=>v[0]),ys=points.map(v=>v[1]);
        const minX=Math.min(...xs),maxX=Math.max(...xs),minY=Math.min(...ys),maxY=Math.max(...ys);
        polygon(points.map(([px,py])=>p((px-minX)/(maxX-minX),(py-minY)/(maxY-minY))));break;
      }
      case 'heart':
        ctx.moveTo(...p(.5,.22));
        ctx.bezierCurveTo(...p(.15,-.15),...p(-.24,.32),...p(.18,.58));
        ctx.bezierCurveTo(...p(.28,.7),...p(.42,.82),...p(.5,1));
        ctx.bezierCurveTo(...p(.58,.82),...p(.72,.7),...p(.82,.58));
        ctx.bezierCurveTo(...p(1.24,.32),...p(.85,-.15),...p(.5,.22));
        ctx.closePath();break;
      default:return false;
    }
    return true;
  }
  // The previous committed bitmap is the preview background. Each drag
  // replaces its own preview rather than accumulating overlapping outlines.
  function previewShape(end){
    ctx.putImageData(history[index],0,0);
    ctx.save();ctx.globalCompositeOperation='source-over';
    ctx.lineWidth=gesture.width;ctx.lineJoin='round';ctx.lineCap='round';
    ctx.strokeStyle=gesture.color;ctx.fillStyle=gesture.fillColor;
    ctx.beginPath();
    const visible=shapePath(gesture.start,end,gesture);
    if(visible){
      if(gesture.fill&&!linearShapes.has(gesture.tool))ctx.fill();
      ctx.stroke();
    }
    ctx.restore();return visible;
  }
  canvas.addEventListener('pointerdown',e=>{
    if(busy||pointer!==null||e.button!==0)return;
    e.preventDefault();canvas.focus({preventScroll:true});
    pointer=e.pointerId;lastPoint=point(e);
    gesture={tool,color:color.value,width:Number(width.value),fill:fill.checked,fillColor:fillColor.value,start:lastPoint,shape:tool!=='pen'&&tool!=='eraser'};
    canvas.setPointerCapture(pointer);
    if(!gesture.shape)stroke(lastPoint,lastPoint,gesture);
  });
  canvas.addEventListener('pointermove',e=>{
    if(pointer!==e.pointerId||!gesture)return;
    e.preventDefault();
    if(gesture.shape){previewShape(point(e));return;}
    const events=e.getCoalescedEvents?.()||[];
    for(const sample of events.length?events:[e]){const next=point(sample);stroke(lastPoint,next,gesture);lastPoint=next;}
  });
  function endStroke(e){
    if(pointer!==e.pointerId||!gesture)return;
    let commit=true;
    if(gesture.shape){
      if(e.type==='pointerup')commit=previewShape(point(e));
      else {ctx.putImageData(history[index],0,0);commit=false;}
    }else if(e.type==='pointerup')stroke(lastPoint,point(e),gesture);
    pointer=null;lastPoint=null;gesture=null;
    if(commit)checkpoint();else refresh();
  }
  for(const event of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(event,endStroke);
  function imageElement(src){
    const img=document.createElement('img');
    img.src=src;img.alt='Notebook drawing';img.draggable=false;img.style.width='100%';
    setImageAlignment(img,'left');return img;
  }
  function loadImage(src){
    return new Promise((resolve,reject)=>{const img=new Image();img.onload=()=>resolve(img);img.onerror=reject;img.src=src;});
  }
  async function openDrawing(edit=false,img=selectedImage){
    if(!storageReady||syncApplying||externalChange||deletedHere||dialog.open)return;
    if(edit&&!isNotebookDrawing(img))return;
    capture();target={sheet:activeSheet(),range:inNotes(savedRange)?savedRange.cloneRange():null,img:edit?img:null};
    const token=++generation;
    pointer=null;gesture=null;history=[];index=-1;tool='pen';ctx.clearRect(0,0,canvas.width,canvas.height);message.textContent='';
    $('drawingTitle').textContent=edit?'Edit drawing':'Add drawing';
    $('drawingInsert').textContent=edit?'Save drawing':'Insert drawing';
    hideLinkPreview();closeTableMenu();setBusy(edit);dialog.showModal();
    if(edit){
      try{
        const image=await loadImage(img.src);
        if(token!==generation||!dialog.open)return;
        ctx.drawImage(image,0,0,canvas.width,canvas.height);
      }catch{
        if(token!==generation||!dialog.open)return;
        dialog.close();alert('Unable to open that drawing. The original was not changed.');return;
      }
    }
    checkpoint();setBusy(false);canvas.focus({preventScroll:true});
  }
  $('addDrawing').addEventListener('click',()=>openDrawing());
  $('editDrawing').addEventListener('click',()=>openDrawing(true));
  $('editSelectedDrawing').addEventListener('click',()=>openDrawing(true));
  // Double click / tap selection keeps the existing resize workflow for
  // normal images; an explicit Edit selected drawing button opens the canvas.
  $('drawingPen').addEventListener('click',()=>{tool='pen';refresh();});
  $('drawingEraser').addEventListener('click',()=>{tool='eraser';refresh();});
  shapeSelect.addEventListener('change',()=>{tool=shapeSelect.value||'pen';refresh();});
  fill.addEventListener('change',refresh);
  color.addEventListener('input',()=>{if(tool==='eraser')tool='pen';refresh();});
  width.addEventListener('input',refresh);
  $('drawingUndo').addEventListener('click',()=>step(-1));
  $('drawingRedo').addEventListener('click',()=>step(1));
  $('drawingClear').addEventListener('click',()=>{if(!busy&&pointer===null){ctx.clearRect(0,0,canvas.width,canvas.height);checkpoint();}});
  for(const id of ['drawingCancel','drawingCancelBottom'])$(id).addEventListener('click',()=>dialog.close());
  dialog.addEventListener('close',()=>{generation++;target=null;pointer=null;gesture=null;history=[];index=-1;ctx.clearRect(0,0,canvas.width,canvas.height);});
  $('drawingInsert').addEventListener('click',()=>{
    if(busy||pointer!==null||!target)return;
    if(activeSheet()!==target.sheet||syncApplying||externalChange||deletedHere){message.textContent='The notebook changed. Close the editor and try again.';return;}
    const src=canvas.toDataURL('image/png');
    if(target.img){
      if(!notes.contains(target.img)){message.textContent='The original drawing is no longer on this page.';return;}
      target.img.src=src;dialog.close();changed();return;
    }
    const range=target.range;
    const payload={kind:'image',html:imageElement(src).outerHTML};
    // Use the established image/structured-object insertion path. The
    // insertion is non-destructive even if some note text was selected.
    dialog.close();pasteCutPayload(payload,range);
  });
  function copyCanvas(event=null){
    if(busy||pointer!==null)return;
    const img=imageElement(canvas.toDataURL('image/png'));
    const item={kind:'image',node:img},payload=encodeCut(item,true);
    writeSelectionClipboard(item,payload,event);
    rememberCut(payload,'Copied');
    message.textContent='Drawing copied. Paste here or on another notebook page.';
  }
  async function localDrawing(){
    await cutWrite;
    let payload=cutItem;
    if(!cutMemoryOnly)try{payload=await store.readCutClipboard()||payload;}catch{}
    if(payload?.kind!=='image')return null;
    const t=document.createElement('template');t.innerHTML=cleanHTML(payload.html);
    const img=t.content.firstElementChild;
    return isNotebookDrawing(img)?{payload,src:img.src}:null;
  }
  async function pasteIntoCanvas(event=null){
    if(busy||pointer!==null)return;
    const token=generation;setBusy(true);
    try{
      let src=null;
      if(event?.clipboardData){
        const data=event.clipboardData;
        const file=[...data.items].find(x=>x.kind==='file'&&clipboardImageType.test(x.type))?.getAsFile()||[...data.files].find(f=>clipboardImageType.test(f.type));
        const source=clipboardImageSource(clipboardDataText(data,'text/html'));
        if(file&&file.size<=IMAGE_LIMIT)src=await readImage(file);
        else if(source&&validImage(source.src))src=source.src;
        else {
          const local=await localDrawing();
          if(local&&local.payload.plain===clipboardDataText(data,'text/plain'))src=local.src;
        }
      }else {
        // The in-app clipboard never requires permission, including iOS and
        // offline file:// pages. For external PNGs, try the system clipboard
        // when there is no saved drawing.
        const local=await localDrawing();
        src=local?.src;
        if(!src&&navigator.clipboard?.read){
          const items=await navigator.clipboard.read();
          for(const item of items){const type=item.types.find(t=>clipboardImageType.test(t));if(type){const blob=await item.getType(type);if(blob.size<=IMAGE_LIMIT)src=await readImage(blob);break;}}
        }
      }
      if(!src){if(dialog.open&&token===generation)message.textContent='No copied drawing or supported image is available.';return;}
      const image=await loadImage(src);
      if(!dialog.open||token!==generation)return;
      // Paste over the current drawing, preserving its existing strokes.
      const scale=Math.min(canvas.width/image.width,canvas.height/image.height);
      ctx.drawImage(image,(canvas.width-image.width*scale)/2,(canvas.height-image.height*scale)/2,image.width*scale,image.height*scale);
      checkpoint();message.textContent='Drawing pasted. Use Undo if needed.';
    }catch{if(dialog.open&&token===generation)message.textContent='Could not read the clipboard. Try copying a drawing in the notepad first.';}
    finally{if(dialog.open&&token===generation)setBusy(false);}
  }
  $('drawingCopy').addEventListener('click',()=>copyCanvas());
  $('drawingPaste').addEventListener('click',()=>pasteIntoCanvas());
  dialog.addEventListener('keydown',e=>{
    if(!e.ctrlKey&&!e.metaKey||e.altKey||e.target.matches('input,select'))return;
    const key=e.key.toLowerCase();
    if(key==='z'||key==='y'){e.preventDefault();step(key==='y'||e.shiftKey?1:-1);}
    if(key==='c'){e.preventDefault();copyCanvas();}
    // Prefer the actual native paste event, so a newly copied external
    // image takes precedence over the previous in-app clipboard.
  });
  dialog.addEventListener('paste',e=>{if(e.target.matches('input,select'))return;e.preventDefault();pasteIntoCanvas(e);});
  dialog.addEventListener('copy',e=>{if(e.target.matches('input,select'))return;e.preventDefault();copyCanvas(e);});
  $('pasteDrawing').addEventListener('click',async()=>{
    capture();const sheet=activeSheet(),range=inNotes(savedRange)?savedRange.cloneRange():null;
    const local=await localDrawing();
    if(activeSheet()!==sheet)return;
    if(!local){$('cutClipboardStatus').textContent='Copy a drawing first, or use Paste image for an external picture.';alert('Copy a drawing first.');return;}
    if(pasteCutPayload(local.payload,range))$('cutClipboardStatus').textContent='Drawing pasted.';
  });
})();
