"""Exploratory paired online Chromium timing, not equal-durability or formal M0/M1 evidence."""
import json, time, tempfile, threading, urllib.request, statistics
from pathlib import Path
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from functools import partial
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[2]
server=ThreadingHTTPServer(('127.0.0.1',0),partial(SimpleHTTPRequestHandler,directory=str(ROOT/'dist')))
threading.Thread(target=server.serve_forever,daemon=True).start()
raw_url=f'http://127.0.0.1:{server.server_port}/'
durably_url='http://127.0.0.1:4174/durably-terrain.html'
for i in range(60):
    try:
        with urllib.request.urlopen(durably_url,timeout=1): break
    except OSError: time.sleep(1)
else: raise RuntimeError('Vite did not start')
out=Path(__file__).parent/'matched-browser-results.json'
data={'scope':'exploratory same-runner online Chromium; graceful browser closure; different storage semantics and lease policies; not a formal gate','trials':[]}
def save():out.write_text(json.dumps(data,indent=2))
def expect(v,g):assert v=={'generation':g,'verified':87,'bytes':5591040},v
def launch(p,profile,kind,fault=False,at=3):
    ctx=p.chromium.launch_persistent_context(profile,headless=True,args=['--no-sandbox'])
    page=ctx.new_page()
    url=raw_url if kind=='raw' else durably_url+('?'+'fault=before&at='+str(at) if fault else '')
    page.goto(url)
    page.wait_for_function('typeof window.execute === "function"' if kind=='raw' else 'window.terrainReady || window.terrainResult',timeout=60000)
    if kind!='raw':assert page.evaluate('window.terrainReady'),page.evaluate('window.terrainResult')
    return ctx,page
def start(page,kind,g,fault=False,at=3):
    if kind=='raw':
        r=page.evaluate('o=>window.execute(o)',{'edit':g==1,'fault':'before' if fault else '', 'at':at,'budgetMiB':8})
        if fault:
            assert r['type']=='fault' and r['state']['cursor']==at,r
        else:assert r['type']=='done' and r['state']['root']==g,r
        return r
    page.evaluate('g=>{window.startTerrain(g)}',g)
    key='terrainFault' if fault else 'terrainResult'
    page.wait_for_function(f'window.{key} !== undefined',timeout=180000)
    r=page.evaluate(f'window.{key}')
    if fault:assert r['phase']=='before' and r['i']==at,r
    else:assert r['pass'] and r['root']==g,r
    return r
def verify(page,kind,g):
    r=page.evaluate('window.execute({action:"verify"})' if kind=='raw' else 'window.verifyTerrain()')
    expect({k:r[k] for k in ('generation','verified','bytes')},g)
    return r
def recorded(kind,g,raw,wall,operation,oracle,trial,scenario):
    if kind=='raw':
        assert raw['computed']==(87 if scenario=='uninterrupted' else 84 if g==0 else 4),raw
        assert raw['peakManagedBytes']<=8388608,raw
    else:
        assert raw['stats']['computed']==(87 if scenario=='uninterrupted' else 84 if g==0 else 4),raw
        assert raw['stats']['peakManagedBytes']<=8388608,raw
    row={'kind':kind,'generation':g,'scenario':scenario,'trial':trial,'launchToVerifiedMs':wall,'operationWallMs':operation,'externalOracleMs':oracle,'result':raw}
    data['trials'].append(row);save();print(json.dumps(row),flush=True)
def scenario(p,kind,trial,interrupt):
    with tempfile.TemporaryDirectory() as profile:
        for g in ([0,1] if interrupt else [0]):
            ctx=page=None
            try:
                if interrupt:
                    at=3 if g==0 else 2
                    ctx,page=launch(p,profile,kind,True,at)
                    r=start(page,kind,g,True,at)
                    root=r['state']['root'] if kind=='raw' else r['root']
                    assert root==(None if g==0 else 0),r
                    if g==1:verify(page,kind,0)
                    ctx.close();ctx=None
                t=time.perf_counter()
                ctx,page=launch(p,profile,kind)
                op=time.perf_counter();r=start(page,kind,g);done=time.perf_counter()
                verify(page,kind,g);end=time.perf_counter()
                recorded(kind,g,r,(end-t)*1000,(done-op)*1000,(end-done)*1000,trial,'resume-before' if interrupt else 'uninterrupted')
            finally:
                if ctx:ctx.close()
with sync_playwright() as p:
    data['browserEngine']=p.chromium.name
    # Reverse order in the second trial to reduce ordering bias.
    for trial in range(2):
        for kind in (('raw','durably') if trial==0 else ('durably','raw')):
            scenario(p,kind,trial,False)
            scenario(p,kind,trial,True)
data['summary']={}
for kind in ('raw','durably'):
    for scenario_name,g in [('uninterrupted',0),('resume-before',0),('resume-before',1)]:
        rows=[r for r in data['trials'] if r['kind']==kind and r['generation']==g and r['scenario']==scenario_name]
        data['summary'][f'{kind}:{scenario_name}:{g}']={'n':len(rows),'medianLaunchToVerifiedMs':statistics.median(r['launchToVerifiedMs'] for r in rows),'medianOperationWallMs':statistics.median(r['operationWallMs'] for r in rows)}
save();print(json.dumps(data['summary'],indent=2),flush=True);server.shutdown()
