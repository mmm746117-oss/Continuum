"""Run experimental Core API tests in real browser IndexedDB."""
import json,pathlib,threading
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
  page.goto(f'http://127.0.0.1:{server.server_port}/tests/core-test.html')
  page.wait_for_function('Array.isArray(window.coreResults)',timeout=180000)
  r=page.evaluate('window.coreResults')
  out=root/'bench/results/core-browser.json';out.parent.mkdir(parents=True,exist_ok=True);out.write_text(json.dumps(r,indent=2))
  print(json.dumps(r,indent=2),flush=True)
  assert len(r)==19 and all(x['pass'] for x in r),r
  browser.close()
finally:server.shutdown()
