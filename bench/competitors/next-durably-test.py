"""Five rotated six-arm terrain trials per scenario; distinct recovery guarantees."""
import base64, hashlib, json, os, random, statistics, struct, tempfile, threading, time, urllib.request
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
next_url='http://127.0.0.1:4174/next-protocol.html'
durably_url='http://127.0.0.1:4174/durably-protocol.html'
storage_only=os.environ.get('NEXT_TERRAIN_STORAGE')=='1'
overlap_only=os.environ.get('NEXT_TERRAIN_OVERLAP')=='1'
assert not overlap_only or storage_only
backend_arms={'next-fused-raw':'raw','next-fused-opfs':'opfs','next-fused-opfs-worker':'opfs-worker'}
if overlap_only:backend_arms.update({'next-fused-opfs-overlap':'opfs','next-fused-idb-overlap':'idb'})
out=ROOT/'next/results'/('durably-overlap.json' if overlap_only else 'durably-storage.json' if storage_only else 'durably-terrain.json')
out.parent.mkdir(parents=True,exist_ok=True)
data={'scope':'Next IndexedDB standard adapter vs immutable-fixture optimized adapter vs fused graph traversal adapter vs indexed graph adapter vs fused indexed adapter vs actual Durably 0.17.0 SQLocal OPFS; same terrain bytes and 8 MiB managed budget, one compute task at a time, graceful persistent-context close at equal number of acknowledged output computations (Next after commit, Durably before next commit); distinct lease, verification, reservation and commit semantics; not formal M0 qualification','trials':[],'seed':20261205,'repetitions':5}
if storage_only:data['scope']='Matched cold and unchanged terrain trials: fused resident graph on typed/raw IDB, OPFS main/worker SHA256, actual Durably; same 8 MiB managed budget, distinct semantics and independent byte oracle. No recovery measurements in this experiment.'
if overlap_only:data['scope']='Matched cold and warm terrain trials, fused resident graph on typed IDB and OPFS with and without bounded verification overlap; actual Durably baseline, same managed budget and independent byte oracle; no recovery measurements.'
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
        url=next_url if kind.startswith('next') else durably_url
        if kind in ('next-opt','next-fused','next-paged','next-paged-fused'):url+='?optimized=1'
        if kind in ('next-fused','next-paged-fused'):url+='&fused=1'
        if kind in ('next-paged','next-paged-fused'):url+='&paged=1'
        if kind in backend_arms:url+='?optimized=1&fused=1&backend='+backend_arms[kind]
        if kind.endswith('-overlap'):url+='&overlap=1'
        if fault:url+=f'{"&" if "?" in url else "?"}fault={"after-commit" if kind.startswith("next") else "before"}&at={at}'
        page.goto(url)
        page.wait_for_function('window.terrainReady || window.terrainResult',timeout=60000)
        assert page.evaluate('crossOriginIsolated'),kind
        assert page.evaluate('window.terrainReady'),page.evaluate('window.terrainResult')
        return ctx,page
    except Exception:ctx.close();raise
def start(page,kind,g,fault=False,at=3):
    page.evaluate('g=>{window.terrainResult=undefined;window.terrainFault=undefined;window.startTerrain(g)}',g)
    name='terrainFault' if fault else 'terrainResult'
    page.wait_for_function(f'window.{name} !== undefined'+(' || window.terrainResult !== undefined' if fault else ''),timeout=180000)
    r=page.evaluate(f'window.{name} ?? window.terrainResult')
    if fault:assert r['phase']==('after-commit' if kind.startswith('next') else 'before') and r['i']==at,r
    else:assert r['pass'] and r['root']==g,r;expect(r['output'],g)
    return r
def verify(page,kind,g):
    r=page.evaluate('window.verifyTerrain()')
    expect(r,g)
    return r
def stream(page,kind,g):
    d=hashlib.sha256(struct.pack('<8sIII',b'CTM0U16\0',2048,256,3))
    # Batch bridge for both arms; the Next reader holds one pin for its full traversal.
    tiles=page.evaluate("window.exportTerrain()" if kind.startswith('next') else """async()=>{const rows=[];for(let i=0;i<21;i++)rows.push(await window.readTerrain(i));return rows}""")
    assert len(tiles)==21
    for i,t in enumerate(oracle['generations'][g]['tiles']):
        r=tiles[i]
        if kind.startswith('next'):assert r['key']==t['key']
        b=base64.b64decode(r['data'])
        assert r['generation']==g and len(b)==t['bytes'] and hashlib.sha256(b).hexdigest()==t['sha256']
        d.update(b)
    assert d.hexdigest()==oracle['generations'][g]['streamSha256']
    return d.hexdigest()
def stats(kind,r):return r['stats']
def record(page,kind,g,result,t,op,done,trial,scenario,previous=0):
    n=stats(kind,result);computed=n['computed']-previous
    expected={'uninterrupted':21,'resume-base':18,'resume-edit':2,'warm-repeat':0}[scenario]
    assert computed==expected,(kind,scenario,computed,expected)
    assert n['peakManagedBytes']<=8388608,n
    if kind.startswith('next'):
        assert result['optimized']==(kind in ('next-opt','next-fused','next-paged','next-paged-fused') or kind in backend_arms),result
        assert result['fused']==(kind in ('next-fused','next-paged-fused') or kind in backend_arms),result
        assert result['backend']==backend_arms.get(kind,'idb'),result
        assert result['overlapVerification']==kind.endswith('-overlap'),result
        if kind.endswith('-overlap'):assert result['build']['overlappedVerificationBatches']>0,result
        if kind=='next-fused-opfs-worker':assert result['build']['workerVerifiedObjects']>0,result
        assert result['paged']==(kind in ('next-paged','next-paged-fused')),result
        assert result['planReused']==((kind in ('next-opt','next-fused','next-paged','next-paged-fused') or kind in backend_arms) and scenario=='warm-repeat'),result
        assert bool(result['build'].get('visitedUnchanged',False))==((kind in ('next-fused','next-paged-fused') or kind in backend_arms) and scenario=='warm-repeat'),result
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
                    root=fault['root']
                    assert root==(None if g==0 else 0),fault
                    assert stats(kind,fault)['computed']==(at if kind.startswith('next') else at+1),fault
                    if g==1:verify(page,kind,0)
                    data.setdefault('faults',[]).append({'kind':kind,'trial':trial,'generation':g,'result':fault});save()
                    ctx.close();ctx=None
                t=time.perf_counter()
                ctx,page=launch(p,profile,kind)
                op=time.perf_counter();r=start(page,kind,g);done=time.perf_counter()
                record(page,kind,g,r,t,op,done,trial,('resume-edit' if g else 'resume-base') if interrupt else 'uninterrupted')
                if not interrupt:
                    # Same page, no launch cost; Durably stats are cumulative in this page.
                    prior=stats(kind,r)['computed']
                    t=time.perf_counter();r=start(page,kind,g);done=time.perf_counter()
                    record(page,kind,g,r,t,t,done,trial,'warm-repeat',prior)
            finally:
                if ctx:ctx.close()
try:
    for i in range(60):
        try:
            with urllib.request.urlopen(durably_url,timeout=1), urllib.request.urlopen(next_url,timeout=1):break
        except OSError:time.sleep(1)
    else:raise RuntimeError('Vite did not start')
    order=['next-fused','next-fused-idb-overlap','next-fused-opfs','next-fused-opfs-overlap','durably'] if overlap_only else ['next-fused',*backend_arms,'durably'] if storage_only else ['next','next-opt','next-fused','next-paged','next-paged-fused','durably']
    phases=['uninterrupted','warm-repeat'] if storage_only else ['uninterrupted','resume-base','resume-edit','warm-repeat']
    random.Random(data['seed']).shuffle(order)
    with sync_playwright() as p:
        for trial in range(data['repetitions']):
            for kind in order[trial%len(order):]+order[:trial%len(order)]:
                scenario(p,kind,trial,False)
                if not storage_only:scenario(p,kind,trial,True)
    data['summary']={}
    for kind in order:
        for phase in phases:
            rows=[r for r in data['trials'] if r['kind']==kind and r['scenario']==phase]
            assert len(rows)==5
            data['summary'][f'{kind}:{phase}']={'n':len(rows),**{f'median_{key}':statistics.median(r[key] for r in rows) for key in ['launchToPublishedMs','launchToVerifiedMs','operationWallMs','externalTileOracleMs','externalStreamExportMs']}}
    assert len(data['trials'])==len(order)*len(phases)*data['repetitions']
    data['nextPhaseSummary']={}
    for kind in [k for k in order if k.startswith('next')]:
        for phase in phases:
            rows=[r['result'] for r in data['trials'] if r['kind']==kind and r['scenario']==phase]
            data['nextPhaseSummary'][f'{kind}:{phase}']={k:statistics.median(r[k] for r in rows) for k in ['planMs','buildMs','verifyMs']}
    data['pass']=True;save();print('SUMMARY',json.dumps(data['summary']),flush=True);print('NEXT PHASES',json.dumps(data['nextPhaseSummary']),flush=True)
finally:server.shutdown()
