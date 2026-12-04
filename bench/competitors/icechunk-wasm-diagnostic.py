import json,tempfile,time,urllib.request
from pathlib import Path
from playwright.sync_api import sync_playwright
url='http://127.0.0.1:4174/icechunk-wasm-diagnostic.html'
for i in range(60):
    try:
        with urllib.request.urlopen(url,timeout=1): break
    except OSError: time.sleep(1)
else: raise RuntimeError('Vite did not start')
results=[]
with sync_playwright() as p:
    for mode in ('builtin','custom'):
        with tempfile.TemporaryDirectory() as profile:
            ctx=p.chromium.launch_persistent_context(profile,headless=True,args=['--no-sandbox'])
            errors=[]
            try:
                page=ctx.new_page()
                page.on('pageerror',lambda e:errors.append(str(e)))
                page.goto(url+'?mode='+mode)
                page.wait_for_function('window.diagnosticResult !== undefined',timeout=60000)
                r=page.evaluate('window.diagnosticResult')
            except Exception as e:
                r={'pass':False,'mode':mode,'harnessError':str(e)}
            finally:ctx.close()
            r['pageErrors']=errors;results.append(r)
            print(json.dumps(r),flush=True)
            Path('icechunk-wasm-diagnostic-results.json').write_text(json.dumps({'scope':'volatile diagnostic only; not durability evidence','results':results},indent=2))
# A diagnostic may record an expected failure; persistent storage test is still required separately.
