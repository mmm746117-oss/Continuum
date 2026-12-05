#!/usr/bin/env bash
set -euo pipefail
ROOT="$(pwd)"
TEMP="$(mktemp -d)"
trap 'rm -rf "$TEMP"' EXIT
(cd "$ROOT/dist/sdk" && sha256sum -c SHA256SUMS)
cd "$TEMP"
printf '{"private":true,"type":"module"}\n' > package.json
npm install --offline --ignore-scripts --no-audit --no-fund "$ROOT/dist/sdk/continuum-core-experimental-0.1.0-alpha.2.tgz"
node --input-type=module -e 'import {Continuum,StreamSHA256,planAssetPack,exportPublished} from "continuum-core-experimental"; if(typeof Continuum!=="function"||typeof planAssetPack!=="function"||typeof exportPublished!=="function"||new StreamSHA256().digestHex()!=="e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855")throw Error("package exports")'
cat > consumer.ts <<'EOF'
import {Continuum,planAssetPack,exportPublished,type AssetInput} from 'continuum-core-experimental';
async function pack(assets: AssetInput[], sink: WritableStream<Uint8Array>){
 const c=new Continuum('example'),budgetBytes=8*1048576;
 const p=await planAssetPack(assets,{budgetBytes});
 await c.build(p.plan,{budgetBytes});
 return exportPublished(c,sink,budgetBytes);
}
void pack;
EOF
"$ROOT/node_modules/.bin/tsc" --strict --noEmit --target ES2022 --module ES2022 --moduleResolution Bundler --lib ES2022,DOM consumer.ts
echo 'Local SDK tarball installed, public exports and consumer types checked'
