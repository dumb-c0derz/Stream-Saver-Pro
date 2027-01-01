import {AppError} from './util.js';
export class Mux{
 constructor(){this.worker=new Worker(new URL('../workers/transmux.js',import.meta.url));this.counter=0;this.pending=new Map();this.worker.onmessage=({data:m})=>{const p=this.pending.get(m.id);if(!p)return;clearTimeout(p.timer);this.pending.delete(m.id);m.ok?p.resolve(m.events):p.reject(new AppError('MP4 conversion',m.error,{stage:'conversion'}))};this.worker.onerror=()=>{for(const p of this.pending.values()){clearTimeout(p.timer);p.reject(new AppError('MP4 converter unavailable','Could not load the converter. Try Original format or check your connection.',{stage:'conversion'}))}this.pending.clear()}}
 call(kind,bytes){return new Promise((resolve,reject)=>{const id=++this.counter,timer=setTimeout(()=>{this.pending.delete(id);reject(new AppError('Conversion timeout','The media converter did not respond.',{stage:'conversion'}))},45000);this.pending.set(id,{resolve,reject,timer});this.worker.postMessage({id,kind,bytes:bytes?.buffer},bytes?[bytes.buffer]:[])})}
 init(){return this.call('init')}
 push(bytes){return this.call('push',bytes)}
 close(){this.worker.terminate();for(const p of this.pending.values()){clearTimeout(p.timer);p.reject(new DOMException('Cancelled','AbortError'))}this.pending.clear()}
}
