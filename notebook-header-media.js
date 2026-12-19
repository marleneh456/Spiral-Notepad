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
    $('headerMediaLayer').value=item.layer||'behind';position.value=item.position;size.max=item.position==='below'?100:40;size.value=item.size;
    $('headerMediaSizeValue').textContent=item.size+'%';
    $('editHeaderDrawing').hidden=!drawing(item);
  }
  const isNext=position=>position==='next'||position==='next-left';
  function headerNextSlot(anchor,size,position='next'){
    const box=root.getBoundingClientRect(),field=heading.getBoundingClientRect(),view=$('headingViewport').getBoundingClientRect();
    if(!box.width||!field.width||!view.width)return null;
    const text=heading.value||'',at=Math.max(0,Math.min(text.length,Number.isInteger(anchor)?anchor:text.length));
    const cs=getComputedStyle(heading),ctx=document.createElement('canvas').getContext('2d');if(!ctx)return null;
    ctx.font=[cs.fontStyle,cs.fontWeight,cs.fontSize,cs.fontFamily].join(' ');
    const measure=part=>ctx.measureText(part).width;
    const textLeft=field.left+(field.width-measure(text))/2-(heading.scrollLeft||0);
    const caret=textLeft+measure(text.slice(0,at));
    if(caret<view.left-1||caret>view.right+1)return null;
    if(position==='next-left'){
      const end=caret-box.left-4,prior=text.slice(0,at).trimEnd().length;
      let start=prior===0?4:textLeft+measure(text.slice(0,prior))-box.left+2;
      if(!groups.left.hidden)start=Math.max(start,groups.left.getBoundingClientRect().right-box.left+2);
      const w=Math.min(box.width*size/100,end-start);
      return w>=12?{x:end-w,w}:null;
    }
    const x=caret-box.left+4;
    const next=text.slice(at).search(/\S/u);
    let end=next<0?box.width-4:textLeft+measure(text.slice(0,at+next))-box.left-2;
    if(!groups.right.hidden){const side=groups.right.getBoundingClientRect();end=Math.min(end,side.left-box.left-2);}
    const w=Math.min(box.width*size/100,end-x);
    return w>=12?{x,w}:null;
  }
  function fitNext(){
    const used=[];
    for(const img of groups.next.querySelectorAll('img')){
      const item=list()[Number(img.dataset.headerMedia)];
      const slot=headerNextSlot(item.anchor,item.size,item.position);
      if(slot&&!used.some(r=>r.x<slot.x+slot.w&&slot.x<r.x+r.w)){
        used.push(slot);img.style.left=slot.x+'px';img.style.right='auto';img.style.width=slot.w+'px';img.style.zIndex=item.layer==='front'?'2':'0';
      }else{
        // On a smaller screen, keep the artwork reachable behind the title
        // without shifting the title or changing its saved cursor anchor.
        img.style.left=item.position==='next-left'?'4px':'auto';img.style.right=item.position==='next-left'?'auto':'4px';img.style.width=Math.min(40,item.size)+'%';img.style.zIndex='0';
      }
    }
  }
  function fitSides(){
    const items=list();if(!items.length)return;
    const box=root.getBoundingClientRect(),field=heading.getBoundingClientRect(),view=$('headingViewport').getBoundingClientRect();
    if(!box.width||!field.width||!view.width)return;
    const cs=getComputedStyle(heading),ctx=document.createElement('canvas').getContext('2d');
    if(!ctx)return;
    ctx.font=[cs.fontStyle,cs.fontWeight,cs.fontSize,cs.fontFamily].join(' ');
    const textWidth=ctx.measureText(heading.value||'').width;
    const textLeft=Math.max(view.left,field.left+(field.width-textWidth)/2);
    const textRight=Math.min(view.right,field.left+(field.width+textWidth)/2);
    const gaps={left:Math.max(0,textLeft-box.left-10),right:Math.max(0,box.right-textRight-10)};
    for(const side of ['left','right']){
      const widths=items.filter(item=>item.position===side).map(item=>item.size);
      if(!widths.length)continue;
      const requested=box.width*Math.max(...widths)/100;
      groups[side].style.width=Math.max(1,Math.min(requested,gaps[side]))+'px';
    }
    fitNext();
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
        img.src=item.src;img.alt=item.alt;img.draggable=false;img.tabIndex=0;img.dataset.headerMedia=String(i);img.dataset.headerMediaLayer=item.layer||'behind';
        img.style.width=(where==='below'||where==='next'?item.size:item.size/max*100)+'%';
        // Absolute image loading does not remeasure the header or table rows.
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
    items.forEach((item,i)=>picker.add(new Option((drawing(item)?'Drawing':item.alt||'Image')+' — '+(item.position==='next'?'Next to text — Right':item.position==='next-left'?'Next to text — Left':item.position)+' ('+(i+1)+')',String(i))));
    select(selected);fitSides();
  }
  function load(){selected=-1;message('');render();}
  function assign(next,index){
    if(!editable())return false;
    if(next.length)activeSheet().headerMedia=next;else delete activeSheet().headerMedia;
    selected=index;render();artworkChanged();return true;
  }
  function add(src,alt='Header image',position='right',size=25,layer='behind',anchor=heading.selectionEnd??(heading.value||'').length){
    if(!editable())return false;
    if(list().length>=24){message('The header has reached its 24-item limit. Remove an item first.');return false;}
    const item=sanitizeHeaderMedia([{src,alt,position,size,layer,anchor}])[0];
    if(isNext(position)){
      const slot=headerNextSlot(anchor,size,position);
      if(!slot||list().some(item=>{if(!isNext(item.position))return false;const a=headerNextSlot(item.anchor,item.size,item.position);return a&&a.x<slot.x+slot.w&&slot.x<a.x+a.w;})){message('No blank space on that side of the selected header text. Choose another position.');return false;}
    }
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
    if(next){if(isNext(next.position)&&!headerNextSlot(next.anchor,next.size,next.position)){select(selected);message('Not enough space on that side of the selected header text.');return;}assign(list().map((item,i)=>i===selected?next:item),selected);}
  }
  function clear(){if(activeSheet())delete activeSheet().headerMedia;load();}
  function remove(){
    if(!list()[selected]||!editable())return;
    if(confirm('Remove this item from the header?')){assign(list().filter((_,i)=>i!==selected),-1);message('Header item removed.');}
  }
  function copy(){
    const entry=list()[selected];if(!entry||!editable())return;
    const img=document.createElement('img');img.src=entry.src;img.alt=entry.alt;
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
    return !!img&&add(img.getAttribute('src'),img.alt||'Header image');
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
  position.addEventListener('change',()=>update({position:position.value,...(isNext(position.value)?{anchor:position.value==='next-left'?heading.selectionStart??0:heading.selectionEnd??(heading.value||'').length}:{})}));
  $('headerMediaLayer').addEventListener('change',()=>update({layer:$('headerMediaLayer').value}));
  size.addEventListener('input',()=>{$('headerMediaSizeValue').textContent=size.value+'%';});
  size.addEventListener('change',()=>update({size:Number(size.value)}));
  $('copyHeaderMedia').addEventListener('click',copy);
  $('removeHeaderMedia').addEventListener('click',remove);
  heading.addEventListener('paste',pasteEvent);
  $('headingViewport').addEventListener('scroll',fitSides,{passive:true});
  root.addEventListener('paste',e=>{if(e.target!==heading)pasteEvent(e);});
  globalThis.NotebookHeaderMedia={load,clear,add,replace,pastePayload,pasteButton,fitSides,selected:()=>list()[selected],drawing};
  bootReady.then(()=>{load();layout();});
})();
