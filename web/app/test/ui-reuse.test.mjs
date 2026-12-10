// SPDX-License-Identifier: MPL-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const root=new URL('../',import.meta.url);
test('build reutiliza todos os controles, CSS e ícones originais sem servidor no caminho web',async()=>{
  execFileSync(process.execPath,[fileURLToPath(new URL('scripts/prepare-ui.mjs',root))],{stdio:'pipe'});
  const old=await readFile(new URL('../../estudio/public/index.html',root),'utf8');
  const html=await readFile(new URL('index.html',root),'utf8');
  const ids=text=>[...text.matchAll(/\bid="([^"]+)"/g)].map(match=>match[1]).sort();
  assert.deepEqual(ids(html),ids(old));
  for(const name of ['style.css','favicon.svg'])assert.deepEqual(await readFile(new URL('public/'+name,root)),await readFile(new URL('../../estudio/public/'+name,root)));
  const ui=await readFile(new URL('generated/ui.js',root),'utf8');
  assert.doesNotMatch(ui,/new XMLHttpRequest|await fetch\(/);
  assert.match(ui,/beginTimelineDrag/);assert.match(ui,/applyCropBox/);assert.match(ui,/advancedOptions/);
  assert.doesNotMatch(html,/\b(?:src|href)="\/(?!\/)/);
});
