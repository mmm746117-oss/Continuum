"""Exercise the actual deployed studio UI; independently inspect ZIP download."""
import io,json,pathlib,threading,zipfile,os
from functools import partial
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from playwright.sync_api import sync_playwright
engine=os.environ.get('CORE_BROWSER','chromium')
assert engine in ('chromium','firefox','webkit')
suffix='' if engine=='chromium' else '-'+engine
root=pathlib.Path(__file__).resolve().parents[1]
server=ThreadingHTTPServer(('127.0.0.1',0),partial(SimpleHTTPRequestHandler,directory=str(root/'dist')))
threading.Thread(target=server.serve_forever,daemon=True).start()
try:
 with sync_playwright() as p:
  browser=getattr(p,engine).launch(headless=True,**({'args':['--no-sandbox']} if engine=='chromium' else {}))
  page=browser.new_page(accept_downloads=True)
  page.add_init_script('Object.defineProperty(window,"showSaveFilePicker",{value:undefined,configurable:true})')
  page.goto(f'http://127.0.0.1:{server.server_port}/core-lab/')
  blocked=page.evaluate("""async () => {
    const {deleteTestDatabase}=await import('./delete-db.js');
    const name='continuum-core-v1-studio-test-'+crypto.randomUUID();
    const db=await new Promise((ok,no)=>{const q=indexedDB.open(name,1);q.onupgradeneeded=()=>q.result.createObjectStore('t');q.onsuccess=()=>ok(q.result);q.onerror=()=>no(q.error)});
    db.onversionchange=()=>setTimeout(()=>db.close(),350);
    return await deleteTestDatabase(name,10000);
  }""")
  assert blocked['blockedEvents']>=1,blocked
  page.locator('#sample').click();page.locator('#build').click()
  page.wait_for_function("document.querySelector('#status').textContent==='Published ZIP ready'",timeout=60000)
  with page.expect_download() as dl:page.locator('#export').click()
  with zipfile.ZipFile(dl.value.path()) as z:
   assert z.testzip() is None
   assert z.read('intro.txt')==b'Hello, Continuum!'
   assert z.read('asset.bin')==bytes(i&255 for i in range(1025))
  page.locator('#selftest').click()
  page.wait_for_function("['passed','failed'].includes(window.collectCoreStudioEvidence()?.status)",timeout=90000)
  r=page.evaluate('window.collectCoreStudioEvidence()')
  (root/'bench/results'/f'core-studio{suffix}.json').write_text(json.dumps(r,indent=2))
  assert r['status']=='passed' and r.get('cleaned') is True and len(r['cases'])==5 and r.get('finishedAt') and isinstance(r.get('elapsedMs'),(float,int)),r
  assert page.evaluate('window.reportRace') is None
  # A terminal report is complete and the UI must be unlocked before exporting.
  assert page.locator('#report').is_enabled()
  with page.expect_download() as dl:page.locator('#report').click()
  assert json.loads(pathlib.Path(dl.value.path()).read_text())==r
  (root/'bench/results'/f'core-studio{suffix}.json').write_text(json.dumps(r,indent=2))
  browser.close()
finally:server.shutdown()
print('Studio UI: sample build, independent ZIP extraction, 5 self-test cases and report export passed')
