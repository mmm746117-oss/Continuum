import json, tempfile, urllib.request, time, hashlib, struct, base64
from pathlib import Path
from playwright.sync_api import sync_playwright
URL='http://127.0.0.1:4174/durably-protocol.html'
for i in range(60):
    try:
        with urllib.request.urlopen(URL,timeout=1): break
    except OSError: time.sleep(1)
else: raise RuntimeError('Vite did not start')
results=[]
ORACLE=json.loads(Path('../results/protocol-oracle.json').read_text())
def expected(g):
    o=ORACLE['generations'][g]
    return {'generation':g,'verified':21,'bytes':5505024,'hashes':[{'key':v['key'],'sha256':v['sha256']} for v in o['tiles']],'expectedStreamSha256':o['streamSha256']}
def stream(page,g):
    d=hashlib.sha256(struct.pack('<8sIII',b'CTM0U16\0',2048,256,3))
    for i,t in enumerate(ORACLE['generations'][g]['tiles']):
        r=page.evaluate('i=>window.readTerrain(i)',i)
        b=base64.b64decode(r['data']);assert r['generation']==g and len(b)==t['bytes'] and hashlib.sha256(b).hexdigest()==t['sha256']
        d.update(b)
    assert d.hexdigest()==ORACLE['generations'][g]['streamSha256']
    emit('stream-'+str(g),d.hexdigest())
def emit(phase,value):
    results.append({'phase':phase,'value':value})
    Path('durably-protocol-results.json').write_text(json.dumps({'scope':'corrected small fixture Chromium; graceful online browser close; distinct lease and durability semantics; not formal parity','results':results},indent=2))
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
        assert r['output']==expected(g),r
        assert r['stats']['peakManagedBytes']<=8*1048576,r
        emit('resume-'+str(g),r)
        v=page.evaluate('window.verifyTerrain()')
        assert v==r['output'],v
        emit('verify-'+str(g),v)
        live=peak=0
        for e in r['reservationEvents']:
            live+=e['bytes'] if e['kind']=='reserve' else -e['bytes']
            assert live==e['live'] and live>=0
            peak=max(peak,live)
        assert live==0 and peak<=8*1048576
        stream(page,g)
    ctx,page=launch('?fault=before&at=3')
    start(page,0)
    page.wait_for_function('window.terrainFault !== undefined',timeout=180000)
    r=page.evaluate('window.terrainFault');assert r['i']==3 and r['root'] is None and r['stats']['computed']==4,r
    emit('base-before',r);ctx.close()
    ctx,page=launch();start(page,0);finish(page,0,18);ctx.close()
    ctx,page=launch('?fault=after-payload&at=1')
    start(page,1)
    page.wait_for_function('window.terrainFault !== undefined',timeout=180000)
    r=page.evaluate('window.terrainFault');assert r['i']==1 and r['root']==0 and r['stats']['computed']==2,r
    emit('edit-after-payload',r)
    old=page.evaluate('window.verifyTerrain()')
    assert old==expected(0),old
    emit('old-root',old);ctx.close()
    ctx,page=launch();start(page,1);finish(page,1,1)
    r=page.evaluate('window.terrainResult');assert r['stats']['reusedUnacknowledged']==1,r
    ctx.close()
    ctx,page=launch();start(page,1);finish(page,1,0);ctx.close()
print('Durably corrected terrain recovery passed')
