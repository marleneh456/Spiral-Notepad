/* Direct annotation controls. The overlay never enters the editable text DOM. */
(() => {
  'use strict';
  const ink=globalThis.NotebookInk,toolbar=$('pageInkToolbar'),panel=$('pageInkControls'),toggle=$('pageInkToggle');
  const color=$('pageInkColor'),width=$('pageInkWidth'),status=$('pageInkStatus');
  const ns='http://www.w3.org/2000/svg';
  const histories=new WeakMap();
  let active=false,mode='pen',gesture=null,frame=0,sheet=null;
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
    mode=value;controls();
    showStatus(value==='move'?'Drag a mark, line or circle to a new spot on the header or notes.':value==='eraser'?'Drag over an ink mark to erase it.':value==='line'?'Drag across or below the title or notes to draw a line.':value==='circle'?'Drag around the title or words to draw a circle.':'Draw directly over the header or notes with the pen.');
  }
  function setActive(value){
    if(value&&!canEdit())return;
    gesture=null;active=value;
    if(value){
      notes.blur();heading.blur();window.getSelection()?.removeAllRanges();
      releaseEditorHold();selectImage(null);clearTableSelection();hideLinkPreview();closeTableMenu();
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
    if(points.length===1)return element('circle',{cx:points[0][0],cy:points[0][1],r:mark.width/2,fill:mark.color});
    return element('polyline',{points:points.map(p=>p.join(',')).join(' '),fill:'none',stroke:mark.color,'stroke-width':mark.width,'stroke-linecap':'round','stroke-linejoin':'round'});
  }
  function makeRegion(name,svg,root,model){
    const surface=element('rect',{x:0,y:0,width:'100%',height:'100%',fill:'transparent'}),permanent=element('g',{}),preview=element('g',{});
    svg.append(surface,permanent,preview);
    return {name,svg,root,model,permanent,preview,projected:[]};
  }
  const headerRoot=$('notebookHeader');
  const regions=[
    makeRegion('notes',$('pageInkLayer'),notes,()=>ink.model(notes)),
    makeRegion('header',$('headerInkLayer'),headerRoot,()=>ink.liveHeader(heading,headerRoot))
  ];
  function render(){
    if(!storageReady||!activeSheet())return;
    for(const region of regions){
      const {name,root,svg,permanent,preview}=region;
      const regionMarks=marks().filter(mark=>(mark.region||'notes')===name);
      if(!active&&!regionMarks.length){
        svg.style.width='0px';svg.style.height='0px';region.projected=[];permanent.replaceChildren();preview.replaceChildren();continue;
      }
      const rect=root.getBoundingClientRect(),computed=getComputedStyle(root);
      const layerWidth=Math.max(1,Math.ceil(name==='header'?(root.clientWidth||rect.width):(computed.overflowX==='visible'?Math.max(root.offsetWidth,root.scrollWidth):root.offsetWidth)));
      const layerHeight=Math.max(1,Math.ceil(name==='header'?(root.clientHeight||rect.height):(root.offsetHeight||rect.height)));
      svg.style.width=layerWidth+'px';svg.style.height=layerHeight+'px';
      svg.setAttribute('viewBox','0 0 '+layerWidth+' '+layerHeight);
      region.projected=regionMarks.length?ink.projectModel(region.model(),regionMarks):[];
      paintPermanent(region);
      if(!gesture)preview.replaceChildren();
    }
    controls();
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
    frame=requestAnimationFrame(()=>{frame=0;if(!gesture)render();});
  }
  function load(){
    if(sheet!==activeSheet()){sheet=activeSheet();setActive(false);}
    refresh();
  }
  function clearPage(){
    if(activeSheet()){delete activeSheet().ink;histories.delete(activeSheet());}
    gesture=null;refresh();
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
    to.push(marks());assign(from.pop());
  }
  function point(e,region){
    const r=region.svg.getBoundingClientRect();
    return [Math.min(r.width,Math.max(0,e.clientX-r.left)),Math.min(r.height,Math.max(0,e.clientY-r.top))];
  }
  function pointsFor(g,p){
    if(g.mode==='circle')return ink.ellipse(g.start,p);
    if(g.mode==='line')return [g.start,p];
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
      g.moved=g.item.paths.map(path=>path.map(([x,y])=>[x+g.dx,y+g.dy]));
      g.region.preview.replaceChildren(...g.moved.map(path=>pathElement(path,g.item.mark)));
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
    if(g.mode==='pen'){
      const previous=g.points.at(-1);
      if(Math.hypot(previous[0]-p[0],previous[1]-p[1])>=.7)g.points.push(p);
      // Bound long gestures without stopping them or growing unbounded memory.
      if(g.points.length>ink.MAX_POINTS*2)g.points=g.points.filter((_,i)=>i%2===0||i===g.points.length-1);
    }
    g.region.preview.replaceChildren(pathElement(pointsFor(g,p),g));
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
        const item=candidates.find(item=>ink.hit(item,p,9))||candidates.find(item=>
          (item.mark.kind==='circle'||item.mark.fallback==='circle')&&item.paths.some(path=>{
            const b=ink.box(path);return p[0]>=b.left&&p[0]<=b.right&&p[1]>=b.top&&p[1]<=b.bottom;
          }));
        if(!item){gesture=null;showStatus('Touch a pen stroke, line or circle to move it.');return;}
        gesture.item=item;gesture.bounds=ink.box(item.paths.flat());gesture.removed.add(item.mark);paintPermanent(region);
      }
      svg.setPointerCapture(e.pointerId);drawPreview(p);
    });
    svg.addEventListener('pointermove',e=>{
      if(!gesture||gesture.id!==e.pointerId||gesture.region!==region)return;e.preventDefault();
      const events=gesture.mode==='pen'?(e.getCoalescedEvents?.()||[]):[];
      for(const event of events.length?events:[e])drawPreview(point(event,region));
    });
    function finish(e){
      if(!gesture||gesture.id!==e.pointerId||gesture.region!==region)return;
      if(e.type==='pointerup')drawPreview(point(e,region));
      const g=gesture;gesture=null;region.preview.replaceChildren();
      if(e.type!=='pointerup'||g.sheet!==activeSheet()||!canEdit()){render();return;}
      if(g.mode==='move'){
        if(!g.moved||Math.hypot(g.dx,g.dy)<1){render();return;}
        const mark=g.item.mark, model=region.model();
        const moved=ink.sanitize(g.moved.map(path=>ink.inkMark(model,path,mark.kind,mark.color,mark.width)));
        const next=marks().flatMap(m=>m===mark?moved:[m]);
        if(moved.length===g.moved.length&&next.length<=ink.MAX_MARKS){commit(next);showStatus('Mark moved. Undo is available.');}
        else {render();showStatus('This mark could not be moved.');}
        return;
      }
      if(g.mode==='eraser'){
        if(g.removed.size)commit(marks().filter(m=>!g.removed.has(m)));else render();
        return;
      }
      const points=pointsFor(g,point(e,region)),b=ink.box(points);
      if(g.mode!=='pen'&&Math.max(b.right-b.left,b.bottom-b.top)<3){render();return;}
      if(g.mode==='circle'&&Math.min(b.right-b.left,b.bottom-b.top)<3){render();return;}
      const mark=ink.inkMark(region.model(),points,g.mode,g.color,g.width);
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
  $('pageInkClear').addEventListener('click',()=>{if(!gesture&&marks().length&&canEdit()&&confirm('Remove all pen marks on this page? Your typed notes will stay.'))commit([]);});
  document.addEventListener('keydown',e=>{
    if(!active||e.target.matches?.('input,select,[contenteditable="true"]'))return;
    if(e.key==='Escape'){setActive(false);e.preventDefault();}
    if((e.ctrlKey||e.metaKey)&&['z','y'].includes(e.key.toLowerCase())){e.preventDefault();step(e.key.toLowerCase()==='z'&&!e.shiftKey);}
  });
  // Reposition after edits, wrapping, image loading or horizontal scroll.
  notes.addEventListener('scroll',refresh,{passive:true});
  notesViewport.addEventListener('scroll',refresh,{passive:true});
  headingViewport.addEventListener('scroll',refresh,{passive:true});
  heading.addEventListener('input',refresh);
  heading.addEventListener('scroll',refresh,{passive:true});
  window.addEventListener('resize',refresh,{passive:true});
  if(window.ResizeObserver){const observer=new ResizeObserver(refresh);observer.observe(notes);observer.observe(headerRoot);}
  globalThis.NotebookPageInk={refresh,load,clearPage};
  bootReady.then(()=>{sheet=activeSheet();refresh();});
})();
