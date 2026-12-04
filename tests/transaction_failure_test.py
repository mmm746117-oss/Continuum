"""Actual IDB duplicate-key rejection and deliberately aborted publication.
Not an actual storage-exhaustion test. Uses the unchanged raw reference.
"""
import json, pathlib, tempfile, threading
from functools import partial
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from playwright.sync_api import sync_playwright
ROOT=pathlib.Path(__file__).resolve().parents[1]
server=ThreadingHTTPServer(('127.0.0.1',0),partial(SimpleHTTPRequestHandler,directory=str(ROOT/'dist')))
threading.Thread(target=server.serve_forever,daemon=True).start()
url=f'http://127.0.0.1:{server.server_port}/'
out=ROOT/'bench/results/transaction-failure-chromium.json'
evidence={'scope':'real IndexedDB ConstraintError and explicit transaction abort, not quota failure or physical disk exhaustion','checks':[]}
def record(label,result):
    evidence['checks'].append({'label':label,'result':result})
    out.write_text(json.dumps(evidence,indent=2)+'\n')
    print(label,json.dumps(result),flush=True)
def equal(a,b):assert a==b,(a,b)
try:
    with sync_playwright() as p,tempfile.TemporaryDirectory() as profile:
        def launch():
            ctx=p.chromium.launch_persistent_context(profile,headless=True,args=['--no-sandbox'])
            page=ctx.new_page();page.goto(url);page.wait_for_function('typeof window.execute === "function"')
            return ctx,page
        ctx,page=launch()
        try:
            def run(**kw):return page.evaluate('o=>window.execute(o)',kw)
            def verify(g):
                r=run(action='verify');equal(r['type'],'done');equal(r['generation'],g);equal(r['verified'],87);equal(r['bytes'],5591040)
                return r
            r=run();equal(r['type'],'done');equal(r['state']['root'],0);record('base',r)
            record('base verified',verify(0))
            r=run(edit=True,fault='before',at=2);equal(r['type'],'fault');equal(r['state']['cursor'],2);equal(r['state']['root'],0);record('edit interrupted',r)
            failure=page.evaluate("""async()=>{
                const m=await import('./bench/store.js');
                const db=await m.open('continuum-m0');
                try{
                    const old=await m.getState(db);
                    const key='0:1/0/0';
                    const original=await m.getTile(db,key);
                    const bytes=original.bytes.slice();bytes[0]^=1;
                    let error;
                    try{await m.commit(db,old,{...old,cursor:old.cursor+1},{key,tile:{bytes,digest:'invalid'}})}
                    catch(e){error={name:e.name,message:String(e)}}
                    const state=await m.getState(db);
                    const tile=await m.getTile(db,key);
                    return {error,unchangedState:JSON.stringify(old)===JSON.stringify(state),unchangedTile:original.digest===tile.digest&&original.bytes.length===tile.bytes.length&&original.bytes.every((v,i)=>v===tile.bytes[i]),state};
                }finally{db.close()}
            }""")
            record('duplicate key commit rejection',failure)
            equal(failure['error']['name'],'ConstraintError');equal(failure['unchangedState'],True);equal(failure['unchangedTile'],True)
            record('old root after rejection',verify(0))
            page.reload();page.wait_for_function('typeof window.execute === "function"')
            r=run(fault='after',at=5);equal(r['type'],'fault');equal(r['state']['cursor'],6);equal(r['state']['root'],0);equal(r['computed'],4);record('all edit tiles committed but unpublished',r)
            aborted=page.evaluate("""async()=>{
                const m=await import('./bench/store.js');
                const db=await m.open('continuum-m0');
                try{
                    const old=await m.getState(db);let error;
                    try{await m.commit(db,old,{...old,root:old.generation},undefined,true)}
                    catch(e){error={name:e.name,message:String(e)}}
                    const state=await m.getState(db);
                    return {error,unchangedState:JSON.stringify(old)===JSON.stringify(state),state};
                }finally{db.close()}
            }""")
            record('publication rollback',aborted)
            assert aborted['error'] and ('abort' in aborted['error']['message'].lower()),aborted
            equal(aborted['unchangedState'],True);equal(aborted['state']['root'],0)
            record('old root after publication rollback',verify(0))
            ctx.close();ctx=None
            ctx,page=launch()
            r=run();equal(r['type'],'done');equal(r['initial'],6);equal(r['computed'],0);equal(r['state']['root'],1);record('restart publishes already committed edit',r)
            record('edited root verified',verify(1))
            evidence['pass']=True;out.write_text(json.dumps(evidence,indent=2)+'\n')
        finally:
            if ctx:ctx.close()
finally:server.shutdown()
