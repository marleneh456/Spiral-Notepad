/* Text-anchored page ink. Stored separately from editable HTML. */
(() => {
  'use strict';
  const MAX_MARKS=500,MAX_POINTS=600;
  const finite=(v,lo,hi)=>typeof v==='number'&&Number.isFinite(v)&&v>=lo&&v<=hi;
  const round=x=>Math.round(x*10000)/10000;
  function sanitize(value){
    if(!Array.isArray(value))return [];
    const out=[];
    for(const s of value.slice(0,MAX_MARKS)){
      if(!s||!['pen','line','circle','highlight','arrow','rectangle'].includes(s.kind)||!/^#[0-9a-f]{6}$/i.test(s.color)||!finite(s.width,1,30)||!Array.isArray(s.points)||!s.points.length||s.points.length>MAX_POINTS)continue;
      const region=['header','paper'].includes(s.region)?s.region:'notes';
      const a=s.anchor;
      let anchor=null;
      if(a){
        if(!Number.isSafeInteger(a.start)||a.start<0||typeof a.quote!=='string'||!a.quote.length||a.quote.length>2500)continue;
        anchor={start:a.start,quote:a.quote,before:typeof a.before==='string'?a.before.slice(-32):'',after:typeof a.after==='string'?a.after.slice(0,32):'',lines:Number.isInteger(a.lines)&&a.lines>0?a.lines:1};
      }
      if(!s.points.every(p=>Array.isArray(p)&&p.length===2&&finite(p[0],anchor?-512:-.1,anchor?512:1.1)&&finite(p[1],anchor?-512:0,anchor?512:region==='header'?1.1:1000000)))continue;
      const angle=Number.isFinite(s.angle)?((Math.round(s.angle)%360)+360)%360:0;
      const breaks=Array.isArray(s.breaks)?[...new Set(s.breaks.filter((b)=>Number.isInteger(b)&&b>0&&b<s.points.length))].sort((a,b)=>a-b):[];
      out.push({kind:s.kind,color:s.color,width:s.width,...(angle?{angle}:{}),...(breaks.length?{breaks}:{}),...(region!=='notes'?{region}:{}),anchor,points:s.points.map(p=>[p[0],p[1]]),fallback:['line','circle','highlight'].includes(s.fallback)?s.fallback:null});
    }
    return out;
  }
  function box(points){
    const xs=points.map(p=>p[0]),ys=points.map(p=>p[1]);
    return {left:Math.min(...xs),right:Math.max(...xs),top:Math.min(...ys),bottom:Math.max(...ys)};
  }
  function bounds(rects){
    if(!rects.length)return null;
    const r=box(rects.flatMap(p=>[[p.left,p.top],[p.right,p.bottom]]));
    return {...r,width:Math.max(1,r.right-r.left),height:Math.max(1,r.bottom-r.top)};
  }
  function model(root,mapRect){
    const origin=root.getBoundingClientRect(),nodes=[],walker=root.ownerDocument.createTreeWalker(root,4);
    let value='',node;
    while((node=walker.nextNode())){
      if(!node.data)continue;
      nodes.push({node,start:value.length,end:value.length+node.data.length});
      value+=node.data;
    }
    const visible=root.ownerDocument.defaultView?.getComputedStyle(root).overflowX==='visible';
    return {root,origin,nodes,value,mapRect,width:Math.max(1,root.offsetWidth||origin.width,visible?root.scrollWidth||0:0)};
  }
  // The editable title is an input rather than a text node. Model its
  // single line of text using the actual font metrics, and use the same
  // virtual geometry when exporting the title in a PDF.
  function headerGeometry(text,width,height,left,top,textHeight,measure){
    const node={data:String(text||'')};
    return {region:'header',width:Math.max(1,width),height:Math.max(1,height),
      value:node.data,nodes:node.data?[{node,start:0,end:node.data.length}]:[],
      measure,left,top,textHeight:Math.max(1,textHeight)};
  }
  function liveHeader(input,root){
    const rect=root.getBoundingClientRect(),r=input.getBoundingClientRect(),cs=getComputedStyle(input);
    const ctx=input.ownerDocument.createElement('canvas').getContext('2d');
    const fontSize=parseFloat(cs.fontSize)||24;
    ctx.font=[cs.fontStyle||'normal',cs.fontWeight||'normal',fontSize+'px',cs.fontFamily||'serif'].join(' ');
    const spacing=parseFloat(cs.letterSpacing)||0;
    const text=input.value||'',measure=part=>ctx.measureText(part.replace(/\t/g,'    ')).width+Math.max(0,part.length-1)*spacing;
    const textWidth=measure(text),pl=parseFloat(cs.paddingLeft)||0,pr=parseFloat(cs.paddingRight)||0;
    const left=r.left-rect.left+pl+Math.max(0,(r.width-pl-pr-textWidth)/2)-(input.scrollLeft||0);
    const textHeight=parseFloat(cs.lineHeight)||fontSize*1.25;
    const top=r.top-rect.top+(r.height-textHeight)/2;
    return headerGeometry(text,root.clientWidth||rect.width,root.clientHeight||rect.height,left,top,textHeight,measure);
  }
  function localRect(rect,origin){
    return {left:rect.left-origin.left,right:rect.right-origin.left,top:rect.top-origin.top,bottom:rect.bottom-origin.top};
  }
  function nodeRects(m,n,start,end){
    if(m.region==='header'){
      const left=m.left+m.measure(m.value.slice(0,start)),right=m.left+m.measure(m.value.slice(0,end));
      return right>left?[{left,right,top:m.top,bottom:m.top+m.textHeight}]:[];
    }
    const range=m.root.ownerDocument.createRange();
    range.setStart(n.node,start);range.setEnd(n.node,end);
    return [...range.getClientRects()].filter(r=>r.width>.1&&r.height>.1).map(r=>localRect(r,m.origin)).map(r=>m.mapRect?m.mapRect(r,n.node):r);
  }
  function lines(rects){
    const rows=[];
    for(const r of [...rects].sort((a,b)=>a.top-b.top||a.left-b.left)){
      const hit=rows.find(row=>Math.min(row.bottom,r.bottom)-Math.max(row.top,r.top)>Math.min(row.bottom-row.top,r.bottom-r.top)*.5);
      if(hit){hit.left=Math.min(hit.left,r.left);hit.right=Math.max(hit.right,r.right);hit.top=Math.min(hit.top,r.top);hit.bottom=Math.max(hit.bottom,r.bottom);}
      else rows.push({...r});
    }
    return rows.map(r=>({...r,width:Math.max(1,r.right-r.left),height:Math.max(1,r.bottom-r.top)}));
  }
  function rangeRects(m,start,end){
    const rects=[];
    for(const n of m.nodes){
      if(n.end<=start||n.start>=end)continue;
      rects.push(...nodeRects(m,n,Math.max(0,start-n.start),Math.min(n.end,end)-n.start));
    }
    return rects;
  }
  const overlaps=(a,b,pad=0)=>a.left<=b.right+pad&&a.right>=b.left-pad&&a.top<=b.bottom+pad&&a.bottom>=b.top-pad;
  function chooseAnchor(m,points,width,fallback){
    const b=box(points),pad=Math.max(7,width+3),candidates=[];
    for(const n of m.nodes){
      if(!nodeRects(m,n,0,n.node.data.length).some(r=>overlaps(r,b,pad)))continue;
      for(const match of n.node.data.matchAll(/\S+/gu)){
        const start=n.start+match.index,end=start+match[0].length;
        for(const r of nodeRects(m,n,match.index,match.index+match[0].length)){
          if(overlaps(r,b,pad))candidates.push({start,end,r});
        }
      }
    }
    if(!candidates.length)return null;
    let chosen=candidates;
    if(fallback==='line'||fallback==='highlight'||b.bottom-b.top<12){
      const y=(b.top+b.bottom)/2;
      // Select the nearest row, preferring words just above an underline.
      const dist=r=>y<r.top?r.top-y+2:y>r.bottom?y-r.bottom:0;
      const nearest=candidates.reduce((a,c)=>dist(c.r)<dist(a.r)?c:a);
      chosen=candidates.filter(c=>Math.min(c.r.bottom,nearest.r.bottom)-Math.max(c.r.top,nearest.r.top)>2);
    } else {
      const inside=candidates.filter(c=>overlaps(c.r,b,1));
      if(inside.length)chosen=inside;
    }
    const start=Math.min(...chosen.map(c=>c.start)),end=Math.max(...chosen.map(c=>c.end));
    if(end-start>2500)return null;
    const all=rangeRects(m,start,end),rect=bounds(all);
    if(!rect)return null;
    return {rect,anchor:{start,quote:m.value.slice(start,end),before:m.value.slice(Math.max(0,start-32),start),after:m.value.slice(end,end+32),lines:lines(all).length}};
  }
  function reanchor(m,a){
    const text=m.value;
    let best=-1,score=-Infinity,from=0,count=0;
    while(from<=text.length){
      const at=text.indexOf(a.quote,from);if(at<0)break;
      count++;
      const before=text.slice(Math.max(0,at-a.before.length),at),after=text.slice(at+a.quote.length,at+a.quote.length+a.after.length);
      let scoreAt=(a.before&&before===a.before?4:0)+(a.after&&after===a.after?4:0)+(at===a.start?1:0)-Math.min(.99,Math.abs(at-a.start)/Math.max(1,text.length));
      if(scoreAt>score){best=at;score=scoreAt;}
      from=at+Math.max(1,a.quote.length);
    }
    // If duplicated words no longer match either the location or context,
    // don't silently move the mark to an unrelated occurrence.
    if(best<0||(count>1&&score<1))return null;
    const rects=rangeRects(m,best,best+a.quote.length),rect=bounds(rects);
    return rect?{rect,rows:lines(rects)}:null;
  }
  function ellipse(a,b){
    const x=(a[0]+b[0])/2,y=(a[1]+b[1])/2,rx=Math.abs(a[0]-b[0])/2,ry=Math.abs(a[1]-b[1])/2;
    return Array.from({length:65},(_,i)=>[x+rx*Math.cos(i*Math.PI/32),y+ry*Math.sin(i*Math.PI/32)]);
  }
  function rectangle(a,b){return [a,[b[0],a[1]],b,[a[0],b[1]],a];}
  function arrow(a,b,width=3){
    const dx=b[0]-a[0],dy=b[1]-a[1],length=Math.hypot(dx,dy);
    if(!length)return [a,b];
    const angle=Math.atan2(dy,dx),size=Math.min(length*.42,Math.max(12,Math.min(28,width*3.5))),spread=Math.PI/6;
    const wing=theta=>[b[0]-size*Math.cos(theta),b[1]-size*Math.sin(theta)];
    return [a,b,wing(angle-spread),b,wing(angle+spread)];
  }
  function opacity(mark){return mark.kind==='highlight'?.35:1;}
  function simplify(points){
    if(points.length<=MAX_POINTS)return points;
    return Array.from({length:MAX_POINTS},(_,i)=>points[Math.round(i*(points.length-1)/(MAX_POINTS-1))]);
  }
  function paperGeometry(width,headerHeight){return {region:'paper',width:Math.max(1,width),headerHeight:Math.max(1,headerHeight),nodes:[],value:''};}
  function storeY(m,y){return m.region==='header'?y/m.height:m.region==='paper'?(y<=m.headerHeight?y/m.headerHeight:1+y-m.headerHeight):y;}
  function readY(m,y){return m.region==='header'?y*m.height:m.region==='paper'?(y<=1?y*m.headerHeight:m.headerHeight+y-1):y;}
  function inkMark(m,raw,kind,color,width){
    const points=simplify(raw),b=box(points);
    let fallback=kind==='line'||kind==='circle'?kind:null;
    if(kind==='pen'){
      const dx=b.right-b.left,dy=b.bottom-b.top;
      const closed=points.length>5&&Math.hypot(points[0][0]-points.at(-1)[0],points[0][1]-points.at(-1)[1])<Math.max(dx,dy)*.35;
      if(closed&&dx>8&&dy>8)fallback='circle';
      else if(dx>12&&dy<Math.max(8,dx*.13))fallback='line';
    }
    if(kind==='highlight'&&b.right-b.left>12&&b.bottom-b.top<Math.max(10,width*.8))fallback='highlight';
    const match=chooseAnchor(m,points,width,fallback);
    const normalized=match?points.map(([x,y])=>[round((x-match.rect.left)/match.rect.width),round((y-match.rect.top)/match.rect.height)]):points.map(([x,y])=>[round(x/m.width),round(storeY(m,y))]);
    return {kind,color,width,...(m.region&&m.region!=='notes'?{region:m.region}:{}),anchor:match?.anchor||null,points:normalized,fallback};
  }
  function transformMark(m,paths,original,width,angle){
    if(!paths.length||paths.some(p=>!p.length))return null;
    // Cap all paths together while preserving endpoints and separate subpaths.
    const total=paths.reduce((n,p)=>n+p.length,0),reduced=total<=MAX_POINTS?paths:paths.map(p=>{
      const n=Math.min(p.length,Math.max(Math.min(2,p.length),Math.floor(MAX_POINTS*p.length/total)));
      return Array.from({length:n},(_,i)=>p[Math.round(i*(p.length-1)/Math.max(1,n-1))]);
    });
    let points=reduced.flat();if(points.length>MAX_POINTS)return null;
    const mark=inkMark(m,points,original.kind,original.color,width);
    const breaks=[];let at=0;for(const p of reduced.slice(0,-1)){at+=p.length;breaks.push(at);}
    if(breaks.length)mark.breaks=breaks;
    // Transformed shapes retain their drawn geometry rather than regenerating
    // an unrotated circle/underline when the associated words wrap.
    const a=((Math.round(angle)%360)+360)%360;
    if(a)mark.angle=a;
    if(a||breaks.length)mark.fallback=null;
    return sanitize([mark])[0]||null;
  }
  function project(root,marks,mapRect){
    if(!marks?.length)return [];
    return projectModel(model(root,mapRect),marks);
  }
  function projectModel(m,marks){
    const out=[];
    for(const mark of marks||[]){
      if((mark.region||'notes')!==(m.region||'notes'))continue;
      let paths;
      if(mark.anchor){
        const target=reanchor(m,mark.anchor);if(!target)continue;
        const {rect,rows}=target;
        if(rows.length>1&&rows.length!==mark.anchor.lines&&mark.fallback){
          paths=rows.map(r=>mark.fallback==='circle'?ellipse([r.left-4,r.top-3],[r.right+4,r.bottom+3]):mark.fallback==='highlight'?[[r.left,(r.top+r.bottom)/2],[r.right,(r.top+r.bottom)/2]]:[[r.left,r.bottom+2],[r.right,r.bottom+2]]);
        }else paths=[mark.points.map(([x,y])=>[rect.left+x*rect.width,rect.top+y*rect.height])];
      }else paths=[mark.points.map(([x,y])=>[x*m.width,readY(m,y)])];
      if(mark.breaks?.length&&paths.length===1){const p=paths[0],cuts=[0,...mark.breaks,p.length];paths=cuts.slice(1).map((end,i)=>p.slice(cuts[i],end)).filter(p=>p.length);}
      out.push({mark,paths});
    }
    return out;
  }
  function distance(p,a,b){
    const dx=b[0]-a[0],dy=b[1]-a[1],l=dx*dx+dy*dy;
    const t=l?Math.max(0,Math.min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dy)/l)):0;
    return Math.hypot(p[0]-a[0]-t*dx,p[1]-a[1]-t*dy);
  }
  function hit(item,p,radius){
    return item.paths.some(path=>path.some((q,i)=>distance(p,path[Math.max(0,i-1)],q)<=radius+item.mark.width/2));
  }
  function paint(ctx,projected,offsetY=0){
    ctx.save();ctx.lineJoin='round';ctx.lineCap='round';const alpha=ctx.globalAlpha;
    for(const {mark,paths} of projected){
      ctx.strokeStyle=ctx.fillStyle=mark.color;ctx.lineWidth=mark.width;ctx.globalAlpha=alpha*opacity(mark);
      for(const path of paths){
        if(!path.length)continue;
        ctx.beginPath();ctx.moveTo(path[0][0],path[0][1]+offsetY);
        if(path.length===1){ctx.arc(path[0][0],path[0][1]+offsetY,mark.width/2,0,2*Math.PI);ctx.fill();}
        else{for(const p of path.slice(1))ctx.lineTo(p[0],p[1]+offsetY);ctx.stroke();}
      }
    }
    ctx.restore();
  }
  globalThis.NotebookInk={sanitize,model,headerGeometry,liveHeader,inkMark,transformMark,project,projectModel,paperGeometry,ellipse,rectangle,arrow,opacity,hit,paint,MAX_MARKS,MAX_POINTS,box};
})();
