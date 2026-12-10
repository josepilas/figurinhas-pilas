// SPDX-License-Identifier: MPL-2.0
// Ferramenta exclusiva de manutenção. Nunca é importada pelo aplicativo web.
// Conserva as buscas e regras do núcleo original; converte somente suas fronteiras.
import ts from '../../../../../node_modules/typescript/lib/typescript.js';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const here = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const root = resolve(here, '../../../..');
const factory = ts.factory;
const ident = name => factory.createIdentifier(name);
const call = (name, args) => factory.createCallExpression(ident(name), undefined, args);
const numeric = value => factory.createNumericLiteral(value);
for (const name of ['webp', 'webp-timeline', 'frame-priority', 'advanced', 'advanced-options', 'convert', 'import-pair', 'errors']) {
  let source = await readFile(resolve(root, 'src', `${name}.ts`), 'utf8');
  if (name === 'import-pair') source = source.replace(/async function verifyDecodedFrames\(sticker: Buffer\): Promise<void> \{[\s\S]*?\n\}\n\n\/\*\* Importa/, `async function verifyDecodedFrames(sticker: Buffer): Promise<void> {
  const info = inspectImportWebp(sticker);
  try {
    if (!info.animated) { const bitmap = await createImageBitmap(new Blob([new Uint8Array(sticker).buffer], {type:'image/webp'})); bitmap.close(); return; }
    let frames = 0;
    for await (const frame of decodeWebpFrames(sticker)) { if (!frame.rgba.length) throw new Error('Quadro vazio'); frames++; }
    if (frames !== info.frames) throw new Error('A quantidade de quadros decodificados difere do contêiner.');
  } catch { throw new ConversionError('O WebP contém um quadro que não pôde ser decodificado. O original foi mantido intacto; escolha um WebP válido.', 'WEBP-INVALIDO'); }
}

/** Importa`);
  const parsed = ts.createSourceFile(`${name}.ts`, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const transform = context => {
    const visit = node => {
      if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
        const module = node.moduleSpecifier.text;
        if (module.startsWith('node:')) return undefined;
        if (module === './ffmpeg.js') return factory.updateImportDeclaration(node, node.modifiers, node.importClause, factory.createStringLiteral('./runtime'), node.attributes);
      }
      if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
        const receiver = node.expression.expression, method = node.expression.name.text;
        const args = node.arguments.map(argument => ts.visitNode(argument, visit));
        if (ts.isIdentifier(receiver) && receiver.text === 'Buffer') {
          if (method === 'alloc') return factory.createNewExpression(ident('Uint8Array'), undefined, args);
          if (method === 'from') return call('bytes', args);
          if (method === 'concat') return call('concat', args);
        }
        const target = ts.visitNode(receiver, visit);
        if (method === 'readUInt32LE') return call('readUint', [target, args[0], numeric(4)]);
        if (method === 'readUInt16LE') return call('readUint', [target, args[0], numeric(2)]);
        if (method === 'readUIntLE') return call('readUint', [target, ...args]);
        if (method === 'readBigUInt64LE') return call('readBigUint', [target, args[0]]);
        if (method === 'writeUInt32LE') return call('writeUint', [target, ...args, numeric(4)]);
        if (method === 'writeUIntLE') return call('writeUint', [target, ...args]);
        if (method === 'write') return call('writeAscii', [target, ...args]);
        if (method === 'toString' && args[0] && ts.isStringLiteral(args[0]) && ['ascii', 'utf8'].includes(args[0].text)) return call('decode', [target, ...args]);
        if (method === 'indexOf' && args[0] && ts.isStringLiteral(args[0]) && args.length > 1) return call('indexOfAscii', [target, ...args]);
      }
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'runFull') return factory.updateCallExpression(node, node.expression, node.typeArguments, [factory.createStringLiteral('ffprobe'), ...node.arguments.slice(1).map(argument => ts.visitNode(argument, visit))]);
      if (ts.isIdentifier(node) && node.text === 'Buffer') return ident('Uint8Array');
      return ts.visitEachChild(node, visit, context);
    };
    return node => ts.visitNode(node, visit);
  };
  const result = ts.transform(parsed, [transform]);
  let output = ts.createPrinter({newLine: ts.NewLineKind.LineFeed}).printFile(result.transformed[0]);
  const extra = [];
  if (['webp', 'webp-timeline', 'import-pair'].includes(name)) extra.push("import {bytes,concat,readUint,writeUint,readBigUint,decode,writeAscii,indexOfAscii,randomUUID} from './binary';");
  if (['convert', 'frame-priority', 'advanced', 'import-pair'].includes(name)) extra.push("import {readFile,writeFile,stat,open,join} from './runtime';");
  if (name === 'import-pair') extra.push("import {decodeWebpFrames} from './webp-frames';");
  output = `${source.split(/\r?\n/)[0]}\n// Port do núcleo original: algoritmos e limites preservados; I/O virtual e bytes de navegador.\n${extra.join('\n')}\n` + output.replace(/^\/\/ SPDX-License-Identifier:[^\n]*\n/, '');
  await mkdir(here, {recursive: true});
  await writeFile(resolve(here, `${name}.ts`), output);
  result.dispose();
}
await writeFile(resolve(here, 'webp-frames.ts'), await readFile(resolve(root, 'web/poc-media/src/webp-frames.ts')));
