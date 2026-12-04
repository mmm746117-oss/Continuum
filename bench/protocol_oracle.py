"""Independent scalar oracle. No candidate kernel import; each output reads original source windows."""
import argparse, hashlib, json, struct
from pathlib import Path
SIZE=2048
TILE=256
LEVELS=3
SEED=0x4D304D31
EDIT=(777,1201)
MASK=(1<<32)-1
def sample(x,y):
    v=(SEED^((x+1)*0x9e3779b1)^((y+1)*0x85ebca6b))&MASK
    v=((v^(v>>16))*0x7feb352d)&MASK
    v=((v^(v>>15))*0x846ca68b)&MASK
    return 1024+(v^(v>>16))%58977
def tiny():
    a=[[9,1,7,8],[3,5,2,6],[10,11,15,12],[14,13,4,16]]
    expected=[(1,9),(2,8),(10,14),(4,16)]
    actual=[]
    for y in (0,2):
        for x in (0,2):
            v=[a[j][i] for j in range(y,y+2) for i in range(x,x+2)]
            actual.append((min(v),max(v)))
    assert actual==expected
    assert (min(v[0] for v in actual),max(v[1] for v in actual))==(1,16)
    return {'source':a,'level1':expected,'level2':[(1,16)]}
def generate():
    # Oracle may materialize this small source; its memory is NOT the candidate managed budget.
    from array import array
    src=array('H',(sample(x,y) for y in range(SIZE) for x in range(SIZE)))
    sources=[]
    for ty in range(SIZE//TILE):
        for tx in range(SIZE//TILE):
            b=bytearray()
            for y in range(ty*TILE,(ty+1)*TILE):
                row=src[y*SIZE+tx*TILE:y*SIZE+(tx+1)*TILE]
                b.extend(struct.pack('<'+'H'*TILE,*row))
            sources.append({'key':f'0/{tx}/{ty}','bytes':len(b),'sha256':hashlib.sha256(b).hexdigest()})
    gen=[]
    for g in (0,1):
        if g:src[EDIT[1]*SIZE+EDIT[0]]=0
        tiles=[];aggregate=hashlib.sha256();aggregate.update(struct.pack('<8sIII',b'CTM0U16\0',SIZE,TILE,LEVELS))
        for level in range(1,LEVELS+1):
            scale=1<<level;n=SIZE//(scale*TILE)
            for ty in range(n):
                for tx in range(n):
                    b=bytearray(TILE*TILE*4)
                    for y in range(TILE):
                        for x in range(TILE):
                            sx=(tx*TILE+x)*scale;sy=(ty*TILE+y)*scale
                            lo=65535;hi=0
                            for yy in range(sy,sy+scale):
                                # Direct original source windows; no reduction of intermediate levels.
                                row=src[yy*SIZE+sx:yy*SIZE+sx+scale]
                                lo=min(lo,min(row));hi=max(hi,max(row))
                            struct.pack_into('<HH',b,(y*TILE+x)*4,lo,hi)
                    tiles.append({'key':f'{level}/{tx}/{ty}','bytes':len(b),'sha256':hashlib.sha256(b).hexdigest()})
                    aggregate.update(b)
        gen.append({'generation':g,'tiles':tiles,'payloadBytes':sum(t['bytes'] for t in tiles),'streamSha256':aggregate.hexdigest()})
    changed=[a['key'] for a,b in zip(gen[0]['tiles'],gen[1]['tiles']) if a['sha256']!=b['sha256']]
    assert len(sources)==64 and len(gen[0]['tiles'])==21 and len(changed)==3
    assert gen[0]['payloadBytes']==5505024
    return {'format':'terrain-2048-t256-u16le-v1','size':SIZE,'tile':TILE,'levels':LEVELS,'seed':SEED,'edit':{'x':EDIT[0],'y':EDIT[1],'value':0},'tiny':tiny(),'sourceTiles':sources,'generations':gen,'changed':changed,'streamHeader':'CTM0U16 followed by NUL, then size,tile,levels uint32 LE; tiles in level/y/x order'}
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--out',default='bench/results/protocol-oracle.json');a=p.parse_args()
    result=generate()
    Path(a.out).parent.mkdir(parents=True,exist_ok=True);Path(a.out).write_text(json.dumps(result,indent=2)+'\n')
    print('Independent Python oracle: 64 source tiles, 21 output hashes per generation, exactly 3 changed ancestors')
    print('base stream',result['generations'][0]['streamSha256'],'edited stream',result['generations'][1]['streamSha256'])
