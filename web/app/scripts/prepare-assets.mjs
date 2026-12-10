// SPDX-License-Identifier: MPL-2.0
import {copyFile,mkdir} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
await mkdir(resolve(root,'public/vendor/ffmpeg-core'),{recursive:true});
for(const name of ['ffmpeg-core.js','ffmpeg-core.wasm']) await copyFile(
  resolve(root,'node_modules/@ffmpeg/core/dist/esm',name), resolve(root,'public/vendor/ffmpeg-core',name));
console.log('Core single-thread local preparado.');
