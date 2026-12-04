"""Corrected small M0 raw browser fixture, desktop engineering regression only."""
import base64,hashlib,json,pathlib,struct,tempfile,threading
from functools import partial
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from playwright.sync_api import sync_playwright
ROOT=pathlib.Path(__file__).resolve().parents[1]
oracle=json.loads((ROOT/'bench/results/protocol-oracle.json').read_text())
out=ROOT/'bench/results/protocol-browser.json'
server=ThreadingHTTPServer(('127.0.0.1',0),partial(SimpleHTTPRequestHandler,directory=str(ROOT/'dist')))
threading.Thread(target=server.serve_forever,daemon=True).start()
url=f'http://127.0.0.1:{server.server_port}/protocol/'
checks=[]
def save(label,r):
    checks.append({'label':label,'result':r})
    out.write_text(json.dumps({'scope':'desktop Chromium, corrected fixture, simulated worker cutpoints and graceful offline browser relaunch','checks':checks},indent=2))
    print(label,flush=True)
def eq(a,b):assert a==b,(a,b)
try:
    with sync_playwright() as p,tempfile.TemporaryDirectory() as profile:
        def launch(offline=False):
            ctx=p.chromium.launch_persistent_context(profile,headless=True,args=['--no-sandbox'])
            if offline:ctx.set_offline(True)
            page=ctx.new_page();page.goto(url);page.wait_for_function('typeof window.execute === "function"')
            return ctx,page
        ctx,page=launch()
        def run(**kw):
            r=page.evaluate('o=>window.execute(o)',kw)
            if 'reservationEvents' in r:
                live=peak=0
                for e in r['reservationEvents']:
                    live+=e['bytes'] if e['kind']=='reserve' else -e['bytes']
                    eq(live,e['live']);assert live>=0
                    peak=max(peak,live)
                eq(live,0)
                if 'peakManagedBytes' in r:eq(peak,r['peakManagedBytes'])
            return r
        def verify(g):
            r=run(action='verify');eq(r['type'],'done');eq(r['generation'],g);eq(r['verified'],21);eq(r['bytes'],5505024)
            eq(r['hashes'],[{'key':v['key'],'sha256':v['sha256']} for v in oracle['generations'][g]['tiles']])
            digest=hashlib.sha256(struct.pack('<8sIII',b'CTM0U16\0',2048,256,3))
            for i,v in enumerate(oracle['generations'][g]['tiles']):
                t=page.evaluate("""async i=>{const t=await window.execute({action:'read',index:i});if(t.type!=='done')throw Error(t.message);let binary='';for(let off=0;off<t.bytes.length;off+=8192)binary+=String.fromCharCode(...t.bytes.subarray(off,off+8192));return {key:t.key,generation:t.generation,data:btoa(binary)}}""",i)
                eq(t['key'],v['key']);eq(t['generation'],g)
                raw=base64.b64decode(t['data']);eq(hashlib.sha256(raw).hexdigest(),v['sha256']);digest.update(raw)
            eq(digest.hexdigest(),oracle['generations'][g]['streamSha256'])
            r['observedStreamSha256']=digest.hexdigest();return r
        try:
            page.wait_for_function('navigator.serviceWorker.controller !== null')
            r=run(name='continuum-protocol-tiny',budgetMiB=.01);eq(r['type'],'error');assert 'reservation rejected' in r['message'];save('budget reject',r)
            r=run(fault='before',at=3);eq(r['type'],'fault');eq(r['state']['cursor'],3);eq(r['state']['root'],None);save('before',r)
            r=run(fault='abort',at=5);eq(r['type'],'fault');eq(r['state']['cursor'],5);save('abort',r)
            r=run(fault='after',at=7);eq(r['type'],'fault');eq(r['state']['cursor'],8);save('after',r)
            ctx.close();ctx=None
            ctx,page=launch(True)
            r=run();eq(r['type'],'done');eq(r['initial'],8);eq(r['computed'],13);eq(r['state']['root'],0);assert r['peakManagedBytes']<=8388608;save('offline resume',r)
            save('base oracle and stream',verify(0))
            r=run();eq(r['type'],'done');eq(r['computed'],0);save('identical repeat',r)
            r=run(edit=True,fault='before',at=1);eq(r['type'],'fault');eq(r['state']['cursor'],1);eq(r['state']['root'],0);save('edit interrupted',r)
            save('old root',verify(0))
            r=run(fault='publish');eq(r['type'],'fault');eq(r['state']['cursor'],3);eq(r['computed'],2);eq(r['state']['root'],0);save('publication abort',r)
            save('old root after abort',verify(0))
            ctx.close();ctx=None
            ctx,page=launch(True)
            r=run();eq(r['type'],'done');eq(r['initial'],3);eq(r['computed'],0);eq(r['state']['root'],1);save('offline publish without recompute',r)
            save('edit oracle and stream',verify(1))
            ctx.set_offline(False)
            r=page.evaluate("""async()=>{const m=await import('../bench/protocol-store.js');const d=await m.open('continuum-protocol-fence');try{const a=await m.claim(d,false);await m.claim(d,false);try{await m.commit(d,a,{...a,stage:1});return false}catch(e){return String(e).includes('stale writer')}}finally{d.close()}}""")
            eq(r,True);save('stale writer fenced',r)
        finally:
            if ctx:ctx.close()
finally:server.shutdown()
print(len(checks),'protocol checks passed')
