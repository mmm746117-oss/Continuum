"""Chromium origin quota fault exercise. Not physical disk-full evidence."""
import json, pathlib, tempfile, threading
from functools import partial
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright
ROOT=pathlib.Path(__file__).resolve().parents[1]
server=ThreadingHTTPServer(('127.0.0.1',0),partial(SimpleHTTPRequestHandler,directory=str(ROOT/'dist')))
threading.Thread(target=server.serve_forever,daemon=True).start()
origin=f'http://127.0.0.1:{server.server_port}'
evidence={'scope':'Chromium CDP origin quota override; not real device disk exhaustion','checks':[]}
out=ROOT/'bench/results/quota-chromium.json'
def record(label,result):
    evidence['checks'].append({'label':label,'result':result})
    out.write_text(json.dumps(evidence,indent=2)+'\n')
    print(label,json.dumps(result),flush=True)
def equal(a,b):assert a==b,(a,b)
try:
    with sync_playwright() as p,tempfile.TemporaryDirectory() as profile:
        ctx=p.chromium.launch_persistent_context(profile,headless=True,args=['--no-sandbox'])
        try:
            page=ctx.new_page();page.goto(origin+'/')
            page.wait_for_function('typeof window.execute === "function"')
            cdp=ctx.new_cdp_session(page)
            def run(**kw):return page.evaluate('o=>window.execute(o)',kw)
            def verified(g):
                r=run(action='verify')
                equal(r['type'],'done');equal(r['generation'],g);equal(r['verified'],87);equal(r['bytes'],5591040)
                return r
            r=run();equal(r['type'],'done');equal(r['state']['root'],0);record('base',r)
            record('base verified',verified(0))
            before=cdp.send('Storage.getUsageAndQuota',{'origin':origin})
            record('quota before',before)
            # Set the origin quota below its already committed usage. Do not delete existing data.
            cdp.send('Storage.overrideQuotaForOrigin',{'origin':origin,'quotaSize':1})
            try:
                low=cdp.send('Storage.getUsageAndQuota',{'origin':origin})
                record('quota override',low)
                r=run(edit=True);record('edit under exhausted quota',r)
                equal(r['type'],'error')
                assert 'quota' in r['message'].lower(),r
                s=run(action='inspect');record('failed edit frontier',s)
                equal(s['state']['root'],0)
                record('old root still readable',verified(0))
            finally:
                # Omitting quotaSize clears the override.
                cdp.send('Storage.overrideQuotaForOrigin',{'origin':origin})
            restored=cdp.send('Storage.getUsageAndQuota',{'origin':origin})
            record('quota restored',restored)
            assert restored['quota']>1,restored
            ctx.close();ctx=None
            ctx=p.chromium.launch_persistent_context(profile,headless=True,args=['--no-sandbox'])
            page=ctx.new_page();page.goto(origin+'/')
            page.wait_for_function('typeof window.execute === "function"')
            s=run(action='inspect');equal(s['state']['root'],0)
            r=run(edit=True);equal(r['type'],'done');equal(r['state']['root'],1)
            assert r['computed']<=6,r
            record('resume edit after space restored',r)
            record('edited root verified',verified(1))
            evidence['pass']=True;out.write_text(json.dumps(evidence,indent=2)+'\n')
        finally:
            if ctx:ctx.close()
finally:server.shutdown()
