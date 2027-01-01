
import {AppError,url,host,request,readText,safeError} from './util.js';
export const attr=(line,key)=>{const r=line.match(new RegExp('[:,]'+key+'=("[^"]*"|[^,]*)'));return r?.[1]?.replace(/^"|"$/g,'')};
const sourceError=(category,msg)=>new AppError(category,msg,{stage:'source'});
export const decode=s=>s.replace(/&amp;|&#38;|&#x26;/gi,'&').replace(/&quot;|&#34;|&#x22;/gi,'"').replace(/\\u([0-9a-f]{4})/gi,(_,c)=>String.fromCharCode(parseInt(c,16))).replace(/\\\//g,'/');
export function bunnyEmbed(u){if(u.protocol!=='https:'||!['player.mediadelivery.net','iframe.mediadelivery.net'].includes(u.hostname))return null;const m=u.pathname.match(/^\/(embed|play)\/(\d+)\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\/?$/i);return m?{kind:m[1],library:m[2],video:m[3].toLowerCase()}:null}
export function cloudflareMaster(u){if(/\.(?:m3u8|mp4|ts|m4s)$/i.test(u.pathname)||!/(^|\.)(videodelivery\.net|cloudflarestream\.com)$/.test(u.hostname))return null;const id=u.pathname.split('/').find(p=>/^([a-f0-9]{32}|eyJ[\w.-]+)$/i.test(p));return id?'https://'+u.hostname.replace(/^iframe\./,'')+'/'+id+'/manifest/video.m3u8':null}
export function candidates(text,base){const s=decode(text),items=new Set();for(const re of [/(?:https?:\/\/|\/\/)[^\s"'<>\\]+?\.(?:m3u8|mp4)(?:\?[^\s"'<>\\]*)?/gi,/["']([^"'<>\s]+?\.(?:m3u8|mp4)(?:\?[^"'<>\s]*)?)["']/gi])for(const m of s.matchAll(re)){try{items.add(url(m[1]||m[0],base).href)}catch{}}return [...items].sort((a,b)=>Number(/\.mp4(?:\?|$)/i.test(a))-Number(/\.mp4(?:\?|$)/i.test(b))).slice(0,12)}
export function explicitBunnyManifest(html,video){
  // Normalize common HTML and JSON escaping without executing player scripts.
  const decoded=html.replace(/&amp;|&#38;|&#x26;/gi,'&')
    .replace(/&quot;|&#34;|&#x22;/gi,'"')
    .replace(/\\u002[fF]/g,'/').replace(/\\u0026/g,'&')
    .replace(/\\u003[dD]/g,'=').replace(/\\\//g,'/');
  const candidates=decoded.match(/https:\/\/[^\s"'<>\\]+?\.m3u8(?:\?[^\s"'<>\\]*)?/gi)||[];
  for(const candidate of candidates){
    try{
      const u=new URL(candidate);
      if(u.protocol==='https:'&&u.hostname.endsWith('.b-cdn.net')&&
         u.pathname.toLowerCase().endsWith('/'+video+'/playlist.m3u8')) return candidate;
    }catch{}
  }
  return null;
}

function metadata(text,base){const name=decode((text.match(/<title[^>]*>([\s\S]*?)<\/title>/i)||[])[1]||'').replace(/<[^>]*>/g,'').trim().slice(0,180);let thumbnail='';for(const tag of text.matchAll(/<meta\b[^>]*>/gi)){if(/(?:property|name)\s*=\s*["']og:image["']/i.test(tag[0])){try{thumbnail=url(decode(tag[0].match(/content\s*=\s*["']([^"']+)/i)?.[1]||''),base).href}catch{}break}}return {name,thumbnail}}
function validate(text){if(!text.trimStart().startsWith('#EXTM3U'))throw sourceError('Invalid playlist','The URL did not return an HLS playlist.');if(/#EXT-X-(?:SESSION-)?KEY:(?!METHOD=NONE(?:,|\r?$))/m.test(text))throw sourceError('Encrypted stream','Encrypted/DRM streams are not supported.')}
export function parseMaster(text,base){validate(text);const lines=text.split(/\r?\n/).map(s=>s.trim()).filter(Boolean),variants=[],audios=[];for(let i=0;i<lines.length;i++){const l=lines[i];if(l.startsWith('#EXT-X-MEDIA:')&&attr(l,'TYPE')==='AUDIO'&&attr(l,'URI'))audios.push({group:attr(l,'GROUP-ID'),name:attr(l,'NAME'),def:attr(l,'DEFAULT')==='YES',url:url(attr(l,'URI'),base).href});if(l.startsWith('#EXT-X-STREAM-INF:')&&lines[i+1]&&!lines[i+1].startsWith('#'))variants.push({res:attr(l,'RESOLUTION')||'Original',bw:+attr(l,'BANDWIDTH')||0,codecs:attr(l,'CODECS')||'',group:attr(l,'AUDIO'),url:url(lines[i+1],base).href})}
 if(!variants.length&&lines.some(l=>l.startsWith('#EXTINF')))variants.push({res:'Original quality',bw:0,url:base});if(!variants.length)throw sourceError('Unsupported playlist','No video quality was found.');return {variants:variants.sort((a,b)=>b.bw-a.bw),audios}}
export function parseMedia(text,base){validate(text);if(!text.includes('#EXT-X-ENDLIST'))throw sourceError('Live stream','Only finished videos are supported.');if(/#EXT-X-BYTERANGE|#EXT-X-DISCONTINUITY(?=\r?$)/m.test(text)|| (text.match(/#EXT-X-MAP:/g)||[]).length>1)throw sourceError('Unsupported playlist','Byte ranges or changing timelines/maps are not supported yet.');
 const segments=[];let init=null,dur=0,total=0;for(const l of text.split(/\r?\n/).map(s=>s.trim())){if(l.startsWith('#EXT-X-MAP:')){if(attr(l,'BYTERANGE'))throw sourceError('Unsupported playlist','Byte-range initialization is unsupported.');init=url(attr(l,'URI'),base).href}if(l.startsWith('#EXTINF:'))dur=Number(l.slice(8).split(',')[0])||0;if(l&&!l.startsWith('#')){segments.push({url:url(l,base).href,duration:dur,time:total});total+=dur;dur=0}}if(!segments.length)throw sourceError('Invalid playlist','No media segments found.');return {init,segments,duration:total,base}}
export async function mediaPlaylist(value,opt={}){const r=await readText(value,{...opt,stage:'playlist'});return parseMedia(r.text,r.url)}
async function resource(value,opt){const {response:r,done}=await request(value,{...opt,stage:'source'});const type=r.headers.get('content-type')||'',base=r.url||value;try{if(type.includes('video/mp4')){await r.body?.cancel();return {mp4:true,url:base,size:Number(r.headers.get('content-length'))||null}}if(type.startsWith('video/')||type.startsWith('audio/')){await r.body?.cancel();throw sourceError('Unsupported media','This media type is not supported.')}const rd=r.body?.getReader();if(!rd)return {text:await r.text(),url:base};let length=0,text='',dec=new TextDecoder();for(;;){const {value:c,done:e}=await rd.read();if(e)break;length+=c.byteLength;if(length>4*1024*1024){await rd.cancel();throw sourceError('Unsupported response','Page too large.')}text+=dec.decode(c,{stream:true})}return {text:text+dec.decode(),url:base}}finally{done()}}
export async function resolveVideo(value,opt={},depth=0){
 const u=url(value),bunny=bunnyEmbed(u),cf=cloudflareMaster(u);const result=(provider,parsed,meta={})=>({provider,host:host(value),name:meta.name||'Video',thumbnail:meta.thumbnail||'',...parsed});
 if(bunny){
  let master,meta={};
  if(opt.bunnyCDN){
   if(!/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.b-cdn\.net$/i.test(opt.bunnyCDN))throw sourceError('Invalid CDN','Enter a Bunny b-cdn.net hostname.');
   master='https://'+opt.bunnyCDN+'/'+bunny.video+'/playlist.m3u8'
  }else{
   const e=new URL(u);
   if(bunny.kind==='play'){e.pathname=e.pathname.replace(/^\/play\//i,'/embed/');e.searchParams.delete('v')}
   const alt=new URL(e.href);
   alt.hostname=e.hostname==='player.mediadelivery.net'?'iframe.mediadelivery.net':'player.mediadelivery.net';
   let anyReadable=false,lastError;
   for(const embed of [e,alt]){
    if(opt.signal?.aborted)throw new DOMException('Cancelled','AbortError');
    try{
     const r=await resource(embed.href,opt);if(opt.signal?.aborted)throw new DOMException('Cancelled','AbortError');
     anyReadable=true;
     // V1 scans every explicit HLS reference and returns the original signed URL.
     const found=explicitBunnyManifest(r.text||'',bunny.video);
     if(found){master=found;meta=metadata(r.text||'',r.url);break}
    }catch(err){
     if(opt.signal?.aborted||err.name==='AbortError'||err.category==='Cancelled'||err.category==='Authorization required'||err.status===401||err.status===403)throw err;
     lastError=err;
     // Retry only a readable-source failure, transport failure, or a missing page.
     if(!['Network / possible CORS','Timeout'].includes(err.category)&&err.status!==404)throw err;
    }
   }
   if(!master){if(!anyReadable&&lastError)throw lastError;throw sourceError('No video source','No complete Bunny HLS URL was exposed by either official embed hostname. Use an authorized direct playlist or public CDN hostname.')}
  }
  const r=await resource(master,opt);return result('Bunny Stream',parseMaster(r.text||'',r.url),meta)
 }
 if(cf){const r=await resource(cf,opt);return result('Cloudflare Stream',parseMaster(r.text||'',r.url))}
 if(/\.mp4$/i.test(u.pathname))return result('Direct MP4',{variants:[{res:'Original quality',mp4:true,url:u.href}],audios:[]},{name:decodeURIComponent(u.pathname.split('/').pop()).replace(/\.mp4$/i,'')});
 let r;try{r=await resource(u.href,opt)}catch(e){if(['redshoremedia.com','www.redshoremedia.com'].includes(u.hostname)&&safeError(e,'source').category==='Network / possible CORS')throw sourceError('CORS / network','RedshoreMedia did not expose a readable page to this origin. Use an authorized direct HLS URL or documented CORS-enabled endpoint.');throw e}
 if(r.mp4)return result('Direct MP4',{variants:[{res:'Original quality',mp4:true,url:r.url,size:r.size}],audios:[]});
 if(r.text.trimStart().startsWith('#EXTM3U'))return result('Direct HLS',parseMaster(r.text,r.url));if(/\.m3u8$/i.test(u.pathname))throw sourceError('Invalid playlist','Not an HLS playlist.');
 const meta=metadata(r.text,r.url),decoded=decode(r.text);for(const c of candidates(decoded,r.url)){try{const v=url(c);if(/\.mp4$/i.test(v.pathname))return result('Page / MP4',{variants:[{res:'Original quality',mp4:true,url:c}],audios:[]},meta);const p=await resource(c,opt);return result('Page / HLS',parseMaster(p.text||'',p.url),meta)}catch(e){if(e.category==='Encrypted stream'||e.category==='Authorization required')throw e}}
 if(depth===0){const links=[...decoded.matchAll(/<iframe\b[^>]*?\bsrc\s*=\s*["']([^"']+)["']/gi)].map(m=>m[1]);for(const x of (decoded.match(/https?:\/\/[^\s"'<>\\]+/gi)||[]).slice(0,80)){try{const e=url(x);if(bunnyEmbed(e)||cloudflareMaster(e))links.push(x)}catch{}}for(const x of [...new Set(links)].slice(0,5)){try{const e=url(x,r.url);if(e.href===u.href)continue;const found=await resolveVideo(e.href,opt,1);return {...found,host:host(value),name:meta.name||found.name,thumbnail:meta.thumbnail||found.thumbnail}}catch(e){if(e.category==='Encrypted stream'||e.category==='Authorization required')throw e}}}
 throw sourceError('No video source','No readable media source was found. The page may load it dynamically or restrict access. Use an authorized direct HLS or MP4 URL.')
}
export function selectAudio(result,v){const a=result.audios.filter(x=>x.group===v.group);return a.find(x=>x.def)||a[0]||null}
