"""Sidan som plugg, mot en låtsasmotor: vad skickas till Logic-spåret och vad spelar MIDI?"""
import subprocess,sys,time,os
from playwright.sync_api import sync_playwright
M=open(os.path.join(os.path.dirname(__file__),'sida_test.py')).read().split('MOCK=r"""')[1].split('"""')[0].replace('PLAT',"'mac'").replace('SELF','false')
M=M.replace("standard:true","standard:!!window.__std,plugin:true").replace("log:()=>{},","log:()=>{},getprog:()=>({json:window.__saved||'{}',params:[0,0,60,0]}),prog:m=>{window.__saved=m.json;(window.__pr||=[]).push(JSON.parse(m.json))},param:m=>{(window.__pa||=[]).push(m)},page:m=>{window.__pg=m.s},pcm:m=>{window.__pcm={k:m.k,ch:m.ch,n:up[m.t].reduce((a,b)=>a+b.length,0)}},play:m=>{(window.__pl||=[]).push(m);window.__on=m.v},set:m=>{(window.__se||=[]).push(m)},stop:m=>{(window.__st||=[]).push(m)},")
M="window.__plugin=true;window.__ac=0;const AC=window.AudioContext;window.AudioContext=class extends AC{constructor(...a){super(...a);window.__ac++}};"+M
bad=0
def T(n,ok,x=''):
    global bad;bad+=not ok;print('ok ' if ok else 'FEL',n,x)
s=subprocess.Popen(['python3','-m','http.server','8129','-d','Web'],stdout=-3,stderr=-3);time.sleep(1);U='http://localhost:8129/index.html'
SND="""async()=>{const X=__sounds,l=[];const mk=(n,f,d)=>{const b=new AudioBuffer({length:d,sampleRate:48000}),c=b.getChannelData(0);for(let j=0;j<d;j++)c[j]=.6*Math.sin(j*2*Math.PI*f/48000)*Math.exp(-j/d*3);return {name:n+'.wav',blob:new File([DSP.wav(b)],n+'.wav')}};await X.add([mk('Bass A',110,72000),mk('Kick 1',55,14000),mk('Snare 1',190,9000),mk('Loop 120bpm',300,96000)]);const m=X.S.all.find(m=>m.name.includes('Loop'));m.kind='loop';X.draw()}"""
with sync_playwright() as p:
    b=p.chromium.launch();shots=os.environ.get('BILDER')
    g=b.new_page(viewport={'width':1080,'height':700},color_scheme='dark');e=[];g.on('pageerror',lambda x:e.append(str(x)));g.add_init_script(M);g.goto(U);g.wait_for_function('window.__pg');J=g.evaluate
    J(SND);g.wait_for_timeout(300);row=lambda n:g.locator('.r',has_text=n)
    row('Bass A').click();g.wait_for_timeout(500);P=J('__saved&&JSON.parse(__saved)');T('valt ljud spelas över klaviaturen',P['mode']=='keys' and P['key']['name']=='Bass A',P['key'])
    T('ljudets egen ton är rot (110 Hz = midi 45)',abs(P['key']['root']-45)<.2)
    if shots:g.screenshot(path=shots+'/plugg_keys.png')
    g.wait_for_function('window.__pl');q=J('__pl.at(-1)');T('provlyssning går till motorn med bibliotekets fil',q['k'].endswith(':0') and not q['k'].startswith('pcm'),q);T('inget ljud går till högtalarna',J('__ac')==0)
    T('raden visar att det spelar',J("!!document.querySelector('.r.pl')"));J('soundsEnd([__on])');T('och slutar när motorn säger till',not J("!!document.querySelector('.r.pl')"))
    g.click('[data-tab=edit]');J('__sounds.setE({...__sounds.S.e,pitch:3})');g.wait_for_timeout(300);g.click('#pb');g.wait_for_function('window.__pcm');g.wait_for_function("__pl.at(-1).k.startsWith('pcm')");T('redigerat ljud skickas över',J('__pcm.n')>200000,J('__pcm'));g.click('#pb');T('stopp når motorn',J('__st.at(-1).v==__pl.at(-1).v'))
    J("__sounds.S.tab='';__sounds.draw()");g.click('#p-lock');row('Kick 1').click();g.wait_for_timeout(200);T('Lock håller kvar ljudet',J('JSON.parse(__saved).key.name')=='Bass A' and J('JSON.parse(__saved).follow')==False);g.click('#p-lock');row('Loop').click();g.wait_for_timeout(200);T('en loop spelar så länge tangenten hålls',J('JSON.parse(__saved).key.mode')=='loop')
    g.select_option('#p-root','48');g.click('#p-mono');g.wait_for_timeout(200);T('rot och mono går att ändra',J('JSON.parse(__saved).key.root')==48 and J('JSON.parse(__saved).key.mono'))
    J("(()=>{const X=__sounds,k=X.kits.make('Mitt kit',[X.S.all[1].id,X.S.all[2].id])})()");g.wait_for_timeout(500);P=J('JSON.parse(__saved)');T('öppet kit spelas av C1 och uppåt',P['mode']=='pads' and P['kit']['name']=='Mitt kit' and P['kit']['pads'][0]['s'])
    J('soundsNotes([36])');T('padden tänds av MIDI',J("document.querySelector('[data-p=\"0\"]').classList.contains('hit')"));J('soundsNotes([])');T('och släcks',not J("document.querySelector('[data-p=\"0\"]').classList.contains('hit')"))
    J("soundsNotes([36,37])")
    if shots:g.screenshot(path=shots+'/plugg_pads.png')
    J("(()=>{const e=document.querySelector('#k-vol');e.value=-6;e.dispatchEvent(new Event('input',{bubbles:true}))})()");g.wait_for_timeout(300);T('ändras en pad följer MIDI med',J('JSON.parse(__saved).kit.pads.some(p=>p&&p.vol==-6)'))
    J("(()=>{const e=document.querySelector('#p-0');e.value=.5;e.dispatchEvent(new Event('input',{bubbles:true}))})()");T('volymen är en parameter i värden',J('__pa.at(-1).i')==0,J('__pa.at(-1)'))
    J("soundsParams([-12,5,80,0])");T('värdens automation syns',J("document.querySelector('#p-0').nextElementSibling.textContent")=='-12.0 dB')
    sv=J('__saved');n=J('__pr.length');J("soundsProg(JSON.stringify({mode:'keys',follow:true,key:{s:__sounds.S.all[0].id,name:'Bass A',own:null,root:50,mode:'hold',mono:false}}))");g.wait_for_timeout(400);T('ett sparat projekt visas och ändras inte',J('__sounds.plug.P.key.root')==50 and J('__pr.length')==n)
    T('mikrofon finns inte i pluggen',J("getComputedStyle(document.querySelector('#rc')).display")=='none');T('inga fel',not e,e)
    for i,(w,h) in enumerate(((820,560),(720,700),(466,678))):
        g.set_viewport_size({'width':w,'height':h});g.wait_for_timeout(250);o=J("[document.documentElement.scrollWidth,innerWidth,Math.round(document.querySelector('#pl').getBoundingClientRect().bottom),innerHeight]");T(f'får plats i {w}',o[0]<=o[1] and o[2]<=o[3],o)
        if shots:g.screenshot(path=f'{shots}/plugg_{w}.png')
    h=b.new_page(viewport={'width':1080,'height':700},color_scheme='dark');h.add_init_script('window.__std=true;'+M);h.goto(U);h.wait_for_function('window.__pg');h.wait_for_timeout(400);T('första gången: välj mappen',h.inner_text('#em h1').lower()=='open your library' and h.is_visible('#ea'),h.inner_text('#em p'))
    if shots:h.screenshot(path=shots+'/plugg_forsta.png')
    # appen: MIDI in
    a=b.new_page(viewport={'width':1080,'height':700});ae=[];a.on('pageerror',lambda x:ae.append(str(x)));a.add_init_script(M.replace('window.__plugin=true;',''));a.goto(U);a.wait_for_function('window.__sounds');a.evaluate(SND);a.evaluate("__sounds.select(__sounds.S.all[0])");a.wait_for_timeout(300);a.evaluate('soundsMidi(0x90,60,100)');a.wait_for_timeout(200);T('appen: klaviaturen spelar det valda ljudet',a.evaluate('__ac')==1 and not ae,ae)
    a.evaluate("__sounds.kits.make('K',[__sounds.S.all[1].id])");a.wait_for_timeout(300);a.evaluate('soundsMidi(0x99,36,100)');a.wait_for_timeout(60);T('appen: C1 spelar pad 1',a.evaluate('__sounds.kits.live.has(0)') and not ae,ae)
    T('appen: raden finns inte',not a.query_selector('#pl'));b.close()
s.kill();print(bad,'FEL' if bad else 'allt ok');sys.exit(1 if bad else 0)
