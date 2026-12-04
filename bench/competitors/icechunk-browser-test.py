import json,tempfile,time,urllib.request
from pathlib import Path
from playwright.sync_api import sync_playwright
url='http://127.0.0.1:4174/icechunk-browser.html'
for i in range(60):
    try:
        with urllib.request.urlopen(url,timeout=1): break
    except OSError: time.sleep(1)
else: raise RuntimeError('Vite did not start')
results=[]
with sync_playwright() as p,tempfile.TemporaryDirectory() as profile:
    for phase in ('create','reopen'):
        ctx=p.chromium.launch_persistent_context(profile,headless=True,args=['--no-sandbox'])
        try:
            page=ctx.new_page()
            page.on('pageerror',lambda e:print('PAGE ERROR',e,flush=True))
            page.goto(url+'?phase='+phase)
            page.wait_for_function('window.iceResult !== undefined',timeout=120000)
            r=page.evaluate('window.iceResult')
            results.append(r)
            Path('icechunk-browser-results.json').write_text(json.dumps(results,indent=2))
            print(json.dumps(r),flush=True)
            assert r['pass'] and r['phase']==phase,r
        finally:ctx.close()
print('Icechunk real WASM persistent browser preflight passed (not terrain recovery)')
