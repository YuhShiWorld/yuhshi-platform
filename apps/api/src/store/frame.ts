/**
 * The page of a mini app as it is served, in two layers. The outer page is YuhShi's own and holds nothing but a small
 * relay; the developer's page runs in a frame inside it. Both have no address of their own, no cookies, no storage and
 * no network. The outer layer is what stops the developer's page from sending itself to another address with someone's
 * details in it: where a frame may go is decided by the page around it, and this one allows nowhere (`default-src
 * 'none'`). Messages are the only way out, and the server answers each one (`useFor`).
 *
 * For the developer: `YuhShi.name()`, `.languages()`, `.phrases()`, `.load()`, `.save(data)`, `.close()`, each a
 * promise that is refused with 'not-allowed' where the person has not switched it on, and `YuhShi.ready(({ lang, dir,
 * dark, lite, still, largeText, together }) => …)` for how the person has set YuhShi up. Shown to everyone in a G-YuhGo
 * (`together` true): `YuhShi.together.on((m) => …)` gets `{ you, seats, state }` at the start and at every change and
 * `{ said, from }` for what another copy said; `.set(key, value)` changes a shared value, `.say(data)` says something once.
 */
const HELPER = `(()=>{for(const k of ['RTCPeerConnection','webkitRTCPeerConnection','RTCDataChannel','WebTransport'])try{delete window[k];}catch(e){}
if(window.trustedTypes)try{trustedTypes.createPolicy('default',{createHTML:(h,_t,to)=>/srcdoc/i.test(h+' '+to)?null:h,createScript:(c,_t,to)=>/location|href|src/i.test(to||'')?null:c});}catch(e){}
const w=new Map();let n=0,me=null,say=[],tg=[],tl=null;
const ask=(use,write)=>new Promise((y,x)=>{const id=++n;w.set(id,[y,x]);parent.postMessage({yuhshi:1,id,use,...(write===undefined?{}:{write})},'*');});
addEventListener('message',(e)=>{if(e.source!==parent||!e.data||e.data.yuhshi!==1)return;const d=e.data;
if(d.hello){me=d.hello;const r=document.documentElement;r.lang=me.lang;r.dir=me.dir;r.dataset.theme=me.dark?'dark':'light';say.forEach((f)=>f(me));return;}
if(d.together){const t=d.together;if('state' in t)tl=t;tg.forEach((f)=>f(t));return;}
const p=w.get(d.id);if(!p)return;w.delete(d.id);d.ok?p[0](d.value):p[1](new Error(d.why));});
window.YuhShi=Object.freeze({name:()=>ask('name'),languages:()=>ask('languages'),phrases:()=>ask('phrases'),load:()=>ask('save'),save:(v)=>ask('save',v===undefined?null:v),close:()=>parent.postMessage({yuhshi:1,close:1},'*'),ready:(f)=>{say.push(f);if(me)f(me);},together:Object.freeze({on:(f)=>{tg.push(f);if(tl)f(tl);},set:(k,v)=>ask('together',{set:[k,v===undefined?null:v]}),say:(v)=>ask('together',{say:v===undefined?null:v})})});
parent.postMessage({yuhshi:1,here:1},'*');})();`;

/** Carries only YuhShi's own kinds of message: asks go out, answers come in. In the phone apps this page is its own parent. */
const RELAY = `const f=document.querySelector('iframe');addEventListener('message',(e)=>{const d=e.data;if(!d||d.yuhshi!==1)return;
if(e.source===f.contentWindow){if(d.here||d.close||d.use)parent.postMessage(d,'*');}
else if(e.source===parent&&(d.hello||d.together||'ok' in d)){if(d.hello)document.documentElement.lang=d.hello.lang;f.contentWindow.postMessage(d,'*');}});
`;

const HEAD = (policy: string) => `<!DOCTYPE html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}"><meta http-equiv="x-dns-prefetch-control" content="off"><meta name="viewport" content="width=device-width, initial-scale=1">`;

/** What an app's file may not hold: a frame with its own page inside, which would get back what the helper takes away. */
export const holdsFrame = (page: string) => /srcdoc/i.test(page);

export function framePage(page: string, policy: string, more: string): string {
  const inner = `${HEAD(`${policy}; ${more}`)}<script>${HELPER}</script>${page.replace(/^\uFEFF?\s*<!doctype[^>]*>/i, '')}`;
  // The relay listens before the inner page starts, so its first word is never missed.
  return `${HEAD(policy)}<title>YuhStore</title><style>html,body{margin:0;height:100%}iframe{border:0;width:100%;height:100%;display:block}</style><iframe title="App" sandbox="allow-scripts" referrerpolicy="no-referrer"></iframe><script>${RELAY}f.srcdoc=${JSON.stringify(inner).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029')};</script>`;
}
