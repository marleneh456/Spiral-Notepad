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
let gesture=null,viewportFrame=0;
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
 Object.assign(item.panel.style,{left:r.x+'px',top:r.y+'px',width:r.w+'px',height:r.h+'px'});
}
function raise(item){
 const i=stack.indexOf(item.meta.key);if(i>=0)stack.splice(i,1);stack.push(item.meta.key);
 stack.forEach((id,j)=>{const entry=entries.get(id);if(entry)entry.panel.style.zIndex=String(j+1);});
}
function setOpen(item,value,focus=false){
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
 let order=0;for(const item of entries.values()){item.rect=initialRect(item.meta,view(),order++);if(!item.panel.hidden)position(item,item.rect);}save();
});
function begin(e,item,mode){
 if(gesture||!e.isPrimary||(e.pointerType==='mouse'&&e.button!==0))return;
 e.preventDefault();e.stopPropagation();raise(item);
 const handle=e.currentTarget,base=item.drawn||fitRect(item.rect,view());
 gesture={item,mode,handle,pointerId:e.pointerId,x:e.clientX,y:e.clientY,base};item.panel.dataset.gesture=mode;
 try{handle.setPointerCapture(e.pointerId);}catch{}
}
function move(e){
 if(!gesture||e.pointerId!==gesture.pointerId)return;
 e.preventDefault();const g=gesture,dx=e.clientX-g.x,dy=e.clientY-g.y,v=view();
 const r=g.mode==='move'?fitRect({...g.base,x:g.base.x+dx,y:g.base.y+dy},v):resizeRect(g.base,dx,dy,v);
 g.item.rect=r;position(g.item,r);
}
function finish(e){
 if(!gesture||e.pointerId!==gesture.pointerId)return;
 const g=gesture;gesture=null;delete g.item.panel.dataset.gesture;
 try{if(g.handle.hasPointerCapture(e.pointerId))g.handle.releasePointerCapture(e.pointerId);}catch{}
 save();
}
window.addEventListener('pointermove',move,{passive:false,capture:true});
window.addEventListener('pointerup',finish,true);
window.addEventListener('pointercancel',finish,true);
function keyboard(e,item,mode){
 if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key))return;
 e.preventDefault();e.stopImmediatePropagation();raise(item);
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
 drag.title='Drag to move • arrow keys to move';
 const close=btn('floating-tool-close','×','Hide '+conf.name+' toolbox');close.title='Hide toolbox';
 bar.append(drag,close);
 const body=el('div','floating-tool-body');body.append(section);
 const footer=el('div','floating-tool-footer'),resize=btn('floating-tool-resize','','Resize '+conf.name+' toolbox (arrow keys to resize)');resize.title='Drag to resize • arrow keys to resize';footer.append(resize);
 panel.append(bar,body,footer);toolbox.append(panel);
 const launch=btn('',conf.name,'Show or hide '+conf.name+' toolbox');launch.setAttribute('aria-controls',panel.id);launch.setAttribute('aria-pressed','false');list.append(launch);
 const saved=stored.panels?.[conf.key],valid=saved?.rect&&['x','y','w','h'].every(k=>Number.isFinite(saved.rect[k]));
 const item={meta:conf,panel,drag,resize,launch,rect:valid?{...saved.rect}:null,drawn:null};
 entries.set(conf.key,item);
 launch.addEventListener('click',e=>{const opening=panel.hidden;setOpen(item,opening,opening&&e.detail===0);setMenu(false);});
 close.addEventListener('click',e=>{setOpen(item,false);if(e.detail===0)launcher.focus({preventScroll:true});});
 panel.addEventListener('pointerdown',()=>raise(item),true);
 drag.addEventListener('pointerdown',e=>begin(e,item,'move'));resize.addEventListener('pointerdown',e=>begin(e,item,'resize'));
 drag.addEventListener('lostpointercapture',finish);resize.addEventListener('lostpointercapture',finish);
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
 if(viewportFrame)return;viewportFrame=requestAnimationFrame(()=>{viewportFrame=0;positionDock();for(const item of entries.values())if(!item.panel.hidden)position(item,item.rect);});
}
window.addEventListener('resize',viewportChanged,{passive:true});
window.visualViewport?.addEventListener('resize',viewportChanged,{passive:true});
window.visualViewport?.addEventListener('scroll',viewportChanged,{passive:true});
})();
