import json,os,pathlib,threading
from functools import partial
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from playwright.sync_api import sync_playwright
root=pathlib.Path(__file__).resolve().parents[2]
engine=os.environ.get('NEXT_BROWSER','chromium')
suite='paged' if os.environ.get('NEXT_PAGED')=='1' else 'source' if os.environ.get('NEXT_SOURCE')=='1' else 'warm' if os.environ.get('NEXT_WARM')=='1' else 'lookup' if os.environ.get('NEXT_LOOKUP')=='1' else 'export' if os.environ.get('NEXT_EXPORT')=='1' else 'product' if os.environ.get('NEXT_PRODUCT')=='1' else 'gpu' if os.environ.get('NEXT_GPU')=='1' else 'wasm' if os.environ.get('NEXT_WASM')=='1' else 'stream' if os.environ.get('NEXT_STREAM')=='1' else 'index' if os.environ.get('NEXT_INDEX')=='1' else 'gc' if os.environ.get('NEXT_GC')=='1' else 'workers' if os.environ.get('NEXT_WORKERS')=='1' else 'core'
assert engine in ('chromium','firefox','webkit')
server=ThreadingHTTPServer(('127.0.0.1',0),partial(SimpleHTTPRequestHandler,directory=str(root)))
threading.Thread(target=server.serve_forever,daemon=True).start()
try:
 with sync_playwright() as p:
  args=['--no-sandbox'] if engine=='chromium' else []
  if suite=='gpu':
   assert engine=='chromium'
   args+=['--enable-unsafe-webgpu','--use-angle=swiftshader','--enable-unsafe-swiftshader']
  browser=getattr(p,engine).launch(headless=True,**({'args':args} if args else {}))
  page=browser.new_page()
  page.goto(f'http://127.0.0.1:{server.server_port}/next/tests/'+({'paged':'paged-browser.html','workers':'worker-browser.html','gc':'gc-browser.html','index':'index-browser.html','stream':'stream-browser.html','wasm':'wasm-browser.html','gpu':'gpu-browser.html','product':'product-browser.html','export':'export-browser.html','lookup':'lookup-browser.html','warm':'warm-browser.html','source':'source-browser.html','core':'browser.html'}[suite]))
  page.wait_for_function('Array.isArray(window.results)',timeout=180000)
  rows=page.evaluate('window.results')
  out=root/'next/results'/(f'{engine}'+('-'+suite if suite!='core' else '')+'.json');out.parent.mkdir(parents=True,exist_ok=True);out.write_text(json.dumps(rows,indent=2))
  print(json.dumps(rows,indent=2))
  assert len(rows)==({'paged':8,'workers':3,'gc':5,'index':4,'stream':6,'wasm':5,'gpu':4,'product':5,'export':5,'lookup':3,'warm':5,'source':6,'core':21}[suite]) and all(x['pass'] for x in rows),rows
  browser.close()
finally:server.shutdown()
