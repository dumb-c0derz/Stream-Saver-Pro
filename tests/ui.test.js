import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
class N{
 constructor(id=''){this.id=id;this.value='';this.textContent='';this.hidden=false;this.disabled=false;this.dataset={};this.children=[];this.options=[];this.classList={toggle(){}};this.checked=false;this.listeners={};this.parentElement={hidden:false,previousElementSibling:{hidden:false}}}
 addEventListener(e,cb){this.listeners[e]=cb}
 dispatchEvent(e){this.listeners[e.type]?.(e)}
 replaceChildren(...c){this.children=c;if(c[0]?.value!==undefined){this.options=c;this.value=String(c[0].value)}}
 append(...c){this.children.push(...c)}
 removeAttribute(){} pause(){}load(){}play(){return Promise.resolve()} scrollIntoView(){} 
 get selectedIndex(){return Number(this.value)||0}set selectedIndex(n){this.value=String(n)}
 getContext(){return {clearRect(){},beginPath(){},moveTo(){},lineTo(){},stroke(){}}}
}
test('mobile app UI boot, batch toggle, source detection and queue completion',async()=>{
 const nodes=new Map();for(const m of html.matchAll(/id="([^"]+)"/g))nodes.set(m[1],new N(m[1]));
 for(const m of html.matchAll(/<input[^>]*id="([^"]+)"[^>]*type="checkbox"|<input[^>]*type="checkbox"[^>]*id="([^"]+)"/g)){nodes.get(m[1]||m[2]).type='checkbox'}
 for(const id of ['batch-box','video-result','preview-video','recover-notice','history-failures','history-providers'])nodes.get(id).hidden=true;
 const nav=['home','downloads','history','tools','settings'].map(n=>Object.assign(new N(),{dataset:{nav:n}}));const tools=['remux','audio','trim','merge','inspect','thumbnail'].map(n=>Object.assign(new N(),{dataset:{tool:n}}));const history=['success','failures','providers'].map(n=>Object.assign(new N(),{dataset:{history:n}}));const pages=[...nodes.values()].filter(n=>n.id.startsWith('page-'));
 const doc={getElementById:id=>nodes.get(id)||null,querySelectorAll(q){if(q==='.page')return pages;if(q.includes('data-nav'))return nav;if(q.includes('data-tool'))return tools;if(q.includes('data-history'))return history;return []},querySelector:()=>new N(),createElement:()=>new N(),documentElement:new N(),addEventListener(){},visibilityState:'visible',head:new N()};
 globalThis.document=doc;globalThis.window={addEventListener(){},scrollTo(){},history:{replaceState(){}}};globalThis.location={protocol:'http:',search:'',hash:'',pathname:'/'};globalThis.matchMedia=()=>({matches:false,addEventListener(){}});globalThis.Option=function(label,value){return {label,value}};globalThis.confirm=()=>true;
 const mem=new Map();globalThis.localStorage={getItem:k=>mem.get(k),setItem:(k,v)=>mem.set(k,v)};Object.defineProperty(navigator,'onLine',{value:true,configurable:true});
 globalThis.fetch=async()=>new Response(new Uint8Array([0,0,0,12,102,116,121,112,0,0,0,0]),{headers:{'content-type':'video/mp4','content-length':'12'}});
 await import('../js/app.js');
 assert.equal(nodes.get('home-queue').textContent,0);
 nodes.get('batch-toggle').onclick();assert.equal(nodes.get('batch-box').hidden,false);nodes.get('batch-toggle').onclick();assert.equal(nodes.get('batch-box').hidden,true);
 nodes.get('source-url').value='https://fixture.example/video.mp4';await nodes.get('find-video').onclick();assert.equal(nodes.get('video-result').hidden,false);assert.equal(nodes.get('detected-provider').textContent,'Direct MP4');
 await nodes.get('add-queue').onclick();await new Promise(r=>setTimeout(r,350));assert.equal(nodes.get('home-done').textContent,1);assert.equal(nodes.get('home-queue').textContent,0);
});
