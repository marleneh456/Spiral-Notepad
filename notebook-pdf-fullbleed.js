/* Local PDF writer and PDF.js reader. No external services or uploads. */
(function(){
'use strict';
const encoder=new TextEncoder(), attachmentName='spiral-notepad-page.json';
function bytes(s){return encoder.encode(s);}
function jpegBytes(canvas){const data=atob(canvas.toDataURL('image/jpeg',.96).split(',')[1]);return Uint8Array.from(data,c=>c.charCodeAt(0));}
function makePDF(images, source){
  const chunks=[], offsets=[0];let length=0, id=0;
  function add(v){const b=typeof v==='string'?bytes(v):v;chunks.push(b);length+=b.length;}
  function object(n, parts){offsets[n]=length;add(n+' 0 obj\n');for(const p of parts)add(p);add('\nendobj\n');id=Math.max(id,n);}
  function stream(n, dict, data){object(n,['<< '+dict+' /Length '+data.length+' >>\nstream\n',data,'\nendstream']);}
  add('%PDF-1.7\n');add(new Uint8Array([37,226,227,207,211,10]));
  const pageIds=images.map((_,i)=>5+i*3);
  object(1,['<< /Type /Catalog /Pages 2 0 R /Names << /EmbeddedFiles << /Names [('+attachmentName+') 4 0 R] >> >> /AF [4 0 R] >>']);
  object(2,['<< /Type /Pages /Count '+images.length+' /Kids ['+pageIds.map(n=>n+' 0 R').join(' ')+'] >>']);
  stream(3,'/Type /EmbeddedFile /Subtype /application#2Fjson',bytes(JSON.stringify(source)));
  object(4,['<< /Type /Filespec /F ('+attachmentName+') /UF ('+attachmentName+') /AFRelationship /Data /Desc (Editable Spiral Notepad page) /EF << /F 3 0 R /UF 3 0 R >> >>']);
  images.forEach((im,i)=>{
    const n=pageIds[i],pdfHeight=im.logicalWidth&&im.logicalHeight?Math.max(792,Math.round(612*im.logicalHeight/im.logicalWidth*100)/100):792;
    object(n,['<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 '+pdfHeight+'] /Resources << /XObject << /Im '+(n+1)+' 0 R >> >> /Contents '+(n+2)+' 0 R >>']);
    stream(n+1,'/Type /XObject /Subtype /Image /Width '+im.width+' /Height '+im.height+' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode',im.data);
    stream(n+2,'',bytes('q\n612 0 0 '+pdfHeight+' 0 0 cm\n/Im Do\nQ'));
  });
  const start=length;add('xref\n0 '+(id+1)+'\n0000000000 65535 f \n');for(let n=1;n<=id;n++)add(String(offsets[n]).padStart(10,'0')+' 00000 n \n');
  add('trailer\n<< /Size '+(id+1)+' /Root 1 0 R >>\nstartxref\n'+start+'\n%%EOF\n');
  return new Blob(chunks,{type:'application/pdf'});
}
// HTTPS uses PDF.js's regular module worker. Local index.html cannot load
// file:// ES modules or fetch adjacent binary resources in Chrome/Safari.
// Lazy classic scripts and the bundled resource map work without a server.
let reader,offlineReader;
function classicScript(url){
  return new Promise((resolve,reject)=>{
    const script=document.createElement('script');script.src=url;
    script.onload=()=>resolve();script.onerror=()=>{script.remove();reject(new Error('Missing bundled PDF reader file: '+url.split('/').pop()+'. Extract the entire ZIP and keep the pdfjs folder.'));};
    document.head.append(script);
  });
}
async function loadOfflineReader(base){
  if(!offlineReader)offlineReader=(async()=>{
    if(!globalThis.SpiralPDFAssets)await classicScript(new URL('pdf-assets.offline.js',base).href);
    if(!globalThis.pdfjsWorker?.WorkerMessageHandler)await classicScript(new URL('pdf.worker.offline.js',base).href);
    // Always load this isolated classic build after a failed module attempt.
    await classicScript(new URL('pdf.offline.js',base).href);
    if(!globalThis.pdfjsLib?.getDocument||!globalThis.pdfjsWorker?.WorkerMessageHandler)throw new Error('The offline PDF reader could not start.');
    return globalThis.pdfjsLib;
  })().catch(error=>{offlineReader=null;throw error;});
  return offlineReader;
}
class LocalPDFResources{
  async fetch({kind,filename}){
    const folder={cMapUrl:'cmaps',standardFontDataUrl:'standard_fonts',wasmUrl:'wasm'}[kind];
    const encoded=globalThis.SpiralPDFAssets?.[folder+'/'+filename];
    if(!encoded)throw new Error('Missing local PDF resource: '+filename);
    return Uint8Array.from(atob(encoded),c=>c.charCodeAt(0));
  }
}
async function openPDF(file){
  const base=new URL('./pdfjs/',document.baseURI),raw=new Uint8Array(await file.arrayBuffer());
  const settings={
    cMapUrl:new URL('cmaps/',base).href,cMapPacked:true,standardFontDataUrl:new URL('standard_fonts/',base).href,
    wasmUrl:new URL('wasm/',base).href,iccUrl:new URL('iccs/',base).href,isEvalSupported:false,enableXfa:false
  };
  function openWith(pdfjs,offline){
    pdfjs.GlobalWorkerOptions.workerSrc=new URL('pdf.worker.min.mjs',base).href;
    const task=pdfjs.getDocument({...settings,data:raw.slice(),...(offline?{BinaryDataFactory:LocalPDFResources,useWorkerFetch:false}: {})});
    let canceled=false;
    task.onPassword=(update,reason)=>{
      const pass=prompt(reason===2?'Incorrect PDF password. Try again:':'Enter the password for this PDF:');
      if(pass===null){canceled=true;task.destroy().catch(()=>{});}else update(pass);
    };
    return task.promise.catch(async error=>{try{await task.destroy();}catch{}if(canceled)throw new Error('PDF password entry canceled.');throw error;});
  }
  if(base.protocol==='file:')return openWith(await loadOfflineReader(base),true);
  try{
    if(!reader)reader=import(new URL('pdf.min.mjs',base).href).catch(error=>{reader=null;throw error;});
    return await openWith(await reader,false);
  }catch(error){
    // Do not reload a malformed or password-protected file. Retry only
    // reader/worker startup failures, including restrictive webviews.
    if(!/worker|module|fetch|network|script|import/i.test(String(error?.message||error)))throw error;
    return openWith(await loadOfflineReader(base),true);
  }
}
async function readSource(pdf){
  const attachments=await pdf.getAttachments();
  if(!attachments)return null;
  const match=Object.values(attachments).find(a=>a.filename===attachmentName);
  if(!match||match.content.length>64*1024*1024)return null;
  try{const s=JSON.parse(new TextDecoder().decode(match.content));return s.format==='spiral-notepad-pdf-1'&&typeof s.page?.html==='string'&&typeof s.page?.heading==='string'?s.page:null;}catch{return null;}
}
function canvasURL(canvas){return canvas.toDataURL('image/jpeg',.94);}
async function importPage(pdf,n,mode){
  const page=await pdf.getPage(n);
  try{
    if(mode==='image'){
      const vp=page.getViewport({scale:1}),scale=Math.min(2.2,2100/Math.max(vp.width,vp.height)),viewport=page.getViewport({scale});
      const c=document.createElement('canvas');c.width=Math.ceil(viewport.width);c.height=Math.ceil(viewport.height);
      await page.render({canvasContext:c.getContext('2d'),canvas:c,viewport,background:'#ffffff'}).promise;
      const src=canvasURL(c);c.width=c.height=1;
      return {image:src};
    }
    const {items}=await page.getTextContent();let text='',last=null;
    for(const item of items){if(typeof item.str!=='string')continue;
      const y=item.transform?.[5],x=item.transform?.[4];
      if(last&&!text.endsWith('\n')){
        if(Math.abs(y-last.y)>Math.max(2,item.height*.55))text+='\n';
        else if(x-last.end>Math.max(1,item.height*.12)&&!text.endsWith(' ')&&!item.str.startsWith(' '))text+=' ';
      }
      text+=item.str;if(item.hasEOL)text+='\n';last={y,end:x+item.width};
    }
    return {text:text.trim()};
  }finally{page.cleanup();}
}
function font(ctx,s){ctx.font=s.fontStyle+' '+s.fontWeight+' '+s.fontSize+' '+s.fontFamily;ctx.textBaseline='alphabetic';}
function visibleColor(c){return c&&c!=='transparent'&&!/^rgba\([^)]*,\s*0\s*\)$/.test(c);}
function textMetrics(ctx,s,text='Mg'){
  font(ctx,s);
  const m=ctx.measureText(text),size=parseFloat(s.fontSize)||18;
  return {size,asc:m.fontBoundingBoxAscent||size*.8,desc:m.fontBoundingBoxDescent||size*.2};
}
function textBaseline(ctx,r,s){
  const {asc,desc}=textMetrics(ctx,s);
  return r.y+(r.h-asc-desc)/2+asc;
}
function drawText(ctx,text,x,y,w,h,s,decorations,highlight){
  if(!text||!w||!h)return;
  const {size,asc,desc}=textMetrics(ctx,s),baseline=y+(h-asc-desc)/2+asc;
  if(highlight){ctx.fillStyle=highlight;ctx.fillRect(x,y,w,h);}
  ctx.fillStyle=s.color;ctx.fillText(text.replace(/\t/g,' '),x,baseline);
  ctx.lineWidth=Math.max(1,size/15);ctx.strokeStyle=s.color;
  for(const [kind,offset] of [['underline',size*.09],['line-through',-size*.3],['overline',-asc]]){
    if(decorations.includes(kind)){ctx.beginPath();ctx.moveTo(x,baseline+offset);ctx.lineTo(x+w,baseline+offset);ctx.stroke();}
  }
}
function border(ctx,r,s){
  for(const [side,x1,y1,x2,y2] of [['Top',r.x,r.y,r.x+r.w,r.y],['Right',r.x+r.w,r.y,r.x+r.w,r.y+r.h],['Bottom',r.x,r.y+r.h,r.x+r.w,r.y+r.h],['Left',r.x,r.y,r.x,r.y+r.h]]){
    const w=parseFloat(s['border'+side+'Width']),style=s['border'+side+'Style'];if(!w||style==='none'||style==='hidden')continue;
    ctx.strokeStyle=s['border'+side+'Color'];ctx.lineWidth=w;
    ctx.setLineDash(style==='dashed'?[w*3,w*2]:style==='dotted'?[w,w*1.5]:[]);
    const stroke=(a,b,c,d)=>{ctx.beginPath();ctx.moveTo(a,b);ctx.lineTo(c,d);ctx.stroke();};
    if(style==='double'&&w>=3){ctx.lineWidth=w/3;const o=w/3,dx=x1===x2?o:0,dy=y1===y2?o:0;stroke(x1-dx,y1-dy,x2-dx,y2-dy);stroke(x1+dx,y1+dy,x2+dx,y2+dy);}
    else stroke(x1,y1,x2,y2);
    ctx.setLineDash([]);
  }
}
/* Protect complete artwork boxes, including overlapping floating artwork.
   Ordinary pages remain Letter. A box taller than a Letter sheet (or a
   connected group of overlapping boxes) receives a taller sheet instead of
   being clipped, so the original notebook positions and relative sizes stay. */
function planPages(maxY,letterHeight,artwork,soft=[]){
  const hard=[];
  for(const [a,b] of artwork.filter(([a,b])=>Number.isFinite(a)&&Number.isFinite(b)&&b>a).sort((x,y)=>x[0]-y[0])){
    const start=Math.max(0,Math.floor(a-1)),end=Math.ceil(b+1),last=hard.at(-1);
    if(end<=start)continue;
    if(last&&start<=last[1])last[1]=Math.max(last[1],end);else hard.push([start,end]);
  }
  const pages=[];maxY=Math.max(1,maxY,...hard.map(x=>x[1]));
  let top=0;
  while(top<maxY){
    let bottom=Math.min(maxY,top+letterHeight);
    const crossing=hard.find(([a,b])=>a<bottom&&b>bottom);
    if(crossing){
      // Never sacrifice artwork to enforce a minimum amount of content on a
      // sheet. A very early crossing extends this sheet; otherwise break
      // above the artwork and continue it on the next full sheet.
      bottom=crossing[0]>top+letterHeight*.2?crossing[0]:crossing[1];
    }
    if(bottom<maxY&&bottom<=top+letterHeight){
      // Preserve rows/text/ink when possible, without ever placing a break
      // inside any artwork interval or introducing a tiny empty page.
      for(let i=0;i<12;i++){
        const entries=soft.filter(([a,b])=>a<bottom&&b>bottom&&a>top+letterHeight*.2&&b-a<letterHeight);
        if(!entries.length)break;
        let earlier=Math.min(...entries.map(([a])=>a));
        const art=hard.find(([a,b])=>a<earlier&&b>earlier);
        if(art)earlier=art[0];
        if(earlier<=top+letterHeight*.2||earlier>=bottom)break;
        bottom=earlier;
      }
    }
    // Include the export's small trailing padding on an already-tall last
    // sheet rather than creating a separate blank page.
    if(bottom>top+letterHeight&&maxY-bottom<=12)bottom=maxY;
    if(!(bottom>top))throw new Error('Unable to calculate a safe PDF page break.');
    pages.push({top,bottom,height:Math.max(letterHeight,bottom-top)});top=bottom;
  }
  return pages;
}
// Keep a physical half-inch of paper above AND below the contents of
// every PDF sheet. Reserve both margins before pagination; a tall-artwork
// sheet still grows as needed, retaining both margins.
function planExportPages(maxY,width,artwork,soft=[]){
  const letterHeight=width*792/612,topMargin=width*36/612,bottomMargin=width*36/612;
  return planPages(maxY,letterHeight-topMargin-bottomMargin,artwork,soft).map(page=>({
    ...page,topMargin,bottomMargin,fullHeight:page.height+topMargin+bottomMargin
  }));
}
/* Capture actual browser layout in a separate, inert copy. The live editor's
   selection, notes, and temporary cell highlights are never modified. */
async function renderPDF(root,heading,source,prepare){
  const liveStyle=getComputedStyle(root),hs=getComputedStyle(heading);
  const headerFormat={fontStyle:hs.fontStyle,fontWeight:hs.fontWeight,fontSize:hs.fontSize,fontFamily:hs.fontFamily,color:hs.color};
  const headerDecoration=hs.textDecorationLine,headerHighlight=heading.style.backgroundColor||'',headerRoot=heading.closest('.paper-header');
  const headerImages=source.page.headerMedia?.length?[...headerRoot.querySelectorAll('img[data-header-media]')]:[];
  const host=document.createElement('div');host.style.cssText='position:fixed;left:-100000px;top:0;pointer-events:none;z-index:-1;';
  const clone=root.cloneNode(false);clone.removeAttribute('contenteditable');clone.removeAttribute('data-placeholder');clone.removeAttribute('role');clone.innerHTML=source.page.html;
  clone.style.width=Math.ceil(Math.max(root.clientWidth,root.scrollWidth))+'px';clone.style.minWidth='0';clone.style.minHeight='0';clone.style.height='auto';clone.style.overflow='visible';
  clone.style.fontFamily=liveStyle.fontFamily;clone.style.fontSize=liveStyle.fontSize;clone.style.color=liveStyle.color;clone.style.lineHeight=liveStyle.lineHeight;
  clone.style.setProperty('--row',liveStyle.getPropertyValue('--row'));clone.style.setProperty('--default-table-size',liveStyle.getPropertyValue('--default-table-size'));
  host.append(clone);document.body.append(host);
  try{
    await Promise.all([...clone.querySelectorAll('img'),...headerImages].map(img=>img.decode?img.decode().catch(()=>{}):Promise.resolve()));
    // Preserve the live view-only image widths, including the mobile scale.
    const liveImages=[...root.querySelectorAll('img')],cloneImages=[...clone.querySelectorAll('img')];
    cloneImages.forEach((img,i)=>{const live=liveImages[i];if(live){img.style.setProperty('--mobile-image-width',live.style.getPropertyValue('--mobile-image-width')||'75%');if(img.hasAttribute('data-image-rotation')){img.style.translate=live.style.translate;img.style.scale=live.style.scale;}}});
    const liveOrigin=root.getBoundingClientRect();
    const liveFixed=[...root.querySelectorAll('img[data-image-top]')],cloneFixed=[...clone.querySelectorAll('img[data-image-top]')];
    cloneFixed.forEach((img,i)=>{
      const live=liveFixed[i],box=live?.getBoundingClientRect();if(!box)return;
      if(live.hasAttribute('data-image-x')&&Number(getComputedStyle(live).zIndex)<0)img.setAttribute('data-image-layout','behind');
      Object.assign(img.style,{top:(box.top-liveOrigin.top)+'px',left:(box.left-liveOrigin.left)+'px',right:'auto',transform:'none',translate:'none',scale:'none',width:box.width+'px',height:box.height+'px',maxHeight:'none',maxWidth:'none'});
      img.style.setProperty('width',box.width+'px','important');
    });
    // Restore the view-only grid spacers after the copy's pictures have
    // decoded and their actual display widths have been resolved.
    const step=parseFloat(liveStyle.getPropertyValue('--row'))||parseFloat(liveStyle.lineHeight)||32;
    const ruleOffset=parseFloat(liveStyle.getPropertyValue('--rule-offset'))||5;
    const ruleThickness=parseFloat(liveStyle.getPropertyValue('--rule-thickness'))||1;
    prepare(clone,step);
    const origin=clone.getBoundingClientRect(),width=Math.max(240,Math.ceil(clone.scrollWidth),Math.ceil(origin.width)),headerH=(source.page.heading||headerImages.length||source.page.ink?.some?.(mark=>['header','paper'].includes(mark?.region)))?Math.max(75,headerRoot.offsetHeight):0;
    const headerRect=headerRoot.getBoundingClientRect(),headerScale=width/Math.max(1,headerRect.width);
    const titleRect=heading.parentElement.getBoundingClientRect();
    const titleArea=headerImages.length?{x:(titleRect.left-headerRect.left)*headerScale,y:titleRect.top-headerRect.top,w:titleRect.width*headerScale,h:titleRect.height}:{x:0,y:0,w:width,h:headerH};
    const titleCenter=titleArea.x+titleArea.w/2;
    const pageBg=getComputedStyle(root.closest('.paper')).backgroundColor||'#fbfaf6',rule=getComputedStyle(root).getPropertyValue('--rule').trim()||'#bdc5c9';
    const rect=r=>({x:r.left-origin.left,y:r.top-origin.top+headerH,w:r.width,h:r.height});
    const firstRule=headerH+step-ruleOffset,measure=document.createElement('canvas').getContext('2d');
    const onRule=(r,s,el)=>{
      // Table cells have their own borders, not the notebook's paper lines.
      if(el.closest('table')||r.h<=0)return r;
      const baseline=textBaseline(measure,r,s);
      const row=Math.max(0,Math.round((baseline-firstRule)/step));
      return {...r,y:r.y+firstRule+row*step-baseline};
    };
    const commands=[],intervals=[],artworkIntervals=[],borders=[],backImages=[],frontImages=[];let maxY=headerH;
    const drawContained=(ctx,img,r)=>{
      const angle=Number(img.getAttribute('data-image-rotation'))||0;
      if(angle){
        const rad=angle*Math.PI/180,c=Math.abs(Math.cos(rad)),s=Math.abs(Math.sin(rad));
        const scale=Math.min(r.w/(img.naturalWidth*c+img.naturalHeight*s),r.h/(img.naturalWidth*s+img.naturalHeight*c));
        const w=img.naturalWidth*scale,h=img.naturalHeight*scale;
        ctx.save();ctx.translate(r.x+r.w/2,r.y+r.h/2);ctx.rotate(rad);ctx.drawImage(img,-w/2,-h/2,w,h);ctx.restore();return;
      }
      const scale=Math.min(r.w/img.naturalWidth,r.h/img.naturalHeight),w=img.naturalWidth*scale,h=img.naturalHeight*scale;
      ctx.drawImage(img,r.x+(r.w-w)/2,r.y+(r.h-h)/2,w,h);
    };
    const push=(r,draw,protect=false)=>{if(r.w<=0||r.h<=0)return;commands.push({r,draw});maxY=Math.max(maxY,r.y+r.h);if(protect)intervals.push([r.y,r.y+r.h]);};
    const protectArtwork=r=>{if(r.w>0&&r.h>0){artworkIntervals.push([r.y,r.y+r.h]);maxY=Math.max(maxY,r.y+r.h);}};
    if(headerH){
      const title=String(source.page.heading||'').replace(/\t/g,'    '),style=headerFormat;
      for(const img of headerImages){
        if(!img.complete||!img.naturalWidth)continue;
        const box=img.getBoundingClientRect();
        const r={x:(box.left-headerRect.left)*headerScale,y:box.top-headerRect.top,w:box.width*headerScale,h:box.height};
        protectArtwork(r);
        if(img.dataset.headerMediaLayer==='front')frontImages.push({r,draw:ctx=>drawContained(ctx,img,r),order:0});
        else push(r,ctx=>drawContained(ctx,img,r),true);
      }
      push({x:0,y:0,w:width,h:headerH},ctx=>{
        font(ctx,style);const w=ctx.measureText(title).width,h=parseFloat(style.fontSize)*1.3;
        const available=Math.max(1,titleArea.w-(headerImages.length?8:16));
        ctx.save();if(w>available){ctx.translate(titleCenter,0);ctx.scale(available/w,1);ctx.translate(-titleCenter,0);}
        drawText(ctx,title,titleCenter-w/2,titleArea.y+(titleArea.h-h)/2,w,h,style,headerDecoration,headerHighlight);ctx.restore();
        // The separator is already painted behind all artwork with the paper rules.
      },true);
    }
    function visit(el, inheritedDecoration=''){
      const s=getComputedStyle(el),dec=inheritedDecoration+' '+s.textDecorationLine,tag=el.tagName;
      if(s.display==='none'||s.visibility==='hidden')return;
      const r=rect(el.getBoundingClientRect());
      if(visibleColor(s.backgroundColor))for(const box of el.getClientRects()){const raw=rect(box),b=s.display==='inline'&&tag!=='IMG'?onRule(raw,s,el):raw;push(b,ctx=>{ctx.fillStyle=s.backgroundColor;ctx.fillRect(b.x,b.y,b.w,b.h);});}
      if(tag==='IMG'){
        if(el.complete&&el.naturalWidth){
          protectArtwork(r);
          const placement=el.getAttribute('data-image-layout'),draw=ctx=>(el.hasAttribute('data-image-top')||el.hasAttribute('data-image-rotation'))?drawContained(ctx,el,r):ctx.drawImage(el,r.x,r.y,r.w,r.h);
          if(placement==='front'||placement==='behind'){
            if(r.w>0&&r.h>0){
              const layer=placement==='front'?frontImages:backImages;
              layer.push({r,draw,order:Number(el.getAttribute('data-image-order'))||0});
              maxY=Math.max(maxY,r.y+r.h);
            }
          }else push(r,draw,true);
        }
        return;
      }
      if(tag==='TR'&&r.h>0)intervals.push([r.y,r.y+r.h]);
      if(tag==='LI'&&s.listStyleType!=='none'&&!el.hasAttribute('data-list-empty')){
        const parent=el.parentElement;
        let number=Number(parent.getAttribute('start')||1);
        if(parent.tagName==='OL')for(const sibling of parent.children){
          if(sibling.tagName!=='LI')continue;
          if(sibling.hasAttribute('data-list-empty')){
            // Empty rows do not advance numbering; honor an explicit
            // imported ordinal reset if the blank row has a value attribute.
            if(sibling.hasAttribute('value'))number=Number(sibling.getAttribute('value'))+1;
            continue;
          }
          if(sibling.hasAttribute('value'))number=Number(sibling.getAttribute('value'));
          if(sibling===el)break;
          number++;
        }
        const label=el.dataset.checklist==='checked'?'☑':el.dataset.checklist==='unchecked'?'☐':parent.tagName==='OL'?number+'.':s.listStyleType==='circle'?'◦':s.listStyleType==='square'?'▪':'•';
        const fs=parseFloat(s.fontSize);
        font(measure,el.dataset.checklist?{fontStyle:'normal',fontWeight:'400',fontSize:s.fontSize,fontFamily:'Arial, sans-serif'}:s);
        const markerWidth=measure.measureText(label).width;
        let left=r.x;
        // Read the first own text run for the marker's foreground color.
        // Native text may be colored by a span, link, or a parent element.
        const walker=document.createTreeWalker(el,NodeFilter.SHOW_ELEMENT|NodeFilter.SHOW_TEXT,{
          acceptNode(n){
            if(n.nodeType===1)return n.matches('ul,ol,table')?NodeFilter.FILTER_REJECT:NodeFilter.FILTER_SKIP;
            return /[^\s\u200b\u200c\u200d\u2060\ufeff]/u.test(n.data)?NodeFilter.FILTER_ACCEPT:NodeFilter.FILTER_SKIP;
          }
        });
        const first=walker.nextNode();
        const markerStyle={
          fontStyle:el.dataset.checklist?'normal':s.fontStyle,fontWeight:el.dataset.checklist?'400':s.fontWeight,fontSize:s.fontSize,
          fontFamily:el.dataset.checklist?'Arial, sans-serif':s.fontFamily,color:first?getComputedStyle(first.parentElement).color:s.color
        };
        // Keep the marker beside the first aligned text rectangle too.
        let firstRect=null,firstStyle=null;
        if(first){
          const range=document.createRange(),offset=first.data.search(/[^\s\u200b\u200c\u200d\u2060\ufeff]/u);
          range.setStart(first,offset);range.setEnd(first,offset+1);
          const firstBox=range.getBoundingClientRect();
          if(firstBox.width){
            firstStyle=getComputedStyle(first.parentElement);
            firstRect=onRule(rect(firstBox),firstStyle,first.parentElement);
            if(el.hasAttribute('data-list-align'))left=firstRect.x;
          }
        }
        let box={x:left-markerWidth-fs*.35,y:r.y+(parseFloat(s.lineHeight)-fs)/2,w:markerWidth,h:fs};
        if(firstRect){
          // Markers share the first word's baseline even with mixed fonts.
          box.y+=textBaseline(measure,firstRect,firstStyle)-textBaseline(measure,box,markerStyle);
        }else box=onRule(box,markerStyle,el);
        push(box,ctx=>drawText(ctx,label,box.x,box.y,box.w,box.h,markerStyle,dec,null));
      }
      for(const child of el.childNodes){
        if(child.nodeType===1){visit(child,dec);continue;}
        if(child.nodeType!==3||!child.data)continue;
        const range=document.createRange(),value=child.data;
        const parts=value.matchAll(/[^\s]+|[^\S\r\n]+/gu);
        for(const match of parts){
          const start=match.index,end=start+match[0].length;range.setStart(child,start);range.setEnd(child,end);
          const boxes=[...range.getClientRects()];
          const add=(t,b)=>{const z=onRule(rect(b),s,el);push(z,ctx=>drawText(ctx,t,z.x,z.y,z.w,z.h,s,dec,null),true);};
          if(boxes.length===1)add(match[0],boxes[0]);
          else if(boxes.length>1){let pos=start;for(const ch of match[0]){range.setStart(child,pos);range.setEnd(child,pos+ch.length);for(const b of range.getClientRects())add(ch,b);pos+=ch.length;}}
        }
      }
      if(tag==='TD'||tag==='TH')borders.push({r,draw:ctx=>border(ctx,r,s)});
    }
    visit(clone);
    backImages.sort((a,b)=>a.order-b.order);frontImages.sort((a,b)=>a.order-b.order);
    const safeInk=globalThis.NotebookInk?.sanitize(source.page.ink)||[];
    // Text-anchored ink follows the adjusted PDF text; free drawings keep
    // their original page coordinates. Do not alter stored annotations.
    const pageInk=globalThis.NotebookInk?.project(clone,safeInk,(r,node)=>{
      const shifted=onRule({x:r.left,y:r.top+headerH,w:r.right-r.left,h:r.bottom-r.top},getComputedStyle(node.parentElement),node.parentElement);
      const dy=shifted.y-headerH-r.top;
      return {...r,top:r.top+dy,bottom:r.bottom+dy};
    })||[];
    let headerInk=[];
    if(headerH&&safeInk.some(mark=>mark.region==='header')){
      const measureCanvas=document.createElement('canvas'),measureContext=measureCanvas.getContext('2d');
      font(measureContext,headerFormat);
      const title=String(source.page.heading||''),fullWidth=measureContext.measureText(title.replace(/\t/g,'    ')).width;
      const available=Math.max(1,titleArea.w-(headerImages.length?8:16)),scale=fullWidth>available?available/fullWidth:1;
      const textHeight=parseFloat(headerFormat.fontSize)*1.3;
      const model=globalThis.NotebookInk.headerGeometry(title,width,headerH,titleCenter-fullWidth*scale/2,titleArea.y+(titleArea.h-textHeight)/2,textHeight,text=>measureContext.measureText(text.replace(/\t/g,'    ')).width*scale);
      headerInk=globalThis.NotebookInk.projectModel(model,safeInk);
    }
    const paperInk=globalThis.NotebookInk?.projectModel(globalThis.NotebookInk.paperGeometry(width,headerH),safeInk)||[];
    const inkOrder=new Map();for(const entry of pageInk)inkOrder.set(entry.mark,{entry,offset:headerH});for(const entry of headerInk)inkOrder.set(entry.mark,{entry,offset:0});for(const entry of paperInk)inkOrder.set(entry.mark,{entry,offset:0});
    for(const entry of paperInk){const r=globalThis.NotebookInk.box(entry.paths.flat());maxY=Math.max(maxY,r.bottom+entry.mark.width);if(r.bottom>r.top)intervals.push([Math.max(0,r.top-entry.mark.width),r.bottom+entry.mark.width]);}
    for(const entry of pageInk){
      const r=globalThis.NotebookInk.box(entry.paths.flat());
      maxY=Math.max(maxY,r.bottom+headerH+entry.mark.width);
      if(r.bottom>r.top)intervals.push([Math.max(0,r.top+headerH-entry.mark.width),r.bottom+headerH+entry.mark.width]);
    }
    maxY=Math.max(maxY+12,Math.min(headerH+step*3,headerH+clone.scrollHeight));
    const images=[];
    for(const page of planExportPages(maxY,width,artworkIntervals,intervals)){
      const {top,bottom,topMargin,fullHeight}=page,fullWidth=width;
      const height=bottom-top;
      // Retain standard Letter and original image scale whenever possible.
      // For especially tall artwork reduce raster resolution, not the
      // visible image size, to stay within typical mobile canvas limits.
      const scale=Math.min(2.5,1800/fullWidth,8192/fullHeight,Math.sqrt(12000000/(fullWidth*fullHeight))),c=document.createElement('canvas');
      c.width=Math.max(1,Math.ceil(fullWidth*scale));c.height=Math.max(1,Math.ceil(fullHeight*scale));
      const ctx=c.getContext('2d',{alpha:false});
      const paperColor=visibleColor(pageBg)?pageBg:'#fbfaf6';
      ctx.fillStyle=paperColor;ctx.fillRect(0,0,c.width,c.height);
      ctx.scale(c.width/fullWidth,c.height/fullHeight);
      // Translate the entire page together: text, rules, pictures, tables
      // and ink keep their relative positions and shared ruled baselines.
      ctx.translate(0,topMargin-top);
      const paperTop=top-topMargin,paperBottom=paperTop+fullHeight;
      ctx.fillStyle=rule;
      for(let y=firstRule+Math.max(0,Math.ceil((paperTop-firstRule)/step))*step;y<paperBottom;y+=step)ctx.fillRect(0,y,fullWidth,ruleThickness);
      if(headerH&&headerH-1>=top&&headerH-1<paperBottom)ctx.fillRect(0,headerH-1,fullWidth,1);
      // Clip content to the planned writing area, leaving both margins clear.
      // The ruled paper background continues all the way to the sheet edges.
      ctx.save();ctx.beginPath();ctx.rect(0,top,width,height);ctx.clip();
      for(const cmd of backImages)if(cmd.r.y+cmd.r.h>=top&&cmd.r.y<=bottom)cmd.draw(ctx);
      for(const cmd of commands)if(cmd.r.y+cmd.r.h>=top&&cmd.r.y<=bottom)cmd.draw(ctx);
      for(const cmd of borders)if(cmd.r.y+cmd.r.h>=top&&cmd.r.y<=bottom)cmd.draw(ctx);
      for(const cmd of frontImages)if(cmd.r.y+cmd.r.h>=top&&cmd.r.y<=bottom)cmd.draw(ctx);
      for(const mark of safeInk){const item=inkOrder.get(mark);if(item)globalThis.NotebookInk?.paint(ctx,[item.entry],item.offset);}
      ctx.restore();
      images.push({width:c.width,height:c.height,logicalWidth:fullWidth,logicalHeight:fullHeight,data:jpegBytes(c)});c.width=c.height=1;
    }
    return makePDF(images,source);
  }finally{host.remove();}
}
globalThis.NotebookPDF={makePDF,openPDF,readSource,importPage,renderPDF,planPages};
})();
