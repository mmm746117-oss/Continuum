"""Seeded desktop worker cutpoints and actual IndexedDB corruption controls.
Not an OS crash, physical host, storage exhaustion, or complete qualification.
"""
import json, random, pathlib, threading, tempfile
from functools import partial
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from playwright.sync_api import sync_playwright
ROOT=pathlib.Path(__file__).resolve().parents[1]
oracle=json.loads((ROOT/'bench/results/protocol-oracle.json').read_text())
out=ROOT/'bench/results/protocol-fault-matrix.json'
server=ThreadingHTTPServer(('127.0.0.1',0),partial(SimpleHTTPRequestHandler,directory=str(ROOT/'dist')))
threading.Thread(target=server.serve_forever,daemon=True).start()
url=f'http://127.0.0.1:{server.server_port}/protocol/'
data={'scope':__doc__,'seed':20261205,'cases':[],'pass':False}
def record(label,**details):
    data['cases'].append({'label':label,**details})
    out.write_text(json.dumps(data,indent=2)+'\n')
    print(label,flush=True)
def assert_eq(a,b):assert a==b,(a,b)
try:
    with sync_playwright() as p,tempfile.TemporaryDirectory() as profile:
        ctx=p.chromium.launch_persistent_context(profile,headless=True,args=['--no-sandbox'])
        try:
            page=ctx.new_page();page.goto(url);page.wait_for_function('typeof window.execute==="function"')
            def run(name,**options):
                r=page.evaluate('o=>window.execute(o)',{'name':name,**options})
                live=peak=0
                for e in r.get('reservationEvents',[]) or []:
                    live+=e['bytes'] if e['kind']=='reserve' else -e['bytes']
                    assert_eq(live,e['live']);assert live>=0
                    peak=max(peak,live)
                assert_eq(live,0)
                if 'peakManagedBytes' in r:assert_eq(peak,r['peakManagedBytes'])
                assert peak<=8*1048576
                return r
            def verify(name,g):
                r=run(name,action='verify')
                assert_eq(r['type'],'done');assert_eq(r['generation'],g)
                assert_eq(r['hashes'],[{'key':v['key'],'sha256':v['sha256']} for v in oracle['generations'][g]['tiles']])
                return r
            def error(name,phrase,**options):
                r=run(name,**options);assert_eq(r['type'],'error');assert phrase in r['message'],r
                return r
            def mutate(name,kind,key):
                # Independent adversarial storage writer; wait for the real transaction to complete.
                return page.evaluate("""async({name,kind,key})=>{
                  const m=await import('./bench/protocol-store.js'),d=await m.open(name);
                  try{
                    const store=kind==='identity'?'meta':'tiles';
                    const old=await m.req(d.transaction(store).objectStore(store).get(key));
                    if(!old)throw Error('missing target');
                    const v=structuredClone(old);
                    if(kind==='identity')v.format='wrong-input-operator-v99';
                    else{v.bytes[0]^=1;if(kind==='rehash'){const h=await crypto.subtle.digest('SHA-256',v.bytes);v.digest=Array.from(new Uint8Array(h),x=>x.toString(16).padStart(2,'0')).join('')}}
                    const tx=d.transaction(store,'readwrite',{durability:'strict'});
                    await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);tx.objectStore(store).put(v,key)});
                    return true;
                  }finally{d.close()}
                }""",{'name':name,'kind':kind,'key':key})
            rng=random.Random(data['seed'])
            schedule=[(g,fault) for g in (0,1) for fault in ('before','abort','after') for _ in range(3)]+[(0,'after'),(1,'before')]
            rng.shuffle(schedule)
            for i,(g,fault) in enumerate(schedule):
                name=f'continuum-protocol-matrix-{i}'
                if g:assert_eq(run(name)['state']['root'],0)
                count=3 if g else 21
                at=rng.randrange(count)
                r=run(name,edit=bool(g),fault=fault,at=at)
                assert_eq(r['type'],'fault');assert_eq(r['computed'],at+1)
                cursor=at+int(fault=='after')
                assert_eq(r['state']['cursor'],cursor);assert_eq(r['state']['root'],0 if g else None)
                if g:verify(name,0)
                r2=run(name);assert_eq(r2['type'],'done');assert_eq(r2['initial'],cursor);assert_eq(r2['computed'],count-cursor)
                assert_eq(r2['state']['root'],g);verify(name,g)
                replay=r['computed']+r2['computed']-count
                assert_eq(replay,0 if fault=='after' else 1)
                record(f'cutpoint-{i}',generation=g,fault=fault,at=at,replay=replay,cursor=cursor,peak=max(r['peakManagedBytes'],r2['peakManagedBytes']))
            name='continuum-protocol-fault-source'
            assert_eq(run(name,fault='before',at=3)['type'],'fault')
            assert mutate(name,'flip','0:0/0/0')
            r=error(name,'tile integrity failure')
            s=run(name,action='inspect')['state'];assert_eq(s['cursor'],3);assert_eq(s['root'],None)
            record('corrupt staged source refused',error=r['message'],state=s)
            name='continuum-protocol-fault-output'
            assert_eq(run(name)['state']['root'],0)
            assert mutate(name,'rehash','0:1/0/0')
            r=error(name,'independent oracle mismatch',action='verify')
            error(name,'independent oracle mismatch',action='read',index=0)
            error(name,'independent oracle mismatch')
            record('self-consistent corrupt output refused by verify/read/repeat',error=r['message'])
            name='continuum-protocol-fault-identity'
            assert_eq(run(name)['state']['root'],0)
            assert mutate(name,'identity','state')
            for action in ('run','read','verify'):error(name,'input/operator identity mismatch',action=action)
            record('wrong identity refused by run/read/verify')
            name='continuum-protocol-fault-delete'
            assert_eq(run(name)['state']['root'],0)
            page.evaluate("""name=>new Promise((resolve,reject)=>{const r=indexedDB.deleteDatabase(name);r.onsuccess=resolve;r.onerror=()=>reject(r.error);r.onblocked=()=>reject(Error('blocked'))})""",name)
            error(name,'no published root',action='verify')
            r=run(name);assert_eq(r['initial'],0);assert_eq(r['computed'],21);verify(name,0)
            record('deleted database requires full rebuild')
            # Actual browser security denial in an opaque-origin sandbox, not a worker execution test.
            denied=page.evaluate("""()=>new Promise(resolve=>{const f=document.createElement('iframe');f.sandbox='allow-scripts';const id='protocol-denial';const receive=e=>{if(e.source!==f.contentWindow||e.data?.id!==id)return;removeEventListener('message',receive);f.remove();resolve(e.data)};addEventListener('message',receive);f.srcdoc='<script>try{indexedDB.open("denied");parent.postMessage({id:"protocol-denial",name:"unexpected"},"*")}catch(e){parent.postMessage({id:"protocol-denial",name:e.name},"*")}<\/script>';document.body.append(f)})""")
            assert_eq(denied['name'],'SecurityError');record('opaque origin storage access denied',name=denied['name'])
            data['pass']=True;out.write_text(json.dumps(data,indent=2)+'\n')
        finally:ctx.close()
finally:server.shutdown()
print(len(data['cases']),'fault matrix checks passed')
