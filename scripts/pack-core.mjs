import {mkdir,rm,cp,writeFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
const stage=resolve('dist/sdk-stage'),destination=resolve('dist/sdk');
await rm(stage,{recursive:true,force:true});await mkdir(stage,{recursive:true});await mkdir(destination,{recursive:true});
await cp('dist/core',stage+'/lib',{recursive:true});
await cp('docs/CORE.md',stage+'/README.md');
await writeFile(stage+'/package.json',JSON.stringify({name:'continuum-core-experimental',version:'0.1.0-alpha.1',private:true,type:'module',description:'Experimental browser-local recoverable binary artifact builder',exports:{'.':{types:'./lib/index.d.ts',import:'./lib/index.js'}},types:'./lib/index.d.ts',files:['lib','README.md'],license:'UNLICENSED',sideEffects:false},null,2)+'\n');
execFileSync('npm',['pack',stage,'--pack-destination',destination,'--ignore-scripts'],{stdio:'inherit'});
