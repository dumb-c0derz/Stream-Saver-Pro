/* Single-thread core, intentionally loaded only for explicit local-file operations.
   FFmpeg.wasm API: https://github.com/ffmpegwasm/ffmpeg.wasm */
const CORE='https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.10/dist/umd/ffmpeg-core.js';
self.onmessage=async({data:m})=>{
 let core;
 try{
  postMessage({type:'status',text:'Loading local media engine (first use downloads the WASM library)…'});
  importScripts(CORE);
  core=await self.createFFmpegCore({mainScriptUrlOrBlob:CORE+'#'+btoa(JSON.stringify({wasmURL:CORE.replace(/\.js$/,'.wasm')}))});
  core.setLogger?.(({message})=>{if(/error|invalid|failed/i.test(message))postMessage({type:'log',text:message.slice(0,300)})});
  core.setProgress?.(({progress})=>{if(Number.isFinite(progress))postMessage({type:'status',text:'Processing · '+Math.round(Math.max(0,Math.min(1,progress))*100)+'%'})});
  const ins=[];
  for(let i=0;i<m.files.length;i++){const f=m.files[i],ext=(f.name.match(/\.[a-z0-9]{1,6}$/i)||['.mp4'])[0],path='input'+i+ext;core.FS.writeFile(path,new Uint8Array(await f.arrayBuffer()));ins.push(path)}
  let args,output='output.mp4';
  if(m.tool==='remux')args=['-i',ins[0],'-map','0:v:0?','-map','0:a:0?','-c','copy','-movflags','+faststart',output];
  if(m.tool==='audio'){output='output.m4a';args=['-i',ins[0],'-map','0:a:0','-c:a','copy',output]}
  if(m.tool==='trim')args=['-ss',String(m.start),'-i',ins[0],'-t',String(m.end-m.start),'-c','copy','-movflags','+faststart',output];
  if(m.tool==='merge'){core.FS.writeFile('concat.txt',new TextEncoder().encode(ins.map(n=>"file '"+n+"'").join('\n')));args=['-f','concat','-safe','0','-i','concat.txt','-c','copy','-movflags','+faststart',output]}
  if(!args)throw Error('Unknown media tool.');
  postMessage({type:'status',text:'Processing files locally…'});
  core.exec(...args);
  if(core.ret!==0)throw Error('Media conversion failed. Check that the files use compatible codecs.');
  const data=core.FS.readFile(output);const result=data.slice();if(!result.length)throw Error('No output file created.');
  postMessage({type:'done',name:output,bytes:result.buffer},[result.buffer])
 }catch(e){postMessage({type:'error',text:String(e?.message||e).slice(0,400)})}
};
