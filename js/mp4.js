import {AppError} from './util.js';
const error=()=>new AppError('MP4 layout unsupported','Could not safely join these MP4 tracks. Save the original tracks instead.',{stage:'conversion'});
const view=b=>new DataView(b.buffer,b.byteOffset,b.byteLength);
export function boxes(b){const out=[];let p=0;while(p+8<=b.length){const n=view(b).getUint32(p);if(n<8||p+n>b.length)throw error();out.push({type:String.fromCharCode(...b.subarray(p+4,p+8)),data:b.subarray(p,p+n)});p+=n}if(p!==b.length)throw error();return out}
const kids=b=>boxes(b.subarray(8)),find=(a,t)=>{const x=a.find(b=>b.type===t);if(!x)throw error();return x.data};
function wrap(type,items){const b=new Uint8Array(8+items.reduce((s,x)=>s+x.length,0));view(b).setUint32(0,b.length);[...type].forEach((c,i)=>b[4+i]=c.charCodeAt(0));let p=8;for(const x of items){b.set(x,p);p+=x.length}return b}
function set(b,at,n){b=b.slice();view(b).setUint32(at,n);return b}
function trackParts(init){const moov=kids(find(boxes(init),'moov')),tracks=moov.filter(x=>x.type==='trak');if(tracks.length!==1)throw error();const trak=kids(tracks[0].data),tkhd=find(trak,'tkhd'),at=tkhd[8]===1?28:20;return {moov,trak,at,trex:find(kids(find(moov,'mvex')),'trex')}}
export function joinInit(v,a){const V=trackParts(v),A=trackParts(a),trak=(T,id)=>wrap('trak',T.trak.map(x=>x.type==='tkhd'?set(x.data,T.at,id):x.data)),mvhd=find(V.moov,'mvhd');return [find(boxes(v),'ftyp'),wrap('moov',[set(mvhd,mvhd.length-4,3),trak(V,1),trak(A,2),wrap('mvex',[set(V.trex,12,1),set(A.trex,12,2)])])]}
export function rewriteFragment(segment,id,sequence){const output=[];for(const box of boxes(segment)){if(box.type==='mdat')output.push(box.data);else if(box.type==='moof'){output.push(wrap('moof',kids(box.data).map(x=>{if(x.type==='mfhd')return set(x.data,12,sequence());if(x.type!=='traf')return x.data;return wrap('traf',kids(x.data).map(y=>{if(y.type!=='tfhd')return y.data;if(view(y.data).getUint32(8)&1)throw error();return set(y.data,12,id)}))})))}else if(!['sidx','styp','emsg','prft'].includes(box.type))throw error()}return output}
export function isTS(b){return b?.length>=188&&b[0]===0x47&&(b.length<376||b[188]===0x47)}
export function isMP4(b){return b?.length>=8&&['ftyp','styp','moov','moof','free','mdat','sidx','emsg','prft'].includes(String.fromCharCode(...b.subarray(4,8)))}
export function validateInit(b){const bxs=boxes(b);if(!bxs.some(x=>x.type==='moov'))throw error(); // Refuse conventional encrypted sample-entry markers.
 const s=new TextDecoder('latin1').decode(b);if(/(?:encv|enca|pssh)/.test(s))throw new AppError('Encrypted stream','Encrypted MP4 tracks are not supported.',{stage:'conversion'});}
