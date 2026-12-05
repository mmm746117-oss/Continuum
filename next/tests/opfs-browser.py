import json,os,pathlib,threading
from functools import partial
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from playwright.sync_api import sync_playwright
root=pathlib.Path(__file__).resolve().parents[2]
engine=os.environ.get('NEXT_BROWSER','chromium')
server=ThreadingHTTPServer(('127.0.0.1',0),partial(SimpleHTTPRequestHandler,directory=str(root)))
threading.Thread(target=server.serve_forever,daemon=True).start()
try:
 with sync_playwright() as p:
  browser=getattr(p,engine).launch(headless=True,**({'args':['--no-sandbox']} if engine=='chromium' else {}))
  page=browser.new_page();page.goto(f'http://127.0.0.1:{server.server_port}/next/tests/opfs-browser.html')
  page.wait_for_function('window.result?.done===true',timeout=420000)
  r=page.evaluate('window.result');out=root/'next/results'/f'opfs-{engine}.json';out.parent.mkdir(parents=True,exist_ok=True);out.write_text(json.dumps(r,indent=2))
  print(json.dumps(r,indent=2));assert r['pass'],r
  if r.get('status')=='unsupported-opfs':
   assert engine=='webkit', 'required OPFS capability missing on '+engine
   print('OPFS UNSUPPORTED; IndexedDB compatibility contracts passed; no OPFS qualification or benchmark')
  else:assert r.get('benchmark',{}).get('pass'),r
  browser.close()
finally:server.shutdown()
