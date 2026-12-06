"""Validate the actual private npm tarball in a clean consumer workspace."""
import hashlib,json,os,pathlib,shutil,subprocess,tempfile,threading
from functools import partial
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
ROOT=pathlib.Path(__file__).resolve().parents[2]
NPM=shutil.which('npm')
assert NPM,'npm required'
ENGINE=os.environ.get('NEXT_PACKAGE_BROWSER','')
REPORT=ROOT/'next/results'/('package-'+(ENGINE or 'native')+'.json')
report={'pass':False,'mode':ENGINE or 'native','checks':[]}
def run(args,cwd,ok=True):
    r=subprocess.run([str(a) for a in args],cwd=cwd,text=True,capture_output=True,timeout=180)
    assert (r.returncode==0)==ok,(args,r.returncode,r.stdout[-4000:],r.stderr[-4000:])
    return r.stdout
def check(label):
    report['checks'].append(label)
try:
    with tempfile.TemporaryDirectory(prefix='continuum-package-') as tmp:
        d=pathlib.Path(tmp)
        candidate=os.environ.get('NEXT_CANDIDATE_TARBALL')
        if candidate:
            tar=pathlib.Path(candidate).resolve(strict=True)
            assert tar.is_file()
            expected=os.environ['NEXT_CANDIDATE_SHA256']
            assert hashlib.sha256(tar.read_bytes()).hexdigest()==expected,'candidate tarball digest mismatch'
            import tarfile
            with tarfile.open(tar,'r:gz') as archive:
                members=archive.getmembers()
                assert all(m.isfile() and m.name.startswith('package/') for m in members)
                names={m.name[len('package/'):] for m in members}
                assert len(names)==len(members),'duplicate package paths'
        else:
            pack=json.loads(run([NPM,'pack',str(ROOT/'next'),'--json','--pack-destination',d],d))[0]
            tar=d/pack['filename']
            names={x['path'] for x in pack['files']}
        report['tarballSha256']=hashlib.sha256(tar.read_bytes()).hexdigest()
        report['packageBytes']=tar.stat().st_size
        report['fileCount']=len(names)
        report['candidateCommit']=os.environ.get('GITHUB_SHA')
        report['exactCandidate']=bool(candidate)
        assert {'package.json','sdk.mjs','native-sdk.mjs','browser-sdk.mjs','paged-graph.mjs','opfs-worker.mjs','cli.mjs','remote-worker-cli.mjs','sdk.d.mts','native-sdk.d.mts','browser-sdk.d.mts'}<=names
        assert all('/' not in n and (n.endswith(('.mjs','.d.mts')) or n in {'README.md','package.json'}) for n in names),names
        (d/'package.json').write_text(json.dumps({'name':'private-consumer','version':'1.0.0','private':True,'type':'module'}))
        run([NPM,'install','--offline','--ignore-scripts','--no-audit','--no-fund',tar],d)
        pkg=d/'node_modules/continuum-next-experimental'
        manifest=json.loads((pkg/'package.json').read_text())
        assert manifest['private'] is True and manifest['license']=='UNLICENSED'
        assert manifest['exports']=={k:{'types':v.replace('.mjs','.d.mts'),'import':v,'default':v} for k,v in {'.':'./sdk.mjs','./native':'./native-sdk.mjs','./browser':'./browser-sdk.mjs'}.items()}
        assert manifest['types']=='./sdk.d.mts'
        for target in manifest['bin'].values():assert (pkg/target).is_file()
        check('Private tarball installed offline; exports, workers and CLI files present')
        if not ENGINE:
            (d/'consumer.mjs').write_text("""import assert from 'node:assert/strict';
import {PagedGraphEngine,NextEngine,digest,buildAndWriteGraph} from 'continuum-next-experimental';
import {SQLiteStore,nativePool,buildAndExportGraph} from 'continuum-next-experimental/native';
import {readFile} from 'node:fs/promises';
const store=await SQLiteStore.open('consumer.sqlite'),pool=nativePool(2);
try {
 const input=Uint8Array.of(1,2,3,4),sha256=await digest(input);
 const p={count:2,outputCount:1,output:()=>1,node:i=>i===0?{kind:'source',bytes:4,sha256,load(out){out.set(input)}}:{kind:'compute',bytes:4,deps:[0],operator:'package.xor',version:'1',config:'165',scratchBytes:16,async compute([b],out,signal){out.set(await pool.run('xor',{mask:165},[b],4,signal))}}};
 const e=new PagedGraphEngine(store,'package');
 const r=await e.buildPaged(p,{budgetBytes:262144});assert(r.published);
 await e.visitPublished(262144,(_,b)=>assert.deepEqual(b,Uint8Array.from(input,x=>x^165)));
 const w=await e.buildPaged(p,{budgetBytes:262144});assert(!w.published&&w.computed===0&&w.verifiedObjects===2);
 const graph={nodes:[{...p.node(0),id:'input'},{...p.node(1),id:'output',deps:['input']}],outputs:['output']};
 const resident=new NextEngine(store,'delivery'),options={budgetBytes:262144};
 const cold=await buildAndExportGraph(resident,graph,'graph-cold.bin',options),warm=await buildAndExportGraph(resident,graph,'graph-warm.bin',options);
 assert(cold.build.published&&!cold.receipt.fused&&!warm.build.published&&warm.receipt.fused);
 assert.equal(cold.receipt.sha256,warm.receipt.sha256);assert.deepEqual(await readFile('graph-warm.bin'),Buffer.from(input.map(x=>x^165)));
 await assert.rejects(()=>buildAndExportGraph(resident,graph,'graph-warm.bin',options),{code:'EEXIST'});
 let calls=0;
 const delivery=await buildAndWriteGraph(resident,graph,b=>{assert.deepEqual(b,input.map(x=>x^165));calls++},options);
 assert(delivery.receipt.fused&&calls===1);
}finally{await pool.close();store.close()}
""")
            run(['node','consumer.mjs'],d)
            check('Installed SDK indexed graph, packaged native worker and atomic resident graph delivery')
            data=hashlib.shake_256(b'clean consumer').digest(128*1024)
            expected=bytes(x^165 for x in data)
            (d/'input.bin').write_bytes(data)
            cli=['node',pkg/'cli.mjs']
            assert 'compact' in run(cli+['--help'],d)
            base=cli+['transform','--db','cache.sqlite','--project','example','--input','input.bin','--stream','--chunk-kib','16','--workers','2']
            cold=json.loads(run(base+['--output','cold.bin'],d))
            warm=json.loads(run(base+['--output','warm.bin'],d))
            assert cold['build']['published'] and not warm['build']['published'] and warm['receipt']['fused']
            for name in ['cold.bin','warm.bin']:
                assert (d/name).read_bytes()==expected
            assert warm['receipt']['sha256']==hashlib.sha256(expected).hexdigest()
            run(base+['--output','warm.bin'],d,ok=False)
            assert (d/'warm.bin').read_bytes()==expected
            check('Installed CLI cold/warm transform, SHA256 receipt and no-clobber')
            gc=json.loads(run(cli+['gc','--db','cache.sqlite','--max-pages','10000'],d))
            assert gc['done']
            compact=json.loads(run(cli+['compact','--db','cache.sqlite'],d))
            assert compact['checkpointComplete']
            exported=json.loads(run(cli+['export','--db','cache.sqlite','--project','example','--output','reopened.bin'],d))
            assert (d/'reopened.bin').read_bytes()==expected and exported['sha256']==hashlib.sha256(expected).hexdigest()
            check('Installed CLI GC, physical compaction and verified export')
            assert run(cli+['compact','--db','absent.sqlite'],d,ok=False)=='' and not (d/'absent.sqlite').exists()
            check('Missing database fails closed')
        else:
            from playwright.sync_api import sync_playwright
            (d/'index.html').write_text("""<!doctype html><meta charset="utf-8"><script type="module">
import {BrowserStore,browserPool,PagedGraphEngine,NextEngine,digest,buildAndWriteGraph} from './node_modules/continuum-next-experimental/browser-sdk.mjs';
let store,pool;try{
 store=await BrowserStore.open('package-'+crypto.randomUUID());pool=browserPool(2);
 const input=Uint8Array.of(1,2,3,4),sha256=await digest(input);
 const p={count:2,outputCount:1,output:()=>1,node:i=>i===0?{kind:'source',bytes:4,sha256,load(out){out.set(input)}}:{kind:'compute',bytes:4,deps:[0],operator:'package.xor',version:'1',config:'165',scratchBytes:16,async compute([b],out,signal){out.set(await pool.run('xor',{mask:165},[b],4,signal))}}};
 const e=new PagedGraphEngine(store,'package'),r=await e.buildPaged(p,{budgetBytes:262144});
 if(!r.published)throw Error('cold publication missing');
 let seen=0;await e.visitPublished(262144,(_,b)=>{if(b.length!==4||!b.every((v,i)=>v===(input[i]^165)))throw Error('oracle mismatch');seen++});
 const w=await e.buildPaged(p,{budgetBytes:262144});if(seen!==1||w.published||w.computed!==0||w.verifiedObjects!==2)throw Error('warm mismatch');
 const graph={nodes:[{...p.node(0),id:'input'},{...p.node(1),id:'output',deps:['input']}],outputs:['output']};
 const resident=new NextEngine(store,'delivery'),options={budgetBytes:262144};let deliveries=0;
 const sink=b=>{if(b.length!==4||!b.every((v,i)=>v===(input[i]^165)))throw Error('delivery oracle mismatch');deliveries++};
 const first=await buildAndWriteGraph(resident,graph,sink,options),second=await buildAndWriteGraph(resident,graph,sink,options);
 if(!first.build.published||first.receipt.fused||second.build.published||!second.receipt.fused||deliveries!==2)throw Error('resident delivery mismatch');
 window.result={pass:true};
}catch(e){window.result={pass:false,error:String(e),stack:e.stack}}finally{await pool?.close();store?.close()}
</script>""")
            server=ThreadingHTTPServer(('127.0.0.1',0),partial(SimpleHTTPRequestHandler,directory=str(d)))
            threading.Thread(target=server.serve_forever,daemon=True).start()
            try:
                with sync_playwright() as p:
                    browser=getattr(p,ENGINE).launch(headless=True,**({'args':['--no-sandbox']} if ENGINE=='chromium' else {}))
                    page=browser.new_page()
                    page.goto(f'http://127.0.0.1:{server.server_port}/')
                    page.wait_for_function('window.result!==undefined',timeout=60000)
                    r=page.evaluate('window.result');assert r['pass'],r
                    browser.close()
            finally:server.shutdown();server.server_close()
            check('Installed browser SDK, packaged module worker, indexed graph and fused resident delivery')
        report['pass']=True
except Exception as e:
    report['error']=repr(e);raise
finally:
    REPORT.parent.mkdir(parents=True,exist_ok=True);REPORT.write_text(json.dumps(report,indent=2));print(json.dumps(report,indent=2))
