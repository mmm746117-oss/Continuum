import hashlib,io,json,pathlib,struct,wave,zipfile
root=pathlib.Path(__file__).resolve().parents[1]/'results'
def expected(edited):
    files={'manifest.json':b'{"format":"audio-fixture-v1","tracks":100}','empty.txt':b''}
    for i in range(100):
        data=struct.pack('<4096h',*((j*(i+3)*17+i*101)%65536-32768 for j in range(4096)))
        b=io.BytesIO()
        with wave.open(b,'wb') as w:
            w.setnchannels(1);w.setsampwidth(2);w.setframerate(8000);w.writeframes(data)
        files[f'audio/track-{i:03d}.wav']=b.getvalue()
        files[f'lyrics/track-{i:03d}.lrc']=f'[00:00.00] Track {i:03d} {"B" if edited and i==42 else "A"}\n'.encode()
    return files
result={}
for name in ['base.zip','interrupted.zip','edited.zip']:
    path=root/'asset-packs'/name
    data=path.read_bytes();want=expected(name=='edited.zip')
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        assert z.namelist()==sorted(want) and z.testzip() is None
        assert all(z.read(k)==v for k,v in want.items())
        assert all(i.compress_type==zipfile.ZIP_STORED for i in z.infolist())
    result[name]={'sha256':hashlib.sha256(data).hexdigest(),'bytes':len(data),'entries':len(want)}
assert result['base.zip']==result['interrupted.zip']
assert result['base.zip']['sha256']!=result['edited.zip']['sha256']
(root/'asset-oracle.json').write_text(json.dumps(result,indent=2))
print(json.dumps(result,indent=2))
