// Preliminary size inventory, not Astra's missing preregistered orchestration metric.
import ts from 'typescript';
import {readFile,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
const root=new URL('../../',import.meta.url);
const groups={
 raw:{implementation:['bench/worker.ts','bench/store.ts'],sharedFixture:['bench/terrain.ts','bench/oracle.ts']},
 durably:{implementation:['bench/competitors/durably-terrain.mjs','bench/competitors/terrain-common.mjs'],sharedFixture:['bench/terrain.ts','bench/oracle.ts']},
 icechunkNative:{implementation:['bench/competitors/icechunk-terrain.mjs','bench/competitors/terrain-common.mjs'],sharedFixture:['bench/terrain.ts','bench/oracle.ts']},
 icechunkBrowserBackendOnly:{implementation:['bench/competitors/icechunk-idb.mjs'],sharedFixture:[]}
};
const printer=ts.createPrinter({removeComments:true,newLine:ts.NewLineKind.LineFeed});
async function measure(path){
 const src=await readFile(new URL(path,root),'utf8');
 const ast=ts.createSourceFile(path,src,ts.ScriptTarget.Latest,true,path.endsWith('.ts')?ts.ScriptKind.TS:ts.ScriptKind.JS);
 if(ast.parseDiagnostics.length)throw Error('parse errors '+path);
 const normalized=ast.statements.filter(n=>!ts.isImportDeclaration(n)&&!ts.isExportDeclaration(n)).map(n=>printer.printNode(ts.EmitHint.Unspecified,n,ast)).join('\n');
 const scanner=ts.createScanner(ts.ScriptTarget.Latest,true,ts.LanguageVariant.Standard,normalized);let tokens=0;
 for(let t=scanner.scan();t!==ts.SyntaxKind.EndOfFileToken;t=scanner.scan())tokens++;
 return {path,sourceBytes:Buffer.byteLength(src),normalizedNonblankLines:normalized.split('\n').filter(l=>l.trim()).length,scannerTokens:tokens};
}
const result={scope:'preliminary source inventory only; no candidate library and no formal line-count acceptance rule',method:'TS printer removes comments and normalizes formatting; excludes import/re-export declarations; scanner tokens include syntax and types; shared fixture shown separately; excludes tests, deployment, dependency internals and UI; browser adapter alone is NOT a complete implementation',groups:{}};
for(const [name,g] of Object.entries(groups)){
 const implementation=await Promise.all(g.implementation.map(measure)),sharedFixture=await Promise.all(g.sharedFixture.map(measure));
 result.groups[name]={implementation,sharedFixture,totalImplementationLines:implementation.reduce((s,x)=>s+x.normalizedNonblankLines,0),totalImplementationTokens:implementation.reduce((s,x)=>s+x.scannerTokens,0)};
}
console.log(JSON.stringify(result,null,2));await writeFile(new URL('bench/results/orchestration-inventory.json',root),JSON.stringify(result,null,2)+'\n');
