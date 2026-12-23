/**
 * The page of a mini app as it is served: its rules first, then YuhShi's small helper, then the developer's own page.
 * The frame has no address of its own, no cookies, no storage and no network; the helper's messages to the page around
 * it are its only way out, and that page asks the server for each one (`useFor`).
 *
 * For the developer: `YuhShi.name()`, `.languages()`, `.phrases()`, `.load()`, `.save(data)`, `.close()`, each a
 * promise that is refused with 'not-allowed' where the person has not switched it on, and `YuhShi.ready(({ lang, dir,
 * dark, lite, still, largeText }) => …)` for how the person has set YuhShi up.
 */
const HELPER = `(()=>{const w=new Map();let n=0,me=null,say=[];
const ask=(use,write)=>new Promise((y,x)=>{const id=++n;w.set(id,[y,x]);parent.postMessage({yuhshi:1,id,use,...(write===undefined?{}:{write})},'*');});
addEventListener('message',(e)=>{if(e.source!==parent||!e.data||e.data.yuhshi!==1)return;const d=e.data;
if(d.hello){me=d.hello;const r=document.documentElement;r.lang=me.lang;r.dir=me.dir;r.dataset.theme=me.dark?'dark':'light';say.forEach((f)=>f(me));return;}
const p=w.get(d.id);if(!p)return;w.delete(d.id);d.ok?p[0](d.value):p[1](new Error(d.why));});
window.YuhShi=Object.freeze({name:()=>ask('name'),languages:()=>ask('languages'),phrases:()=>ask('phrases'),load:()=>ask('save'),save:(v)=>ask('save',v===undefined?null:v),close:()=>parent.postMessage({yuhshi:1,close:1},'*'),ready:(f)=>{say.push(f);if(me)f(me);}});
parent.postMessage({yuhshi:1,here:1},'*');})();`;

export function framePage(page: string, policy: string): string {
  const start = `<!DOCTYPE html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}"><meta name="viewport" content="width=device-width, initial-scale=1"><script>${HELPER}</script>`;
  return start + page.replace(/^\uFEFF?\s*<!doctype[^>]*>/i, '');
}
