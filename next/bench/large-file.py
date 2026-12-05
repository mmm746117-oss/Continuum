"""Real disk-backed 512 MiB–2 GiB file, independent Python digest oracle, native process exit."""
import hashlib,json,pathlib,subprocess,tempfile,time,os,shutil
ROOT=pathlib.Path(__file__).resolve().parents[2]
OUT=ROOT/'next/results/native-large-file.json'
CHUNK=512*1024
MIB=int(os.environ.get('NEXT_LARGE_MIB','512'))
assert MIB in (512,1024,2048),'unsupported scale'
SIZE=MIB*1048576
COUNT=SIZE//CHUNK
TABLE=bytes(x^165 for x in range(256))
report={'pass':False,'bytes':SIZE,'chunks':COUNT,'sizeMiB':MIB,'budgetBytes':32*1048576,'scope':'Native Node SQLite WAL FULL, real deterministic unique-content regular file, unary XOR, abrupt process exit after durable checkpoint, independent Python SHA256 of actual exported files; not total RAM or physical power-loss qualification','rows':[]}
def run(args,code=0):
    t=time.perf_counter()
    p=subprocess.run(['node',*map(str,args)],text=True,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=600)
    assert p.returncode==code,(p.returncode,p.stdout[-3000:],p.stderr[-3000:])
    return (time.perf_counter()-t)*1000,json.loads(p.stdout)
def verify(path,expected):
    h=hashlib.sha256()
    with path.open('rb') as f:
        while b:=f.read(CHUNK):h.update(b)
    assert path.stat().st_size==SIZE and h.hexdigest()==expected,(path.stat().st_size,h.hexdigest(),expected)
    path.unlink()
def oracle(path):
    h=hashlib.sha256()
    with path.open('rb') as f:
        while b:=f.read(CHUNK):h.update(b.translate(TABLE))
    return h.hexdigest()
def record(phase,wall,details):
    row={'phase':phase,'wallMs':wall,**details}
    report['rows'].append(row);print(json.dumps(row),flush=True)
try:
    with tempfile.TemporaryDirectory(prefix='continuum-large-file-') as tmp:
        d=pathlib.Path(tmp);src=d/'input.bin';db=d/'cache.sqlite';dst=d/'output.bin'
        # Input, CAS source+output, exported artifact, SQLite/WAL headroom.
        free=shutil.disk_usage(d).free
        report['initialFreeBytes']=free
        assert free>=5*SIZE+512*1048576,('insufficient free disk',free,SIZE)
        with src.open('wb') as f:
            for i in range(COUNT):f.write(hashlib.shake_256(b'continuum-large-v1'+i.to_bytes(4,'little')).digest(CHUNK))
        before=oracle(src)
        cli=ROOT/'next/cli.mjs'
        args=[cli,'transform','--db',db,'--project','large-file','--input',src,'--output',dst,'--stream','--workers','0','--chunk-kib','512','--budget-mib','32']
        inspect=lambda:run([cli,'inspect','--db',db,'--project','large-file'])[1]['project']
        t,r=run(args);b=r['build']
        assert b['computed']==COUNT and b['staged']==COUNT and b['total']==2*COUNT and b['published']
        assert b['peakManagedBytes']<=report['budgetBytes'] and b['digestIndexBytes']==0
        assert r['receipt']['sha256']==before and r['receipt']['bytes']==SIZE
        assert b['scannedBytes']==SIZE and b['verifiedObjects']==2*COUNT
        verify(dst,before);record('cold',t,r)
        old=inspect()['root']
        with src.open('r+b') as f:
            f.seek(5*CHUNK+17);v=f.read(1);f.seek(-1,1);f.write(bytes([v[0]^1]))
            f.flush();os.fsync(f.fileno())
        after=oracle(src);assert before!=after
        # Exit at the first acknowledged batch at or beyond 128 chunk pairs.
        t,cut=run([ROOT/'next/bench/large-file-child.mjs',db,src],73)
        checkpoint=cut['committed']
        assert 256<=checkpoint<=262 and checkpoint%2==0 and cut['computed']==1 and cut['staged']==1
        s=inspect();assert s['root']==old and s['pending']['committed']==checkpoint
        record('interrupted-edit',t,{'checkpoint':cut,'exitCode':73})
        t,r=run([cli,'export','--db',db,'--project','large-file','--output',dst,'--budget-mib','32'])
        assert r['sha256']==before;verify(dst,before);record('old-publication-after-exit',t,r)
        t,r=run(args);b=r['build']
        assert b['initial']==checkpoint and b['computed']==0 and b['staged']==0 and b['reused']==2*COUNT-checkpoint and b['published']
        assert r['receipt']['sha256']==after and r['receipt']['bytes']==SIZE and b['peakManagedBytes']<=report['budgetBytes']
        verify(dst,after);record('resume-edit',t,r)
        t,r=run(args);b=r['build']
        assert b['computed']==0 and b['staged']==0 and b['reused']==2*COUNT and not b['published']
        assert b['scannedBytes']==SIZE and b['verifiedObjects']==2*COUNT and b['digestIndexBytes']==0
        assert b['generation']==inspect()['root']['generation']
        assert r['receipt']['sha256']==after and b['peakManagedBytes']<=report['budgetBytes']
        assert r['receipt']['fused'] and r['receipt']['additionalPayloadReads']==0 and b['visitedUnchanged']
        verify(dst,after);record('unchanged',t,r)
        report.update(pass_=True,baseSha256=before,editedSha256=after,dbBytes=db.stat().st_size)
        report['pass']=report.pop('pass_')
except Exception as e:
    report['error']=repr(e);raise
finally:
    OUT.parent.mkdir(parents=True,exist_ok=True);OUT.write_text(json.dumps(report,indent=2))
