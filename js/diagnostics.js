import {getLocal,setLocal} from './storage.js';
import {host,uuid,safeError} from './util.js';
export const history=()=>getLocal('history',[]);
export const diagnostics=()=>getLocal('diagnostics',[]);
export const compatibility=()=>getLocal('compatibility',[]);
function updateCompat(entry,success){const list=compatibility();const key=entry.host,old=list.find(x=>x.host===key)||{host:key,ok:0,failed:0};const row={...old,provider:entry.provider||old.provider||'Unknown',ok:old.ok+(success?1:0),failed:old.failed+(success?0:1),last:Date.now(),reason:success?'Completed':entry.category,avgSpeed:success?(old.avgSpeed?(old.avgSpeed+entry.speed)/2:entry.speed):old.avgSpeed};setLocal('compatibility',[row,...list.filter(x=>x.host!==key)].slice(0,100))}
export function logFailure(input,error,settings,extras={}){const e=safeError(error,extras.stage),entry={id:uuid(),host:host(input),provider:extras.provider||'Unknown',timestamp:Date.now(),category:e.category,stage:e.stage,status:e.status,reason:String(e.message).replace(/https?:\/\/[^\s]+/g,'[URL redacted]').replace(/(?:bcdn_token|token|expires|signature|sig)=[^&\s]+/gi,'[parameter redacted]'),attempts:extras.attempts||0,browser:(navigator.userAgent||'').slice(0,180),online:navigator.onLine!==false,version:'3.0.0'};if(!settings.privacy){setLocal('diagnostics',[entry,...diagnostics()].slice(0,200));updateCompat(entry,false)}return entry}
export function logSuccess(job,settings){const entry={id:job.id,host:host(job.input),title:job.name,provider:job.result.provider,quality:job.variant.res,format:job.format,timestamp:Date.now(),size:job.outputSize||job.bytes,speed:job.average||0,key:job.key};if(!settings.privacy){setLocal('history',[entry,...history()].slice(0,200));updateCompat(entry,true)}return entry}
export function clearHistory(){setLocal('history',[])}
export function clearDiagnostics(){setLocal('diagnostics',[]);setLocal('compatibility',[])}
export function exportReport(){return {version:'3.0.0',exportedAt:new Date().toISOString(),diagnostics:diagnostics(),compatibility:compatibility()}}
export function csv(rows){if(!rows.length)return '';const keys=Object.keys(rows[0]),quote=v=>'"'+String(v??'').replace(/"/g,'""')+'"';return [keys.map(quote).join(','),...rows.map(r=>keys.map(k=>quote(r[k])).join(','))].join('\r\n')}
