"""Run experimental Core API tests in real browser IndexedDB."""
import json,pathlib,threading,base64,io,zipfile,hashlib,os
from functools import partial
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from playwright.sync_api import sync_playwright
engine=os.environ.get('CORE_BROWSER','chromium')
assert engine in ('chromium','firefox','webkit')
suffix='' if engine=='chromium' else '-'+engine
root=pathlib.Path(__file__).resolve().parents[1]
server=ThreadingHTTPServer(('127.0.0.1',0),partial(SimpleHTTPRequestHandler,directory=str(root)))
threading.Thread(target=server.serve_forever,daemon=True).start()
try:
 with sync_playwright() as p:
  browser=getattr(p,engine).launch(headless=True,**({'args':['--no-sandbox']} if engine=='chromium' else {}))
  print('Testing',engine,browser.version,flush=True)
  page=browser.new_page()
  page.on('pageerror',lambda e:print('page error',e,flush=True))
  page.goto(f'http://127.0.0.1:{server.server_port}/tests/core-test.html')
  page.wait_for_function('Array.isArray(window.coreResults)',timeout=180000)
  r=page.evaluate('window.coreResults')
  out=root/'bench/results'/f'core-browser{suffix}.json';out.parent.mkdir(parents=True,exist_ok=True);out.write_text(json.dumps(r,indent=2))
  print(json.dumps(r,indent=2),flush=True)
  assert len(r)==21 and all(x['pass'] for x in r),r
  evidence=page.evaluate('window.assetZipEvidence')
  for name,digest_key,records in [('base','baseDigest','assets'),('edited','editedDigest','editedAssets')]:
   data=base64.b64decode(evidence[name])
   assert hashlib.sha256(data).hexdigest()==evidence[digest_key]
   binary=bytearray(i&255 for i in range(1025))
   if name=='edited':binary[513]=17
   expected={'empty.txt':b'','images/背景.bin':bytes(binary),'scenes/intro.txt':b'hello Continuum'}
   with zipfile.ZipFile(io.BytesIO(data)) as z:
    assert z.namelist()==sorted(expected) and z.testzip() is None
    for item in z.infolist():
     assert item.compress_type==zipfile.ZIP_STORED and item.date_time==(1980,1,1,0,0,0)
     actual=z.read(item);assert actual==expected[item.filename]
     rec=next(x for x in evidence[records] if x['path']==item.filename)
     assert rec['sha256']==hashlib.sha256(actual).hexdigest() and rec['crc32']==item.CRC
   (root/'bench/results'/f'asset-pack-{name}{suffix}.zip').write_bytes(data)
  print('Independent Python zipfile: base and edited archives verified')
  browser.close()
finally:server.shutdown()
