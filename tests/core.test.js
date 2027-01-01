
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {resolveVideo,parseMaster,parseMedia,bunnyEmbed,candidates} from '../js/providers.js';
import {Control,Adaptive,ordered,execute} from '../js/engine.js';
import {defaults,outputSink,saveRecovery,recoveryList} from '../js/storage.js';
import {safeError,readBytes} from '../js/util.js';
const hls='#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=600000,RESOLUTION=640x360\n360p/index.m3u8\n#EXT-X-STREAM-INF:BANDWIDTH=3000000,RESOLUTION=1920x1080\n1080p/index.m3u8';
const media='#EXTM3U\n#EXT-X-VERSION:7\n#EXT-X-MAP:URI="init.mp4"\n#EXTINF:2.5,\nseg0.m4s\n#EXTINF:2.5,\nseg1.m4s\n#EXT-X-ENDLIST';
const fakeResponse=(body,type='text/plain',status=200)=>new Response(body,{status,headers:{'content-type':type}});
const id='11111111-1111-4111-8111-111111111111',play='https://player.mediadelivery.net/play/123/'+id+'?token=example&expires=99999&v=2',embed='https://player.mediadelivery.net/embed/123/'+id+'?token=example&expires=99999',master='https://vz-example.b-cdn.net/bcdn_token=example&expires=99999/'+id+'/playlist.m3u8';
function mockFetch(fn){globalThis.fetch=fn}
test('master sort and relative signed path preservation',()=>{const r=parseMaster(hls,master);assert.equal(r.variants[0].res,'1920x1080');assert(r.variants[0].url.includes('bcdn_token=example'));assert.equal(r.variants.length,2)});
test('playlist duration, init, and encryption rejection',()=>{const r=parseMedia(media,'https://cdn.example/p/video.m3u8');assert.equal(r.duration,5);assert.equal(r.init,'https://cdn.example/p/init.mp4');assert.equal(r.segments[1].time,2.5);assert.throws(()=>parseMedia(media.replace('#EXTINF:2.5,','#EXT-X-KEY:METHOD=AES-128,URI="key"\n#EXTINF:2.5,'),'https://cdn.example/p/a.m3u8'),/Encrypted/);assert.throws(()=>parseMedia(media.replace('#EXT-X-ENDLIST',''),'https://cdn.example/p/a.m3u8'),/finished/)});
test('Bunny play conversion, authorized parameters, and no wrong video matching',async()=>{const called=[];mockFetch(async u=>{called.push(String(u));if(String(u)===embed)return fakeResponse(JSON.stringify({url:master}));if(String(u)===master)return fakeResponse(hls);return fakeResponse('', 'text/plain',404)});const x=await resolveVideo(play);assert.equal(x.provider,'Bunny Stream');assert.equal(called[0],embed);assert.equal(x.variants[0].res,'1920x1080');assert(bunnyEmbed(new URL(play)));});
test('Cloudflare known route, generic relative HLS, MP4, and Redshore CORS',async()=>{const cf='https://iframe.videodelivery.net/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',cm='https://videodelivery.net/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/manifest/video.m3u8';mockFetch(async u=>{if(String(u).includes('redshoremedia.com'))throw new TypeError('Failed to fetch');if(String(u)===cm||String(u)==='https://other.example/stream/master.m3u8')return fakeResponse(hls);if(String(u)==='https://other.example/watch')return fakeResponse('<title>Example</title><source src="/stream/master.m3u8">');return fakeResponse('', 'text/plain',404)});assert.equal((await resolveVideo(cf)).provider,'Cloudflare Stream');assert.equal((await resolveVideo('https://other.example/watch')).name,'Example');assert((await resolveVideo('https://other.example/video.mp4')).variants[0].mp4);await assert.rejects(resolveVideo('https://redshoremedia.com/v/example'),e=>e.category==='CORS / network');});
test('adaptive concurrency, buffer budgeting, ordered output and retry',async()=>{let active=0,peak=0,failed=0;mockFetch(async u=>{active++;peak=Math.max(peak,active);const i=Number(String(u).split('/').at(-1));await new Promise(r=>setTimeout(r,10*(5-i)));active--;if(i===1&&failed++===0)return fakeResponse('retry','text/plain',503);return fakeResponse(new Uint8Array([i]),'application/octet-stream')});const segs=Array.from({length:5},(_,i)=>({url:'https://test.example/'+i})),j={},out=[];for await(const x of ordered(segs,new Control(),{...defaults,speed:'balanced',bufferMB:16},j))out.push(x.bytes[0]);assert.deepEqual(out,[0,1,2,3,4]);assert(peak>1&&peak<=4);assert.equal(j.retries,1);const a=new Adaptive({...defaults,speed:'extreme',bufferMB:8});assert(a.window()<=4)});
test('pause and cancel controls',async()=>{const c=new Control();c.pause();let completed=false;const p=c.wait().then(()=>completed=true);await new Promise(r=>setTimeout(r,5));assert.equal(completed,false);c.resume();await p;assert.equal(completed,true);c.pause();const wait=c.wait();c.cancel();await assert.rejects(wait,e=>e.name==='AbortError')});
test('memory fallback limits and disk sink write order',async()=>{const sink=await outputSink(null,'tiny.mp4',{limit:5});await sink.write(new Uint8Array([1,2]));await assert.rejects(sink.write(new Uint8Array(5)),e=>e.category==='Memory safety limit');let data=[];const handle={async createWritable(){return {async write(b){data.push(...b)},async close(){},async abort(){}}}};const disk=await outputSink(null,'disk.mp4',{handle});await disk.write(new Uint8Array([1,2]));await disk.write(new Uint8Array([3]));assert.deepEqual(data,[1,2,3]);assert.equal((await disk.close()).size,3)});
test('actual native fMP4 output plays in ffprobe; no external media',async t=>{
 try{execFileSync('ffmpeg',['-version'],{stdio:'ignore'});execFileSync('ffprobe',['-version'],{stdio:'ignore'})}catch{return t.skip('ffmpeg unavailable')}
 const dir=mkdtempSync(join(tmpdir(),'stream-saver-test-'));
 try{
  execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-f','lavfi','-i','color=c=teal:s=160x90:r=10:d=2','-c:v','libx264','-pix_fmt','yuv420p','-g','10','-sc_threshold','0','-f','hls','-hls_time','1','-hls_segment_type','fmp4','-hls_segment_filename',join(dir,'video%d.m4s'),join(dir,'video.m3u8')],{stdio:'pipe'});
  const original=readFileSync(join(dir,'video.m3u8'),'utf8');mockFetch(async u=>{try{const n=new URL(u).pathname.split('/').at(-1);return fakeResponse(readFileSync(join(dir,n)),n.endsWith('.m3u8')?'application/vnd.apple.mpegurl':'application/octet-stream')}catch{return fakeResponse('', 'text/plain',404)}});
  const v={res:'160x90',bw:100000,url:'https://fixture.example/video.m3u8'},job={id:'synthetic',input:v.url,result:{provider:'Direct HLS',audios:[]},variant:v,format:'mp4',name:'synthetic',filename:'synthetic.mp4',key:'test'};
  const [out]=await execute(job,{...defaults,recovery:false},new Control());const fp=join(dir,'out.mp4');writeFileSync(fp,new Uint8Array(await out.file.arrayBuffer()));const info=JSON.parse(execFileSync('ffprobe',['-v','error','-show_streams','-of','json',fp],{encoding:'utf8'}));assert.equal(info.streams[0].codec_name,'h264');assert.equal(info.streams[0].width,160);assert(Number(info.streams[0].duration)>1);assert.equal(job.done,parseMedia(original,v.url).segments.length);
 }finally{rmSync(dir,{recursive:true,force:true})}
});
test('native separate video and audio tracks join into playable MP4',async t=>{
 try{execFileSync('ffmpeg',['-version'],{stdio:'ignore'});execFileSync('ffprobe',['-version'],{stdio:'ignore'})}catch{return t.skip('ffmpeg unavailable')}
 const dir=mkdtempSync(join(tmpdir(),'stream-saver-av-'));try{
  for(const [label,lavfi,codec] of [['v','color=c=teal:s=160x90:r=10:d=2',['-c:v','libx264','-pix_fmt','yuv420p','-g','10','-sc_threshold','0']],['a','anullsrc=r=48000:cl=stereo:d=2',['-c:a','aac']]]){
   execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-f','lavfi','-i',lavfi,...codec,'-f','hls','-hls_time','1','-hls_segment_type','fmp4','-hls_fmp4_init_filename',label+'init.mp4','-hls_segment_filename',join(dir,label+'%d.m4s'),join(dir,label+'.m3u8')],{stdio:'pipe'})
  }
  mockFetch(async u=>{try{return fakeResponse(readFileSync(join(dir,new URL(u).pathname.split('/').at(-1))))}catch{return fakeResponse('', 'text/plain',404)}});
  const v={res:'160x90',bw:100000,url:'https://fixture.example/v.m3u8',group:'audio'},job={id:'synthetic-av',input:v.url,result:{provider:'Direct HLS',audios:[{group:'audio',def:true,url:'https://fixture.example/a.m3u8'}]},variant:v,format:'mp4',name:'synthetic-av',filename:'synthetic-av.mp4',key:'av'};
  const [out]=await execute(job,{...defaults,recovery:false},new Control());const fp=join(dir,'out.mp4');writeFileSync(fp,new Uint8Array(await out.file.arrayBuffer()));const info=JSON.parse(execFileSync('ffprobe',['-v','error','-show_streams','-of','json',fp],{encoding:'utf8'}));assert.deepEqual(info.streams.map(s=>s.codec_name),['h264','aac']);assert(info.streams.every(s=>Number(s.duration)>1));
 }finally{rmSync(dir,{recursive:true,force:true})}
});
test('disk-backed recovery reuses already staged segments without persisting URLs',async()=>{
 class Dir {
  entriesMap=new Map();
  async getDirectoryHandle(n,{create=false}={}){if(!this.entriesMap.has(n)){if(!create)throw Error('not found');this.entriesMap.set(n,new Dir())}return this.entriesMap.get(n)}
  async getFileHandle(n,{create=false}={}){if(!this.entriesMap.has(n)){if(!create)throw Error('not found');this.entriesMap.set(n,new DiskFile(n))}return this.entriesMap.get(n)}
  async *entries(){yield* this.entriesMap.entries()}
  async removeEntry(n){this.entriesMap.delete(n)}
 }
 class DiskFile{
  constructor(n){this.name=n;this.blob=new Blob()}
  async getFile(){return this.blob}
  async createWritable(){let parts=[];return {write:async b=>parts.push(b),close:async()=>{this.blob=new Blob(parts)},abort:async()=>{parts=[]}}}
 }
 const storageMem=new Map(),disk=new Dir();globalThis.localStorage={getItem:k=>storageMem.get(k),setItem:(k,v)=>storageMem.set(k,v)};
 Object.defineProperty(navigator,'storage',{value:{getDirectory:async()=>disk,estimate:async()=>({quota:10**9,usage:0})},configurable:true});
 const u='https://fixture.example/private/playlist.m3u8?token=SECRET',v={res:'Original',bw:0,url:u},job={id:'stage1',key:'h',input:u,result:{provider:'Direct HLS',audios:[]},variant:v,format:'original',name:'Synthetic',filename:'Synthetic.ts'};
 let failed=true,seen=[];
 const pl='#EXTM3U\n#EXTINF:1,\ns0.ts\n#EXTINF:1,\ns1.ts\n#EXTINF:1,\ns2.ts\n#EXT-X-ENDLIST';
 mockFetch(async x=>{const n=new URL(x).pathname.split('/').at(-1);if(n==='playlist.m3u8')return fakeResponse(pl);seen.push(n);if(n==='s1.ts'&&failed)return fakeResponse('denied','text/plain',403);return fakeResponse(new Uint8Array([n==='s0.ts'?0:n==='s1.ts'?1:2]))});
 const prefs={...defaults,speed:'saver',bufferMB:8,recovery:true};
 // A one-segment window ensures an earlier completed checkpoint.
 const ctrl=new Control();
 const tiny={...prefs,bufferMB:2,speed:'saver'}; // adaptive lower bound is 8MB; force failure in second window.
 mockFetch(async x=>{const n=new URL(x).pathname.split('/').at(-1);if(n==='playlist.m3u8')return fakeResponse(pl);seen.push(n);if(n==='s2.ts'&&failed)return fakeResponse('denied','text/plain',403);return fakeResponse(new Uint8Array([n==='s0.ts'?0:n==='s1.ts'?1:2]))});
 try{
  await assert.rejects(execute(job,tiny,ctrl),e=>e.category==='Authorization required');
  const record=recoveryList()[0];assert.equal(record.counts.v,2);assert(!JSON.stringify(record).includes('SECRET'));
  failed=false;seen=[];const [out]=await execute(job,tiny,new Control());assert.deepEqual([...new Uint8Array(await out.file.arrayBuffer())],[0,1,2]);assert.deepEqual(seen,['s2.ts']);assert.equal(recoveryList().length,0);
 }finally{delete navigator.storage;delete globalThis.localStorage}
});
test('V1 Bunny scanner finds matching signed playlist after more than 12 unrelated playlists',async()=>{
 const many=Array.from({length:20},(_,i)=>'"https://other.example/'+i+'/playlist.m3u8"').join(' ');
 const escaped=master.replaceAll('&','&amp;').replaceAll('/','\\/');
 const original=master;
 const calls=[];
 mockFetch(async u=>{calls.push(String(u));if(String(u)===embed)return fakeResponse(many+' "'+escaped+'"');if(String(u)===original)return fakeResponse(hls);return fakeResponse('', 'text/plain',404)});
 const r=await resolveVideo(play);assert.equal(r.provider,'Bunny Stream');assert.equal(r.variants.length,2);assert.equal(calls[1],original);
});
test('Bunny fallback preserves authorized query parameters on alternate official embed',async()=>{
 const alternative=embed.replace('player.mediadelivery.net','iframe.mediadelivery.net'),calls=[];
 mockFetch(async u=>{calls.push(String(u));if(String(u)===embed)return fakeResponse('<title>No source</title>');if(String(u)===alternative)return fakeResponse(JSON.stringify({hls:master}));if(String(u)===master)return fakeResponse(hls);return fakeResponse('', 'text/plain',404)});
 assert.equal((await resolveVideo(play)).provider,'Bunny Stream');assert.deepEqual(calls,[embed,alternative,master]);
});
test('Bunny explicit authorization denial is not retried through another hostname',async()=>{
 const calls=[];mockFetch(async u=>{calls.push(String(u));return fakeResponse('Denied','text/plain',403)});
 await assert.rejects(resolveVideo(play),e=>e.category==='Authorization required');assert.deepEqual(calls,[embed]);
});
test('Bunny iframe input can fall back to player after a cross-origin network failure',async()=>{
 const primary=embed.replace('player.mediadelivery.net','iframe.mediadelivery.net'),calls=[];
 mockFetch(async u=>{calls.push(String(u));if(String(u)===primary)throw new TypeError('Failed to fetch');if(String(u)===embed)return fakeResponse(JSON.stringify({hls:master}));if(String(u)===master)return fakeResponse(hls);return fakeResponse('', 'text/plain',404)});
 assert.equal((await resolveVideo(primary)).provider,'Bunny Stream');assert.deepEqual(calls,[primary,embed,master]);
});
