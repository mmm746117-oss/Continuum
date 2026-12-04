"""Five paired small-fixture desktop trials per scenario. Not physical or equal-durability qualification."""
import base64, hashlib, json, random, statistics, struct, tempfile, threading, time, urllib.request
from pathlib import Path
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from functools import partial
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[2]
oracle=json.loads((ROOT/'bench/results/protocol-oracle.json').read_text())
class Isolated(SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Cross-Origin-Opener-Policy','same-origin')
        self.send_header('Cross-Origin-Embedder-Policy','require-corp')
        super().end_headers()
    def log_message(self,*args):pass
server=ThreadingHTTPServer(('127.0.0.1',0),partial(Isolated,directory=str(ROOT/'dist')))
threading.Thread(target=server.serve_forever,daemon=True).start()
raw_url=f'http://127.0.0.1:{server.server_port}/protocol/'
durably_url='http://127.0.0.1:4174/durably-protocol.html'
out=Path(__file__).parent/'matched-protocol-results.json'
data={'scope':'same runner isolated online Chromium; graceful persistent-context close, simulated before-commit cutpoints; non-equivalent storage and lease semantics; not formal M0 qualification','trials':[],'seed':20261205,'repetitions':5}
def save():out.write_text(json.dumps(data,indent=2)+'\n')
def expect(v,g):
    ref=oracle['generations'][g]
    assert v['generation']==g and v['verified']==21 and v['bytes']==5505024,v
    assert v['hashes']==[{'key':t['key'],'sha256':t['sha256']} for t in ref['tiles']],v
    assert v['expectedStreamSha256']==ref['streamSha256'],v
def launch(p,profile,kind,fault=False,at=3):
    ctx=p.chromium.launch_persistent_context(profile,headless=True,args=['--no-sandbox'])
    try:
        page=ctx.new_page()
        page.on('pageerror',lambda e:print('PAGE ERROR',kind,e,flush=True))
        page.goto(raw_url if kind=='raw' else durably_url+(f'?fault=before&at={at}' if fault else ''))
        page.wait_for_function('typeof window.execute === "function"' if kind=='raw' else 'window.terrainReady || window.terrainResult',timeout=60000)
        assert page.evaluate('crossOriginIsolated'),kind
        if kind!='raw':assert page.evaluate('window.terrainReady'),page.evaluate('window.terrainResult')
        return ctx,page
    except Exception:ctx.close();raise
def start(page,kind,g,fault=False,at=3):
    if kind=='raw':
        r=page.evaluate('o=>window.execute(o)',{'edit':g==1,'fault':'before' if fault else '', 'at':at,'budgetMiB':8})
        if fault:assert r['type']=='fault' and r['state']['cursor']==at,r
        else:assert r['type']=='done' and r['state']['root']==g,r
        return r
    page.evaluate('g=>{window.terrainResult=undefined;window.terrainFault=undefined;window.startTerrain(g)}',g)
    name='terrainFault' if fault else 'terrainResult'
    page.wait_for_function(f'window.{name} !== undefined'+(' || window.terrainResult !== undefined' if fault else ''),timeout=180000)
    r=page.evaluate(f'window.{name} ?? window.terrainResult')
    if fault:assert r['phase']=='before' and r['i']==at,r
    else:assert r['pass'] and r['root']==g,r;expect(r['output'],g)
    return r
def verify(page,kind,g):
    r=page.evaluate('window.execute({action:"verify"})' if kind=='raw' else 'window.verifyTerrain()')
    expect(r,g)
    return r
def stream(page,kind,g):
    d=hashlib.sha256(struct.pack('<8sIII',b'CTM0U16\0',2048,256,3))
    for i,t in enumerate(oracle['generations'][g]['tiles']):
        if kind=='raw':
            r=page.evaluate("""async i=>{const t=await window.execute({action:'read',index:i});if(t.type!=='done')throw Error(t.message);let raw='';for(let j=0;j<t.bytes.length;j+=8192)raw+=String.fromCharCode(...t.bytes.subarray(j,j+8192));return {generation:t.generation,key:t.key,data:btoa(raw)}}""",i)
            assert r['key']==t['key']
        else:r=page.evaluate('i=>window.readTerrain(i)',i)
        b=base64.b64decode(r['data'])
        assert r['generation']==g and len(b)==t['bytes'] and hashlib.sha256(b).hexdigest()==t['sha256']
        d.update(b)
    assert d.hexdigest()==oracle['generations'][g]['streamSha256']
    return d.hexdigest()
def stats(kind,r):return r if kind=='raw' else r['stats']
def record(page,kind,g,result,t,op,done,trial,scenario,previous=0):
    n=stats(kind,result);computed=n['computed']-previous
    expected={'uninterrupted':21,'resume-base':18,'resume-edit':2,'warm-repeat':0}[scenario]
    assert computed==expected,(kind,scenario,computed,expected)
    assert n['peakManagedBytes']<=8388608,n
    verify(page,kind,g);verified=time.perf_counter()
    sha=stream(page,kind,g);exported=time.perf_counter()
    row={'kind':kind,'trial':trial,'scenario':scenario,'generation':g,'computed':computed,'peakManagedBytes':n['peakManagedBytes'],'launchToPublishedMs':(done-t)*1000,'launchToVerifiedMs':(verified-t)*1000,'operationWallMs':(done-op)*1000,'externalTileOracleMs':(verified-done)*1000,'externalStreamExportMs':(exported-verified)*1000,'streamSha256':sha,'result':result}
    data['trials'].append(row);save();print(json.dumps({k:v for k,v in row.items() if k!='result'}),flush=True)
def scenario(p,kind,trial,interrupt):
    with tempfile.TemporaryDirectory() as profile:
        for g in ([0,1] if interrupt else [0]):
            ctx=None
            try:
                if interrupt:
                    at=3 if g==0 else 1
                    ctx,page=launch(p,profile,kind,True,at)
                    fault=start(page,kind,g,True,at)
                    root=fault['state']['root'] if kind=='raw' else fault['root']
                    assert root==(None if g==0 else 0),fault
                    assert stats(kind,fault)['computed']==at+1,fault
                    if g==1:verify(page,kind,0)
                    data.setdefault('faults',[]).append({'kind':kind,'trial':trial,'generation':g,'result':fault});save()
                    ctx.close();ctx=None
                t=time.perf_counter()
                ctx,page=launch(p,profile,kind)
                op=time.perf_counter();r=start(page,kind,g);done=time.perf_counter()
                record(page,kind,g,r,t,op,done,trial,('resume-edit' if g else 'resume-base') if interrupt else 'uninterrupted')
                if not interrupt:
                    # Same page, no launch cost; Durably stats are cumulative in this page.
                    prior=stats(kind,r)['computed'] if kind!='raw' else 0
                    t=time.perf_counter();r=start(page,kind,g);done=time.perf_counter()
                    record(page,kind,g,r,t,t,done,trial,'warm-repeat',prior)
            finally:
                if ctx:ctx.close()
try:
    for i in range(60):
        try:
            with urllib.request.urlopen(durably_url,timeout=1):break
        except OSError:time.sleep(1)
    else:raise RuntimeError('Vite did not start')
    first=random.Random(data['seed']).choice(['raw','durably'])
    order=[first,'durably' if first=='raw' else 'raw']
    with sync_playwright() as p:
        for trial in range(data['repetitions']):
            for kind in (order if trial%2==0 else order[::-1]):
                scenario(p,kind,trial,False)
                scenario(p,kind,trial,True)
    data['summary']={}
    for kind in order:
        for phase in ['uninterrupted','resume-base','resume-edit','warm-repeat']:
            rows=[r for r in data['trials'] if r['kind']==kind and r['scenario']==phase]
            assert len(rows)==5
            data['summary'][f'{kind}:{phase}']={'n':len(rows),**{f'median_{key}':statistics.median(r[key] for r in rows) for key in ['launchToPublishedMs','launchToVerifiedMs','operationWallMs','externalTileOracleMs','externalStreamExportMs']}}
    data['pass']=True;save();print('SUMMARY',json.dumps(data['summary']),flush=True)
finally:server.shutdown()
