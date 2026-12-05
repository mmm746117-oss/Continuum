"""Actual DVC pipeline comparison, not equivalent durability or universal ranking."""
import hashlib,json,os,pathlib,platform,random,shutil,statistics,subprocess,tempfile,time
ROOT=pathlib.Path(__file__).resolve().parents[2]
OUT=ROOT/'next/results/competitive.json'
COUNT=16
SIZE=1024*1024
TRIALS=5
ARMS=['dvc','next-inline','next-workers','direct']
PHASES=['cold','edit','repeat','revert']
TABLE=bytes(x^165 for x in range(256))
rows=[]
def run(args,cwd,timeout=180):
    t=time.perf_counter()
    p=subprocess.run(args,cwd=cwd,text=True,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,timeout=timeout)
    elapsed=(time.perf_counter()-t)*1000
    if p.returncode: raise RuntimeError(f'{args[0]} failed ({p.returncode}): {p.stdout[-12000:]}')
    return elapsed,p.stdout
def setup(path,arm,data):
    path.mkdir()
    for d in ('inputs','outputs'): (path/d).mkdir()
    for i,b in enumerate(data): (path/'inputs'/f'{i:03d}.bin').write_bytes(b)
    if arm=='dvc':
        run(['git','init','-q'],path)
        run(['dvc','init','-q'],path)
        shutil.copyfile(ROOT/'next/operators.mjs',path/'operators.mjs')
        shutil.copyfile(ROOT/'next/bench/pipeline-stage.mjs',path/'pipeline-stage.mjs')
        stages={}
        for i in range(COUNT):
            src=f'inputs/{i:03d}.bin';dst=f'outputs/{i:03d}.bin'
            stages[f'chunk_{i:03d}']={'cmd':f'node pipeline-stage.mjs {src} {dst}','deps':[src,'operators.mjs','pipeline-stage.mjs'],'outs':[dst]}
        # JSON is valid YAML; explicitly declare every stage dependency.
        (path/'dvc.yaml').write_text(json.dumps({'stages':stages},indent=2))
def verify(path,expected):
    h=hashlib.sha256()
    files=sorted((path/'outputs').glob('*.bin'))
    assert len(files)==COUNT
    for i,p in enumerate(files):
        assert p.name==f'{i:03d}.bin'
        b=p.read_bytes();assert b==expected[i],f'wrong bytes {p}'
        h.update(b)
    return h.hexdigest()
def execute(path,arm):
    if arm=='dvc':
        wall,log=run(['dvc','repro'],path)
        # DVC logs stage execution; record instrumented operator count, not inferred cache hits.
        count=sum(line.strip().startswith('CONTINUUM_BENCH_EXECUTED ') for line in log.splitlines())
        return wall,{'computed':count,'log':log[-16000:]}
    wall,log=run(['node',str(ROOT/'next/bench/pipeline-driver.mjs'),arm,str(path),str(COUNT)],path)
    lines=[x for x in log.splitlines() if x.startswith('{')]
    return wall,json.loads(lines[-1])
report={'pass':False,'scope':'native local independent 1 MiB file stages; actual DVC CLI vs Continuum per-invocation API driver and direct full rebuild; same Node byte kernel, all outputs checked independently; non-equivalent durability, different process models; startup and materialization included in wall time','inputBytes':COUNT*SIZE,'chunks':COUNT,'trials':TRIALS,'rows':rows}
try:
    report['dvcVersion']=run(['dvc','--version'],ROOT)[1].strip()
    assert report['dvcVersion']=='3.67.1',report['dvcVersion']
    report['nodeVersion']=run(['node','--version'],ROOT)[1].strip()
    report['host']={'platform':platform.platform(),'cpuCount':os.cpu_count(),'python':platform.python_version()}
    rng=random.Random(20261205)
    base=[rng.randbytes(SIZE) for _ in range(COUNT)]
    edited=base.copy();b=bytearray(base[7]);b[12345]^=1;edited[7]=bytes(b)
    expected={False:[x.translate(TABLE) for x in base],True:[x.translate(TABLE) for x in edited]}
    with tempfile.TemporaryDirectory(prefix='continuum-competitive-') as tmp:
        for trial in range(TRIALS):
            order=ARMS[trial%len(ARMS):]+ARMS[:trial%len(ARMS)]
            paths={arm:pathlib.Path(tmp)/f'{trial}-{arm}' for arm in ARMS}
            for arm in ARMS:setup(paths[arm],arm,base)
            for phase in PHASES:
                changed=phase in ('edit','repeat')
                for arm in order:
                    path=paths[arm]
                    if phase=='edit':(path/'inputs/007.bin').write_bytes(edited[7])
                    elif phase=='revert':(path/'inputs/007.bin').write_bytes(base[7])
                    wall,details=execute(path,arm)
                    sha=verify(path,expected[changed])
                    if arm.startswith('next-'):
                        assert details['computed']=={'cold':COUNT,'edit':1,'repeat':0,'revert':0}[phase],details
                    elif arm=='direct':assert details['computed']==COUNT
                    # Record DVC observed execution counts without demanding it behave like our cache.
                    if arm=='dvc' and phase=='cold':assert details['computed']==COUNT,details
                    rows.append({'trial':trial,'arm':arm,'phase':phase,'wallMs':wall,'sha256':sha,**details})
                    print(json.dumps({k:v for k,v in rows[-1].items() if k!='log'}),flush=True)
            for path in paths.values():shutil.rmtree(path)
    assert len(rows)==TRIALS*len(ARMS)*len(PHASES)
    summary={}
    for arm in ARMS:
        for phase in PHASES:
            group=[r for r in rows if r['arm']==arm and r['phase']==phase]
            assert len(group)==TRIALS
            summary[f'{arm}:{phase}']={'wallMedianMs':statistics.median(r['wallMs'] for r in group),'wallMinMs':min(r['wallMs'] for r in group),'wallMaxMs':max(r['wallMs'] for r in group),'computed':[r['computed'] for r in group]}
            for field in ('scanMs','buildMs','exportMs'):
                if field in group[0]:summary[f'{arm}:{phase}'][field+'Median']=statistics.median(r[field] for r in group)
    report.update(pass_=True,summary=summary)
    report['pass']=report.pop('pass_')
    print(json.dumps(summary,indent=2),flush=True)
except Exception as e:
    report['error']=repr(e)
    raise
finally:
    OUT.parent.mkdir(parents=True,exist_ok=True);OUT.write_text(json.dumps(report,indent=2))
