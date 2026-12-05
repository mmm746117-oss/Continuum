import {mkdir,rm,cp,writeFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
const stage=resolve('dist/sdk-stage'),destination=resolve('dist/sdk');
await rm(stage,{recursive:true,force:true});await mkdir(stage,{recursive:true});await rm(destination,{recursive:true,force:true});await mkdir(destination,{recursive:true});
await cp('dist/core',stage+'/lib',{recursive:true});
await cp('docs/CORE.md',stage+'/README.md');
await writeFile(stage+'/package.json',JSON.stringify({name:'continuum-core-experimental',version:'0.1.0-alpha.2',private:true,type:'module',description:'Experimental browser-local recoverable binary artifact builder',exports:{'.':{types:'./lib/index.d.ts',import:'./lib/index.js'}},types:'./lib/index.d.ts',files:['lib','README.md'],license:'UNLICENSED',sideEffects:false},null,2)+'\n');
execFileSync('npm',['pack',stage,'--pack-destination',destination,'--ignore-scripts'],{stdio:'inherit'});

const name='continuum-core-experimental-0.1.0-alpha.2.tgz';
const bytes=await readFile(destination+'/'+name);
await writeFile(destination+'/SHA256SUMS',createHash('sha256').update(bytes).digest('hex')+'  '+name+'\n');
await writeFile(destination+'/BUILD.json',JSON.stringify({package:'continuum-core-experimental',version:'0.1.0-alpha.2',sourceCommit:process.env.GITHUB_SHA??null,packageBytes:bytes.length,node:process.version,scope:'private unlicensed experimental package; build provenance only, not a certification'},null,2)+'\n');
