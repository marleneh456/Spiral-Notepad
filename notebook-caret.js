/* Straight navy typing caret. This overlay never changes the actual
   selection, document contents, clipboard, or image insertion point. */
(() => {
  'use strict';
  const notes=document.getElementById('notes'),heading=document.getElementById('heading');
  const notesViewport=document.getElementById('notesViewport'),headingViewport=document.getElementById('headingViewport');
  if(!notes||!heading||!notesViewport||!headingViewport||!document.createRange)return;
  const caret=document.createElement('div');
  caret.id='notebook-navy-caret';caret.setAttribute('aria-hidden','true');caret.hidden=true;
  document.body.append(caret);
  const measure=document.createElement('canvas').getContext('2d');
  let frame=0,active=null,composing=false,restartBlink=false,lastGeometry='',mediaEdge=null;
  const px=value=>parseFloat(value)||0;
  function nativeRect(range){
    const valid=b=>b&&Number.isFinite(b.left)&&Number.isFinite(b.top)&&b.height>0&&b.width<=2;
    const rects=[...range.getClientRects()].filter(valid);
    if(rects.length===1)return rects[0];
    if(rects.length>1)return rects.every(r=>Math.abs(r.left-rects[0].left)<.5&&Math.abs(r.top-rects[0].top)<.5)?rects[0]:null;
    const b=range.getBoundingClientRect();return valid(b)?b:null;
  }
  function fontMetrics(style,text='Mg'){
    const size=px(style.fontSize)||18;
    if(!measure)return {height:size*1.15,width:text.length*size*.55};
    measure.font=[style.fontStyle,style.fontWeight,style.fontSize,style.fontFamily].filter(Boolean).join(' ');
    if('letterSpacing' in measure)measure.letterSpacing=style.letterSpacing==='normal'?'0px':style.letterSpacing;
    const m=measure.measureText(text);
    return {height:(m.fontBoundingBoxAscent||size*.82)+(m.fontBoundingBoxDescent||size*.24),width:m.width};
  }
  function lineContentBox(el,style){
    const b=el.getBoundingClientRect();
    return {left:b.left+px(style.borderLeftWidth)+px(style.paddingLeft),right:b.right-px(style.borderRightWidth)-px(style.paddingRight),top:b.top+px(style.borderTopWidth)+px(style.paddingTop),bottom:b.bottom-px(style.borderBottomWidth)-px(style.paddingBottom)};
  }
  function blankLineRect(range){
    // Empty paragraphs sometimes have no collapsed Range rectangle. Measure
    // the real blank BR line instead, without inserting a temporary element.
    let el=range.startContainer.nodeType===1?range.startContainer:range.startContainer.parentElement;
    if(el===notes){
      const next=notes.childNodes[range.startOffset];
      if(next?.nodeType===1&&next.matches('div,p,li,[data-text-alignment]'))el=next;
      else if(notes.textContent.replace(/[\u200b\ufeff]/g,'').trim()||notes.querySelector('img,table,div,p,ul,ol'))return null;
    }
    const line=el===notes?notes:el?.closest('div,p,li,td,th,h1,h2,h3,h4,h5,h6,blockquote,[data-text-alignment]');
    if(!line||!notes.contains(line)||line.textContent.replace(/[\u200b\ufeff]/g,'').trim()||line.querySelector('img,table,ul,ol,div,p')||line.querySelectorAll('br').length>1)return null;
    const cs=getComputedStyle(line),b=lineContentBox(line,cs),step=px(cs.lineHeight)||px(getComputedStyle(notes).lineHeight)||32;
    const fontH=Math.min(step,fontMetrics(cs).height),align=cs.textAlign,rtl=cs.direction==='rtl';
    const x=align==='center'?(b.left+b.right)/2:align==='right'||align==='end'&&!rtl||align==='start'&&rtl?b.right:b.left;
    const top=b.top+(step-fontH)/2;
    return {left:x,right:x,top,bottom:top+fontH,height:fontH,width:0};
  }
  function sameEdgeRange(range,edge){
    return !!range?.collapsed&&!!edge&&notes.contains(edge.media)&&
      range.startContainer===edge.container&&range.startOffset===edge.offset;
  }
  function setMediaEdge(media,range,after,clientY){
    if(!media||!range?.collapsed||!notes.contains(media)||!notes.contains(range.startContainer))return;
    // Preserve the clicked row across harmless keyboard/selection refreshes.
    if(!Number.isFinite(clientY)&&mediaEdge?.media===media&&mediaEdge.after===after&&sameEdgeRange(range,mediaEdge)){refresh(true);return;}
    const b=media.getBoundingClientRect();
    const ratio=Number.isFinite(clientY)&&b.height>0?Math.max(0,Math.min(1,(clientY-b.top)/b.height)):after?1:0;
    mediaEdge={media,after,container:range.startContainer,offset:range.startOffset,ratio};
    refresh(true);
  }
  function mediaEdgeRect(range){
    if(!sameEdgeRange(range,mediaEdge)){mediaEdge=null;return null;}
    const {media,after,ratio}=mediaEdge,b=media.getBoundingClientRect();
    if(b.width<=0||b.height<=0)return null;
    const grid=getComputedStyle(notesViewport),cs=getComputedStyle(notes);
    const step=px(grid.getPropertyValue?.('--row'))||px(cs.lineHeight)||32;
    const offset=px(grid.getPropertyValue?.('--rule-offset'))||5,thickness=px(grid.getPropertyValue?.('--rule-thickness'))||1;
    const origin=notesViewport.getBoundingClientRect().top+(notesViewport.clientTop||0);
    const first=origin+step-offset+thickness;
    const fontH=Math.max(8,Math.min(step-offset,fontMetrics(cs).height));
    // Use the precise ruled row chosen along the object, keeping the entire
    // caret within the vertical span of the object wherever it fits.
    const wanted=b.top+b.height*ratio;
    const min=Math.ceil((b.top+fontH-first)/step);
    const max=Math.floor((b.bottom-first)/step);
    const desired=Math.floor((wanted-origin)/step);
    let bottom=first+Math.max(min,Math.min(max,desired))*step;
    if(min>max)bottom=Math.min(b.bottom,Math.max(b.top+Math.min(fontH,b.height),first+desired*step));
    const height=Math.min(fontH,b.height),top=bottom-height;
    // Leave the complete navy bar + white outline just outside the border.
    const left=after?b.right+4:b.left-4;
    return {left,top,height,width:0,mediaEdge:true};
  }
  function noteCaretRect(selection){
    if(!selection?.rangeCount||!selection.isCollapsed){mediaEdge=null;return null;}
    const range=selection.getRangeAt(0);
    if(!range.collapsed||!notes.contains(range.startContainer)||!notes.contains(range.endContainer)){mediaEdge=null;return null;}
    const visualEdge=mediaEdgeRect(range);if(visualEdge)return visualEdge;
    if(range.startContainer.nodeType===1&&range.startContainer.matches('img,table,tr,tbody,thead,tfoot'))return null;
    const direct=nativeRect(range);
    let at=range.startContainer,off=range.startOffset;
    // Empty text nodes left by Range.insertNode are also image boundaries.
    if(at.nodeType===3&&!at.length){
      off=[...at.parentElement.childNodes].indexOf(at);at=at.parentElement;
    }
    // A browser may leave empty split-text nodes between the image and the
    // caret. These occupy no writing space, so look through them.
    const neighbor=(index,step)=>{
      if(at.nodeType!==1)return null;
      while(index>=0&&index<at.childNodes.length){
        const n=at.childNodes[index];
        if(n.nodeType!==8&&!(n.nodeType===3&&!n.length))return n;
        index+=step;
      }
      return null;
    };
    const preceding=neighbor(off-1,-1),following=neighbor(off,1);
    const image=preceding?.nodeType===1&&preceding.matches('img')?preceding:following?.nodeType===1&&following.matches('img')?following:null;
    if(!image&&direct)return direct;
    // A text endpoint adjacent to the caret is authoritative. The browser's
    // collapsed Range beside an IMG, by contrast, can report the top edge
    // of the picture even when the real typing position is at its bottom.
    if(at.nodeType===1){
      const adjacent=(node,atEnd)=>{
        while(node?.nodeType===1&&!node.matches('br,img,table,div,p,ul,ol,li,[data-text-alignment]'))node=atEnd?node.lastChild:node.firstChild;
        if(node?.nodeType!==3||!node.length)return null;
        const probe=document.createRange();probe.setStart(node,atEnd?node.length:0);probe.collapse(true);return nativeRect(probe);
      };
      const a=adjacent(preceding,true),b=adjacent(following,false);
      if(a&&b&&(Math.abs(a.left-b.left)>1||Math.abs(a.top-b.top)>1))return direct;
      if(a||b)return a||b;
      const style=getComputedStyle(at),fontH=fontMetrics(style).height,step=px(style.lineHeight)||32;
      if(image){
        const cs=getComputedStyle(image),b=image.getBoundingClientRect();
        if(b.width>0&&b.height>0&&cs.position!=='absolute'&&cs.cssFloat!=='left'&&cs.cssFloat!=='right'&&cs.display!=='block'){
          // Measure the true bottom-aligned inline writing line. In
          // particular, never trust a short Range rect at the image's top.
          const rtl=style.direction==='rtl',end=image===preceding;
          const x=end!==rtl?b.right+px(cs.marginRight):b.left-px(cs.marginLeft);
          const baselineBottom=b.bottom+px(cs.marginBottom);
          const top=baselineBottom-step+(step-fontH)/2;
          const line=at.getBoundingClientRect();
          // If the legitimate typing stop wrapped to the next line, retain
          // it instead of shifting the cursor past the right writing edge.
          if(direct&&direct.top>=baselineBottom-3&&direct.left>=line.left&&direct.left<=line.right)return direct;
          if(x>=line.left-.5&&x<=line.right+.5)return {left:x,top,height:fontH,width:0};
        }
      }
      if(following?.nodeType===1&&following.matches('br')){
        const b=following.getBoundingClientRect();
        if(b.height>0){
          const top=b.top+(b.height-fontH)/2;
          return {left:b.left,top,height:fontH,width:0};
        }
      }
    }
    if(direct)return direct;
    return blankLineRect(range);
  }
  function headerCaretRect(){
    if(heading.selectionStart===null||heading.selectionStart!==heading.selectionEnd||heading.readOnly||heading.disabled)return null;
    // The title is a centered native text input. Its exact insertion offset
    // can be measured for ordinary left-to-right text; bidi falls back.
    if(!measure||/[\u0590-\u08ff]/.test(heading.value))return null;
    const cs=getComputedStyle(heading),b=lineContentBox(heading,cs),full=heading.value.replace(/\t/g,'    '),prefix=heading.value.slice(0,heading.selectionStart).replace(/\t/g,'    ');
    const total=fontMetrics(cs,full).width,part=fontMetrics(cs,prefix).width,height=fontMetrics(cs).height;
    const available=b.right-b.left,align=cs.textAlign;
    const base=b.left+Math.max(0,align==='center'?(available-total)/2:align==='right'||align==='end'?available-total:0);
    const x=base+part-heading.scrollLeft,top=(b.top+b.bottom-height)/2;
    return {left:x,right:x,top,bottom:top+height,height,width:0};
  }
  function caretGeometry(rect,field,selection){
    if(!rect||!Number.isFinite(rect.left)||!Number.isFinite(rect.top)||!Number.isFinite(rect.height)||rect.height<4)return null;
    if(rect.mediaEdge)return {x:rect.left,top:rect.top,bottom:rect.top+rect.height,height:rect.height,width:3};
    let height=Math.max(10,rect.height-2),bottom=rect.top+rect.height-1;
    if(field===notes){
      const grid=getComputedStyle(notesViewport);
      const step=px(grid.getPropertyValue?.('--row'))||px(getComputedStyle(notes).lineHeight)||32;
      const offset=px(grid.getPropertyValue?.('--rule-offset'))||5;
      const thickness=px(grid.getPropertyValue?.('--rule-thickness'))||1;
      // The ruled background starts at the scroll viewport, not at an image
      // or at the current paragraph. The CSS and caret share the same grid.
      const origin=notesViewport.getBoundingClientRect().top+(notesViewport.clientTop||0);
      const node=selection?.anchorNode,el=node?.nodeType===1?node:node?.parentElement;
      if(!el?.closest('table')){
        // Identify the actual caret's writing row from its measured center,
        // then always align its lower edge to that row's one-pixel rule.
        // No tolerance-based fallback to the old above/below position.
        const row=Math.max(0,Math.floor((rect.top+rect.height/2-origin)/step));
        const rule=origin+(row+1)*step-offset+thickness;
        // Start at the real native text rectangle, not at rule minus a
        // fixed height. An image must never drag the caret below its letters.
        // In a legacy irregular line, prefer native geometry over a distant
        // rule; the flow-layout correction will align the following rows.
        const distance=rule-rect.top;
        if(distance>=Math.max(8,rect.height*.45)&&distance<=Math.min(step,rect.height*1.5)){
          bottom=rule;height=distance;
        }else{
          height=Math.max(10,Math.min(rect.height,step-offset));
          bottom=rect.top+height;
        }
      }
    }
    return {x:rect.left,top:bottom-height,bottom,height,width:3};
  }
  function inVisibleEditor(g,field,view){
    const a=field.getBoundingClientRect(),b=view.getBoundingClientRect();
    const left=Math.max(a.left,b.left,0),right=Math.min(a.right,b.right,window.innerWidth);
    const top=Math.max(a.top,b.top,0),bottom=Math.min(a.bottom,b.bottom,window.innerHeight);
    if(g.x<left-.5||g.x>right+.5||g.bottom<=top||g.top>=bottom)return false;
    // Preserve the visible part at a scrolled/partly clipped editing edge.
    g.top=Math.max(top,g.top);g.bottom=Math.min(bottom,g.bottom);g.height=g.bottom-g.top;
    return g.height>0;
  }
  function hide(){
    notes.classList.remove('navy-caret-drawn');heading.classList.remove('navy-caret-drawn');active=null;
    caret.hidden=true;lastGeometry='';
  }
  function update(){
    frame=0;
    const field=document.activeElement,workspace=document.querySelector('.workspace');
    if(composing||document.hidden||!document.hasFocus()||workspace?.inert||document.querySelector('dialog[open]')||
       (field!==notes&&field!==heading)||window.matchMedia?.('(forced-colors: active)').matches){hide();return;}
    if(field===notes&&(!notes.isContentEditable||document.getElementById('pageInkToggle')?.getAttribute('aria-pressed')==='true')){hide();return;}
    const selection=field===notes?window.getSelection():null;
    let g;try{const rect=field===notes?noteCaretRect(selection):headerCaretRect();g=caretGeometry(rect,field,selection);}catch{hide();return;}
    const view=field===notes?notesViewport:headingViewport;
    if(!g||!inVisibleEditor(g,field,view)){hide();return;}
    if(active!==field){hide();active=field;}
    const key=[g.x,g.top,g.height,g.width].map(v=>Math.round(v*100)/100).join(',');
    if(key!==lastGeometry){
      caret.style.left=g.x+'px';caret.style.top=g.top+'px';
      caret.style.width=g.width+'px';caret.style.height=g.height+'px';lastGeometry=key;restartBlink=true;
    }
    caret.hidden=false;field.classList.add('navy-caret-drawn');
    if(restartBlink){
      for(const animation of caret.getAnimations?.()||[])animation.currentTime=0;
      restartBlink=false;
    }
  }
  function refresh(blink=false){
    if(blink)restartBlink=true;
    if(!frame)frame=requestAnimationFrame(update);
  }
  document.addEventListener('selectionchange',()=>refresh(true));
  document.addEventListener('focusin',()=>refresh(true));
  document.addEventListener('focusout',()=>{hide();refresh();});
  document.addEventListener('visibilitychange',()=>{if(document.hidden)hide();else refresh();});
  document.addEventListener('pointerdown',e=>{
    if(e.target===heading||notes.contains(e.target))mediaEdge=null;
    if(e.target!==heading&&!notes.contains(e.target))hide();
    refresh(true);
  },true);
  document.addEventListener('pointerup',()=>refresh(true),true);
  notes.addEventListener('load',e=>{if(e.target?.matches?.('img'))refresh(true);},true);
  for(const field of [notes,heading]){
    field.addEventListener('input',()=>{mediaEdge=null;refresh(true);});
    field.addEventListener('keyup',()=>refresh(true));
    field.addEventListener('compositionstart',()=>{composing=true;hide();});
    field.addEventListener('compositionend',()=>{composing=false;refresh(true);});
  }
  window.addEventListener('blur',hide);
  window.addEventListener('focus',()=>refresh(true));
  window.addEventListener('resize',()=>refresh());
  window.addEventListener('scroll',()=>refresh(),{capture:true,passive:true});
  window.visualViewport?.addEventListener('resize',()=>refresh(),{passive:true});
  window.visualViewport?.addEventListener('scroll',()=>refresh(),{passive:true});
  if(window.ResizeObserver){const observer=new ResizeObserver(()=>refresh());observer.observe(notes);observer.observe(heading);observer.observe(notesViewport);observer.observe(headingViewport);}
  if(document.fonts)document.fonts.ready.then(()=>refresh());
  globalThis.NotebookCaret={refresh:()=>refresh(),setMediaEdge};
  refresh();
})();
