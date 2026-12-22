'use strict';
// Drawings are ordinary, transparent PNG notebook images, so the existing
// image storage, offline backups, device sync, and PDF export all support them.
(() => {
  const dialog=$('drawingDialog'), canvas=$('drawingCanvas');
  let ctx=canvas.getContext('2d');
  const color=$('drawingColor'), width=$('drawingWidth'), message=$('drawingStatus');
  const shapeSelect=$('drawingShape'), fill=$('drawingFill'), fillColor=$('drawingFillColor');
  const linearShapes=new Set(['line','arrow','double-arrow']);
  let target=null, tool='pen', pointer=null, lastPoint=null, gesture=null, history=[], index=-1, generation=0, busy=false;
  const MAX_HISTORY=16;
  const outline=$('drawingMoveOutline'), handles=$('drawingSelectionControls'), resizeGrip=$('drawingResizeHandle'), rotateGrip=$('drawingRotateHandle'), closeGrip=$('drawingCloseObject'), angleLabel=$('drawingAngleLabel');
  let selection=null,objects=[];
  function bitmap(w=canvas.width,h=canvas.height){const c=document.createElement('canvas');c.width=w;c.height=h;return c;}
  function withContext(c,fn){const old=ctx;ctx=c.getContext('2d');try{return fn();}finally{ctx=old;}}
  const radians=a=>a*Math.PI/180, normalize=a=>((Math.round(a)%360)+360)%360;
  const rotate=(x,y,a)=>({x:x*Math.cos(a)-y*Math.sin(a),y:x*Math.sin(a)+y*Math.cos(a)});
  function center(r){return {x:r.x+r.w/2,y:r.y+r.h/2};}
  function localPoint(p,o){const r=o.rect,c=center(r),q=rotate(p.x-c.x,p.y-c.y,-radians(o.angle||0));return {x:q.x+r.w/2,y:q.y+r.h/2};}
  function paintObject(c,o){const r=o.rect,m=center(r);c.save();c.translate(m.x,m.y);c.rotate(radians(o.angle||0));c.drawImage(o.layer,-r.w/2,-r.h/2,r.w,r.h);c.restore();}
  function footprint(r,a){const v=radians(a),c=Math.abs(Math.cos(v)),s=Math.abs(Math.sin(v));return {w:r.w*c+r.h*s,h:r.w*s+r.h*c};}
  function fitRect(r,a){
    const m=center(r),b=footprint(r,a),f=Math.min(1,canvas.width/b.w,canvas.height/b.h);
    const w=Math.max(1,Math.floor(r.w*f+1e-7)),h=Math.max(1,Math.floor(r.h*f+1e-7)),q=footprint({w,h},a);
    return {x:Math.round(Math.max(q.w/2,Math.min(canvas.width-q.w/2,m.x))-w/2),y:Math.round(Math.max(q.h/2,Math.min(canvas.height-q.h/2,m.y))-h/2),w,h};
  }
  function render(list=objects,extra=null){
    ctx.clearRect(0,0,canvas.width,canvas.height);ctx.globalCompositeOperation='source-over';
    for(const o of list)paintObject(ctx,o);
    if(extra)ctx.drawImage(extra,0,0);
  }
  function cropBitmap(layer,x=0,y=0){
    const w=layer.width,h=layer.height,c=layer.getContext('2d'),data=c.getImageData(0,0,w,h).data;
    let left=w,top=h,right=-1,bottom=-1;
    for(let i=0;i<w*h;i++)if(data[i*4+3]){const xx=i%w,yy=Math.floor(i/w);left=Math.min(left,xx);top=Math.min(top,yy);right=Math.max(right,xx);bottom=Math.max(bottom,yy);}
    if(right<0)return null;
    const rect={x:x+left,y:y+top,w:right-left+1,h:bottom-top+1},out=bitmap(rect.w,rect.h);
    out.getContext('2d').drawImage(layer,left,top,rect.w,rect.h,0,0,rect.w,rect.h);return {rect,layer:out};
  }
  function fullObject(o){const c=bitmap();paintObject(c.getContext('2d'),o);return c;}
  // Every pen stroke and preset shape is one independent object, even if
  // its pixels touch or overlap another object. Hit-test visible ink first.
  function hitObject(p){
    let hollow=-1,near=-1;
    for(let i=objects.length-1;i>=0;i--){
      const o=objects[i],r=o.rect;
      const q=localPoint(p,o);if(q.x<0||q.y<0||q.x>r.w||q.y>r.h)continue;
      const w=o.layer.width,h=o.layer.height,x=Math.max(0,Math.min(w-1,Math.floor(q.x*w/r.w))),y=Math.max(0,Math.min(h-1,Math.floor(q.y*h/r.h)));
      const d=o.layer.getContext('2d').getImageData(0,0,w,h).data,opaque=(xx,yy)=>xx>=0&&yy>=0&&xx<w&&yy<h&&d[(yy*w+xx)*4+3]>16;
      if(opaque(x,y))return i;
      if(hollow<0&&[[1,0],[-1,0],[0,1],[0,-1]].every(([dx,dy])=>{let xx=x,yy=y;while(xx>=0&&xx<w&&yy>=0&&yy<h){if(opaque(xx,yy))return true;xx+=dx;yy+=dy;}return false;}))hollow=i;
      if(near<0){const tol=Math.max(2,Math.min(12,Math.ceil(6*w/r.w)));for(let yy=Math.max(0,y-tol);yy<=Math.min(h-1,y+tol)&&near<0;yy++)for(let xx=Math.max(0,x-tol);xx<=Math.min(w-1,x+tol);xx++)if(opaque(xx,yy)){near=i;break;}}
    }
    return near>=0?near:hollow;
  }
  function setSelection(i){selection=i>=0&&objects[i]?{i,...objects[i]}:null;showOutline(selection);}
  // Legacy flattened drawings can only be reconstructed from separated
  // connected pixels. New artwork retains independent layers in the PNG.
  function splitLegacy(layer){
    const w=layer.width,h=layer.height,d=layer.getContext('2d').getImageData(0,0,w,h).data,seen=new Uint8Array(w*h),q=new Int32Array(w*h),out=[];
    for(let seed=0;seed<w*h;seed++){
      if(seen[seed]||!d[seed*4+3])continue;
      let head=0,tail=1,l=w,t=h,r=0,b=0;seen[seed]=1;q[0]=seed;
      while(head<tail){const i=q[head++],x=i%w,y=Math.floor(i/w);l=Math.min(l,x);t=Math.min(t,y);r=Math.max(r,x);b=Math.max(b,y);
        for(let yy=Math.max(0,y-1);yy<=Math.min(h-1,y+1);yy++)for(let xx=Math.max(0,x-1);xx<=Math.min(w-1,x+1);xx++){const n=yy*w+xx;if(!seen[n]&&d[n*4+3]){seen[n]=1;q[tail++]=n;}}
      }
      if(out.length>=255){const whole=cropBitmap(layer);return whole?[whole]:[];}
      const rect={x:l,y:t,w:r-l+1,h:b-t+1},c=bitmap(rect.w,rect.h),lc=c.getContext('2d'),data=lc.createImageData(rect.w,rect.h);
      for(let k=0;k<tail;k++){const i=q[k],x=i%w-l,y=Math.floor(i/w)-t;data.data.set(d.subarray(i*4,i*4+4),(y*rect.w+x)*4);}
      lc.putImageData(data,0,0);out.push({rect,layer:c});
    }
    return out;
  }

  function showOutline(o){
    outline.hidden=handles.hidden=!o;if(!o)return;
    const rect=o.rect,a=o.angle||0,r=canvas.getBoundingClientRect(),parent=canvas.parentElement.getBoundingClientRect();
    const sx=r.width/canvas.width,sy=r.height/canvas.height,ox=r.left-parent.left-canvas.parentElement.clientLeft,oy=r.top-parent.top-canvas.parentElement.clientTop;
    const c=center(rect),cx=ox+c.x*sx,cy=oy+c.y*sy,w=Math.max(20,rect.w*sx),h=Math.max(20,rect.h*sy),rad=radians(a);
    Object.assign(outline.style,{left:cx+'px',top:cy+'px',width:w+'px',height:h+'px',transform:'translate(-50%,-50%) rotate('+a+'deg)'});
    const at=(x,y)=>{const q=rotate(x,y,rad);return {x:cx+q.x,y:cy+q.y};};
    const pos=(el,p,pad=16,top=pad)=>{el.style.left=Math.max(ox+pad,Math.min(ox+r.width-pad,p.x))+'px';el.style.top=Math.max(oy+top,Math.min(oy+r.height-pad,p.y))+'px';};
    const small=w<50||h<50;
    pos(resizeGrip,at(w/2+(small?15:0),h/2+(small?15:0)));
    pos(closeGrip,at(w/2+(small?15:-12),-h/2+(small?-15:12)));
    pos(rotateGrip,at(0,-h/2-(small?48:32)),16,40);
    angleLabel.style.left=rotateGrip.style.left;angleLabel.style.top=(parseFloat(rotateGrip.style.top)-25)+'px';angleLabel.textContent=normalize(a)+'°';
  }
  function deselect(){selection=null;showOutline(null);}
  function chooseTool(next){if(pointer!==null||busy)return;deselect();tool=next;message.textContent='';refresh();}
  function startMove(p,handle=null){
    const hit=handle?selection?.i:hitObject(p),q=selection?localPoint(p,selection):null,r=selection?.rect;
    const i=hit>=0?hit:selection&&q&&q.x>=0&&q.y>=0&&q.x<=r.w&&q.y<=r.h?selection.i:-1;
    if(i<0){deselect();message.textContent='Tap a drawing object to select it.';return {kind:'empty'};}
    setSelection(i);const c=center(selection.rect);
    return {kind:handle||'drag',...selection,start:p,startAngle:Math.atan2(p.y-c.y,p.x-c.x),next:selection};
  }
  function previewMove(p){
    if(gesture.kind==='empty')return;
    const {rect,start,i,layer}=gesture,a=gesture.angle||0,dx=p.x-start.x,dy=p.y-start.y;
    let angle=a,next=rect;
    if(gesture.kind==='rotate'){
      const c=center(rect);angle=normalize(a+(Math.atan2(p.y-c.y,p.x-c.x)-gesture.startAngle)*180/Math.PI);
      next=fitRect(rect,angle);
    }else if(gesture.kind==='resize'){
      const v=rotate(dx,dy,-radians(a)),f=Math.max(Math.min(1,4/Math.min(rect.w,rect.h)),Math.min(12,1+(v.x*rect.w+v.y*rect.h)/(rect.w*rect.w+rect.h*rect.h)));
      const w=Math.max(1,Math.round(rect.w*f)),h=Math.max(1,Math.round(rect.h*f)),c=center(rect),shift=rotate((w-rect.w)/2,(h-rect.h)/2,radians(a));
      next=fitRect({x:c.x+shift.x-w/2,y:c.y+shift.y-h/2,w,h},a);
    }else next=fitRect({...rect,x:rect.x+Math.round(dx),y:rect.y+Math.round(dy)},a);
    gesture.next={rect:next,layer,angle};
    render(objects.map((o,j)=>j===i?gesture.next:o));showOutline(gesture.next);
  }
  function finishMove(e){
    const g=gesture;
    if(g.kind==='empty')return false;
    if(e.type!=='pointerup'){render();setSelection(g.i);return false;}
    previewMove(rawPoint(e));
    const next=g.next,changed=(next.angle||0)!==(g.angle||0)||['x','y','w','h'].some(key=>next.rect[key]!==g.rect[key]);
    if(changed)objects=objects.map((o,i)=>i===g.i?next:o);
    render();setSelection(g.i);message.textContent=changed?'Object updated. Undo is available.':'Drag to move, resize or rotate. Tap the red X to delete.';return changed;
  }
  if(window.ResizeObserver)new ResizeObserver(()=>{if(selection&&pointer===null)showOutline(selection);}).observe(canvas);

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
    $('drawingBucket').setAttribute('aria-pressed',String(tool==='bucket'));
    canvas.classList.toggle('drawing-moving',tool==='move');
    const shape=tool!=='pen'&&tool!=='eraser'&&tool!=='move'&&tool!=='bucket';
    shapeSelect.value=shape?tool:'';
    $('drawingFillControls').hidden=!shape||linearShapes.has(tool);
    $('drawingFillColorLabel').hidden=!fill.checked;
    $('drawingShapeHint').textContent=tool==='move'?'Tap one object. Drag to move, use the gold square to resize, gold circle to rotate, or red X to delete.':shape?'Drag on the canvas to size and place the shape.':tool==='bucket'?'Choose a color, then tap inside a closed drawing to fill it.':'Choose a shape, then drag to resize it.';
    for(const control of [shapeSelect,fill,fillColor,$('drawingPen'),$('drawingEraser'),$('drawingMove'),$('drawingBucket')])control.disabled=busy;
    $('drawingWidthValue').textContent=width.value+' px';
  }
  function checkpoint(){
    history=history.slice(0,index+1);
    history.push(objects.slice());
    if(history.length>MAX_HISTORY)history.shift();
    index=history.length-1;refresh();
  }
  function step(delta){
    if(busy||pointer!==null||!history[index+delta])return;
    deselect();index+=delta;objects=history[index].slice();render();refresh();
  }
  function rawPoint(event){const r=canvas.getBoundingClientRect();return {x:(event.clientX-r.left)*canvas.width/r.width,y:(event.clientY-r.top)*canvas.height/r.height};}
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
    const layer=gesture.layer;layer.getContext('2d').clearRect(0,0,layer.width,layer.height);
    const visible=withContext(layer,()=>{ctx.save();ctx.globalCompositeOperation='source-over';
    ctx.lineWidth=gesture.width;ctx.lineJoin='round';ctx.lineCap='round';
    ctx.strokeStyle=gesture.color;ctx.fillStyle=gesture.fillColor;
    ctx.beginPath();
    const visible=shapePath(gesture.start,end,gesture);
    if(visible){
      if(gesture.fill&&!linearShapes.has(gesture.tool))ctx.fill();
      ctx.stroke();
    }
    ctx.restore();return visible;});render(objects,layer);return visible;
  }
  // Four-connected paint bucket. Match the original seed color (not a
  // progressively changing neighbor), treating almost transparent pixels
  // as empty. Preserve opaque outlines and blend beneath their soft edges.
  function floodFill(image,x,y,hex,allowOpen){
    const {width:w,height:h,data:d}=image;
    x=Math.max(0,Math.min(w-1,Math.floor(x)));y=Math.max(0,Math.min(h-1,Math.floor(y)));
    const seed=y*w+x,o=seed*4,swatch=hex.match(/^#([0-9a-f]{6})$/i);
    if(!swatch)return 'unchanged';
    const rgb=[0,2,4].map(i=>parseInt(swatch[1].slice(i,i+2),16)),original=[d[o],d[o+1],d[o+2],d[o+3]],transparent=original[3]<=16;
    if(original[3]===255&&rgb.every((v,i)=>v===original[i]))return 'unchanged';
    const same=i=>{
      const p=i*4,a=d[p+3];
      if(transparent)return a<=16;
      return Math.abs(a-original[3])<=24&&Math.max(Math.abs(d[p]-original[0]),Math.abs(d[p+1]-original[1]),Math.abs(d[p+2]-original[2]))<=24;
    };
    const count=w*h,seen=new Uint8Array(count),queue=new Int32Array(count);
    let head=0,tail=1,touchesEdge=false;
    queue[0]=seed;seen[seed]=1;
    function visit(i){
      if(seen[i])return;
      if(same(i)){seen[i]=1;queue[tail++]=i;}else seen[i]=2;
    }
    while(head<tail){
      const i=queue[head++],xx=i%w;
      if(xx===0||xx===w-1||i<w||i>=count-w)touchesEdge=true;
      if(xx>0)visit(i-1);if(xx<w-1)visit(i+1);
      if(i>=w)visit(i-w);if(i<count-w)visit(i+w);
    }
    if(transparent&&touchesEdge&&!allowOpen())return 'cancelled';
    for(let k=0;k<tail;k++){
      const p=queue[k]*4;d[p]=rgb[0];d[p+1]=rgb[1];d[p+2]=rgb[2];d[p+3]=255;
    }
    // Fill under the antialiased inner edge without changing opaque lines or
    // walking through them. Transparent PNGs remain transparent elsewhere.
    if(transparent){
      function blend(i){
        if(seen[i]!==2)return;
        const p=i*4,a=d[p+3];if(a===255)return;
        seen[i]=3;const t=a/255;
        for(let c=0;c<3;c++)d[p+c]=Math.round(d[p+c]*t+rgb[c]*(1-t));
        d[p+3]=255;
      }
      for(let k=0;k<tail;k++){
        const i=queue[k],xx=i%w;
        if(xx>0)blend(i-1);if(xx<w-1)blend(i+1);if(i>=w)blend(i-w);if(i<count-w)blend(i+w);
      }
    }
    return 'filled';
  }
  function fillAt(p,hex){
    const i=hitObject(p);
    if(i>=0){
      const o=objects[i],r=o.rect,q=localPoint(p,o),c=bitmap(r.w+2,r.h+2),lc=c.getContext('2d');lc.drawImage(o.layer,1,1,r.w,r.h);const im=lc.getImageData(0,0,c.width,c.height);
      const result=floodFill(im,q.x+1,q.y+1,hex,()=>false);
      if(result==='filled'){lc.putImageData(im,0,0);const layer=bitmap(r.w,r.h);layer.getContext('2d').drawImage(c,1,1,r.w,r.h,0,0,r.w,r.h);objects=objects.map((old,j)=>j===i?{...o,layer}:old);render();message.textContent='Object filled. Undo is available.';return true;}
      if(result==='unchanged'){message.textContent='This area already has the selected color.';return false;}
    }
    // A boundary made from multiple independent strokes can still be filled.
    // Add just the changed pixels, leaving the original stroke objects intact.
    const before=ctx.getImageData(0,0,canvas.width,canvas.height),image=ctx.getImageData(0,0,canvas.width,canvas.height);
    const result=floodFill(image,p.x,p.y,hex,()=>confirm('This area reaches the edge of the canvas. Fill it anyway?'));
    if(result==='filled'){
      for(let k=0;k<image.data.length;k+=4)if([0,1,2,3].every(j=>image.data[k+j]===before.data[k+j]))image.data.fill(0,k,k+4);
      const c=bitmap();c.getContext('2d').putImageData(image,0,0);const o=cropBitmap(c);
      if(o){objects=[...objects,o];render();message.textContent='Area filled. Undo is available.';return true;}
    }
    message.textContent=result==='cancelled'?'Fill cancelled. Close any gaps in the outline and try again.':'This area already has the selected color.';return false;
  }
  function paintStroke(a,b){
    withContext(gesture.layer,()=>stroke(a,b,{...gesture,tool:'pen'}));
    render(objects,gesture.tool==='eraser'?null:gesture.layer);
    if(gesture.tool==='eraser'){ctx.globalCompositeOperation='destination-out';ctx.drawImage(gesture.layer,0,0);ctx.globalCompositeOperation='source-over';}
  }
  function commitErase(mask){
    objects=objects.map(o=>{const r=o.rect,c=bitmap(r.w,r.h),lc=c.getContext('2d');lc.drawImage(o.layer,0,0,r.w,r.h);lc.globalCompositeOperation='destination-out';lc.save();lc.translate(r.w/2,r.h/2);lc.rotate(-radians(o.angle||0));lc.drawImage(mask,-r.x-r.w/2,-r.y-r.h/2);lc.restore();lc.globalCompositeOperation='source-over';const cropped=cropBitmap(c,r.x,r.y);if(!cropped)return null;return o.angle?{...o,layer:c}:cropped;}).filter(Boolean);render();
  }
  function beginPointer(e,handle=null){
    if(busy||pointer!==null||e.button!==0||handle&&(tool!=='move'||!selection))return;
    e.preventDefault();canvas.focus({preventScroll:true});
    pointer=e.pointerId;lastPoint=tool==='move'?rawPoint(e):point(e);
    if(tool==='move'){
      gesture={tool,...startMove(lastPoint,handle)};canvas.setPointerCapture(pointer);return;
    }
    deselect();
    if(tool==='bucket'){gesture={tool,start:lastPoint,clientX:e.clientX,clientY:e.clientY,color:color.value};canvas.setPointerCapture(pointer);return;}
    gesture={tool,color:color.value,width:Number(width.value),fill:fill.checked,fillColor:fillColor.value,start:lastPoint,layer:bitmap(),shape:tool!=='pen'&&tool!=='eraser'};
    canvas.setPointerCapture(pointer);
    if(!gesture.shape)paintStroke(lastPoint,lastPoint);
  }
  canvas.addEventListener('pointerdown',e=>beginPointer(e));
  for(const [grip,kind] of [[resizeGrip,'resize'],[rotateGrip,'rotate']])grip.addEventListener('pointerdown',e=>{e.stopPropagation();beginPointer(e,kind);});
  function deleteSelectedDrawingObject(){
    if(busy||pointer!==null||!selection||tool!=='move')return false;
    const i=selection.i;deselect();objects=objects.filter((_,j)=>j!==i);render();checkpoint();message.textContent='Object deleted. Undo is available.';return true;
  }
  closeGrip.addEventListener('click',e=>{e.stopPropagation();deleteSelectedDrawingObject();});
  canvas.addEventListener('pointermove',e=>{
    if(pointer!==e.pointerId||!gesture)return;
    e.preventDefault();
    if(gesture.tool==='move'){previewMove(rawPoint(e));return;}
    if(gesture.tool==='bucket')return;
    if(gesture.shape){previewShape(point(e));return;}
    const events=e.getCoalescedEvents?.()||[];
    for(const sample of events.length?events:[e]){const next=point(sample);paintStroke(lastPoint,next);lastPoint=next;}
  });
  function endStroke(e){
    if(pointer!==e.pointerId||!gesture)return;
    let commit=true;
    if(gesture.tool==='move')commit=finishMove(e);
    else if(gesture.tool==='bucket')commit=e.type==='pointerup'&&Math.hypot(e.clientX-gesture.clientX,e.clientY-gesture.clientY)<=12&&fillAt(gesture.start,gesture.color);
    else if(gesture.shape){
      if(e.type==='pointerup')commit=previewShape(point(e));
      else {render();commit=false;}
    }else if(e.type==='pointerup')paintStroke(lastPoint,point(e));else {render();commit=false;}
    if(commit&&gesture.layer&&gesture.tool!=='move'){if(gesture.tool==='eraser')commitErase(gesture.layer);else{const o=cropBitmap(gesture.layer);if(o){objects=[...objects,o];render();}else commit=false;}}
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
  const layerChunk='spLY';
  function crc32(bytes){let crc=-1;for(const b of bytes){crc^=b;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}return (crc^-1)>>>0;}
  function pngBytes(src){if(!/^data:image\/png;base64,/i.test(src))return null;const raw=atob(src.slice(src.indexOf(',')+1));return Uint8Array.from(raw,c=>c.charCodeAt(0));}
  function encodeBytes(bytes){let raw='';for(let i=0;i<bytes.length;i+=32768)raw+=String.fromCharCode(...bytes.subarray(i,i+32768));return 'data:image/png;base64,'+btoa(raw);}
  function encodedDrawing(){
    try{
      const png=pngBytes(canvas.toDataURL('image/png')),payload=new TextEncoder().encode(JSON.stringify({v:1,w:canvas.width,h:canvas.height,objects:objects.map(o=>({r:o.rect,a:o.angle||0,p:o.layer.toDataURL('image/png')}))}));
      if(objects.length>1000||objects.reduce((n,o)=>n+o.layer.width*o.layer.height,0)>25000000||png.length+payload.length+12>IMAGE_LIMIT){message.textContent='This layered drawing is too large to save. Remove a few objects or make a smaller drawing.';return null;}
      const chunk=new Uint8Array(payload.length+12),view=new DataView(chunk.buffer);view.setUint32(0,payload.length);chunk.set(new TextEncoder().encode(layerChunk),4);chunk.set(payload,8);view.setUint32(payload.length+8,crc32(chunk.subarray(4,payload.length+8)));
      const out=new Uint8Array(png.length+chunk.length),end=png.length-12;out.set(png.subarray(0,end));out.set(chunk,end);out.set(png.subarray(end),end+chunk.length);return encodeBytes(out);
    }catch{message.textContent='Unable to encode this drawing. Your work is still open.';return null;}
  }
  async function readObjects(src){
    try{
      const bytes=pngBytes(src);if(!bytes||bytes.length>IMAGE_LIMIT)return null;
      const view=new DataView(bytes.buffer);let pos=8,doc=null;
      while(pos+12<=bytes.length){const n=view.getUint32(pos),end=pos+12+n;if(end>bytes.length)return null;
        if(String.fromCharCode(...bytes.subarray(pos+4,pos+8))===layerChunk){doc=JSON.parse(new TextDecoder().decode(bytes.subarray(pos+8,pos+8+n)));break;}pos=end;}
      if(!doc||doc.v!==1||doc.w!==canvas.width||doc.h!==canvas.height||!Array.isArray(doc.objects)||doc.objects.length>1000)return null;
      const out=[];let pixelBudget=0;
      for(const o of doc.objects){const r=o.r;if(!r||!['x','y','w','h'].every(k=>Number.isInteger(r[k]))||r.w<1||r.h<1||r.w>Math.max(canvas.width,canvas.height)||r.h>Math.max(canvas.width,canvas.height)||!Number.isFinite(o.a??0)||typeof o.p!=='string'||!/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(o.p))return null;
        const im=await loadImage(o.p);if(im.width>Math.max(canvas.width,canvas.height)||im.height>Math.max(canvas.width,canvas.height)||im.width<1||im.height<1||(pixelBudget+=im.width*im.height)>25000000)return null;const c=bitmap(im.width,im.height);c.getContext('2d').drawImage(im,0,0);const angle=normalize(o.a||0);out.push({rect:fitRect(r,angle),layer:c,angle});}
      return out;
    }catch{return null;}
  }
  async function openDrawing(edit=false,img=selectedImage,header=false,entry=null,insertion=null){
    if(!storageReady||syncApplying||externalChange||deletedHere||dialog.open)return;
    if(edit&&!(header?globalThis.NotebookHeaderMedia?.drawing(entry):isNotebookDrawing(img)))return;
    capture();target={sheet:activeSheet(),range:insertion?insertion.range:inNotes(savedRange)?savedRange.cloneRange():null,img:edit?img:null,header,entry,headerAnchorLeft:header?insertion?.headerAnchorLeft??heading.selectionStart??0:null,headerAnchor:header?insertion?.headerAnchor??heading.selectionEnd??(heading.value||'').length:null};
    const token=++generation;
    deselect();pointer=null;gesture=null;history=[];objects=[];index=-1;tool='pen';ctx.clearRect(0,0,canvas.width,canvas.height);message.textContent='';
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
        const loaded=await readObjects(header?entry.src:img.src);if(token!==generation||!dialog.open)return;objects=loaded;if(!objects){const c=bitmap();c.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);objects=splitLegacy(c);}render();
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
  $('drawingBucket').addEventListener('click',()=>chooseTool('bucket'));
  $('drawingEraser').addEventListener('click',()=>chooseTool('eraser'));
  $('drawingMove').addEventListener('click',()=>chooseTool('move'));
  shapeSelect.addEventListener('change',()=>chooseTool(shapeSelect.value||'pen'));
  fill.addEventListener('change',refresh);
  color.addEventListener('input',()=>{if(tool==='eraser')tool='pen';refresh();});
  width.addEventListener('input',refresh);
  $('drawingUndo').addEventListener('click',()=>step(-1));
  $('drawingRedo').addEventListener('click',()=>step(1));
  $('drawingClear').addEventListener('click',()=>{if(!busy&&pointer===null){deselect();objects=[];render();checkpoint();}});
  for(const id of ['drawingCancel','drawingCancelBottom'])$(id).addEventListener('click',()=>dialog.close());
  dialog.addEventListener('close',()=>{deselect();generation++;target=null;pointer=null;gesture=null;history=[];objects=[];index=-1;ctx.clearRect(0,0,canvas.width,canvas.height);});
  $('drawingInsert').addEventListener('click',()=>{
    if(busy||pointer!==null||!target)return;
    if(activeSheet()!==target.sheet||syncApplying||externalChange||deletedHere){message.textContent='The notebook changed. Close the editor and try again.';return;}
    const src=encodedDrawing();if(!src)return;const outputSize=Number($('drawingOutputSize').value)||50;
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
    const src=encodedDrawing();if(!src)return;const img=imageElement(src);
    const item={kind:'image',node:img},payload=encodeCut(item,true);
    writeSelectionClipboard(item,payload,event);
    rememberCut(payload,'Copied');
    message.textContent='Drawing copied. Paste here or on another notebook page.';
  }
  async function localDrawing(allowImage=false){
    await cutWrite;
    let payload=cutItem;
    if(!cutMemoryOnly)try{payload=await store.readCutClipboard()||payload;}catch{}
    if(payload?.kind!=='image')return null;
    const t=document.createElement('template');t.innerHTML=cleanHTML(payload.html);
    const img=t.content.firstElementChild;
    return (isNotebookDrawing(img)||allowImage&&img?.tagName==='IMG'&&validImage(img.getAttribute('src')||''))?{payload,src:img.src,rotation:imageRotation(img)}:null;
  }
  async function pasteIntoCanvas(event=null){
    if(busy||pointer!==null)return;
    deselect();const token=generation;setBusy(true);
    try{
      let src=null,rotation=0;
      if(event?.clipboardData){
        const data=event.clipboardData;
        const structured=parseCutHTML(clipboardDataText(data,spiralClipboardType))||parseCutHTML(clipboardDataText(data,'text/html'));
        if(structured?.kind==='image'){const t=document.createElement('template');t.innerHTML=cleanHTML(structured.html);const img=t.content.firstElementChild;if(img?.tagName==='IMG'){src=img.src;rotation=imageRotation(img);}}
        const file=[...data.items].find(x=>x.kind==='file'&&clipboardImageType.test(x.type))?.getAsFile()||[...data.files].find(f=>clipboardImageType.test(f.type));
        const source=clipboardImageSource(clipboardDataText(data,'text/html'));
        if(!src&&file&&file.size<=IMAGE_LIMIT)src=await readImage(file);
        else if(!src&&source&&validImage(source.src))src=source.src;
        else if(!src){
          const local=await localDrawing(true);
          if(local&&local.payload.plain===clipboardDataText(data,'text/plain')){src=local.src;rotation=local.rotation||0;}
        }
      }else {
        // The in-app clipboard never requires permission, including iOS and
        // offline file:// pages. For external PNGs, try the system clipboard
        // when there is no saved drawing.
        const local=await localDrawing(true);
        src=local?.src;rotation=local?.rotation||0;
        if(!src&&navigator.clipboard?.read){
          const items=await navigator.clipboard.read();
          for(const item of items){const type=item.types.find(t=>clipboardImageType.test(t));if(type){const blob=await item.getType(type);if(blob.size<=IMAGE_LIMIT)src=await readImage(blob);break;}}
        }
      }
      if(!src){if(dialog.open&&token===generation)message.textContent='No copied drawing or supported image is available.';return;}
      const image=await loadImage(src);
      if(!dialog.open||token!==generation)return;
      // Paste over the current drawing, preserving its existing strokes.
      const rad=rotation*Math.PI/180,c=Math.abs(Math.cos(rad)),s=Math.abs(Math.sin(rad));
      const scale=Math.min(canvas.width/(image.width*c+image.height*s),canvas.height/(image.width*s+image.height*c));
      const imported=rotation===0?await readObjects(src):null;if(!dialog.open||token!==generation)return;if(imported)objects=[...objects,...imported];else{const c=bitmap(),lc=c.getContext('2d');lc.translate(canvas.width/2,canvas.height/2);lc.rotate(rad);lc.drawImage(image,-image.width*scale/2,-image.height*scale/2,image.width*scale,image.height*scale);const o=cropBitmap(c);if(o)objects=[...objects,o];}render();
      checkpoint();message.textContent='Drawing pasted. Use Undo if needed.';
    }catch{if(dialog.open&&token===generation)message.textContent='Could not read the clipboard. Try copying a drawing in the notepad first.';}
    finally{if(dialog.open&&token===generation)setBusy(false);}
  }
  $('drawingCopy').addEventListener('click',()=>copyCanvas());
  $('drawingPaste').addEventListener('click',()=>pasteIntoCanvas());
  dialog.addEventListener('keydown',e=>{
    if(e.defaultPrevented||e.isComposing||e.target.closest?.('input,textarea,select,[contenteditable="true"]'))return;
    if(isItemDeleteKey(e)&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&!e.shiftKey){if(deleteSelectedDrawingObject())consumeItemDelete(e);return;}
    if(!e.ctrlKey&&!e.metaKey||e.altKey)return;
    const key=e.key.toLowerCase();
    if(key==='z'||key==='y'){e.preventDefault();step(key==='y'||e.shiftKey?1:-1);}
    if(key==='c'){e.preventDefault();copyCanvas();}
    // A copy made in this notebook can be pasted even in an offline file.
    if(key==='v'&&notebookOwnsClipboard&&cutItem?.kind==='image'){e.preventDefault();void pasteIntoCanvas();}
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
