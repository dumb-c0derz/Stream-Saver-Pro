import {AppError,aborted,abortable,readBytes,request,safeError,fingerprint,bytes,host} from './util.js';
import {mediaPlaylist,selectAudio} from './providers.js';
import {jobDir,writeFile,getBytes,getFile,outputSink,checkSpace,saveRecovery,forgetRecovery,removeJob} from './storage.js';
import {Mux} from './mux.js';
import {isTS,isMP4,validateInit,joinInit,rewriteFragment} from './mp4.js';

export class Control {
 constructor(){this.controller=new AbortController();this.paused=false;this.waiters=[]}
 get signal(){return this.controller.signal}
 pause(){this.paused=true}
 resume(){this.paused=false;for(const r of this.waiters.splice(0))r()}
 cancel(){this.controller.abort();this.resume()}
 async wait(){aborted(this.signal);while(this.paused){await new Promise(r=>this.waiters.push(r));aborted(this.signal)}}
}
const modeCounts={saver:2,balanced:4,turbo:8,extreme:16};
export class Adaptive {
 constructor(settings){this.mode=settings.speed;this.max=modeCounts[this.mode]||8;this.count=this.mode==='auto'?3:this.max;this.budget=Math.max(8,Math.min(64,Number(settings.bufferMB)||32))*1024*1024;this.last=0;this.best=0}
 window(){return Math.max(1,Math.min(this.count,Math.floor(this.budget/(2*1024*1024))))}
 limit(n){return Math.max(1*1024*1024,Math.floor(this.budget/n))}
 feedback(size,ms,errors){const speed=size/Math.max(ms/1000,.01);if(errors){this.count=Math.max(1,Math.floor(this.count/2))}else if(this.mode==='auto'){if(this.last&&speed<this.last*.55)this.count=Math.max(2,this.count-1);else if(this.count<this.max&&(!this.best||speed>=this.best*.8))this.count++;this.best=Math.max(this.best,speed)}else if(this.count<this.max)this.count++;this.last=speed}
}
export async function withRetry(fn,control,job,{retries=3}={}){
 let error;for(let i=0;i<=retries;i++){await control.wait();try{return await fn()}catch(e){if(control.signal.aborted)throw new DOMException('Cancelled','AbortError');error=safeError(e);if(!error.retryable||i===retries)throw error;job.retries=(job.retries||0)+1;await abortable(Math.min(8000,400*2**i)*(error.status===429?2:1),control.signal)}}throw error;
}
const segName=(label,index)=>label+'-'+String(index).padStart(7,'0');
const rawName=(label)=>label+'-init';
export async function* ordered(segments,control,settings,job,{start=0,notify=()=>{}}={}){
 const adaptive=new Adaptive(settings);
 for(let i=start;i<segments.length;){
  await control.wait();let n=Math.min(adaptive.window(),segments.length-i);job.connections=n;notify(job);
  let limit=adaptive.limit(n),t=performance.now(),retryBefore=job.retries||0;
  const read=(s,l)=>withRetry(()=>readBytes(s.url,{signal:control.signal,limit:l,stage:'segments'}),control,job);
  let results=await Promise.allSettled(segments.slice(i,i+n).map(s=>read(s,limit)));
  const failed=results.find(x=>x.status==='rejected');
  if(failed&&failed.reason?.category==='Segment too large'&&n>1){
   // Drop the entire failed window before retrying a single large segment.
   results=[];adaptive.count=1;n=1;results=[await read(segments[i],adaptive.budget).then(value=>({status:'fulfilled',value}),reason=>({status:'rejected',reason}))];
  }
  const bad=results.find(x=>x.status==='rejected');if(bad)throw bad.reason;
  let sum=0;
  for(let j=0;j<results.length;j++){await control.wait();const value=results[j].value;if(!value?.length)throw new AppError('Empty segment','The server returned an empty video segment.',{stage:'segments'});sum+=value.length;yield {index:i+j,bytes:value,segment:segments[i+j]};results[j]=null}
  const elapsed=performance.now()-t;adaptive.feedback(sum,elapsed,(job.retries||0)>retryBefore);job.connections=adaptive.window();i+=n;
 }
 job.connections=0;
}
async function signature(tracks){return fingerprint(JSON.stringify(tracks.map(t=>[!!t.playlist.init,t.playlist.segments.map(s=>[s.duration,stablePath(s.url)])])))}
function stablePath(value){const u=new URL(value);return u.hostname+u.pathname.replace(/\/bcdn_token=[^/]+/g,'')}
function checkpoint(job,record,settings){if(record&&settings.recovery&&!settings.privacy)saveRecovery(record)}
function updateProgress(job,n,notify){job.bytes+=n;job.done++;const dt=Math.max((performance.now()-job.started)/1000,.01);job.average=job.bytes/dt;job.speed=job.average;job.samples??=[];if(!job.samples.length||dt-job.samples.at(-1).t>1){const prev=job.samples.at(-1);if(prev)job.speed=(job.bytes-prev.bytes)/Math.max(dt-prev.t,.01);job.samples.push({t:dt,bytes:job.bytes,speed:job.speed});if(job.samples.length>100)job.samples.shift();job.peak=Math.max(job.peak||0,job.speed)}notify(job)}
function fileTrack(t,dir){return {init:t.playlist.init?()=>getBytes(dir,rawName(t.label)):null,async *segments(){for(let i=0;i<t.playlist.segments.length;i++)yield {bytes:await getBytes(dir,segName(t.label,i)),segment:t.playlist.segments[i]}}}}
function liveTrack(t,control,settings,job,notify){return {init:t.playlist.init?()=>withRetry(()=>readBytes(t.playlist.init,{signal:control.signal}),control,job):null,async *segments(){for await(const item of ordered(t.playlist.segments,control,settings,job,{notify})){updateProgress(job,item.bytes.length,notify);yield item}}}}
async function stage(t,dir,record,control,settings,job,notify){
 let start=record.counts[t.label]||0;const p=t.playlist;
 if(p.init){try{await getFile(dir,rawName(t.label))}catch{await writeFile(dir,rawName(t.label),await withRetry(()=>readBytes(p.init,{signal:control.signal}),control,job))}}
 // Checkpoint integrity: only accept the contiguous files that actually exist.
 let valid=0;for(;valid<start;valid++){try{const f=await getFile(dir,segName(t.label,valid));if(!f.size)break;job.bytes+=f.size;job.done++}catch{break}}start=valid;record.counts[t.label]=start;checkpoint(job,record,settings);notify(job);
 for await(const item of ordered(p.segments,control,settings,job,{start,notify})){
  await writeFile(dir,segName(t.label,item.index),item.bytes);record.counts[t.label]=item.index+1;record.updated=Date.now();checkpoint(job,record,settings);updateProgress(job,item.bytes.length,notify);
 }
}
async function* fragments(track,control,{audioOnly=false}={}){
 if(track.init){const init=await track.init();validateInit(init);yield {init};for await(const x of track.segments()){await control.wait();if(!isMP4(x.bytes))throw new AppError('Invalid fragment','Segment is not a valid MP4 fragment.',{stage:'conversion'});yield {data:x.bytes,time:x.segment.time}}return}
 let mux=null,initialized=false;
 try{for await(const x of track.segments()){await control.wait();if(!mux){if(!isTS(x.bytes)&&!audioOnly)throw new AppError('Unsupported codec','MP4 conversion requires compatible MPEG-TS or fragmented MP4. Choose Original format.',{stage:'conversion'});mux=new Mux();await mux.init()}const events=await mux.push(x.bytes);for(const e of events){if(!initialized){validateInit(e.init);yield {init:e.init};initialized=true}if(e.data?.length)yield {data:e.data,time:x.segment.time}}}if(!initialized)throw new AppError('MP4 conversion','No compatible media tracks were emitted.',{stage:'conversion'})}finally{mux?.close()}
}
async function rawOutput(track,sink,control){try{if(track.init){const init=await track.init();validateInit(init);await sink.write(init)}for await(const x of track.segments()){await control.wait();await sink.write(x.bytes)}return await sink.close()}catch(e){await sink.abort();throw e}}
async function mp4Output(tracks,sink,control,job,notify){
 const streams=tracks.map((t,i)=>fragments(t,control,{audioOnly:i===1}));try{
  const first=await Promise.all(streams.map(s=>s.next()));if(first.some(x=>!x.value?.init))throw new AppError('Conversion failed','No initialization data was found.',{stage:'conversion'});
  if(streams.length===1)await sink.write(first[0].value.init);else for(const b of joinInit(first[0].value.init,first[1].value.init))await sink.write(b);
  const next=await Promise.all(streams.map(s=>s.next()));let seq=1;
  while(next.some(x=>!x.done)){await control.wait();let i=next.length===1||next[1].done?0:next[0].done?1:(next[0].value.time<=next[1].value.time?0:1);
   if(streams.length===1)await sink.write(next[i].value.data);else for(const b of rewriteFragment(next[i].value.data,i+1,()=>seq++))await sink.write(b);
   job.outputSize=sink.size;notify(job);next[i]=await streams[i].next();
  }return await sink.close();
 }catch(e){await sink.abort();throw e}finally{for(const s of streams)await s.return?.().catch(()=>{})}
}
async function directMP4(job,dir,control,settings,notify){
 const name=job.filename;const sink=await outputSink(dir,name,{handle:job.handle});let done=()=>{};
 try{
  const obj=await request(job.variant.url,{signal:control.signal,stage:'download',timeout:2*60*60*1000});done=obj.done;const r=obj.response;job.estimated=Number(r.headers.get('content-length'))||job.estimated;const reader=r.body?.getReader();if(!reader)throw new AppError('Streaming unavailable','Browser did not expose the download stream.');
  let first=true,pending=null;for(;;){await control.wait();const {value,done:end}=await reader.read();if(end)break;if(first){if(pending){const merged=new Uint8Array(pending.length+value.length);merged.set(pending);merged.set(value,pending.length);pending=merged}else pending=value;if(pending.length<8)continue;if(!isMP4(pending))throw new AppError('Invalid MP4','The server did not return an MP4 video.',{stage:'download'});first=false;await sink.write(pending);updateProgress(job,pending.length,notify);pending=null}else{await sink.write(value);updateProgress(job,value.length,notify)}}
  if(first)throw new AppError('Empty media','The MP4 response contained no valid data.');
  if(job.estimated&&sink.size!==job.estimated)throw new AppError('Incomplete download','Downloaded byte count does not match Content-Length.',{stage:'download'});
  return [await sink.close()]
 }catch(e){await sink.abort();throw e}finally{done()}
}
export async function inspect(result,variant,opt={}){
 if(variant.mp4)return {duration:null,estimated:variant.size||null,segments:0,codec:'MP4',container:'mp4'};
 const v=await mediaPlaylist(variant.url,opt),a=selectAudio(result,variant);return {duration:v.duration,estimated:variant.bw?v.duration*variant.bw/8:null,segments:v.segments.length,codec:variant.codecs|| (v.init?'Fragmented MP4':'HLS segments'),audio:a?.name||null,container:v.init?'mp4':'ts'};
}
export async function execute(job,settings,control,notify=()=>{}){
 job.started=performance.now();job.bytes=0;job.done=0;job.speed=0;job.peak=0;job.retries=0;job.samples=[];job.outputSize=0;job.phase='Preparing';notify(job);
 const dir=await jobDir(job.id);let record=null,success=false;
 try{
  if(job.variant.mp4){job.phase='Downloading';const out=await directMP4(job,dir,control,settings,notify);success=true;return out}
  const video=await mediaPlaylist(job.variant.url,{signal:control.signal}),a=selectAudio(job.result,job.variant);
  const tracks=[{label:'v',playlist:video}];if(a)tracks.push({label:'a',playlist:await mediaPlaylist(a.url,{signal:control.signal})});
  job.total=tracks.reduce((n,t)=>n+t.playlist.segments.length,0);job.duration=video.duration;job.estimated=job.variant.bw?video.duration*job.variant.bw/8:job.estimated;
  const sig=await signature(tracks);
  // Recovery stores only hashes, counts and preferences, never an authorization URL.
  if(job.recover&&job.recover.signature!==sig)throw new AppError('Recovery mismatch','The supplied video playlist is different from the interrupted download.',{stage:'recovery'});
  if(dir&&settings.recovery&&!settings.privacy){record=job.recover||{id:job.id,signature:sig,sourceKey:job.key,title:job.name,host:host(job.input),quality:job.variant.res,format:job.format,counts:{},total:job.total,updated:Date.now()};job.recover=record;checkpoint(job,record,settings)}
  const useStage=!!dir&&!!record;
  if(dir&&!job.recover?.counts?.v)await checkSpace(job.estimated?(job.estimated*(useStage?1.8:1)-(job.recover?job.bytes:0)):0);
  let sources;
  job.phase='Downloading';
  if(useStage){for(const t of tracks)await stage(t,dir,record,control,settings,job,notify);sources=tracks.map(t=>fileTrack(t,dir));job.phase='Converting / saving';notify(job)}
  else sources=tracks.map(t=>liveTrack(t,control,settings,job,notify));
  let out=[];
  if(job.format==='original'){
   for(let i=0;i<sources.length;i++){const t=tracks[i],ext=t.playlist.init?(i?'m4a':'mp4'):(i?(/\.ts(?:\?|$)/i.test(t.playlist.segments[0]?.url)?'ts':'aac'):'ts');const name=job.name+(i?' - audio':'')+'.'+ext;if(i===0&&job.handle&&job.handle.name&&!job.handle.name.toLowerCase().endsWith('.'+ext))throw new AppError('File extension mismatch','Choose a save location with the correct .'+ext+' extension, or use the queue.',{stage:'storage'});const sink=await outputSink(dir,name,{handle:i===0?job.handle:null});out.push(await rawOutput(sources[i],sink,control))}
  }else{
   const sink=await outputSink(dir,job.filename,{handle:job.handle});out=[await mp4Output(sources,sink,control,job,notify)]
  }
  success=true;return out;
 }finally{
  job.connections=0;
  if(success){forgetRecovery(job.id);job.recover=null;if(dir){for await(const [name] of dir.entries())if(/^[va]-(?:init|\d{7})$/.test(name))await dir.removeEntry(name).catch(()=>{})}}
  else if(!record||control.signal.aborted&&job.cancelled){forgetRecovery(job.id);await removeJob(job.id);job.recover=null}
 }
}
