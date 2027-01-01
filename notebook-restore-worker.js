/* Stream old and current JSON backups without parsing the entire file. */
'use strict';
importScripts('notebook-backup-stream.js?v=mobile-restore-1');
let ack=null;
self.onmessage=async e=>{
 if(e.data?.type==='ack'){const done=ack;ack=null;done?.();return;}
 if(e.data?.type!=='restore')return;
 const send=value=>new Promise(resolve=>{ack=resolve;self.postMessage(value);});
 try{
  await self.readNotebookBackup(e.data.file,{
   sheet:(key,i,j,sheet)=>send({type:'sheet',key,i,j,sheet}),
   entry:(key,value)=>send({type:'entry',key,value}),
   progress:(count,offset,total)=>self.postMessage({type:'progress',count,offset,total})
  });
  self.postMessage({type:'done'});
 }catch(e){self.postMessage({type:'error',message:e?.message||'Could not read backup.'});}
};
