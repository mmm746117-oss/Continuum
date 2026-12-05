"""512 MiB synthetic file transform; independent Python SHA-256 oracle, bounded source patterns."""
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
  page.on('pageerror',lambda e:print('page error',e,flush=True))
  page.goto(f'http://127.0.0.1:{server.server_port}/tests/core-large.html')
  page.wait_for_function('window.largeResult!==undefined',timeout=720000)
  r=page.evaluate('window.largeResult')
  out=root/'bench/results/core-large.json';out.parent.mkdir(parents=True,exist_ok=True);out.write_text(json.dumps(r,indent=2))
  print(json.dumps(r,indent=2),flush=True)
  assert r['pass'],r
  size=512*1048576;chunk=768*1024;count=(size+chunk-1)//chunk
  assert (r['bytes'],r['chunks'],r['nodes'])==(size,count,count*2)
  for edited in (False,True):
   src,dst=hashlib.sha256(),hashlib.sha256()
   for k in range(count):
    b=bytearray([k%16])*min(chunk,size-k*chunk)
    if edited and k==17:b[123]=99
    src.update(b);dst.update(b.translate(bytes(i^165 for i in range(256))))
   assert r['editedSourceSha256' if edited else 'sourceSha256']==src.hexdigest()
   assert r['edited' if edited else 'base']['sha256']==dst.hexdigest()
  assert r['scanPeak']<=8*1048576
  assert all(r[k]['peakManagedBytes']<=8*1048576 for k in ('build','edit','repeat'))
  assert r['namespaceDeleted'] and r['deleted']==2
  browser.close()
finally:server.shutdown()
print('512 MiB source and output digests verified independently')
