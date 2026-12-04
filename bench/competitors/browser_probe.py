import json, tempfile, urllib.request, time
from playwright.sync_api import sync_playwright
URL='http://127.0.0.1:4174/'
for i in range(60):
    try:
        with urllib.request.urlopen(URL,timeout=1) as r: break
    except OSError: time.sleep(1)
else: raise RuntimeError('Vite did not start')
with sync_playwright() as p, tempfile.TemporaryDirectory() as profile:
    evidence=[]
    for phase in ('create','reopen'):
        ctx=p.chromium.launch_persistent_context(profile,headless=True,args=['--no-sandbox'])
        try:
            page=ctx.new_page()
            page.on('pageerror',lambda error: print('PAGE ERROR',error,flush=True))
            page.goto(URL)
            page.wait_for_function('window.probeResult !== undefined',timeout=60000)
            result=page.evaluate('window.probeResult')
            print(json.dumps(result),flush=True)
            assert result['pass'] and result['phase']==phase,result
            evidence.append(result)
        finally: ctx.close()
    assert evidence[0]['runId']==evidence[1]['runId']
    print('Durably completed-job OPFS reopen preflight PASS (not interruption recovery)')
