"""Guided UI journal across two offline persistent-profile relaunches (desktop only)."""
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
  def launch(offline=False):
   ctx=p.chromium.launch_persistent_context(profile,headless=True,args=['--no-sandbox'])
   ctx.set_offline(offline)
   page=ctx.new_page();page.goto(url)
   page.wait_for_function('typeof window.collectGuidedEvidence==="function" && navigator.serviceWorker.controller!==null')
   return ctx,page
  def advance(page,phase):
   page.locator('#guidedNext').click()
   page.wait_for_function('phase=>window.collectGuidedEvidence()?.journal.phase===phase || !!window.collectGuidedEvidence()?.journal.failure',arg=phase,timeout=60000)
   r=page.evaluate('window.collectGuidedEvidence()')
   assert r['journal']['phase']==phase,r
   return r
  ctx,page=launch()
  r=advance(page,1);name=r['journal']['name'];assert len(r['journal']['steps'])==1
  ctx.set_offline(True)
  page.locator('#guidedNext').click()
  assert 'Force-close' in page.locator('#guidedStatus').inner_text()
  assert page.evaluate('window.collectGuidedEvidence().journal.phase')==1
  ctx.close()
  ctx,page=launch(True)
  r=advance(page,2);assert r['journal']['name']==name and len(r['journal']['steps'])==6
  ctx.close()
  ctx,page=launch(True)
  r=advance(page,3);assert r['complete'] and len(r['journal']['steps'])==13 and len(r['journal']['sessions'])==3
  assert len({s['session'] for s in r['journal']['sessions']})==3
  assert [s['online'] for s in r['journal']['sessions']]==[True,False,False]
  assert r['journal']['changed']==['1/1/2','2/0/1','3/0/0']
  assert page.locator('#guidedNext').is_disabled()
  (root/'bench/results/protocol-guided.json').write_text(json.dumps(r,indent=2))
  ctx.close()
finally:server.shutdown()
print('guided smoke UI, persistent journal, offline relaunch and combined evidence passed')
