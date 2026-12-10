// SPDX-License-Identifier: MPL-2.0
/** Reutiliza o editor original; somente fronteiras de serviços e textos locais mudam. */
import {readFile,writeFile,mkdir,copyFile} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const source=resolve(root,'../../estudio/public');
await mkdir(resolve(root,'generated'),{recursive:true});
await mkdir(resolve(root,'public'),{recursive:true});
let html=await readFile(resolve(source,'index.html'),'utf8');
html=html.replace('href="/favicon.svg"','href="./favicon.svg"')
  .replace('href="/style.css"','href="./style.css"')
  .replace('<script src="/app.js" type="module"></script>','<script src="./src/main.ts" type="module"></script>')
  .replace('title="Abrir a pasta da biblioteca"','title="Baixar uma cópia da biblioteca" aria-label="Baixar uma cópia da biblioteca"')
  .replace('Tudo fica neste computador.','Vídeos, figurinhas e sessão ficam neste navegador. Outros sites da mesma origem podem acessar esses dados. Limpar os dados do site apaga sua biblioteca e sessão.')
  .replace('Seu WhatsApp, só neste computador.','Seu WhatsApp, só neste navegador.')
  .replace('A sessão fica salva neste computador.','A sessão fica salva neste navegador.')
  .replace('Quando o criador iniciar','Quando esta página abrir')
  .replaceAll('min="2"','min="16"')
  .replace('ou <u>escolha no computador</u>','ou <u>escolha um arquivo</u>');
await writeFile(resolve(root,'index.html'),html);
await copyFile(resolve(source,'style.css'),resolve(root,'public/style.css'));
await copyFile(resolve(source,'favicon.svg'),resolve(root,'public/favicon.svg'));
let ui=await readFile(resolve(source,'app.js'),'utf8');
const replaceOnce=(pattern,value,label)=>{
  const matches=ui.match(pattern);
  if(!matches)throw new Error(`Fronteira da UI original mudou: ${label}.`);
  ui=ui.replace(pattern,value);
};
replaceOnce(/async function api\(path, options = \{\}\) \{[\s\S]*?\r?\n\}\r?\n(?=\r?\nconst findItem)/,
  'async function api(path, options = {}) {\n  return window.pilasRuntime.request(path, options);\n}\n','api');
replaceOnce(/function uploadPairFile\(kind, file\) \{[\s\S]*?\r?\n\}\r?\n(?=\r?\nasync function createPairSticker)/,
  'async function uploadPairFile(kind, file) {\n  if (state.pair.uploads[kind]) return state.pair.uploads[kind];\n  const data = await window.pilasRuntime.registerPair(kind, file);\n  state.pair.uploads[kind] = data;\n  return data;\n}\n','pair upload');
replaceOnce(/el.recipientSelect.innerHTML = items.map\(item =>[\s\S]*?\.join\(''\);/,
  'window.pilasRuntime.renderRecipientOptions(el.recipientSelect, items);','recipient categories');
ui=ui.replace('state.upload = upload;', 'if (state.upload) window.pilasRuntime.releaseUpload(state.upload.id);\n    state.upload = upload;')
  .replace('state.upload = null;', 'if (state.upload) window.pilasRuntime.releaseUpload(state.upload.id);\n  state.upload = null;')
  .replaceAll('na pasta saida/', 'neste navegador').replaceAll('A pasta saida/ está vazia.', 'Sua biblioteca local está vazia.')
  .replaceAll('A figurinha sai da pasta e não tem como voltar.', 'A figurinha será apagada deste navegador.')
  .replace('Abrindo a pasta da biblioteca…','Download da biblioteca preparado.')
  .replace('A conversão demorou demais. Tente um trecho mais curto.','A conversão foi cancelada ou excedeu o tempo limite. Tente novamente.')
  .replace('Quando o criador iniciar','Quando esta página abrir');
if(/new XMLHttpRequest|await fetch\(/.test(ui))throw new Error('Requisição ao servidor local permaneceu na UI web.');
await writeFile(resolve(root,'generated/ui.js'),ui+'\nexport {};\n');
console.log('HTML, CSS, ícones e controladores originais preservados; serviços adaptados ao navegador.');
