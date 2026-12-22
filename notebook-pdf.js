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
    const n=pageIds[i];
    object(n,['<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /XObject << /Im '+(n+1)+' 0 R >> >> /Contents '+(n+2)+' 0 R >>']);
    stream(n+1,'/Type /XObject /Subtype /Image /Width '+im.width+' /Height '+im.height+' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode',im.data);
    stream(n+2,'',bytes('q\n612 0 0 792 0 0 cm\n/Im Do\nQ'));
  });
  const start=length;add('xref\n0 '+(id+1)+'\n0000000000 65535 f \n');for(let n=1;n<=id;n++)add(String(offsets[n]).padStart(10,'0')+' 00000 n \n');
  add('trailer\n<< /Size '+(id+1)+' /Root 1 0 R >>\nstartxref\n'+start+'\n%%EOF\n');
  return new Blob(chunks,{type:'application/pdf'});
}
let reader;
async function openPDF(file){
  const base=new URL('./pdfjs/',document.baseURI);
  if(!reader)reader=import(new URL('pdf.min.mjs',base).href);
  const pdfjs=await reader;pdfjs.GlobalWorkerOptions.workerSrc=new URL('pdf.worker.min.mjs',base).href;
  return pdfjs.getDocument({data:new Uint8Array(await file.arrayBuffer()),cMapUrl:new URL('cmaps/',base).href,cMapPacked:true,standardFontDataUrl:new URL('standard_fonts/',base).href,wasmUrl:new URL('wasm/',base).href,iccUrl:new URL('iccs/',base).href,isEvalSupported:false,enableXfa:false}).promise;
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
function drawText(ctx,text,x,y,w,h,s,decorations,highlight){
  if(!text||!w||!h)return;
  font(ctx,s);const m=ctx.measureText(text);const size=parseFloat(s.fontSize)||18;
  const asc=m.fontBoundingBoxAscent||size*.8,desc=m.fontBoundingBoxDescent||size*.2,baseline=y+(h-asc-desc)/2+asc;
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
/* Capture actual browser layout in a separate, inert copy. The live editor's
   selection, notes, and temporary cell highlights are never modified. */
async function renderPDF(root,heading,source,prepare){
  const liveStyle=getComputedStyle(root),hs=getComputedStyle(heading);
  const headerFormat={fontStyle:hs.fontStyle,fontWeight:hs.fontWeight,fontSize:hs.fontSize,fontFamily:hs.fontFamily,color:hs.color};
  const headerDecoration=hs.textDecorationLine,headerHighlight=heading.style.backgroundColor||'',headerHeight=heading.closest('.paper-header').offsetHeight;
  const host=document.createElement('div');host.style.cssText='position:fixed;left:-100000px;top:0;pointer-events:none;z-index:-1;';
  const clone=root.cloneNode(false);clone.removeAttribute('contenteditable');clone.removeAttribute('data-placeholder');clone.removeAttribute('role');clone.innerHTML=source.page.html;
  clone.style.width=Math.ceil(Math.max(root.clientWidth,root.scrollWidth))+'px';clone.style.minWidth='0';clone.style.minHeight='0';clone.style.height='auto';clone.style.overflow='visible';
  clone.style.fontFamily=liveStyle.fontFamily;clone.style.fontSize=liveStyle.fontSize;clone.style.color=liveStyle.color;clone.style.lineHeight=liveStyle.lineHeight;
  clone.style.setProperty('--row',liveStyle.getPropertyValue('--row'));clone.style.setProperty('--default-table-size',liveStyle.getPropertyValue('--default-table-size'));
  host.append(clone);document.body.append(host);
  try{
    prepare(clone);
    await Promise.all([...clone.querySelectorAll('img')].map(img=>img.decode?img.decode().catch(()=>{}):Promise.resolve()));
    const origin=clone.getBoundingClientRect(),width=Math.max(240,Math.ceil(clone.scrollWidth),Math.ceil(origin.width)),headerH=source.page.heading?Math.max(75,headerHeight):0;
    const pageBg=getComputedStyle(root.closest('.paper')).backgroundColor||'#fbfaf6',rule=getComputedStyle(root).getPropertyValue('--rule').trim()||'#bdc5c9',step=parseFloat(liveStyle.lineHeight)||32;
    const rect=r=>({x:r.left-origin.left,y:r.top-origin.top+headerH,w:r.width,h:r.height});
    const commands=[],intervals=[],borders=[];let maxY=headerH;
    const push=(r,draw,protect=false)=>{if(r.w<=0||r.h<=0)return;commands.push({r,draw});maxY=Math.max(maxY,r.y+r.h);if(protect)intervals.push([r.y,r.y+r.h]);};
    if(headerH){
      const title=source.page.heading,style=headerFormat;
      push({x:0,y:0,w:width,h:headerH},ctx=>{
        font(ctx,style);const w=ctx.measureText(title).width;const x=Math.max(8,(width-w)/2),h=parseFloat(style.fontSize)*1.3;
        ctx.save();if(w>width-16){ctx.translate(width/2,0);ctx.scale((width-16)/w,1);ctx.translate(-width/2,0);}
        drawText(ctx,title,(width-w)/2,(headerH-h)/2,w,h,style,headerDecoration,headerHighlight);ctx.restore();
        ctx.fillStyle=rule;ctx.fillRect(0,headerH-1,width,1);
      },true);
    }
    function visit(el, inheritedDecoration=''){
      const s=getComputedStyle(el),dec=inheritedDecoration+' '+s.textDecorationLine,tag=el.tagName;
      if(s.display==='none'||s.visibility==='hidden')return;
      const r=rect(el.getBoundingClientRect());
      if(visibleColor(s.backgroundColor))for(const box of el.getClientRects()){const b=rect(box);push(b,ctx=>{ctx.fillStyle=s.backgroundColor;ctx.fillRect(b.x,b.y,b.w,b.h);});}
      if(tag==='IMG'){if(el.complete&&el.naturalWidth)push(r,ctx=>ctx.drawImage(el,r.x,r.y,r.w,r.h),true);return;}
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
        const fs=parseFloat(s.fontSize),measure=document.createElement('canvas').getContext('2d');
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
        if(el.hasAttribute('data-list-align')&&first){
          const range=document.createRange(),offset=first.data.search(/[^\s\u200b\u200c\u200d\u2060\ufeff]/u);
          range.setStart(first,offset);range.setEnd(first,offset+1);
          const firstBox=range.getBoundingClientRect();
          if(firstBox.width)left=rect(firstBox).x;
        }
        const box={x:left-markerWidth-fs*.35,y:r.y+(parseFloat(s.lineHeight)-fs)/2,w:markerWidth,h:fs};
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
          const add=(t,b)=>{const z=rect(b);push(z,ctx=>drawText(ctx,t,z.x,z.y,z.w,z.h,s,dec,null),true);};
          if(boxes.length===1)add(match[0],boxes[0]);
          else if(boxes.length>1){let pos=start;for(const ch of match[0]){range.setStart(child,pos);range.setEnd(child,pos+ch.length);for(const b of range.getClientRects())add(ch,b);pos+=ch.length;}}
        }
      }
      if(tag==='TD'||tag==='TH')borders.push({r,draw:ctx=>border(ctx,r,s)});
    }
    visit(clone);maxY=Math.max(maxY+12,Math.min(headerH+step*3,headerH+clone.scrollHeight));
    // Letter-size pages; move a break above a row, line or image when it fits
    // on one page, otherwise split a genuinely oversized item.
    const maxHeight=width*792/612,images=[];let top=0;
    while(top<maxY){
      let bottom=Math.min(maxY,top+maxHeight);
      if(bottom<maxY){for(let i=0;i<8;i++){const crossing=intervals.filter(([a,b])=>a<bottom&&b>bottom&&a>top+maxHeight*.2&&b-a<maxHeight);if(!crossing.length)break;bottom=Math.min(...crossing.map(([a])=>a));}}
      // True full-bleed Letter paper: render the original notebook from
      // edge to edge with no separate print margin or white page area.
      // Always paint the full sheet, even when the note itself is short.
      const height=bottom-top,fullWidth=width,fullHeight=maxHeight;
      const scale=Math.min(2.5,1800/fullWidth),c=document.createElement('canvas');
      c.width=Math.ceil(fullWidth*scale);c.height=Math.ceil(fullHeight*scale);
      const ctx=c.getContext('2d',{alpha:false});
      const paperColor=visibleColor(pageBg)?pageBg:'#fbfaf6';
      ctx.fillStyle=paperColor;ctx.fillRect(0,0,c.width,c.height);
      ctx.scale(c.width/fullWidth,c.height/fullHeight);
      ctx.translate(0,-top);
      const paperTop=top,paperBottom=top+fullHeight;
      ctx.fillStyle=rule;
      const firstRule=headerH+step-5;
      for(let y=firstRule+Math.max(0,Math.ceil((paperTop-firstRule)/step))*step;y<paperBottom;y+=step)ctx.fillRect(0,y,fullWidth,1);
      if(headerH&&headerH-1>=paperTop&&headerH-1<paperBottom)ctx.fillRect(0,headerH-1,fullWidth,1);
      // Never draw content from the next sheet into the blank section after
      // a protected row/image break, even though the paper itself continues.
      ctx.save();ctx.beginPath();ctx.rect(0,top,width,height);ctx.clip();
      for(const cmd of commands)if(cmd.r.y+cmd.r.h>=top&&cmd.r.y<=bottom)cmd.draw(ctx);
      for(const cmd of borders)if(cmd.r.y+cmd.r.h>=top&&cmd.r.y<=bottom)cmd.draw(ctx);
      ctx.restore();
      images.push({width:c.width,height:c.height,logicalWidth:fullWidth,logicalHeight:fullHeight,data:jpegBytes(c)});c.width=c.height=1;top=bottom;
    }
    return makePDF(images,source);
  }finally{host.remove();}
}
globalThis.NotebookPDF={makePDF,openPDF,readSource,importPage,renderPDF};
})();
