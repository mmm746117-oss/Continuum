"""128 MiB transform, independent Python incremental digest oracle; not total memory or original terrain flagship."""
import hashlib,json,pathlib,threading
from functools import partial
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from playwright.sync_api import sync_playwright
root=pathlib.Path(__file__).resolve().parents[1]
server=ThreadingHTTPServer(('127.0.0.1',0),partial(SimpleHTTPRequestHandler,directory=str(root)))
threading.Thread(target=server.serve_forever,daemon=True).start()
try:
 with sync_playwright() as p:
  browser=p.chromium.launch(headless=True,args=['--no-sandbox'])
  page=browser.new_page()
  page.goto(f'http://127.0.0.1:{server.server_port}/tests/core-scale.html')
  page.wait_for_function('window.scaleResult!==undefined',timeout=300000)
  r=page.evaluate('window.scaleResult')
  assert r['pass'],r
  for edited in [False,True]:
   src,out=hashlib.sha256(),hashlib.sha256()
   for k in range(256):
    b=bytearray([k])*(512*1024)
    if edited and k==17:b[123]=99
    src.update(b)
    out.update(b.translate(bytes(i^165 for i in range(256))))
   assert r['editedSourceSha256' if edited else 'sourceSha256']==src.hexdigest()
   assert r['editedOutputSha256' if edited else 'outputSha256']==out.hexdigest()
  assert r['bytes']==r['exportBytes']==r['editedExportBytes']==128*1024*1024
  assert r['scanPeak']<=8*1048576 and r['buildPeak']<=8*1048576
  (root/'bench/results/core-scale.json').write_text(json.dumps(r,indent=2))
  print(json.dumps(r,indent=2))
  browser.close()
finally:server.shutdown()
