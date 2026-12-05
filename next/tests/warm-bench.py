import json,pathlib,threading
from functools import partial
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from playwright.sync_api import sync_playwright
root=pathlib.Path(__file__).resolve().parents[2]
server=ThreadingHTTPServer(('127.0.0.1',0),partial(SimpleHTTPRequestHandler,directory=str(root)))
threading.Thread(target=server.serve_forever,daemon=True).start()
try:
 with sync_playwright() as p:
  browser=p.chromium.launch(headless=True,args=['--no-sandbox']);page=browser.new_page()
  page.goto(f'http://127.0.0.1:{server.server_port}/next/tests/warm-bench.html')
  page.wait_for_function('window.result!==undefined',timeout=420000)
  result=page.evaluate('window.result')
  out=root/'next/results/warm-bench-chromium.json';out.parent.mkdir(parents=True,exist_ok=True);out.write_text(json.dumps(result,indent=2))
  print(json.dumps(result.get('summary',result),indent=2))
  assert result['pass'] and len(result['rows'])==40,result
  browser.close()
finally:server.shutdown()
