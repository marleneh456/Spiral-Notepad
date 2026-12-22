/* Direct annotation controls. The overlay never enters the editable text DOM. */
(() => {
  'use strict';
  const ink=globalThis.NotebookInk,toolbar=$('pageInkToolbar'),panel=$('pageInkControls'),toggle=$('pageInkToggle');
  const color=$('pageInkColor'),width=$('pageInkWidth'),status=$('pageInkStatus');
  const ns='http://www.w3.org/2000/svg';
  const histories=new WeakMap();
  let active=false,mode='pen',gesture=null,frame=0,sheet=null,selected=null;
  const markerStyle={color:'#ffdd33',width:18};
  const penStyle={color:color.value,width:Number(width.value)};
  const canEdit=()=>storageReady&&!syncApplying&&!deletedHere&&!externalChange&&!!activeSheet();
  const marks=()=>activeSheet()?.ink||[];
  function history(){const sh=activeSheet();if(!sh)return null;if(!histories.has(sh))histories.set(sh,{undo:[],redo:[]});return histories.get(sh);}
  function showStatus(message){status.textContent=message;}
  function controls(){
    toggle.setAttribute('aria-pressed',String(active));toggle.textContent=active?'Done':'Annotate';
    toggle.setAttribute('aria-label',active?'Done annotating':'Annotate words on page');
    toggle.disabled=!canEdit();
    panel.hidden=!active;
    for(const region of regions){region.svg.classList.toggle('ink-active',active);region.svg.classList.toggle('ink-move',active&&mode==='move');}
    for(const b of toolbar.querySelectorAll('[data-ink-tool]'))b.setAttribute('aria-pressed',String(b.dataset.inkTool===mode));
    $('pageInkWidthValue').textContent=width.value+' px';
    const h=history();
    $('pageInkUndo').disabled=!h?.undo.length||!canEdit();
    $('pageInkRedo').disabled=!h?.redo.length||!canEdit();
    $('pageInkClear').disabled=!marks().length||!canEdit();
  }
  function setMode(value){
    if(gesture)return;
    if((mode==='highlight')!==(value==='highlight')){
      const old=mode==='highlight'?markerStyle:penStyle,next=value==='highlight'?markerStyle:penStyle;
      old.color=color.value;old.width=Number(width.value);
      width.max=value==='highlight'?'30':'20';color.value=next.color;width.value=String(next.width);
    }
    mode=value;selected=null;drawSelection();controls();
    showStatus(value==='move'?'Tap an annotation to select it. Drag to move, resize or rotate.':value==='eraser'?'Drag over an ink mark to erase it.':value==='line'?'Drag across or below the title or notes to draw a line.':value==='highlight'?'Drag over words to highlight them with translucent color.':value==='arrow'?'Drag from the arrow tail to its tip.':value==='rectangle'?'Drag from one corner to the opposite corner.':value==='circle'?'Drag around the title or words to draw a circle.':'Draw directly over the header or notes with the pen.');
  }
  function setActive(value){
    if(value&&!canEdit())return;
    gesture=null;selected=null;active=value;drawSelection();
    if(value){
      globalThis.NotebookArtworkResize?.cancel();globalThis.NotebookArtworkMove?.cancel();notes.blur();heading.blur();window.getSelection()?.removeAllRanges();
      releaseEditorHold();globalThis.NotebookHeaderMedia?.selectAt(-1);selectImage(null);clearTableSelection();hideLinkPreview();closeTableMenu();
      setMode('pen');
    }else showStatus('');
    controls();render();
  }
  function element(tag,attrs){
    const e=document.createElementNS(ns,tag);
    for(const [k,v] of Object.entries(attrs))e.setAttribute(k,String(v));
    return e;
  }
  function pathElement(points,mark){
    if(points.length===1)return element('circle',{cx:points[0][0],cy:points[0][1],r:mark.width/2,fill:mark.color,'fill-opacity':ink.opacity(mark)});
    return element('polyline',{points:points.map(p=>p.join(',')).join(' '),fill:'none',stroke:mark.color,'stroke-width':mark.width,'stroke-opacity':ink.opacity(mark),'stroke-linecap':'round','stroke-linejoin':'round'});
  }
  function makeRegion(name,svg,root,model){
    const surface=element('rect',{x:0,y:0,width:'100%',height:'100%',fill:'transparent'}),permanent=element('g',{}),preview=element('g',{});
    svg.append(surface,permanent,preview);
    return {name,svg,root,model,permanent,preview,projected:[]};
  }
  const headerRoot=$('notebookHeader'),paper=headerRoot.closest('.paper');
  const paperRegion=makeRegion('paper',$('pageInkLayer'),paper,()=>ink.paperGeometry(paper.clientWidth||paper.getBoundingClientRect().width,headerRoot.getBoundingClientRect().height));
  const regions=[paperRegion];
  const selectionSurface=document.createElement('div');
  selectionSurface.className='artwork-select-surface ink-selection-surface';selectionSurface.hidden=true;
  const highlight=document.createElement('div');highlight.className='artwork-direct-grab ink-selection-outline';
  const resizeGrip=document.createElement('button');resizeGrip.type='button';resizeGrip.className='artwork-resize-handle';resizeGrip.setAttribute('aria-label','Resize annotation');resizeGrip.title='Drag to resize annotation';
  const rotateGrip=document.createElement('button');rotateGrip.type='button';rotateGrip.className='artwork-rotate-handle';rotateGrip.setAttribute('aria-label','Rotate annotation');rotateGrip.title='Drag to rotate annotation';
  const angleLabel=document.createElement('span');angleLabel.className='artwork-angle-label';
  const closeGrip=document.createElement('button');closeGrip.type='button';closeGrip.className='artwork-close-handle';closeGrip.textContent='×';closeGrip.setAttribute('aria-label','Remove selected annotation');closeGrip.title='Remove annotation';
  selectionSurface.append(highlight,resizeGrip,rotateGrip,angleLabel,closeGrip);paper.append(selectionSurface);
  const normalize=a=>((Math.round(a)%360)+360)%360,clamp=(v,l,h)=>Math.max(l,Math.min(h,v));
  const rotate=(x,y,a)=>[x*Math.cos(a)-y*Math.sin(a),x*Math.sin(a)+y*Math.cos(a)];
  function geometry(paths,angle,strokeWidth){
    const rad=angle*Math.PI/180,b=ink.box(paths.flat().map(([x,y])=>rotate(x,y,-rad)));
    const [cx,cy]=rotate((b.left+b.right)/2,(b.top+b.bottom)/2,rad);
    return {cx,cy,w:Math.max(20,b.right-b.left+strokeWidth+4),h:Math.max(20,b.bottom-b.top+strokeWidth+4),angle};
  }
  function selectedItem(){return selected?.region.projected.find(item=>item.mark===selected.mark)||null;}
  function drawSelection(paths=null,angle=null,strokeWidth=null){
    const item=selectedItem();
    $('pageInkCopy').disabled=!active||!item||!canEdit();
    if(!active||mode!=='move'||!item){selectionSurface.hidden=true;return;}
    const region=selected.region,p=paper.getBoundingClientRect(),r=region.svg.getBoundingClientRect(),a=angle??item.mark.angle??0,g=geometry(paths||item.paths,a,strokeWidth??item.mark.width),rad=a*Math.PI/180;
    const cx=r.left-p.left+g.cx,cy=r.top-p.top+g.cy;
    const point=(x,y)=>{const [dx,dy]=rotate(x,y,rad);return [cx+dx,cy+dy];};
    const place=(el,at,radius=14,minY=radius)=>{el.style.left=clamp(at[0],radius,Math.max(radius,p.width-radius))+'px';el.style.top=clamp(at[1],minY,Math.max(minY,p.height-radius))+'px';};
    selectionSurface.hidden=false;
    Object.assign(highlight.style,{width:g.w+'px',height:g.h+'px',left:cx+'px',top:cy+'px',transform:'translate(-50%,-50%) rotate('+a+'deg)'});
    const small=g.w<48||g.h<48;
    place(resizeGrip,point(g.w/2+(small?15:0),g.h/2+(small?15:0)),12);
    place(closeGrip,point(g.w/2+(small?15:-12),-g.h/2+(small?-15:12)));
    place(rotateGrip,point(0,-g.h/2-(small?48:32)),15,40);
    angleLabel.style.left=rotateGrip.style.left;angleLabel.style.top=(parseFloat(rotateGrip.style.top)-25)+'px';angleLabel.textContent=normalize(a)+'°';
  }
  function insideSelection(p,item){
    const g=geometry(item.paths,item.mark.angle||0,item.mark.width),[x,y]=rotate(p[0]-g.cx,p[1]-g.cy,-g.angle*Math.PI/180);
    return Math.abs(x)<=g.w/2&&Math.abs(y)<=g.h/2;
  }
  function paintTransform(g,paths,angle,width){
    // Clamp the transformed annotation to its existing region. This also
    // keeps normalized coordinates valid in the saved, text-anchored mark.
    const b=ink.box(paths.flat()),r=g.region.svg.getBoundingClientRect();
    if(b.right-b.left>r.width||b.bottom-b.top>r.height){
      const factor=Math.min(1,r.width/Math.max(1,b.right-b.left),r.height/Math.max(1,b.bottom-b.top));
      const cx=(b.left+b.right)/2,cy=(b.top+b.bottom)/2;
      paths=paths.map(path=>path.map(([x,y])=>[cx+(x-cx)*factor,cy+(y-cy)*factor]));
    }
    const bb=ink.box(paths.flat()),dx=bb.left<0?-bb.left:bb.right>r.width?r.width-bb.right:0,dy=bb.top<0?-bb.top:bb.bottom>r.height?r.height-bb.bottom:0;
    g.moved=paths.map(path=>path.map(([x,y])=>[x+dx,y+dy]));g.angle=normalize(angle);g.newWidth=clamp(width,1,30);
    g.region.preview.replaceChildren(...g.moved.map(path=>pathElement(path,{...g.item.mark,width:g.newWidth})));
    drawSelection(g.moved,g.angle,g.newWidth);
  }
  function transformAt(e){
    const g=gesture;if(!g||!['resize','rotate'].includes(g.mode))return;
    const q=rawPoint(e,g.region),b=g.geometry,a=b.angle*Math.PI/180;
    if(g.mode==='rotate'){
      const delta=Math.atan2(q[1]-b.cy,q[0]-b.cx)-g.startAngle;
      const paths=g.item.paths.map(path=>path.map(([x,y])=>{const [dx,dy]=rotate(x-b.cx,y-b.cy,delta);return [b.cx+dx,b.cy+dy];}));
      paintTransform(g,paths,b.angle+delta*180/Math.PI,g.item.mark.width);
    }else{
      const [vx,vy]=rotate(b.w,b.h,a),dx=q[0]-g.start[0],dy=q[1]-g.start[1];
      const f=clamp(1+(dx*vx+dy*vy)/Math.max(1,vx*vx+vy*vy),.1,8);
      const [ax,ay]=rotate(-b.w/2,-b.h/2,a),cx=b.cx+ax,cy=b.cy+ay;
      const paths=g.item.paths.map(path=>path.map(([x,y])=>[cx+(x-cx)*f,cy+(y-cy)*f]));
      paintTransform(g,paths,b.angle,g.item.mark.width*f);
    }
  }
  function finishTransform(e){
    const g=gesture;if(!g||g.id!==e.pointerId||!['resize','rotate'].includes(g.mode))return;
    if(e.type==='pointerup')transformAt(e);gesture=null;g.region.preview.replaceChildren();
    if(e.type!=='pointerup'||g.sheet!==activeSheet()||!canEdit()||!g.moved){render();return;}
    saveTransform(g);
  }
  function saveTransform(g){
    const mark=g.item.mark,paths=g.moved;
    const same=paths.every((path,i)=>path.every((p,j)=>Math.hypot(p[0]-g.item.paths[i][j][0],p[1]-g.item.paths[i][j][1])<.5));
    if(same&&g.angle===(mark.angle||0)&&Math.abs((g.newWidth??mark.width)-mark.width)<.05){render();return;}
    const next=storeGeometry(paths,mark.kind,mark.color,g.newWidth??mark.width,mark,g.angle??mark.angle??0);
    if(!next){render();showStatus('Unable to transform this annotation.');return;}
    selected={region:g.region,mark:next};commit(marks().map(m=>m===mark?next:m));showStatus('Annotation updated. Undo is available.');
  }
  for(const [control,kind] of [[resizeGrip,'resize'],[rotateGrip,'rotate']]){
    control.addEventListener('pointerdown',e=>{
      const item=selectedItem();if(!active||!canEdit()||gesture||!item||e.button!==0)return;
      e.preventDefault();e.stopPropagation();const region=selected.region,p=rawPoint(e,region),g=geometry(item.paths,item.mark.angle||0,item.mark.width);
      gesture={id:e.pointerId,region,sheet:activeSheet(),mode:kind,item,start:p,geometry:g,startAngle:Math.atan2(p[1]-g.cy,p[0]-g.cx),removed:new Set([item.mark])};
      paintPermanent(region);control.setPointerCapture(e.pointerId);transformAt(e);
    });
    control.addEventListener('pointermove',e=>{if(gesture?.id===e.pointerId&&gesture.mode===kind){e.preventDefault();transformAt(e);}});
    for(const ev of ['pointerup','pointercancel','lostpointercapture'])control.addEventListener(ev,finishTransform);
    control.addEventListener('click',e=>{e.preventDefault();e.stopPropagation();});
  }
  closeGrip.addEventListener('click',e=>{
    e.preventDefault();e.stopPropagation();const item=selectedItem();if(!item||gesture||!canEdit())return;
    if(confirm('Remove this annotation?')){selected=null;commit(marks().filter(m=>m!==item.mark));showStatus('Annotation removed. Undo is available.');}
  });
  function localModels(){
    const r=paperRegion.svg.getBoundingClientRect(),h=headerRoot.getBoundingClientRect(),n=notes.getBoundingClientRect();
    return [
      {name:'header',model:ink.liveHeader(heading,headerRoot),x:h.left-r.left,y:h.top-r.top,w:h.width,h:h.height},
      {name:'notes',model:ink.model(notes),x:n.left-r.left,y:n.top-r.top,w:n.width,h:n.height},
      {name:'paper',model:paperRegion.model(),x:0,y:0,w:r.width,h:r.height}
    ];
  }
  function storeGeometry(paths,kind,color,width,original=null,angle=0){
    const b=ink.box(paths.flat()),r=paperRegion.svg.getBoundingClientRect(),models=localModels();
    // Keep text anchors for marks wholly inside a header or notes area.
    // Anything spanning their boundary or blank margins stays paper-anchored.
    const pad=width/2;
    const target=models.slice(0,2).find(m=>b.left>=Math.max(0,m.x)&&b.right<=Math.min(r.width,m.x+m.w)&&b.top-pad>=m.y&&b.bottom+pad<=m.y+m.h)||models[2];
    const local=paths.map(path=>path.map(([x,y])=>[x-target.x,y-target.y]));
    return original?ink.transformMark(target.model,local,original,width,angle):ink.inkMark(target.model,local[0],kind,color,width);
  }
  function render(){
    if(!storageReady||!activeSheet())return;
    const region=paperRegion,{svg,permanent,preview}=region;
    if(!active&&!marks().length){svg.style.width='0px';svg.style.height='0px';region.projected=[];permanent.replaceChildren();preview.replaceChildren();drawSelection();controls();return;}
    const rect=paper.getBoundingClientRect(),layerWidth=Math.max(1,paper.clientWidth||rect.width),layerHeight=Math.max(1,paper.clientHeight||rect.height);
    svg.style.width=layerWidth+'px';svg.style.height=layerHeight+'px';svg.setAttribute('viewBox','0 0 '+layerWidth+' '+layerHeight);
    const byMark=new Map();
    if(marks().length)for(const m of localModels()){
      for(const item of ink.projectModel(m.model,marks())){
        byMark.set(item.mark,{mark:item.mark,paths:item.paths.map(path=>path.map(([x,y])=>[x+m.x,y+m.y]))});
      }
    }
    region.projected=marks().map(mark=>byMark.get(mark)).filter(Boolean);
    paintPermanent(region);
    if(!gesture)preview.replaceChildren();
    drawSelection();controls();
  }
  function paintPermanent(region){
    const fragment=document.createDocumentFragment();
    for(const item of region.projected){
      if(gesture?.removed?.has(item.mark))continue;
      for(const path of item.paths)fragment.append(pathElement(path,item.mark));
    }
    region.permanent.replaceChildren(fragment);
  }
  function refresh(){
    if(frame)return;
    // Empty, inactive annotation layers do not need to rebuild their SVG
    // and all controls when the user types ordinary notes.
    if(!active&&!marks().length&&!paperRegion.projected.length&&!paperRegion.permanent.childElementCount&&!paperRegion.preview.childElementCount&&paperRegion.svg.style.width==='0px'){
      if(toggle.disabled!==!canEdit())controls();
      return;
    }
    frame=requestAnimationFrame(()=>{frame=0;if(!gesture)render();});
  }
  function load(){
    if(sheet!==activeSheet()){
      sheet=activeSheet();gesture=null;selected=null;active=false;
      paperRegion.projected=[];paperRegion.permanent.replaceChildren();paperRegion.preview.replaceChildren();
      paperRegion.svg.style.width='0px';paperRegion.svg.style.height='0px';
      drawSelection();showStatus('');controls();
    }
    // The new page's geometry is ready on the next frame. No synchronous
    // annotation projection is needed in the tab click handler.
    refresh();
  }
  function clearPage(){
    if(activeSheet()){delete activeSheet().ink;histories.delete(activeSheet());}
    gesture=null;selected=null;drawSelection();refresh();
  }
  function assign(next){
    const sh=activeSheet();if(!sh||!canEdit())return;
    if(next.length)sh.ink=next;else delete sh.ink;
    render();save(false);
  }
  function commit(next){
    if(!canEdit())return;
    const h=history();h.undo.push(marks());if(h.undo.length>40)h.undo.shift();h.redo=[];
    assign(next);
  }
  function step(undo){
    if(gesture||!canEdit())return;
    const h=history(),from=undo?h.undo:h.redo,to=undo?h.redo:h.undo;
    if(!from.length)return;
    selected=null;to.push(marks());assign(from.pop());
  }
  function rawPoint(e,region){const r=region.svg.getBoundingClientRect();return [e.clientX-r.left,e.clientY-r.top];}
  function point(e,region){
    const r=region.svg.getBoundingClientRect();
    return [Math.min(r.width,Math.max(0,e.clientX-r.left)),Math.min(r.height,Math.max(0,e.clientY-r.top))];
  }
  function pointsFor(g,p){
    if(g.mode==='circle')return ink.ellipse(g.start,p);
    if(g.mode==='line')return [g.start,p];
    if(g.mode==='rectangle')return ink.rectangle(g.start,p);
    if(g.mode==='arrow'){
      const r=g.region.svg.getBoundingClientRect();
      return ink.arrow(g.start,p,g.width).map(([x,y])=>[clamp(x,0,r.width),clamp(y,0,r.height)]);
    }
    return g.points;
  }
  function drawPreview(p){
    if(!gesture)return;
    const g=gesture;
    if(g.mode==='move'){
      const dx=p[0]-g.start[0],dy=p[1]-g.start[1];
      const b=g.bounds, r=g.region.svg.getBoundingClientRect();
      const clamp=(v,lo,hi)=>lo>hi?0:Math.min(hi,Math.max(lo,v));
      g.dx=clamp(dx,Math.min(0,-b.left),Math.max(0,r.width-b.right));
      g.dy=clamp(dy,Math.min(0,-b.top),Math.max(0,r.height-b.bottom));
      paintTransform(g,g.item.paths.map(path=>path.map(([x,y])=>[x+g.dx,y+g.dy])),g.item.mark.angle||0,g.item.mark.width);
      return;
    }
    if(g.mode==='eraser'){
      const a=g.last||p,dist=Math.hypot(p[0]-a[0],p[1]-a[1]),n=Math.max(1,Math.ceil(dist/8));
      let changed=false;
      for(let i=0;i<=n;i++){
        const at=[a[0]+(p[0]-a[0])*i/n,a[1]+(p[1]-a[1])*i/n];
        for(const item of g.region.projected)if(!g.removed.has(item.mark)&&ink.hit(item,at,Math.max(9,g.width*2))){g.removed.add(item.mark);changed=true;}
      }
      g.last=p;if(changed)paintPermanent(g.region);return;
    }
    if(g.mode==='pen'||g.mode==='highlight'){
      const previous=g.points.at(-1);
      if(Math.hypot(previous[0]-p[0],previous[1]-p[1])>=.7)g.points.push(p);
      // Bound long gestures without stopping them or growing unbounded memory.
      if(g.points.length>ink.MAX_POINTS*2)g.points=g.points.filter((_,i)=>i%2===0||i===g.points.length-1);
    }
    g.region.preview.replaceChildren(pathElement(pointsFor(g,p),{...g,kind:g.mode}));
  }
  for(const region of regions){
    const svg=region.svg;
    svg.addEventListener('pointerdown',e=>{
      if(!active||!canEdit()||gesture||e.button!==0)return;
      e.preventDefault();e.stopPropagation();
      if(mode!=='eraser'&&mode!=='move'&&marks().length>=ink.MAX_MARKS){showStatus('This page has reached its ink limit. Erase a mark before adding another.');return;}
      render();const p=point(e,region);
      gesture={id:e.pointerId,region,sheet:activeSheet(),mode,start:p,points:[p],color:color.value,width:Number(width.value),removed:new Set()};
      if(mode==='move'){
        const candidates=[...region.projected].reverse();
        const previous=selected?.region===region?selectedItem():null;
        const item=candidates.find(item=>ink.hit(item,p,9))||(previous&&insideSelection(p,previous)?previous:null)||candidates.find(item=>
          (item.mark.kind==='circle'||item.mark.kind==='rectangle'||item.mark.fallback==='circle')&&item.paths.some(path=>{
            const b=ink.box(path);return p[0]>=b.left&&p[0]<=b.right&&p[1]>=b.top&&p[1]<=b.bottom;
          }));
        if(!item){gesture=null;selected=null;drawSelection();showStatus('Touch an annotation to select it.');return;}
        selected={region,mark:item.mark};
        gesture.item=item;gesture.bounds=ink.box(item.paths.flat());gesture.removed.add(item.mark);paintPermanent(region);
      }
      svg.setPointerCapture(e.pointerId);drawPreview(p);
    });
    svg.addEventListener('pointermove',e=>{
      if(!gesture||gesture.id!==e.pointerId||gesture.region!==region)return;e.preventDefault();
      const events=['pen','highlight'].includes(gesture.mode)?(e.getCoalescedEvents?.()||[]):[];
      for(const event of events.length?events:[e])drawPreview(point(event,region));
    });
    function finish(e){
      if(!gesture||gesture.id!==e.pointerId||gesture.region!==region)return;
      if(e.type==='pointerup')drawPreview(point(e,region));
      const g=gesture;gesture=null;region.preview.replaceChildren();
      if(e.type!=='pointerup'||g.sheet!==activeSheet()||!canEdit()){render();return;}
      if(g.mode==='move'){
        if(!g.moved||Math.hypot(g.dx,g.dy)<1){render();showStatus('Selected. Drag the mark to move, the corner to resize, or the gold circle to rotate.');return;}
        saveTransform(g);
        return;
      }
      if(g.mode==='eraser'){
        if(g.removed.size)commit(marks().filter(m=>!g.removed.has(m)));else render();
        return;
      }
      const points=pointsFor(g,point(e,region)),b=ink.box(points);
      if(!['pen','highlight'].includes(g.mode)&&Math.max(b.right-b.left,b.bottom-b.top)<3){render();return;}
      if(['circle','rectangle'].includes(g.mode)&&Math.min(b.right-b.left,b.bottom-b.top)<3){render();return;}
      const mark=storeGeometry([points],g.mode,g.color,g.width);
      const safe=ink.sanitize([mark])[0];
      if(safe)commit([...marks(),safe]);else {showStatus('This mark is too large. Try drawing closer to the words.');render();}
    }
    for(const event of ['pointerup','pointercancel','lostpointercapture'])svg.addEventListener(event,finish);
  }
  toggle.addEventListener('click',()=>setActive(!active));
  for(const b of toolbar.querySelectorAll('[data-ink-tool]'))b.addEventListener('click',()=>setMode(b.dataset.inkTool));
  width.addEventListener('input',controls);
  color.addEventListener('input',()=>{if(mode==='eraser')setMode('pen');});
  $('pageInkUndo').addEventListener('click',()=>step(true));
  $('pageInkRedo').addEventListener('click',()=>step(false));
  $('pageInkClear').addEventListener('click',()=>{if(!gesture&&marks().length&&canEdit()&&confirm('Remove all pen marks on this page? Your typed notes will stay.')){selected=null;commit([]);}});
  // Copy an editable annotation independently of the text/image DOM.
  function copyAnnotation(event=null,cut=false){
    const item=selectedItem();if(!item||!canEdit()||gesture)return false;
    const rect=paperRegion.svg.getBoundingClientRect(),b=ink.box(item.paths.flat());
    const payload={kind:'ink',plain:'Spiral annotation ['+makeSubjectId()+']',ink:{
      mark:item.mark,paths:item.paths.map(path=>path.map(([x,y])=>[x-b.left,y-b.top])),
      x:b.left/Math.max(1,rect.width),y:b.top
    }};
    if(!writeRichClipboard(payload,event))return false;
    if(cut){selected=null;commit(marks().filter(m=>m!==item.mark));}
    showStatus(cut?'Annotation cut. Paste to restore it.':'Annotation copied. Paste it on this or another page.');return true;
  }
  function pastePayload(payload){
    if(payload?.kind!=='ink'||!canEdit()||gesture||marks().length>=ink.MAX_MARKS)return false;
    const source=payload.ink,mark=ink.sanitize([source?.mark])[0],paths=source?.paths;
    if(!mark||!Array.isArray(paths)||!paths.length||paths.some(p=>!Array.isArray(p)||!p.length)||paths.reduce((n,p)=>n+p.length,0)>ink.MAX_POINTS||paths.some(p=>p.some(v=>!Array.isArray(v)||v.length!==2||v.some(n=>!Number.isFinite(n)||n<0||n>1000000))))return false;
    const r=paper.getBoundingClientRect(),w=Math.max(1,r.width),h=Math.max(1,r.height);
    const b=ink.box(paths.flat()),scale=Math.min(1,(w-8)/Math.max(1,b.right),(h-8)/Math.max(1,b.bottom));
    if(scale<=0)return false;
    const x=Math.min(Math.max(2,Number(source.x||0)*w+12),Math.max(2,w-b.right*scale-2));
    const y=Math.min(Math.max(2,Number(source.y||0)+12),Math.max(2,h-b.bottom*scale-2));
    const moved=paths.map(p=>p.map(([px,py])=>[x+px*scale,y+py*scale]));
    // Paper anchoring avoids attaching a copied mark to an unrelated word.
    const next=ink.transformMark(paperRegion.model(),moved,mark,mark.width,mark.angle||0);
    if(!next)return false;
    commit([...marks(),next]);showStatus('Annotation pasted. Select / Move to reposition it.');return true;
  }
  async function pasteAnnotation(){
    await cutWrite;let payload=cutItem;
    if(!cutMemoryOnly)try{payload=await store.readCutClipboard()||payload;}catch{}
    if(!pastePayload(payload))showStatus('Copy an annotation first.');
  }
  $('pageInkCopy').addEventListener('click',()=>copyAnnotation());
  $('pageInkPaste').addEventListener('click',pasteAnnotation);
  document.addEventListener('keydown',e=>{
    if(!active||e.defaultPrevented||e.isComposing||e.target.closest?.('input,textarea,select,[contenteditable="true"]')||document.querySelector('dialog[open]'))return;
    if(isItemDeleteKey(e)&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&!e.shiftKey){
      const item=selectedItem();if(!item||gesture||!canEdit())return;
      consumeItemDelete(e);selected=null;commit(marks().filter(m=>m!==item.mark));showStatus('Annotation removed. Undo is available.');return;
    }
    if((e.ctrlKey||e.metaKey)&&!e.altKey){
      const key=e.key.toLowerCase();
      if((key==='c'||key==='x')&&copyAnnotation(null,key==='x')){e.preventDefault();e.stopImmediatePropagation();return;}
      if(key==='v'){e.preventDefault();e.stopImmediatePropagation();void pasteAnnotation();return;}
    }
    if(e.key==='Escape'){if(selected){selected=null;drawSelection();}else setActive(false);e.preventDefault();}
    if((e.ctrlKey||e.metaKey)&&['z','y'].includes(e.key.toLowerCase())){e.preventDefault();step(e.key.toLowerCase()==='z'&&!e.shiftKey);}
  });
  // Reposition after edits, wrapping, image loading or horizontal scroll.
  notes.addEventListener('scroll',refresh,{passive:true});
  notesViewport.addEventListener('scroll',refresh,{passive:true});
  headingViewport.addEventListener('scroll',refresh,{passive:true});
  heading.addEventListener('input',refresh);
  heading.addEventListener('scroll',refresh,{passive:true});
  window.addEventListener('resize',refresh,{passive:true});
  if(window.ResizeObserver){const observer=new ResizeObserver(refresh);observer.observe(notes);observer.observe(headerRoot);observer.observe(paper);}
  globalThis.NotebookPageInk={refresh,load,clearPage,pastePayload,isSelected:()=>active&&!!selectedItem()};
  bootReady.then(()=>{sheet=activeSheet();refresh();});
})();
