"""Exercise an installed frozen Continuum package on actual compiled website assets."""
import hashlib,json,os,pathlib,shutil,subprocess,tempfile,time,zipfile

ROOT=pathlib.Path(__file__).resolve().parents[2]
TARBALL=pathlib.Path(os.environ['CONTINUUM_CANDIDATE_TARBALL']).resolve(strict=True)
EXPECTED=os.environ.get('NEXT_CANDIDATE_SHA256','3d30b3521ab0862891925fb7e4529f0f72fd989799c2d9ccf069424a4fb801b6')
assert hashlib.sha256(TARBALL.read_bytes()).hexdigest()==EXPECTED
SCALE=os.environ.get('CONTINUUM_ASSET_SCALE')=='1'
REPORT=ROOT/'next/results'/('scaled-asset-bundle.json' if SCALE else 'real-asset-bundle.json')
REPORT.parent.mkdir(parents=True,exist_ok=True)
report={'pass':False,'candidateSha256':EXPECTED,'candidateCommit':os.environ.get('NEXT_CANDIDATE_COMMIT','d29ec919e932cb02e3bb90a12a6a1b89a7b207ad'),'sourceCommit':os.environ.get('GITHUB_SHA'),'workload':'actual npm run build dist directory; staged one-file edit and rename','phases':[]}
def run(args,cwd,status=0):
    t=time.perf_counter()
    r=subprocess.run([str(a) for a in args],cwd=cwd,capture_output=True,text=True,timeout=180)
    assert r.returncode==status,(args,r.returncode,r.stdout[-4000:],r.stderr[-4000:])
    return r,(time.perf_counter()-t)*1000
def inventory(root):
    return {p.relative_to(root).as_posix():p.read_bytes() for p in root.rglob('*') if p.is_file()}
def verify(path,expected):
    with zipfile.ZipFile(path) as z:
        names=z.namelist()
        assert len(names)==len(set(names))==len(expected)
        assert set(names)==set(expected) and z.testzip() is None
        for name,b in expected.items():
            assert z.read(name)==b and z.getinfo(name).compress_type==zipfile.ZIP_STORED,name
    return hashlib.sha256(path.read_bytes()).hexdigest()
def save():
    REPORT.write_text(json.dumps(report,indent=2)+'\n')
try:
    with tempfile.TemporaryDirectory(prefix='continuum-real-site-') as tmp:
        work=pathlib.Path(tmp)
        (work/'package.json').write_text('{"name":"site-bundle-consumer","version":"1.0.0","private":true,"type":"module"}')
        run([shutil.which('npm'),'install','--offline','--ignore-scripts','--no-audit','--no-fund',TARBALL],work)
        shutil.copy2(ROOT/'examples/asset-bundle/pack-directory.mjs',work/'pack-directory.mjs')
        shutil.copytree(ROOT/'dist',work/'dist')
        if SCALE:
            # Real compiled site plus deterministic generated binary asset tree.
            # 128 distinct 256 KiB files, stable localized edit and rename.
            asset_dir=work/'dist'/'zz-generated-assets'
            asset_dir.mkdir()
            for i in range(128):
                (asset_dir/f'asset-{i:03d}.bin').write_bytes(hashlib.shake_256(f'asset-{i}'.encode()).digest(256*1024))
            report['workload']='compiled website plus 128 generated 256 KiB binary assets; localized byte edit and same-length rename'
        original=inventory(work/'dist')
        assert len(original)>=5 and any(k.endswith('.js') for k in original)
        report['inputFiles']=len(original);report['inputBytes']=sum(map(len,original.values()))
        base=['node','pack-directory.mjs','--input','dist','--db','site.sqlite','--project','real-site','--budget-mib','32']
        def pack(label,expected,extra=(),status=0):
            output=work/(label+'.zip')
            r,ms=run(base+['--output',output.name,*extra],work,status)
            result=json.loads(r.stdout)
            if status==0:
                sha=verify(output,expected)
                assert result['receipt']['sha256']==sha and result['receipt']['bytes']==output.stat().st_size
                assert result['build']['peakManagedBytes']<=32*1048576 and result['peakScanManagedBytes']<=32*1048576
            else:assert not output.exists()
            report['phases'].append({'phase':label,'wallMs':ms,'result':result});save()
            return result
        cold=pack('cold',original)
        assert cold['build']['published'] and cold['build']['staged']>0
        warm=pack('warm',original)
        assert not warm['build']['published'] and warm['build']['staged']==0 and warm['build']['reused']==warm['build']['total']
        assert cold['receipt']['sha256']==warm['receipt']['sha256']
        # Independent ordinary ZIP baseline; not a matched durability comparison.
        start=time.perf_counter()
        with zipfile.ZipFile(work/'direct.zip','w',compression=zipfile.ZIP_STORED) as z:
            for name in sorted(original):z.writestr(name,original[name])
        report['directZipMs']=(time.perf_counter()-start)*1000
        verify(work/'direct.zip',original)
        if SCALE:
            edit='zz-generated-assets/asset-064.bin'
            with (work/'dist'/edit).open('r+b') as f:
                f.seek(12345);b=f.read(1);f.seek(12345);f.write(bytes([b[0]^1]))
            rename='zz-generated-assets/asset-096.bin'
            moved='zz-generated-assets/asset-096.dat'
        else:
            edit=max((n for n in original if n.endswith('.js')),key=lambda n:len(original[n]))
            with (work/'dist'/edit).open('ab') as f:f.write(b'\n/* integration edit */\n')
            rename=next(n for n in sorted(original) if n!=edit and n.endswith('.html'))
            moved=rename+'.saved'
        assert moved not in original
        (work/'dist'/rename).rename(work/'dist'/moved)
        changed=inventory(work/'dist')
        report['edit']={'modified':edit,'renamedFrom':rename,'renamedTo':moved}
        paused=pack('interrupted',changed,('--interrupt-after','4'),73)
        assert paused['interrupted'] and paused['committed']>=4
        cli=work/'node_modules/continuum-next-experimental/cli.mjs'
        run(['node',cli,'export','--db','site.sqlite','--project','real-site','--output','old.zip'],work)
        assert verify(work/'old.zip',original)==cold['receipt']['sha256']
        resume=pack('resumed',changed)
        assert resume['build']['published'] and resume['build']['initial']==paused['committed'] and resume['build']['reused']>0
        assert resume['receipt']['sha256']!=cold['receipt']['sha256']
        if SCALE:
            assert resume['build']['staged']<=8,resume['build']
            assert resume['build']['reused']>=resume['build']['total']-paused['committed']-8,resume['build']
        warm2=pack('warm-edit',changed)
        assert not warm2['build']['published'] and warm2['build']['staged']==0
        assert warm2['receipt']['sha256']==resume['receipt']['sha256']
        # Existing external artifacts and the input directory must never be overwritten.
        run(base+['--output','resumed.zip'],work,1)
        assert verify(work/'resumed.zip',changed)==resume['receipt']['sha256']
        run(base+['--output','dist/forbidden.zip'],work,1)
        assert not (work/'dist/forbidden.zip').exists()
        # Re-open the persistent cache and export without reading any original input.
        shutil.rmtree(work/'dist')
        run(['node',cli,'export','--db','site.sqlite','--project','real-site','--output','offline.zip'],work)
        assert verify(work/'offline.zip',changed)==resume['receipt']['sha256']
        report['checks']=['actual compiled assets','warm exact ZIP identity','abrupt process exit after durable frontier','previous publication verified during pending edit','changed build resumed','no clobber','output outside source tree','export after source removal']
        report['pass']=True
except Exception as e:
    report['error']=repr(e);raise
finally:
    save();print(json.dumps(report,indent=2))
