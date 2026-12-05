import hashlib,json,pathlib,threading,statistics
from functools import partial
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from playwright.sync_api import sync_playwright
root=pathlib.Path(__file__).resolve().parents[2]
server=ThreadingHTTPServer(('127.0.0.1',0),partial(SimpleHTTPRequestHandler,directory=str(root)))
threading.Thread(target=server.serve_forever,daemon=True).start()
try:
 with sync_playwright() as p:
  browser=p.chromium.launch(headless=True,args=['--no-sandbox'])
  page=browser.new_page();page.on('pageerror',lambda e:print(e,flush=True))
  page.goto(f'http://127.0.0.1:{server.server_port}/next/tests/benchmark.html')
  page.wait_for_function('window.benchmark!==undefined',timeout=720000)
  result=page.evaluate('window.benchmark')
  out=root/'next/results/benchmark.json';out.parent.mkdir(parents=True,exist_ok=True)
  out.write_text(json.dumps(result,indent=2))
  assert result['pass'],result
  rows=result['rows'];assert len(rows)==36
  assert len({(r['trial'],r['arm'],r['phase']) for r in rows})==36
  hashes=[]
  for edit in [False,True]:
   h=hashlib.sha256()
   for i in range(128):
    data=bytearray((i*17+j*31+(j>>8))&255 for j in range(256*1024))
    if edit and i==17:data[123]^=1
    h.update(data.translate(bytes(x^165 for x in range(256))))
   hashes.append(h.hexdigest())
  assert all(r['sha256']==hashes[r['phase']!='cold'] and r['bytes']==32*1048576 for r in rows)
  summary={}
  for arm in ['alpha','next-inline','next-workers','direct-stream']:
   for phase in ['cold','edit','repeat']:
    samples=[r for r in rows if r['arm']==arm and r['phase']==phase]
    summary[arm+':'+phase]={k:statistics.median(r[k] for r in samples) for k in ['scanMs','buildMs','exportMs','peakManagedBytes'] if k in samples[0]}
    if arm=='direct-stream':summary[arm+':'+phase]['totalMs']=statistics.median(r['totalMs'] for r in samples)
  result['independentPythonOracle']=True;result['summary']=summary
  out.write_text(json.dumps(result,indent=2));print(json.dumps(summary,indent=2),flush=True)
  browser.close()
finally:server.shutdown()
