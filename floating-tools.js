/* Move and resize each existing notebook tool section without duplicating
   editor controls or touching notes/storage. */
(function(){
'use strict';
const pad=8, minW=184,minH=112;
const finite=(v,f)=>Number.isFinite(v)?v:f;
const clamp=(v,lo,hi)=>Math.max(lo,Math.min(v,Math.max(lo,hi)));
function fitRect(rect,view){
 const margin=Math.min(pad,Math.max(0,(Math.min(view.w,view.h)-20)/4));
 const availableW=Math.max(1,view.w-margin*2),availableH=Math.max(1,view.h-margin*2);
 const w=clamp(finite(rect.w,280),Math.min(minW,availableW),availableW);
 const h=clamp(finite(rect.h,260),Math.min(minH,availableH),availableH);
 return {x:clamp(finite(rect.x,view.x+margin),view.x+margin,view.x+view.w-margin-w),
         y:clamp(finite(rect.y,view.y+margin),view.y+margin,view.y+view.h-margin-h),w,h};
}
function resizeRect(rect,dx,dy,view){
 // Keep the top-left corner fixed while resizing. The maximum dimension
 // is limited by the remaining usable viewport, not by the document.
 const base=fitRect(rect,view),maxW=Math.max(1,view.x+view.w-pad-base.x),maxH=Math.max(1,view.y+view.h-pad-base.y);
 return fitRect({...base,w:clamp(base.w+dx,Math.min(minW,maxW),maxW),h:clamp(base.h+dy,Math.min(minH,maxH),maxH)},view);
}
function initialRect(meta,view,order){
 const compact=view.w<760,offset=(order%4)*18;
 const w=Math.min(meta.width||282,view.w-2*pad);
 const h=Math.min(meta.height||300,Math.max(minH,view.h*(compact?.57:.78)));
 const x=compact?view.x+view.w-w-pad-offset/2:meta.side==='left'?view.x+pad+offset:view.x+view.w-w-pad-offset;
 const y=compact?view.y+view.h-h-pad-offset/2:view.y+66+offset;
 return fitRect({x,y,w,h},view);
}
if(typeof module!=='undefined'&&module.exports){module.exports={fitRect,resizeRect,initialRect};return;}
const workspace=document.querySelector('.workspace'),toolbox=workspace?.querySelector('.toolbox');
if(!workspace||!toolbox||toolbox.classList.contains('floating-toolbox'))return;
const meta=[
 {key:'sync',name:'Synchronization',height:184,side:'left'},
 {key:'notepads',name:'Notepads',height:365,side:'left'},
 {key:'text-style',name:'Text style',height:450},
 {key:'alignment',name:'Text alignment',height:215},
 {key:'tabs',name:'Notebook tabs',height:240,side:'left'},
 {key:'pages',name:'Notebook pages',height:184,side:'left'},
 {key:'lists',name:'Lists and indentation',height:310},
 {key:'header-media',name:'Header images and drawings',height:385},
 {key:'drawing',name:'Drawing',height:260},
 {key:'insert',name:'Insert',height:470,width:302},
 {key:'notes',name:'Notes',height:280,side:'left'},
 {key:'annotation',name:'Annotation tools',height:350,side:'left'}
];
const sections=[...toolbox.children].filter(node=>node.classList.contains('tool-section'));
const annotation=document.getElementById('pageInkToolbar');if(annotation)sections.push(annotation);
const mobile=/iPhone|iPad|iPod|Android/i.test(navigator.userAgent||'')||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1)||matchMedia('(pointer:coarse)').matches;
const key='spiral-notepad:floating-tools:v1:'+(mobile?'touch':'mouse');
let stored={};
try{const value=JSON.parse(localStorage.getItem(key)||'{}');if(value&&typeof value==='object')stored=value;}catch{}
const entries=new Map(),stack=[];
let gesture=null,viewportFrame=0,lastTouchAt=0,lastTouchPoint=null;
function view(){
 const v=window.visualViewport;
 return {x:finite(v?.offsetLeft,0),y:finite(v?.offsetTop,0),
         w:Math.max(1,finite(v?.width,document.documentElement.clientWidth||innerWidth)),
         h:Math.max(1,finite(v?.height,document.documentElement.clientHeight||innerHeight))};
}
function el(tag,cls,text){const node=document.createElement(tag);if(cls)node.className=cls;if(text!==undefined)node.textContent=text;return node;}
function btn(cls,text,label){const b=el('button',cls,text);b.type='button';if(label)b.setAttribute('aria-label',label);return b;}
function save(){
 const panels={};for(const [id,item] of entries){if(item.rect)panels[id]={rect:{...item.rect},open:!item.panel.hidden};}
 try{localStorage.setItem(key,JSON.stringify({panels,stack:stack.slice()}));}catch{}
}
function position(item,rect){
 const r=fitRect(rect||initialRect(item.meta,view(),stack.length),view());item.drawn=r;
 Object.assign(item.panel.style,{left:r.x+'px',top:r.y+'px',width:r.w+'px',height:r.h+'px',transform:''});
}
function raise(item){
 const i=stack.indexOf(item.meta.key);if(i>=0)stack.splice(i,1);stack.push(item.meta.key);
 stack.forEach((id,j)=>{const entry=entries.get(id);if(entry)entry.panel.style.zIndex=String(j+1);});
}
function setOpen(item,value,focus=false){
 if(!value&&gesture?.item===item)endGesture();
 item.panel.hidden=!value;
 item.launch.setAttribute('aria-pressed',String(value));
 if(value){
  if(!item.rect)item.rect=initialRect(item.meta,view(),stack.length);
  position(item,item.rect);raise(item);
  if(focus)item.drag.focus({preventScroll:true});
 }else{
  if(item.meta.key==='annotation'){
   const toggle=document.getElementById('pageInkToggle');if(toggle?.getAttribute('aria-pressed')==='true'&&!toggle.disabled)toggle.click();
  }
  const i=stack.indexOf(item.meta.key);if(i>=0)stack.splice(i,1);
 }
 save();
}
function setMenu(open){
 menu.hidden=!open;launcher.setAttribute('aria-expanded',String(open));
 if(open)positionDock();
}
function positionDock(){
 const v=view();dock.style.left=(v.x+pad)+'px';dock.style.top=(v.y+pad)+'px';
 menu.style.maxHeight=Math.max(48,v.h-65)+'px';menu.style.width=Math.max(1,Math.min(320,v.w-2*pad))+'px';
}
const dock=el('div','floating-tools-dock');
const launcher=btn('floating-tools-toggle','Tools','Open notebook tool sections');
const icon=el('span','floating-tool-icon','☷');icon.setAttribute('aria-hidden','true');launcher.prepend(icon);
launcher.setAttribute('aria-expanded','false');launcher.setAttribute('aria-controls','floatingToolsMenu');
const menu=el('div','floating-tools-menu');menu.id='floatingToolsMenu';menu.hidden=true;menu.setAttribute('aria-label','Notebook tool sections');
const menuTitle=el('div','floating-tools-menu-title');menuTitle.append(el('strong','','Tool sections'));
const menuClose=btn('','×','Close tools menu');menuTitle.append(menuClose);
const list=el('div','floating-tools-menu-list'),actions=el('div','floating-tools-menu-actions');
const closeAll=btn('','Hide all'),reset=btn('','Reset positions');
actions.append(closeAll,reset);menu.append(menuTitle,list,actions);dock.append(launcher,menu);toolbox.append(dock);
launcher.addEventListener('click',()=>setMenu(menu.hidden));
menuClose.addEventListener('click',()=>setMenu(false));
closeAll.addEventListener('click',()=>{for(const item of entries.values())if(!item.panel.hidden)setOpen(item,false);setMenu(false);});
reset.addEventListener('click',()=>{
 endGesture();let order=0;for(const item of entries.values()){item.rect=initialRect(item.meta,view(),order++);if(!item.panel.hidden)position(item,item.rect);}save();
});
// A native touch path supports Safari even if pointer capture is lost.
// Pointer events continue to support mouse, pen and pointer-only touch.
const stopDefault=e=>{if(e?.cancelable!==false)e?.preventDefault?.();};
const point=e=>({x:finite(e.clientX,0),y:finite(e.clientY,0)});
const touchById=(list,id)=>Array.from(list||[]).find(t=>t.identifier===id);
function startGesture(item,mode,handle,p,input,pointerId=null,touchId=null,pointerType='touch'){
 // A missing release event must never block the next drag.
 if(gesture)endGesture();
 raise(item);
 const r=fitRect(item.drawn||item.rect||initialRect(item.meta,view(),0),view());
 position(item,r);
 gesture={item,mode,handle,input,pointerType,pointerId,touchId,current:r,anchor:r,
          appliedX:p.x,appliedY:p.y,lastX:p.x,lastY:p.y,startedAt:Date.now(),framePending:false,frameId:0};
 item.panel.dataset.gesture=mode;
 return gesture;
}
function beginPointer(e,item,mode){
 if(e.isPrimary===false||(e.pointerType==='mouse'&&e.button!==0))return;
 // Avoid the compatibility mouse event that some mobile browsers emit
 // after a touch contact has already finished.
 if(e.pointerType==='mouse'&&(e.sourceCapabilities?.firesTouchEvents||(lastTouchPoint&&Date.now()-lastTouchAt<650&&Math.hypot(e.clientX-lastTouchPoint.x,e.clientY-lastTouchPoint.y)<24)))return;
 stopDefault(e);e.stopPropagation();
 const handle=e.currentTarget,p=point(e);
 if(e.pointerType==='touch'){
  lastTouchAt=Date.now();lastTouchPoint=p;
  // Some engines send touchstart before pointerdown.
  if(gesture?.input==='touch'&&gesture.handle===handle&&gesture.pointerId===null&&Date.now()-gesture.startedAt<120&&Math.hypot(p.x-gesture.lastX,p.y-gesture.lastY)<24){
   gesture.pointerId=e.pointerId;return;
  }
 }
 const g=startGesture(item,mode,handle,p,'pointer',e.pointerId,null,e.pointerType||'mouse');
 try{handle.setPointerCapture(e.pointerId);}catch{}
}
function beginTouch(e,item,mode){
 lastTouchAt=Date.now();
 if(e.touches?.length!==1){endGesture();return;}
 const t=e.changedTouches?.[0]||e.touches[0];if(!t)return;
 stopDefault(e);e.stopPropagation();
 const handle=e.currentTarget,p=point(t);lastTouchPoint=p;
 if(gesture?.input==='pointer'&&gesture.pointerType==='touch'&&gesture.handle===handle){
  // Native touch events retain their original target even when the finger
  // moves off a handle. Promote without restarting the current movement.
  gesture.input='touch';gesture.touchId=t.identifier;return;
 }
 startGesture(item,mode,handle,p,'touch',null,t.identifier);
}
function paintGesture(g){
 if(!g||gesture!==g)return;
 const dx=g.lastX-g.appliedX,dy=g.lastY-g.appliedY,v=view();
 // Use incremental deltas so moving back from a viewport edge reacts
 // immediately instead of feeling stuck until the original drag catches up.
 const r=g.mode==='move'?fitRect({...g.current,x:g.current.x+dx,y:g.current.y+dy},v):resizeRect(g.current,dx,dy,v);
 g.current=r;g.appliedX=g.lastX;g.appliedY=g.lastY;g.item.drawn=r;g.item.rect=r;
 if(g.mode==='move'&&r.w===g.anchor.w&&r.h===g.anchor.h){
  // Composited translation avoids re-laying out a large notebook every
  // time a touchmove arrives. Commit actual coordinates on release.
  g.item.panel.style.transform='translate3d('+(r.x-g.anchor.x)+'px,'+(r.y-g.anchor.y)+'px,0)';
 }else{position(g.item,r);g.anchor=r;}
}
function queuePoint(g,p){
 if(!g||gesture!==g||!Number.isFinite(p.x)||!Number.isFinite(p.y))return;
 g.lastX=p.x;g.lastY=p.y;
 if(g.framePending)return;
 g.framePending=true;
 g.frameId=requestAnimationFrame(()=>{g.framePending=false;g.frameId=0;if(gesture===g)paintGesture(g);});
}
function endGesture(p=null){
 const g=gesture;if(!g)return;
 if(p&&Number.isFinite(p.x)&&Number.isFinite(p.y)){g.lastX=p.x;g.lastY=p.y;}
 if(g.framePending&&g.frameId&&typeof cancelAnimationFrame==='function')cancelAnimationFrame(g.frameId);
 g.framePending=false;g.frameId=0;paintGesture(g);
 // Clear before releasing capture: lostpointercapture can be dispatched
 // during release and must not finalize a later gesture.
 gesture=null;delete g.item.panel.dataset.gesture;
 g.item.rect={...g.current};position(g.item,g.current);
 try{if(g.pointerId!==null&&g.handle.hasPointerCapture(g.pointerId))g.handle.releasePointerCapture(g.pointerId);}catch{}
 if(g.pointerType==='touch'||g.input==='touch'){lastTouchAt=Date.now();lastTouchPoint={x:g.lastX,y:g.lastY};}
 save();
}
function movePointer(e){
 const g=gesture;if(!g||g.pointerId!==e.pointerId)return;
 if(g.pointerType==='mouse'&&e.buttons===0){endGesture();return;}
 stopDefault(e);queuePoint(g,point(e));
}
function endPointer(e){
 const g=gesture;if(!g||g.pointerId!==e.pointerId)return;
 if(e.type==='lostpointercapture'){
  if(e.target!==g.handle)return;
  try{if(g.handle.hasPointerCapture(e.pointerId))return;}catch{}
  // Native touch remains tracked even if Safari drops pointer capture.
  if(g.input==='touch'){g.pointerId=null;return;}
  endGesture();return;
 }
 if(g.input==='touch'&&e.type==='pointercancel'){g.pointerId=null;return;}
 // Either pointerup or touchend can finish a contact. Don't require both.
 endGesture(e.type==='pointerup'?point(e):null);
}
function moveTouch(e){
 const g=gesture;if(!g||g.input!=='touch')return;
 if(e.touches?.length>1){endGesture();return;}
 const t=touchById(e.touches,g.touchId)||touchById(e.changedTouches,g.touchId);
 if(!t){endGesture();return;}
 stopDefault(e);queuePoint(g,point(t));
}
function endTouch(e){
 const g=gesture;if(!g||g.input!=='touch')return;
 const t=touchById(e.changedTouches,g.touchId);
 if(e.type==='touchcancel'||t||!touchById(e.touches,g.touchId)){
  stopDefault(e);endGesture(t&&e.type==='touchend'?point(t):null);
 }
}
// Capture on the window, not just the grip, so a finger that leaves the
// small handle still moves the panel and reliably ends the gesture.
window.addEventListener('pointermove',movePointer,{passive:false,capture:true});
window.addEventListener('pointerup',endPointer,true);
window.addEventListener('pointercancel',endPointer,true);
window.addEventListener('touchmove',moveTouch,{passive:false,capture:true});
window.addEventListener('touchend',endTouch,{passive:false,capture:true});
window.addEventListener('touchcancel',endTouch,{passive:false,capture:true});
// Recover on interruption by navigation, app switching, orientation change
// or a new contact. A new gesture is never refused because of stale state.
window.addEventListener('blur',()=>endGesture());
window.addEventListener('pagehide',()=>endGesture());
window.addEventListener('orientationchange',()=>endGesture());
document.addEventListener('visibilitychange',()=>{if(document.hidden)endGesture();});
document.addEventListener('touchstart',e=>{if(gesture&&e.touches?.length>1)endGesture();},{capture:true,passive:true});
document.addEventListener('pointerdown',e=>{
 if(!gesture)return;
 if(e.pointerType==='touch'&&e.isPrimary===false){endGesture();return;}
 const g=gesture;
 if(g.input==='touch'&&g.pointerId===null&&e.pointerType==='touch'&&g.handle.contains(e.target)&&Date.now()-g.startedAt<120&&Math.hypot(e.clientX-g.lastX,e.clientY-g.lastY)<24)return;
 // Every fresh primary down is an opportunity to release a stale drag.
 if(e.isPrimary!==false)endGesture();
},true);
globalThis.NotebookToolPanels={isDragging:()=>!!gesture};
function keyboard(e,item,mode){
 if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key))return;
 e.preventDefault();e.stopImmediatePropagation();endGesture();raise(item);
 const step=e.shiftKey?36:12,dx=e.key==='ArrowLeft'?-step:e.key==='ArrowRight'?step:0,dy=e.key==='ArrowUp'?-step:e.key==='ArrowDown'?step:0;
 const current=item.drawn||item.rect||initialRect(item.meta,view(),0);
 item.rect=mode==='move'?fitRect({...current,x:current.x+dx,y:current.y+dy},view()):resizeRect(current,dx,dy,view());
 position(item,item.rect);save();
}
sections.forEach((section,index)=>{
 const conf=section===annotation?meta[11]:meta[index]||{key:'tools-'+index,name:section.querySelector('h3,h2')?.textContent||'Tools',height:280};
 const panel=el('section','floating-tool-panel');panel.id='floating-tool-'+conf.key;panel.hidden=true;panel.setAttribute('role','region');panel.setAttribute('aria-label',conf.name+' toolbox');
 const bar=el('div','floating-tool-bar');
 const drag=btn('floating-tool-drag','', 'Move '+conf.name+' toolbox (arrow keys to move)');
 const grip=el('span','floating-tool-grip');grip.setAttribute('aria-hidden','true');drag.append(grip,el('span','floating-tool-title',conf.name));
 drag.title='Drag to move • arrow keys to move';drag.draggable=false;drag.addEventListener('contextmenu',stopDefault);
 const close=btn('floating-tool-close','×','Hide '+conf.name+' toolbox');close.title='Hide toolbox';
 bar.append(drag,close);
 const body=el('div','floating-tool-body');body.append(section);
 const footer=el('div','floating-tool-footer'),resize=btn('floating-tool-resize','','Resize '+conf.name+' toolbox (arrow keys to resize)');resize.title='Drag to resize • arrow keys to resize';resize.draggable=false;resize.addEventListener('contextmenu',stopDefault);footer.append(resize);
 panel.append(bar,body,footer);toolbox.append(panel);
 const launch=btn('',conf.name,'Show or hide '+conf.name+' toolbox');launch.setAttribute('aria-controls',panel.id);launch.setAttribute('aria-pressed','false');list.append(launch);
 const saved=stored.panels?.[conf.key],valid=saved?.rect&&['x','y','w','h'].every(k=>Number.isFinite(saved.rect[k]));
 const item={meta:conf,panel,drag,resize,launch,rect:valid?{...saved.rect}:null,drawn:null};
 entries.set(conf.key,item);
 launch.addEventListener('click',e=>{const opening=panel.hidden;setOpen(item,opening,opening&&e.detail===0);setMenu(false);});
 close.addEventListener('click',e=>{setOpen(item,false);if(e.detail===0)launcher.focus({preventScroll:true});});
 panel.addEventListener('pointerdown',()=>raise(item),true);
 drag.addEventListener('pointerdown',e=>beginPointer(e,item,'move'));resize.addEventListener('pointerdown',e=>beginPointer(e,item,'resize'));
 drag.addEventListener('touchstart',e=>beginTouch(e,item,'move'),{passive:false});
 resize.addEventListener('touchstart',e=>beginTouch(e,item,'resize'),{passive:false});
 drag.addEventListener('lostpointercapture',endPointer);resize.addEventListener('lostpointercapture',endPointer);
 drag.addEventListener('keydown',e=>keyboard(e,item,'move'));resize.addEventListener('keydown',e=>keyboard(e,item,'resize'));
 panel.addEventListener('keydown',e=>{if(e.key==='Escape'&&(e.target===drag||e.target===resize||e.target===close)){e.preventDefault();e.stopImmediatePropagation();setOpen(item,false);launcher.focus({preventScroll:true});}});
});
toolbox.classList.add('floating-toolbox');workspace.classList.add('floating-tools-ready');
positionDock();
for(const id of Array.isArray(stored.stack)?stored.stack:[]){
 const item=entries.get(id);if(item&&stored.panels?.[id]?.open)setOpen(item,true);
}
for(const [id,item] of entries)if(stored.panels?.[id]?.open&&item.panel.hidden)setOpen(item,true);
document.addEventListener('pointerdown',e=>{if(!menu.hidden&&!dock.contains(e.target))setMenu(false);},true);
dock.addEventListener('keydown',e=>{if(e.key==='Escape'&&!menu.hidden){e.preventDefault();e.stopPropagation();setMenu(false);launcher.focus({preventScroll:true});}});
function viewportChanged(){
 if(viewportFrame)return;viewportFrame=requestAnimationFrame(()=>{
  viewportFrame=0;positionDock();
  for(const item of entries.values())if(!item.panel.hidden){
   if(gesture?.item===item){
    // Safari's address bar and visual viewport can change mid-drag.
    // Commit the current visual position, then continue from the last
    // finger coordinates without snapping back to the old saved rectangle.
    const g=gesture;paintGesture(g);position(item,g.current);g.anchor=g.current;
   }else position(item,item.rect);
  }
 });
}
window.addEventListener('resize',viewportChanged,{passive:true});
window.visualViewport?.addEventListener('resize',viewportChanged,{passive:true});
window.visualViewport?.addEventListener('scroll',viewportChanged,{passive:true});
})();
