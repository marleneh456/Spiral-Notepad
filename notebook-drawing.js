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
  const outline=$('drawingMoveOutline');
  let selection=null;
  function showOutline(rect,handles=false){
    outline.hidden=!rect;outline.classList.toggle('has-resize-handles',handles);if(!rect)return;
    const r=canvas.getBoundingClientRect(), parent=canvas.parentElement.getBoundingClientRect();
    const sx=r.width/canvas.width,sy=r.height/canvas.height;
    const w=handles?Math.min(r.width,Math.max(30,rect.w*sx)):rect.w*sx,h=handles?Math.min(r.height,Math.max(30,rect.h*sy)):rect.h*sy;
    const x=Math.max(0,Math.min(r.width-w,rect.x*sx+(rect.w*sx-w)/2)),y=Math.max(0,Math.min(r.height-h,rect.y*sy+(rect.h*sy-h)/2));
    outline.classList.toggle('has-side-handles',handles&&w>=64&&h>=64);
    Object.assign(outline.style,{left:(r.left-parent.left-canvas.parentElement.clientLeft+x)+'px',top:(r.top-parent.top-canvas.parentElement.clientTop+y)+'px',width:w+'px',height:h+'px'});
  }
  function deselect(){selection=null;showOutline(null);}
  function chooseTool(next){if(pointer!==null||busy)return;deselect();tool=next;message.textContent='';refresh();}
  function rectBetween(a,b){
    const x=Math.floor(Math.min(a.x,b.x)),y=Math.floor(Math.min(a.y,b.y));
    return {x,y,w:Math.ceil(Math.max(a.x,b.x))-x,h:Math.ceil(Math.max(a.y,b.y))-y};
  }
  function contains(rect,p){return rect&&p.x>=rect.x&&p.x<=rect.x+rect.w&&p.y>=rect.y&&p.y<=rect.y+rect.h;}
  // Existing saved and copied drawings are PNGs. Pick connected visible pixels
  // rather than guessing a bounding box that might also include other marks.
  function pickComponent(image,p){
    const w=image.width,h=image.height,d=image.data;
    const x=Math.min(w-1,Math.floor(p.x)),y=Math.min(h-1,Math.floor(p.y));
    const opaque=(x,y)=>x>=0&&y>=0&&x<w&&y<h&&d[(y*w+x)*4+3]>0;
    const tolerance=Math.min(40,Math.ceil(9*w/canvas.getBoundingClientRect().width));
    let seed=-1,best=Infinity,hollowHits=null;
    for(let yy=Math.max(0,y-tolerance);yy<=Math.min(h-1,y+tolerance);yy++)for(let xx=Math.max(0,x-tolerance);xx<=Math.min(w-1,x+tolerance);xx++){
      const dist=(xx-x)**2+(yy-y)**2;
      if(dist<=tolerance*tolerance&&dist<best&&opaque(xx,yy)){best=dist;seed=yy*w+xx;}
    }
    // A tap inside a hollow circle, rectangle or other closed shape is useful too.
    if(seed<0){
      const hits=[];
      for(const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]]){
        let xx=x+dx,yy=y+dy;
        while(xx>=0&&yy>=0&&xx<w&&yy<h&&!opaque(xx,yy)){xx+=dx;yy+=dy;}
        if(opaque(xx,yy))hits.push({i:yy*w+xx,dist:Math.abs(xx-x)+Math.abs(yy-y)});
      }
      if(hits.length===4){hollowHits=hits;seed=hits.sort((a,b)=>a.dist-b.dist)[0].i;}
    }
    if(seed<0)return null;
    const seen=new Uint8Array(w*h),queue=new Int32Array(w*h);
    let head=0,tail=1,left=w,top=h,right=0,bottom=0;
    queue[0]=seed;seen[seed]=1;
    while(head<tail){
      const i=queue[head++],xx=i%w,yy=Math.floor(i/w);
      left=Math.min(left,xx);top=Math.min(top,yy);right=Math.max(right,xx);bottom=Math.max(bottom,yy);
      for(let ny=Math.max(0,yy-1);ny<=Math.min(h-1,yy+1);ny++)for(let nx=Math.max(0,xx-1);nx<=Math.min(w-1,xx+1);nx++){
        const next=ny*w+nx;
        if(!seen[next]&&d[next*4+3]){seen[next]=1;queue[tail++]=next;}
      }
    }
    if(hollowHits&&!hollowHits.every(hit=>seen[hit.i]))return null;
    return {rect:{x:left,y:top,w:right-left+1,h:bottom-top+1},pixels:queue.subarray(0,tail)};
  }
  function extractMove(image,rect,pixels){
    const layer=document.createElement('canvas');layer.width=rect.w;layer.height=rect.h;
    const lc=layer.getContext('2d'),data=lc.createImageData(rect.w,rect.h);
    const base=ctx.createImageData(image.width,image.height);base.data.set(image.data);
    let hasInk=false;
    function take(i){
      const offset=i*4;if(!image.data[offset+3])return;
      const x=i%image.width-rect.x,y=Math.floor(i/image.width)-rect.y;
      data.data.set(image.data.subarray(offset,offset+4),(y*rect.w+x)*4);
      base.data.fill(0,offset,offset+4);hasInk=true;
    }
    if(pixels)for(const i of pixels)take(i);
    else for(let y=rect.y;y<rect.y+rect.h;y++)for(let x=rect.x;x<rect.x+rect.w;x++)take(y*image.width+x);
    if(!hasInk)return null;
    lc.putImageData(data,0,0);return {base,layer,rect};
  }
  function startMove(p,handle=null){
    if(selection&&(handle||contains(selection.rect,p))){
      showOutline(selection.rect,true);
      return {kind:handle?'resize':'drag',...selection,handle,start:p,next:selection.rect,previous:selection};
    }
    const image=ctx.getImageData(0,0,canvas.width,canvas.height);
    const picked=pickComponent(image,p);
    deselect();
    if(picked){
      const object=extractMove(image,picked.rect,picked.pixels);
      if(object){showOutline(object.rect,true);return {kind:'drag',...object,start:p,next:object.rect};}
    }
    return {kind:'box',start:p};
  }
  // Keep the opposite edge/corner anchored. Corners scale proportionally;
  // the side handles adjust just the width or height. All sizes stay in bounds.
  function resizedRect(rect,handle,dx,dy){
    const west=handle.includes('w'),east=handle.includes('e'),north=handle.includes('n'),south=handle.includes('s');
    const ax=west?rect.x+rect.w:rect.x,ay=north?rect.y+rect.h:rect.y;
    const maxW=west?ax:canvas.width-ax,maxH=north?ay:canvas.height-ay;
    let w=rect.w,h=rect.h;
    if((west||east)&&(north||south)){
      const dw=west?-dx:dx,dh=north?-dy:dy;
      const scale=1+(dw*w+dh*h)/(w*w+h*h);
      const low=Math.min(1,4/Math.min(w,h)),high=Math.min(maxW/w,maxH/h);
      const f=Math.max(low,Math.min(high,scale));w=Math.max(1,Math.min(maxW,Math.round(w*f)));h=Math.max(1,Math.min(maxH,Math.round(h*f)));
    }else{
      if(west||east)w=Math.max(Math.min(4,rect.w),Math.min(maxW,Math.round(w+(west?-dx:dx))));
      if(north||south)h=Math.max(Math.min(4,rect.h),Math.min(maxH,Math.round(h+(north?-dy:dy))));
    }
    return {x:west?ax-w:ax,y:north?ay-h:ay,w,h};
  }
  function previewMove(p){
    if(gesture.kind==='box'){gesture.rect=rectBetween(gesture.start,p);showOutline(gesture.rect);return;}
    const {rect,start,base,layer}=gesture;
    const dx=p.x-start.x,dy=p.y-start.y;
    const next=gesture.kind==='resize'?resizedRect(rect,gesture.handle,dx,dy):{...rect,x:Math.max(0,Math.min(canvas.width-rect.w,rect.x+Math.round(dx))),y:Math.max(0,Math.min(canvas.height-rect.h,rect.y+Math.round(dy)))};
    gesture.next=next;
    ctx.putImageData(base,0,0);
    ctx.save();ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';
    ctx.drawImage(layer,next.x,next.y,next.w,next.h);ctx.restore();
    showOutline(next,true);
  }
  function finishMove(e){
    const g=gesture;
    if(e.type!=='pointerup'){
      ctx.putImageData(history[index],0,0);selection=g.previous||null;showOutline(selection?.rect,!!selection);return false;
    }
    previewMove(point(e));
    if(g.kind==='box'){
      if(g.rect.w>3&&g.rect.h>3)selection=extractMove(ctx.getImageData(0,0,canvas.width,canvas.height),g.rect);
      else selection=null;
      showOutline(selection?.rect,!!selection);
      message.textContent=selection?'Drag inside to move, or drag a handle to resize.':'No drawing selected.';
      return false;
    }
    const next=g.next,changed=['x','y','w','h'].some(key=>next[key]!==g.rect[key]);
    // Retain the isolated original layer through repeated moves and resizes.
    // This preserves other marks and avoids resampling the resized pixels again.
    selection={rect:next,base:g.base,layer:g.layer};showOutline(next,true);
    if(changed){message.textContent=g.kind==='resize'?'Object resized. Undo is available.':'Object moved. Drag a handle to resize.';return true;}
    ctx.putImageData(history[index],0,0);
    message.textContent='Drag inside to move, or drag a handle to resize.';return false;
  }
  if(window.ResizeObserver)new ResizeObserver(()=>{if(selection&&pointer===null)showOutline(selection.rect,true);}).observe(canvas);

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
    $('drawingMove').setAttribute('aria-pressed',String(tool==='move'));
    canvas.classList.toggle('drawing-moving',tool==='move');
    const shape=tool!=='pen'&&tool!=='eraser'&&tool!=='move';
    shapeSelect.value=shape?tool:'';
    $('drawingFillControls').hidden=!shape||linearShapes.has(tool);
    $('drawingFillColorLabel').hidden=!fill.checked;
    $('drawingShapeHint').textContent=tool==='move'?'Tap a shape or drag a box to select. Drag inside to move; drag a corner to scale or a side to stretch.':shape?'Drag on the canvas to size and place the shape.':'Choose a shape, then drag to resize it.';
    for(const control of [shapeSelect,fill,fillColor,$('drawingPen'),$('drawingEraser'),$('drawingMove')])control.disabled=busy;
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
    deselect();index+=delta;ctx.putImageData(history[index],0,0);refresh();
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
  function beginPointer(e,handle=null){
    if(busy||pointer!==null||e.button!==0||handle&&(tool!=='move'||!selection))return;
    e.preventDefault();canvas.focus({preventScroll:true});
    pointer=e.pointerId;lastPoint=point(e);
    if(tool==='move'){
      gesture={tool,...startMove(lastPoint,handle)};canvas.setPointerCapture(pointer);return;
    }
    deselect();
    gesture={tool,color:color.value,width:Number(width.value),fill:fill.checked,fillColor:fillColor.value,start:lastPoint,shape:tool!=='pen'&&tool!=='eraser'};
    canvas.setPointerCapture(pointer);
    if(!gesture.shape)stroke(lastPoint,lastPoint,gesture);
  }
  canvas.addEventListener('pointerdown',e=>beginPointer(e));
  outline.addEventListener('pointerdown',e=>{
    const handle=e.target.dataset?.resizeHandle;
    if(handle){e.stopPropagation();beginPointer(e,handle);}
  });
  canvas.addEventListener('pointermove',e=>{
    if(pointer!==e.pointerId||!gesture)return;
    e.preventDefault();
    if(gesture.tool==='move'){previewMove(point(e));return;}
    if(gesture.shape){previewShape(point(e));return;}
    const events=e.getCoalescedEvents?.()||[];
    for(const sample of events.length?events:[e]){const next=point(sample);stroke(lastPoint,next,gesture);lastPoint=next;}
  });
  function endStroke(e){
    if(pointer!==e.pointerId||!gesture)return;
    let commit=true;
    if(gesture.tool==='move')commit=finishMove(e);
    else if(gesture.shape){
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
  async function openDrawing(edit=false,img=selectedImage,header=false,entry=null,insertion=null){
    if(!storageReady||syncApplying||externalChange||deletedHere||dialog.open)return;
    if(edit&&!(header?globalThis.NotebookHeaderMedia?.drawing(entry):isNotebookDrawing(img)))return;
    capture();target={sheet:activeSheet(),range:insertion?insertion.range:inNotes(savedRange)?savedRange.cloneRange():null,img:edit?img:null,header,entry,headerAnchorLeft:header?insertion?.headerAnchorLeft??heading.selectionStart??0:null,headerAnchor:header?insertion?.headerAnchor??heading.selectionEnd??(heading.value||'').length:null};
    const token=++generation;
    deselect();pointer=null;gesture=null;history=[];index=-1;tool='pen';ctx.clearRect(0,0,canvas.width,canvas.height);message.textContent='';
    $('drawingTitle').textContent=header?(edit?'Edit header drawing':'Add header drawing'):(edit?'Edit drawing':'Add drawing');
    $('drawingInsert').textContent=edit?'Save drawing':header?'Insert in header':'Insert drawing';
    $('drawingOutputSizeLabel').hidden=edit;$('drawingOutputSize').value='50';
    $('drawingPlacementLabel').hidden=edit||header;$('drawingPlacement').value='front';
    $('drawingBodyPositionLabel').hidden=edit||header;$('drawingBodyPosition').value=target.range?'next-text':'right';
    $('drawingHeaderPlacementLabel').hidden=edit||!header;$('drawingHeaderPlacement').value=header?'next':'right';
    hideLinkPreview();closeTableMenu();setBusy(edit);dialog.showModal();
    if(edit){
      try{
        const image=await loadImage(header?entry.src:img.src);
        if(token!==generation||!dialog.open)return;
        ctx.drawImage(image,0,0,canvas.width,canvas.height);
      }catch{
        if(token!==generation||!dialog.open)return;
        dialog.close();alert('Unable to open that drawing. The original was not changed.');return;
      }
    }
    checkpoint();setBusy(false);canvas.focus({preventScroll:true});
  }
  $('addDrawing').addEventListener('click',()=>{const insertion=artworkTarget();openDrawing(false,null,insertion.header,null,insertion);});
  $('addHeaderDrawing').addEventListener('click',()=>openDrawing(false,null,true,null,artworkTarget()));
  $('editHeaderDrawing').addEventListener('click',()=>openDrawing(true,null,true,globalThis.NotebookHeaderMedia?.selected()));
  $('editDrawing').addEventListener('click',()=>openDrawing(true));
  $('editSelectedDrawing').addEventListener('click',()=>openDrawing(true));
  // Double click / tap selection keeps the existing resize workflow for
  // normal images; an explicit Edit selected drawing button opens the canvas.
  $('drawingPen').addEventListener('click',()=>chooseTool('pen'));
  $('drawingEraser').addEventListener('click',()=>chooseTool('eraser'));
  $('drawingMove').addEventListener('click',()=>chooseTool('move'));
  shapeSelect.addEventListener('change',()=>chooseTool(shapeSelect.value||'pen'));
  fill.addEventListener('change',refresh);
  color.addEventListener('input',()=>{if(tool==='eraser')tool='pen';refresh();});
  width.addEventListener('input',refresh);
  $('drawingUndo').addEventListener('click',()=>step(-1));
  $('drawingRedo').addEventListener('click',()=>step(1));
  $('drawingClear').addEventListener('click',()=>{if(!busy&&pointer===null){deselect();ctx.clearRect(0,0,canvas.width,canvas.height);checkpoint();}});
  for(const id of ['drawingCancel','drawingCancelBottom'])$(id).addEventListener('click',()=>dialog.close());
  dialog.addEventListener('close',()=>{deselect();generation++;target=null;pointer=null;gesture=null;history=[];index=-1;ctx.clearRect(0,0,canvas.width,canvas.height);});
  $('drawingInsert').addEventListener('click',()=>{
    if(busy||pointer!==null||!target)return;
    if(activeSheet()!==target.sheet||syncApplying||externalChange||deletedHere){message.textContent='The notebook changed. Close the editor and try again.';return;}
    const src=canvas.toDataURL('image/png'),outputSize=Number($('drawingOutputSize').value)||50;
    if(target.header){
      const media=globalThis.NotebookHeaderMedia;
      const ok=target.entry?media?.replace(target.entry,src):media?.add(src,'Notebook drawing',$('drawingHeaderPlacement').value,outputSize,'behind',$('drawingHeaderPlacement').value==='next-left'?target.headerAnchorLeft:target.headerAnchor);
      if(ok)dialog.close();else message.textContent='Could not fit the drawing at that header position. Try the beginning or end of the title, or another position.';
      return;
    }
    if(target.img){
      if(!notes.contains(target.img)){message.textContent='The original drawing is no longer on this page.';return;}
      target.img.src=src;dialog.close();if(fixedImageTop(target.img)!==null)artworkChanged();else changed();return;
    }
    const range=target.range;
    const img=imageElement(src),placement=$('drawingPlacement').value==='behind'?'behind':'front';
    img.style.width=outputSize+'%';setImageAlignment(img,$('drawingBodyPosition').value);
    setImagePlacement(img,placement,nextImageLayer(placement));
    if(placeImageAtRange(img,range,canvas.width/canvas.height))dialog.close();
    else message.textContent='Unable to measure the paper. Try again.';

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
    deselect();const token=generation;setBusy(true);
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
    const {sheet,range,header}=artworkTarget();
    const local=await localDrawing();
    if(activeSheet()!==sheet)return;
    if(!local){$('cutClipboardStatus').textContent='Copy a drawing first, or use Paste image for an external picture.';alert('Copy a drawing first.');return;}
    if(header){if(globalThis.NotebookHeaderMedia?.pastePayload(local.payload,sheet))$('cutClipboardStatus').textContent='Drawing pasted into header.';return;}
    if(pasteCutPayload(local.payload,range))$('cutClipboardStatus').textContent='Drawing pasted.';
  });
})();
