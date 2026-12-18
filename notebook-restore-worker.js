/* Parse legacy JSON backups off the UI thread and hand sheets back individually.
   Acknowledgement limits the number of large messages in flight. */
'use strict';
let ack=null;
self.onmessage=async e=>{
 if(e.data?.type==='ack'){const done=ack;ack=null;done?.();return;}
 if(e.data?.type!=='restore')return;
 const send=async value=>{await new Promise(resolve=>{ack=resolve;self.postMessage(value);});};
 try{
  const root=JSON.parse(await e.data.file.text());
  if(root?.version!==1||root.app!=='spiral-notepad'||!root.data?.entries||typeof root.data.entries!=='object'||Array.isArray(root.data.entries))throw Error('This backup belongs to a different app or is damaged.');
  const entries=Object.entries(root.data.entries),validKey=k=>k==='spiral-notepad-v1'||/^spiral-notepad-v1:(subject|deleted):[a-zA-Z0-9-]{1,80}$/.test(k);
  let total=0;
  // Validate the complete input before sending any data, so an invalid backup
  // can never partly replace local content.
  for(const [k,v] of entries){
   if(!validKey(k))throw Error('Invalid notebook key.');
   if(k.startsWith('spiral-notepad-v1:deleted:')){if(v!=='1')throw Error('Invalid deletion marker.');continue;}
   if(!v||typeof v.subjectName!=='string'||!Array.isArray(v.pages))throw Error('Invalid notebook data.');
   for(const p of v.pages){if(!p||typeof p.id!=='string'||!Array.isArray(p.sheets)||!p.sheets.length||p.sheets.some(s=>!s||typeof s.heading!=='string'||typeof s.html!=='string'))throw Error('Invalid notebook page.');total+=p.sheets.length;}
  }
  await send({type:'start',total});
  for(const [key,v] of entries){
   if(v==='1'){await send({type:'entry',key,value:'1'});continue;}
   await send({type:'entry',key,value:{...v,pages:v.pages.map(p=>({...p,sheets:new Array(p.sheets.length).fill(null)}))}});
   for(let i=0;i<v.pages.length;i++)for(let j=0;j<v.pages[i].sheets.length;j++){
    const sheet=v.pages[i].sheets[j];await send({type:'sheet',key,i,j,sheet});
    v.pages[i].sheets[j]=null;
   }
  }
  self.postMessage({type:'done'});
 }catch(e){self.postMessage({type:'error',message:e?.message||'Could not read backup.'});}
};
