import {$,bytes,time,downloadBlob,cleanName} from './util.js';
const names={remux:'TS to MP4',audio:'Extract audio',trim:'Video trimmer',merge:'Video merger',thumbnail:'Thumbnail maker',inspect:'Media inspector'};
function loadVideo(file){return new Promise((res,rej)=>{const video=document.createElement('video'),src=URL.createObjectURL(file),timer=setTimeout(()=>{URL.revokeObjectURL(src);rej(Error('Could not read video metadata.'))},12000);video.preload='metadata';video.muted=true;video.playsInline=true;video.onloadedmetadata=()=>{clearTimeout(timer);res({video,release:()=>{video.removeAttribute('src');video.load();URL.revokeObjectURL(src)}})};video.onerror=()=>{clearTimeout(timer);URL.revokeObjectURL(src);rej(Error('This file cannot be decoded by the browser.'))};video.src=src})}
export function setupTools({toast,isBusy,onBusyChange=()=>{}}){
 let selected=null,worker=null,timer=null,toolBusy=false;
 const state=(v,error=false)=>{$('tool-status').textContent=v;$('tool-status').dataset.error=String(error)};
 const cleanup=()=>{worker?.terminate();worker=null;clearTimeout(timer);toolBusy=false;onBusyChange(false);$('run-tool').disabled=false;$('cancel-tool').hidden=true};
 document.querySelectorAll('[data-tool]').forEach(b=>b.onclick=()=>{if(toolBusy)return toast('Finish the current media operation first.');selected=b.dataset.tool;$('tool-title').textContent=names[selected];$('tool-panel').hidden=false;$('tool-files').value='';$('tool-files').multiple=selected==='merge';$('tool-time').hidden=!['trim','thumbnail'].includes(selected);$('end-time').parentElement.hidden=selected==='thumbnail';$('tool-output').replaceChildren();state('');$('tool-panel').scrollIntoView({behavior:'smooth',block:'nearest'})});
 $('close-tool').onclick=()=>{if(toolBusy)return toast('Cancel the current operation first.');$('tool-panel').hidden=true};
 $('cancel-tool').onclick=()=>{cleanup();state('Cancelled.')};
 $('run-tool').onclick=async()=>{
  if(toolBusy)return;if(isBusy())return toast('Wait until video downloads finish before running a media tool.');
  const files=[...$('tool-files').files];if(!files.length)return state('Choose a local media file.',true);
  $('tool-output').replaceChildren();$('run-tool').disabled=true;toolBusy=true;onBusyChange(true);
  try{
   if(['inspect','thumbnail'].includes(selected)){
    const f=files[0],{video,release}=await loadVideo(f);
    try{if(selected==='inspect'){const p=document.createElement('p');p.textContent=[f.name,bytes(f.size),f.type||'Unknown MIME type',time(video.duration),video.videoWidth+' × '+video.videoHeight].join(' · ');$('tool-output').append(p);state('Metadata read locally.')}
     else{const sec=Math.min(Math.max(0,Number($('start-time').value)||0),Math.max(0,video.duration-.05));await new Promise((resolve,reject)=>{let t=setTimeout(()=>reject(Error('Could not decode frame.')),12000);video.onseeked=()=>{clearTimeout(t);resolve()};if(sec===0){if(video.readyState>=2){clearTimeout(t);resolve()}else video.onloadeddata=()=>{clearTimeout(t);resolve()}}video.currentTime=sec});const c=document.createElement('canvas'),scale=Math.min(1,1920/video.videoWidth);c.width=Math.max(1,video.videoWidth*scale);c.height=Math.max(1,video.videoHeight*scale);c.getContext('2d').drawImage(video,0,0,c.width,c.height);const blob=await new Promise(r=>c.toBlob(r,'image/png'));if(!blob)throw Error('Frame capture failed.');downloadBlob(blob,cleanName(f.name)+'-thumbnail.png');state('Thumbnail saved.')}
    }finally{release();cleanup()}return;
   }
   if(selected==='merge'&&files.length<2)throw Error('Select at least two compatible videos.');
   const max=96*1024*1024,combined=files.reduce((n,f)=>n+f.size,0);if(combined>max)throw Error('Local media tools currently have a 96 MB total input limit to protect Android memory.');
   const start=Number($('start-time').value),end=Number($('end-time').value);if(selected==='trim'&&(!Number.isFinite(start)||!Number.isFinite(end)||start<0||end<=start))throw Error('Choose a valid start and end time.');
   worker=new Worker(new URL('../workers/media-tools.js',import.meta.url));$('cancel-tool').hidden=false;state('Starting media engine…');let lastLog='';
   worker.onmessage=({data:m})=>{if(m.type==='status')state(m.text);if(m.type==='log')lastLog=m.text;if(m.type==='error'){state(m.text+(lastLog?' · '+lastLog:''),true);cleanup()}if(m.type==='done'){const name=cleanName(files[0].name.replace(/\.[^.]+$/,''))+'-'+selected+(m.name.endsWith('.m4a')?'.m4a':'.mp4');const blob=new Blob([m.bytes],{type:m.name.endsWith('.m4a')?'audio/mp4':'video/mp4'});const b=document.createElement('button');b.className='primary full';b.textContent='Save '+name+' · '+bytes(blob.size);b.onclick=()=>downloadBlob(blob,name);$('tool-output').append(b);state('Ready. Processing was performed locally.');cleanup()}};
   worker.onerror=()=>{state('Media engine failed to load. Check the internet connection and try a smaller file.',true);cleanup()};timer=setTimeout(()=>{state('Media operation timed out.',true);cleanup()},10*60*1000);worker.postMessage({tool:selected,files,start,end});
  }catch(e){state(e.message,true);cleanup()}
 };
}
