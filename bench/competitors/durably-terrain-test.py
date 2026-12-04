import json, tempfile, urllib.request, time
from pathlib import Path
from playwright.sync_api import sync_playwright
URL='http://127.0.0.1:4174/durably-terrain.html'
for i in range(60):
    try:
        with urllib.request.urlopen(URL,timeout=1): break
    except OSError: time.sleep(1)
else: raise RuntimeError('Vite did not start')
results=[]
def emit(phase,value):
    results.append({'phase':phase,'value':value})
    Path('durably-terrain-results.json').write_text(json.dumps({'scope':'provisional Chromium; graceful browser close; not offline cold launch or equivalent full qualification','results':results},indent=2))
    print(phase,json.dumps(value),flush=True)
with sync_playwright() as p, tempfile.TemporaryDirectory() as profile:
    def launch(suffix=''):
        ctx=p.chromium.launch_persistent_context(profile,headless=True,args=['--no-sandbox'])
        page=ctx.new_page()
        page.on('pageerror',lambda e:print('PAGE ERROR',e,flush=True))
        page.goto(URL+suffix)
        page.wait_for_function('window.terrainReady || window.terrainResult',timeout=60000)
        assert page.evaluate('window.terrainReady'),page.evaluate('window.terrainResult')
        return ctx,page
    def start(page,g):
        page.evaluate('(g)=>{window.startTerrain(g)}',g)
    def finish(page,g,count):
        page.wait_for_function('window.terrainResult !== undefined',timeout=180000)
        r=page.evaluate('window.terrainResult')
        assert r['pass'] and r['root']==g and r['stats']['computed']==count,r
        assert r['output']=={'generation':g,'verified':87,'bytes':5591040},r
        assert r['stats']['peakManagedBytes']<=8*1048576,r
        emit('resume-'+str(g),r)
        v=page.evaluate('window.verifyTerrain()')
        assert v==r['output'],v
        emit('verify-'+str(g),v)
    ctx,page=launch('?fault=before&at=3')
    start(page,0)
    page.wait_for_function('window.terrainFault !== undefined',timeout=180000)
    r=page.evaluate('window.terrainFault');assert r['i']==3 and r['root'] is None and r['stats']['computed']==4,r
    emit('base-before',r);ctx.close()
    ctx,page=launch();start(page,0);finish(page,0,84);ctx.close()
    ctx,page=launch('?fault=after-payload&at=2')
    start(page,1)
    page.wait_for_function('window.terrainFault !== undefined',timeout=180000)
    r=page.evaluate('window.terrainFault');assert r['i']==2 and r['root']==0 and r['stats']['computed']==3,r
    emit('edit-after-payload',r)
    old=page.evaluate('window.verifyTerrain()')
    assert old=={'generation':0,'verified':87,'bytes':5591040},old
    emit('old-root',old);ctx.close()
    ctx,page=launch();start(page,1);finish(page,1,3)
    r=page.evaluate('window.terrainResult');assert r['stats']['reusedUnacknowledged']==1,r
    ctx.close()
print('Durably provisional terrain recovery passed')
