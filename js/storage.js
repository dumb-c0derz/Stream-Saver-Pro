import {AppError,bytes,uuid} from './util.js';
const PREFIX='ssp3.';
export const defaults={theme:'dark',quality:'best',format:'mp4',speed:'auto',bufferMB:32,privacy:false,recovery:true,awake:true,notifications:false,wifiOnly:false,saveMode:'disk',maxActive:1};
export function getLocal(key,fallback){try{return JSON.parse(localStorage.getItem(PREFIX+key))??fallback}catch{return fallback}}
export function setLocal(key,v){try{localStorage.setItem(PREFIX+key,JSON.stringify(v));return true}catch{return false}}
export function getSettings(){return {...defaults,...getLocal('settings',{})}}
export function settingsSave(s){setLocal('settings',s)}
export async function storageInfo(){try{return await navigator.storage?.estimate()||{}}catch{return {}}}
export async function root(){if(!navigator.storage?.getDirectory)return null;try{const r=await navigator.storage.getDirectory();return await r.getDirectoryHandle('stream-saver-v3',{create:true})}catch{return null}}
export async function jobDir(id,create=true){const r=await root();return r?await r.getDirectoryHandle(id,{create}):null}
export async function removeJob(id){const r=await root();try{await r?.removeEntry(id,{recursive:true})}catch{}}
export async function clearTemp(){const r=await root();if(!r)return;for await(const [name] of r.entries())await r.removeEntry(name,{recursive:true});setLocal('recovery',[])}
export async function writeFile(dir,name,content){const h=await dir.getFileHandle(name,{create:true}),w=await h.createWritable();try{await w.write(content);await w.close()}catch(e){await w.abort().catch(()=>{});throw e}return h}
export async function getFile(dir,name){return (await dir.getFileHandle(name)).getFile()}
export async function getBytes(dir,name){return new Uint8Array(await (await getFile(dir,name)).arrayBuffer())}
export function recoveryList(){return getLocal('recovery',[])}
export function saveRecovery(record){const items=recoveryList().filter(x=>x.id!==record.id);items.unshift(record);setLocal('recovery',items.slice(0,30))}
export function forgetRecovery(id){setLocal('recovery',recoveryList().filter(x=>x.id!==id))}
export async function outputSink(dir,name,{handle=null,limit=96*1024*1024}={}){
 const external=!!handle;if(handle?.name)name=handle.name;
 if(!handle&&dir)handle=await dir.getFileHandle(name,{create:true});
 if(handle){const w=await handle.createWritable();let size=0;return {get size(){return size},external,async write(b){await w.write(b);size+=b.byteLength??b.size},async close(){await w.close();return external?{size,external:true,name}:{size,external:false,name,file:await handle.getFile()}},async abort(){await w.abort().catch(()=>{})}}}
 let parts=[],size=0;
 return {get size(){return size},external:false,async write(b){size+=b.byteLength??b.size;if(size>limit)throw new AppError('Memory safety limit','This browser lacks disk-backed storage. Choose a supported save location or a smaller quality.',{stage:'storage'});parts.push(b)},async close(){return {size,name,file:new Blob(parts,{type:name.endsWith('.mp4')?'video/mp4':name.endsWith('.m4a')?'audio/mp4':'application/octet-stream'})}},async abort(){parts=[];size=0}};
}
export async function checkSpace(needed){if(!needed)return;const {quota,usage}=await storageInfo();if(quota&&Number.isFinite(usage)&&quota-usage<needed)throw new AppError('Storage full','Estimated requirement '+bytes(needed)+' exceeds available browser storage ('+bytes(quota-usage)+'). Try lower quality or clear temporary files.',{stage:'storage'})}
export async function pickFile(name){if(typeof window.showSaveFilePicker!=='function')return null;try{return await window.showSaveFilePicker({suggestedName:name})}catch(e){if(e.name==='AbortError')throw e;return null}}
