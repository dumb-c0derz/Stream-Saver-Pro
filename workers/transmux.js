/* Loaded only for MPEG-TS. Version-pinned, browser-side; input never leaves the device. */
let tm,events=[];
self.onmessage=({data:m})=>{
 try{
  if(m.kind==='init'){
   if(!self.muxjs)importScripts('https://cdn.jsdelivr.net/npm/mux.js@6.3.0/dist/mux.min.js');
   tm=new self.muxjs.mp4.Transmuxer({remux:true,keepOriginalTimestamps:false});tm.on('data',x=>events.push({init:x.initSegment,data:x.data}));postMessage({id:m.id,ok:true,events:[]});return;
  }
  events=[];tm.push(new Uint8Array(m.bytes));tm.flush();
  const transfers=[];for(const e of events){e.init=e.init.slice();e.data=e.data.slice();transfers.push(e.init.buffer,e.data.buffer)}
  postMessage({id:m.id,ok:true,events},transfers)
 }catch(e){postMessage({id:m.id,ok:false,error:String(e.message||e)})}
};
