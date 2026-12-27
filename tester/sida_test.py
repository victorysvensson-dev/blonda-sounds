"""Sidan mot en låtsasbrygga i Chrome: samma självtest som i apparna, innan Mac-maskinerna behövs."""
import json,sys
fel=0
import subprocess,time
from playwright.sync_api import sync_playwright
MOCK=r"""
(()=>{const up={},F=new Map(),O=new Map(),M=new Map(),C=new Map(),K=new Map(),BE=new Map();let tm=0,rl=[];window.__rep=null;const b64=(s)=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
const H={info:()=>({platform:PLAT,version:'0.6.0',build:'1',folder:'Music/BLONDA SOUNDS',icloud:false,standard:true,selftest:SELF}),pretend:()=>{window.__w=M.size;const f=()=>{window.__w=Math.max(0,window.__w-6);soundsChanged();window.__w&&setTimeout(f,300)};setTimeout(f,300)},index:()=>({waiting:window.__w||0,sounds:JSON.stringify([...M.values()].slice(window.__w||0)),cols:JSON.stringify([...C.values()]),kits:JSON.stringify([...K.values()]),beats:JSON.stringify([...BE.values()])}),
log:()=>{},autest:()=>({kept:true,params:[1,2,3,4],quiet:0,level:.354,hz:880,after:0,page:'_tone',window:''}),pretendaway:()=>{window.__a=new Set(M.keys())},far:()=>(window.__a||new Set()).size,pull:m=>{const A=window.__a||=new Set();clearInterval(window.__p);const T=A.size;let d=0;const say=(o)=>setTimeout(()=>soundsPull({total:T,done:d,failed:0,missing:0,left:(T-d)*4e5,...o}));if(!m.on)return say({on:false,why:'stop'});say({on:true});window.__p=setInterval(()=>{if(!A.size){clearInterval(window.__p);return say({on:false,why:'done'})}for(const i of [...A].slice(0,2)){A.delete(i);d++}say({on:true})},60)},coldel:m=>{C.delete(m.id)},kit:m=>{const k=JSON.parse(m.json);K.set(k.id,k)},kitdel:m=>{K.delete(m.id)},beat:m=>{const k=JSON.parse(m.json);BE.set(k.id,k)},rec:m=>{clearInterval(tm);if(!m.on){return}rl=performance.now();tm=setInterval(()=>window.soundsRec&&soundsRec(Math.random()*.7),30);return {channels:6,rate:48000}},
chunk:m=>{(up[m.t]||=[]).push(b64(m.d))},put:m=>{const j=JSON.parse(m.json),old=M.get(m.id);const used=[...M.values()].filter(x=>x.id!=m.id).map(x=>x.file.toLowerCase());let r=m.want,i=2;while(used.includes(r.toLowerCase()))r=m.want.replace(/(\.[^.]+)$/,' '+(i++)+'$1');if(m.t)F.set(m.id,new Blob(up[m.t],{type:'audio/wav'}));else if(!old)throw 'missing';M.set(m.id,{...j,file:r});return r},
orig:m=>{m.t?O.set(m.id,new Blob(up[m.t],{type:'audio/wav'})):O.delete(m.id)},del:m=>m.ids.forEach(i=>{F.delete(i);O.delete(i);M.delete(i)}),cols:m=>JSON.parse(m.json).forEach(c=>C.set(c.id,c)),report:m=>{window.__rep=m.json},drag:m=>{(window.__drag||=[]).push(m)},save:m=>{window.__save=m.name;return true},folder:()=>({ok:true,moved:3}),reveal:()=>{}};
window.webkit={messageHandlers:{sounds:{postMessage:async m=>{const c=structuredClone(m);if(!H[c.c])throw Error('unknown '+c.c);const r=H[c.c](c);return r===undefined?null:r}}}};
const of=window.fetch;window.fetch=async(u)=>{if(String(u)=='/__rec/take'){const n=Math.round((performance.now()-rl)*48),b=new AudioBuffer({length:n,sampleRate:48000}),d=b.getChannelData(0);for(let i=4800;i<n;i++)d[i]=Math.sin(i*.05)*.5*Math.exp(-(i-4800)/9000);return new Response(DSP.wav(b))}const m=String(u).match(/^\/__(lib|orig)\/(.+)$/);if(!m)return of(u);const b=(m[1]=='lib'?F:O).get(m[2]);return b?new Response(b):new Response('',{status:404})};window.__M=M})();
"""
s=subprocess.Popen(['python3','-m','http.server','8128','-d','Web'],stdout=-3,stderr=-3);time.sleep(1)
with sync_playwright() as p:
    b=p.chromium.launch(args=['--autoplay-policy=no-user-gesture-required'])
    for plat in('mac','ipad'):
        g=b.new_page(viewport={'width':1280,'height':800},color_scheme='dark');e=[];g.on('pageerror',lambda x:e.append(str(x)));g.add_init_script(MOCK.replace('PLAT',repr(plat)).replace('SELF','true'));g.goto('http://localhost:8128/index.html');g.wait_for_function('window.__rep',timeout=90000);print(plat,g.evaluate('__rep'));R=json.loads(g.evaluate('__rep'));fel+=len(R['fel'])+len(e)+(len(R['ok'])<50);print(e)
    b.close()
s.kill();sys.exit(1 if fel else 0)
