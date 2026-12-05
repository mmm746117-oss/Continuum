"""Exercise installed tarball's real JS modules in a clean browser consumer."""
import hashlib,json,pathlib,tarfile,tempfile,threading
from functools import partial
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from playwright.sync_api import sync_playwright
root=pathlib.Path(__file__).resolve().parents[1]
tar=root/'dist/sdk/continuum-core-experimental-0.1.0-alpha.2.tgz'
with tempfile.TemporaryDirectory() as tmp:
 directory=pathlib.Path(tmp)
 with tarfile.open(tar) as archive:archive.extractall(directory,filter='data')
 (directory/'index.html').write_text('<!doctype html><meta charset="utf-8"><script type="module" src="./consumer.js"></script>')
 (directory/'consumer.js').write_text("""
import {Continuum,sha256,exportPublished} from './package/lib/index.js';
try{
 const c=new Continuum('installed-package-'+crypto.randomUUID()),b=new Uint8Array([1,2,3,4]);
 const p={nodes:[{kind:'source',id:'src',bytes:4,sha256:await sha256(b),load(out){out.set(b)}},{kind:'compute',id:'twice',bytes:4,operator:'double',version:'1',config:'{}',deps:['src'],compute([i],out){for(let n=0;n<4;n++)out[n]=i[n]*2}}],outputs:['twice']};
 const r=await c.build(p,{budgetBytes:65536}),seen=[];
 const receipt=await exportPublished(c,new WritableStream({write(b){seen.push(...b)}}),65536);
 const w=await c.build(p,{budgetBytes:65536});
 window.result={pass:r.published&&r.computed===1&&!w.published&&w.computed===0,seen,sha256:receipt.sha256};
}catch(e){window.result={pass:false,error:String(e)}}
""")
 server=ThreadingHTTPServer(('127.0.0.1',0),partial(SimpleHTTPRequestHandler,directory=tmp))
 threading.Thread(target=server.serve_forever,daemon=True).start()
 try:
  with sync_playwright() as p:
   browser=p.chromium.launch(headless=True,args=['--no-sandbox'])
   page=browser.new_page();page.goto(f'http://127.0.0.1:{server.server_port}/')
   page.wait_for_function('window.result!==undefined',timeout=30000)
   r=page.evaluate('window.result')
   assert r['pass'] and r['seen']==[2,4,6,8] and r['sha256']==hashlib.sha256(bytes([2,4,6,8])).hexdigest(),r
   (root/'bench/results/core-package-browser.json').write_text(json.dumps(r,indent=2))
   browser.close()
 finally:server.shutdown()
print('Packaged SDK browser consumer: real IndexedDB build, export and zero-kernel repeat passed')
