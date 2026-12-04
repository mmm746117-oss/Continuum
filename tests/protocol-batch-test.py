"""One-click batch suite browser regression, including export persistence and cancellation."""
import json,pathlib,tempfile,threading
from functools import partial
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from playwright.sync_api import sync_playwright
root=pathlib.Path(__file__).resolve().parents[1]
server=ThreadingHTTPServer(('127.0.0.1',0),partial(SimpleHTTPRequestHandler,directory=str(root/'dist')))
threading.Thread(target=server.serve_forever,daemon=True).start()
url=f'http://127.0.0.1:{server.server_port}/protocol/index.html'
try:
 with sync_playwright() as p,tempfile.TemporaryDirectory() as profile:
  ctx=p.chromium.launch_persistent_context(profile,headless=True,args=['--no-sandbox'])
  try:
   page=ctx.new_page();page.goto(url)
   page.wait_for_function('typeof window.collectBatchEvidence==="function" && navigator.serviceWorker.controller!==null')
   page.locator('#batchStart').click()
   page.wait_for_function("['passed','failed'].includes(window.collectBatchEvidence()?.status)",timeout=180000)
   r=page.evaluate('window.collectBatchEvidence()')
   assert r['status']=='passed',r
   assert r['planned']==27 and r['summary']['passed']==27 and r['summary']['failed']==0
   assert len([c for c in r['cases'] if c['spec']['kind']=='cutpoint'])==20
   assert all(c['pass'] and c['cleaned'] and c.get('replay',0)<=1 for c in r['cases'])
   assert r['summary']['freshWorkerWallMs']['n']==5 and r['summary']['warmWorkerWallMs']['n']==5
   assert r['summary']['peakManagedBytes']<=8388608
   (root/'bench/results/protocol-batch.json').write_text(json.dumps(r,indent=2))
   page.reload();page.wait_for_function('window.collectBatchEvidence()?.status==="passed"')
   assert page.evaluate('window.collectBatchEvidence().summary.passed')==27
   with page.expect_download() as dl:page.locator('#batchExport').click()
   assert dl.value.suggested_filename=='continuum-batch-report.json'
   page.locator('#batchMode').select_option('quick');page.locator('#batchStart').click()
   page.locator('#batchStop').click()
   page.wait_for_function("window.collectBatchEvidence()?.status==='cancelled'",timeout=60000)
   assert page.evaluate('window.collectBatchEvidence().cases.length')<10
   print('27 full batch cases passed; journal, download and cancellation passed')
  finally:ctx.close()
finally:server.shutdown()
