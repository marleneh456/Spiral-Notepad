/* Stream JSON backups one sheet at a time (worker or main thread). */
'use strict';
globalThis.readNotebookBackup=async function(file,{sheet:sendSheet,entry:sendEntry,progress=()=>{}}){
 const decoder=new TextDecoder('utf-8',{fatal:true}),step=512*1024;
 let offset=0,buf='',pos=0,eof=false;
 const fail=()=>{throw Error('Invalid or damaged Spiral Notepad backup.');};
 async function refill(){
  while(pos>=buf.length&&!eof){
   if(offset>=file.size){buf=decoder.decode();pos=0;eof=true;break;}
   const end=Math.min(file.size,offset+step);
   buf=decoder.decode(await file.slice(offset,end).arrayBuffer(),{stream:true});pos=0;offset=end;
  }
  return pos<buf.length;
 }
 async function ws(){while(await refill()){while(pos<buf.length&&/\s/.test(buf[pos]))pos++;if(pos<buf.length)return buf[pos];}return '';}
 async function expect(c){if(await ws()!==c)fail();pos++;}
 async function value(){
  const first=await ws();if(!first)fail();
  const compound=first==='{'||first==='[',quoted=first==='"';
  let stack=[],inside=false,escape=false,parts=[],finished=false;const special=/["\\]/g;
  while(await refill()){
   const start=pos;
   for(;pos<buf.length;pos++){
    // Base64 pictures contain long runs of ordinary JSON string
    // characters. Skip them using the engine's optimized string scan.
    if(inside&&!escape){special.lastIndex=pos;const match=special.exec(buf);if(!match){pos=buf.length;break;}pos=match.index;}
    const c=buf[pos];
    if(inside){if(escape)escape=false;else if(c==='\\')escape=true;else if(c==='"'){inside=false;if(quoted){pos++;finished=true;break;}}continue;}
    if(c==='"'){inside=true;continue;}
    if(!compound){if(/[\s,}\]]/.test(c)){finished=true;break;}continue;}
    if(c==='{'||c==='[')stack.push(c);
    else if(c==='}'||c===']'){
     if(stack.pop()!==(c==='}'?'{':'['))fail();
     if(!stack.length){pos++;finished=true;break;}
    }
   }
   parts.push(buf.slice(start,pos));if(finished)break;
  }
  if(inside||stack.length||(quoted&&!finished))fail();
  try{return JSON.parse(parts.length===1?parts[0]:parts.join(''));}catch{fail();}
 }
 async function object(onField){
  await expect('{');const seen=new Set();if(await ws()==='}'){pos++;return;}
  while(true){if(await ws()!=='"')fail();const k=await value();if(seen.has(k))fail();seen.add(k);await expect(':');await onField(k);const c=await ws();pos++;if(c==='}')return;if(c!==',')fail();}
 }
 async function array(onItem){
  await expect('[');let i=0;if(await ws()===']'){pos++;return 0;}
  while(true){await onItem(i++);const c=await ws();pos++;if(c===']')return i;if(c!==',')fail();}
 }
 const validKey=k=>k==='spiral-notepad-v1'||/^spiral-notepad-v1:(subject|deleted):[a-zA-Z0-9-]{1,80}$/.test(k);
 const define=(o,k,v)=>Object.defineProperty(o,k,{value:v,enumerable:true,writable:true,configurable:true});
 let count=0,version,app,hasEntries=false;
 await object(async k=>{
  if(k==='version')version=await value();
  else if(k==='app')app=await value();
  else if(k==='data')await object(async field=>{
   if(field!=='entries'){await value();return;}
   hasEntries=true;
   await object(async key=>{
    if(!validKey(key))fail();
    if(key.startsWith('spiral-notepad-v1:deleted:')){const v=await value();if(v!=='1')fail();await sendEntry(key,v);return;}
    const book={};
    await object(async prop=>{
     if(prop!=='pages'){define(book,prop,await value());return;}
     book.pages=[];
     await array(async i=>{
      const page={};
      await object(async field=>{
       if(field!=='sheets'){define(page,field,await value());return;}
       const n=await array(async j=>{
        const sh=await value();
        if(!sh||typeof sh.heading!=='string'||typeof sh.html!=='string')fail();
        await sendSheet(key,i,j,sh);progress(++count,offset,file.size);
       });
       if(!n)fail();page.sheets=new Array(n).fill(null);
      });
      if(typeof page.id!=='string'||!Array.isArray(page.sheets))fail();book.pages.push(page);
     });
    });
    if(typeof book.subjectName!=='string'||!Array.isArray(book.pages))fail();
    await sendEntry(key,book);
   });
  });
  else await value();
 });
 if(await ws()||version!==1||app!=='spiral-notepad'||!hasEntries)fail();
};
