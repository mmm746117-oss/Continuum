"""Actual Chromium IndexedDB + worker tests; not physical iPad evidence."""
import json, os, pathlib, threading, tempfile, time, shutil
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from functools import partial
from playwright.sync_api import sync_playwright
ROOT=pathlib.Path(__file__).resolve().parents[1]
class Quiet(SimpleHTTPRequestHandler):
    def log_message(self,*args): pass
server=ThreadingHTTPServer(('127.0.0.1',0),partial(Quiet,directory=str(ROOT/'dist')))
threading.Thread(target=server.serve_forever,daemon=True).start()
url=f'http://127.0.0.1:{server.server_port}/'; results=[]
def check(name,fn):
    t=time.perf_counter(); result=fn(); results.append({'test':name,'pass':True,'wallMs':round((time.perf_counter()-t)*1000,2),'detail':result});print('PASS',name,flush=True)
def equal(actual,expected):
    assert actual==expected,(actual,expected)
    return actual
with sync_playwright() as p, tempfile.TemporaryDirectory() as profile:
    executable=os.environ.get('CHROMIUM_PATH') or shutil.which('chromium')
    launch={'headless':True,'args':['--no-sandbox']}
    if executable: launch['executable_path']=executable
    ctx=p.chromium.launch_persistent_context(profile,**launch); page=ctx.new_page();page.goto(url);page.wait_for_function('typeof window.execute === "function"')
    user_agent=page.evaluate('navigator.userAgent')
    def run(**kwargs): return page.evaluate('o=>window.execute(o)',kwargs)
    def reload():
        page.reload();page.wait_for_function('typeof window.execute === "function"')
    def tiny():
        r=run(name='tiny',budgetMiB=.01);equal(r['type'],'error');assert 'reservation rejected' in r['message'];return r
    check('budget rejection before allocation',tiny)
    def before():
        r=run(fault='before',at=3);equal(r['type'],'fault');equal(r['state']['cursor'],3);equal(r['state']['root'],None);return r
    check('before-commit interruption',before)
    reload()
    def abort():
        r=run(fault='abort',at=5);equal(r['type'],'fault');equal(r['state']['cursor'],5);return r
    check('transaction rollback',abort)
    reload()
    def after():
        r=run(fault='after',at=7);equal(r['type'],'fault');equal(r['state']['cursor'],8);return r
    check('after-commit lost acknowledgement',after)
    # Entire browser process closed and restarted using same profile; offline shell must work.
    page.wait_for_function('navigator.serviceWorker.controller !== null');ctx.close()
    ctx=p.chromium.launch_persistent_context(profile,**launch);ctx.set_offline(True);page=ctx.new_page();page.goto(url);page.wait_for_function('typeof window.execute === "function"')
    def cold():
        r=run();equal(r['type'],'done');equal(r['initial'],8);equal(r['computed'],79);equal(r['state']['root'],0);assert r['peakManagedBytes']<=r['budgetBytes'];return r
    check('cold offline process restart and publish',cold)
    def verify_base():
        r=run(action='verify');equal(r['type'],'done');equal(r['verified'],87);equal(r['bytes'],5591040);return r
    check('base byte-exact oracle',verify_base)
    def edit_fault():
        r=run(edit=True,fault='before',at=2);equal(r['state']['root'],0);equal(r['state']['cursor'],2);return r
    check('edit interruption retains old root',edit_fault)
    check('old generation remains byte-exact',verify_base)
    reload()
    def edit_resume():
        r=run();equal(r['type'],'done');equal(r['initial'],2);equal(r['computed'],4);equal(r['state']['root'],1);return r
    check('selective repair resumes; exactly six committed ancestors',edit_resume)
    def edited():
        r=run(action='verify');equal(r['type'],'done');equal(r['generation'],1);equal(r['verified'],87);return r
    check('edited generation byte-exact oracle',edited)
    ctx.set_offline(False)
    def fencing():
        r=page.evaluate('''async()=>{const m=await import('./bench/store.js');const d=await m.open('fence');const a=await m.claim(d,false);const b=await m.claim(d,false);try{await m.commit(d,a,{...a,stage:1});return false}catch(e){return String(e).includes('stale writer')}finally{d.close()}}''');equal(r,True);return r
    check('stale writer fenced',fencing)
    def corruption():
        page.evaluate('''async()=>{const m=await import('./bench/store.js');const d=await m.open('continuum-m0');const t=d.transaction('tiles','readwrite');const s=t.objectStore('tiles');const k='0:1/0/0';const v=await m.req(s.get(k));v.bytes[0]^=1;s.put(v,k);await new Promise((ok,no)=>{t.oncomplete=ok;t.onabort=no});d.close()}''')
        r=run(action='verify');equal(r['type'],'error');assert 'integrity failure' in r['message'];return r
    check('corruption detected by digest',corruption)
    def uninterrupted():
        r=run(name='cold-8',budgetMiB=8);equal(r['type'],'done');equal(r['computed'],87);return r
    check('uninterrupted 8 MiB raw baseline',uninterrupted)
    ctx.close()
result={'schema':'continuum-provisional-m0-v1','environment':user_agent,'scope':'desktop Chromium; provisional fixture; not preregistered comparative benchmark','tests':results}
(ROOT/'bench/results/chromium-local.json').write_text(json.dumps(result,indent=2)+'\n');server.shutdown()
print(f'{len(results)} checks passed')
