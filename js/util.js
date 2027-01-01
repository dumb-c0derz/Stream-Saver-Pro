export const VERSION='3.0.0';
export const $=id=>document.getElementById(id);
export const sleep=ms=>new Promise(r=>setTimeout(r,ms));
export class AppError extends Error {
 constructor(category,message,{stage='download',status=null,retryable=false}={}){super(message);Object.assign(this,{category,stage,status,retryable});}
}
export function url(value,base){try{const u=new URL(value,base);if(!['https:','http:'].includes(u.protocol)||u.username||u.password)throw Error();return u;}catch{throw new AppError('Invalid URL','Enter a valid HTTP(S) video link.',{stage:'source'});}}
export function host(value){try{return new URL(value).hostname}catch{return 'Unknown'}}
export function cleanName(s='video'){return String(s).replace(/[\\/:*?"<>|\u0000-\u001f]/g,' ').replace(/\s+/g,' ').trim().slice(0,110)||'video'}
export function bytes(n){if(!Number.isFinite(n)||n<0)return '—';if(n===0)return '0 B';const i=Math.min(3,Math.floor(Math.log(n)/Math.log(1024)));return (n/1024**i).toFixed(i?1:0)+' '+['B','KB','MB','GB'][i]}
export function time(s){if(!Number.isFinite(s)||s<0)return '—';s=Math.round(s);return s>=3600?Math.floor(s/3600)+'h '+Math.floor(s%3600/60)+'m':s>=60?Math.floor(s/60)+'m '+s%60+'s':s+'s'}
export function fmtDate(t){return new Date(t).toLocaleString()}
export function uuid(){return globalThis.crypto?.randomUUID?.()||Date.now().toString(36)+Math.random().toString(36).slice(2)}
export function aborted(signal){if(signal?.aborted)throw new DOMException('Cancelled','AbortError')}
export function abortable(ms,signal){return new Promise((resolve,reject)=>{if(signal?.aborted)return reject(new DOMException('Cancelled','AbortError'));const done=()=>{clearTimeout(timer);signal?.removeEventListener('abort',cancel);resolve()};const cancel=()=>{clearTimeout(timer);signal?.removeEventListener('abort',cancel);reject(new DOMException('Cancelled','AbortError'))};const timer=setTimeout(done,ms);signal?.addEventListener('abort',cancel,{once:true})})}
export function safeError(e,stage='download'){if(e instanceof AppError)return e;if(e?.name==='AbortError')return new AppError('Cancelled','Operation cancelled.',{stage});if(e?.name==='QuotaExceededError')return new AppError('Storage full','Not enough browser storage. Clear temporary files or choose another destination.',{stage});if(e instanceof TypeError)return new AppError('Network / possible CORS','The browser could not read the resource. Check the connection and whether cross-origin access is permitted.',{stage,retryable:true});return new AppError('Unexpected error',String(e?.message||e).replace(/https?:\/\/[^\s]+/g,'[URL removed]').slice(0,350),{stage})}
export async function request(value,{signal,stage='download',headers={},timeout=30000}={}){
 const controller=new AbortController(), onAbort=()=>controller.abort(); signal?.addEventListener('abort',onAbort,{once:true});if(signal?.aborted)controller.abort();
 const timer=setTimeout(()=>controller.abort(),timeout);
 try{
 const r=await fetch(value,{mode:'cors',credentials:'omit',signal:controller.signal,headers});
 if(!r.ok){const status=r.status;await r.body?.cancel().catch(()=>{});throw new AppError(status===401||status===403?'Authorization required':status===429?'Rate limited':'HTTP error',status===401||status===403?'Access denied or authorization expired. Obtain a fresh authorized link.':'Server returned HTTP '+status+'.',{stage,status,retryable:status===429||status>=500||status===408})}
 // Keep the controller active until the returned response body is consumed.
 return {response:r,done(){clearTimeout(timer);signal?.removeEventListener('abort',onAbort)}};
 }catch(e){clearTimeout(timer);signal?.removeEventListener('abort',onAbort);if(e.name==='AbortError'&&!signal?.aborted)throw new AppError('Timeout','Network request timed out.',{stage,retryable:true});throw safeError(e,stage)}
}
export async function readText(value,opt={}){
 const {response:r,done}=await request(value,opt);
 try{const reader=r.body?.getReader();if(!reader)return {text:await r.text(),url:r.url||value,type:r.headers.get('content-type')||''};const decoder=new TextDecoder();let text='',size=0;
 for(;;){const {value:chunk,done:end}=await reader.read();if(end)break;size+=chunk.byteLength;if(size>4*1024*1024){await reader.cancel();throw new AppError('Unsupported response','Page or playlist is too large.',{stage:opt.stage||'source'})}text+=decoder.decode(chunk,{stream:true})}
 return {text:text+decoder.decode(),url:r.url||value,type:r.headers.get('content-type')||''};
 }finally{done()}
}
export async function readBytes(value,opt={}){
 const {response:r,done}=await request(value,opt);
 try{const reader=r.body?.getReader();if(!reader)return new Uint8Array(await r.arrayBuffer());const chunks=[];let size=0;
 for(;;){const {value:chunk,done:end}=await reader.read();if(end)break;size+=chunk.byteLength;if(size>(opt.limit||32*1024*1024)){await reader.cancel();throw new AppError('Segment too large','A single video segment exceeds the safe buffer limit.',{stage:'download'})}chunks.push(chunk);opt.onBytes?.(chunk.byteLength)}
 const result=new Uint8Array(size);let p=0;for(const c of chunks){result.set(c,p);p+=c.byteLength}return result;
 }catch(e){if(e.name==='AbortError'&&!opt.signal?.aborted)throw new AppError('Timeout','Segment timed out.',{retryable:true});throw e}finally{done()}
}
export async function fingerprint(s){const data=new TextEncoder().encode(s);if(globalThis.crypto?.subtle){const hash=await crypto.subtle.digest('SHA-256',data);return [...new Uint8Array(hash)].map(n=>n.toString(16).padStart(2,'0')).join('')}let h=2166136261;for(const n of data)h=Math.imul(h^n,16777619);return String(h>>>0)}
export function downloadBlob(blob,filename){const a=document.createElement('a'),href=URL.createObjectURL(blob);a.href=href;a.download=filename;a.click();setTimeout(()=>URL.revokeObjectURL(href),60000)}
