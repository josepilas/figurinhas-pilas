// SPDX-License-Identifier: MPL-2.0
/** Executar em navegador real, com Blobs sintéticos e uma base temporária própria. */
import { BrowserLibrary, DEFAULT_SETTINGS, LibraryStorageError, type LibraryAsset } from './index';
import { operationLog, safeOperationText } from '../logs';
export { BrowserLibrary } from './index';

const check = (ok: unknown, message: string) => { if (!ok) throw new Error(message); };
const equalBytes = (left: Uint8Array, right: Uint8Array) => left.length === right.length && left.every((value, index) => value === right[index]);

/** Injeta falhas no IndexedDB real; nenhuma implementação em memória o substitui. */
function failingFactory(fault: 'quota' | 'abort' | 'settings-quota' | 'signal' | 'committed-signal', controller?: AbortController): IDBFactory {
  const bind = (target: object, property: PropertyKey) => {
    const value = Reflect.get(target, property, target);
    return typeof value === 'function' ? value.bind(target) : value;
  };
  return {
    open(name: string, version?: number) {
      const request = indexedDB.open(name, version);
      const database = () => new Proxy(request.result, {
        get(db, property) {
          if (property !== 'transaction') return bind(db, property);
          return (...args: Parameters<IDBDatabase['transaction']>) => {
            const transaction = db.transaction(...args);
            if (fault === 'committed-signal' && transaction.mode === 'readwrite' && transaction.objectStoreNames.contains('items'))
              transaction.addEventListener('complete', () => controller!.abort(), { once: true });
            return new Proxy(transaction, {
              get(tx, key) {
                if (key !== 'objectStore') return bind(tx, key);
                return (storeName: string) => {
                  const store = tx.objectStore(storeName);
                  return new Proxy(store, {
                    get(objectStore, member) {
                      if (storeName === 'items' && member === 'add' && ['quota', 'abort', 'signal'].includes(fault)) return (value: unknown) => {
                        if (fault === 'quota') throw new DOMException('synthetic quota failure', 'QuotaExceededError');
                        const addition = objectStore.add(value);
                        addition.addEventListener('success', () => fault === 'signal' ? controller!.abort() : tx.abort(), { once: true });
                        return addition;
                      };
                      if (storeName === 'settings' && member === 'put' && fault === 'settings-quota') return () => {
                        throw new DOMException('synthetic settings quota failure', 'QuotaExceededError');
                      };
                      return bind(objectStore, member);
                    },
                  });
                };
              },
              set(tx, key, value) { return Reflect.set(tx, key, value, tx); },
            });
          };
        },
        set(db, property, value) { return Reflect.set(db, property, value, db); },
      });
      return new Proxy(request, {
        get(target, property) { return property === 'result' ? database() : bind(target, property); },
        set(target, property, value) { return Reflect.set(target, property, value, target); },
      });
    },
  } as unknown as IDBFactory;
}

async function rejects(work: Promise<unknown>, code: string): Promise<void> {
  let rejected = false;
  try { await work; } catch (error) {
    rejected = true;
    check(error instanceof LibraryStorageError && error.code === code, `Erro esperado ${code}; recebido ${String(error)}`);
  }
  check(rejected, `Operação deveria rejeitar com ${code}.`);
}

async function rejectsAbort(work: Promise<unknown>): Promise<void> {
  let rejected = false;
  try { await work; }
  catch (error) { rejected = true; check(error instanceof DOMException && error.name === 'AbortError', `Cancelamento retornou ${String(error)} em vez de AbortError.`); }
  check(rejected, 'Operação cancelada deveria rejeitar.');
}

export async function runStorageChecks(sampleBase: string): Promise<{ databaseName: string; id: string; webpBytes: number; audioBytes: number; tests: string[] }> {
  const databaseName = `figurinhas-pilas-storage-check-${crypto.randomUUID()}`;
  const transfers = await Promise.all([
    fetch(new URL('pilas-teste.webp', sampleBase)).then(response => response.arrayBuffer()),
    fetch(new URL('pilas-teste.ogg', sampleBase)).then(response => response.arrayBuffer()),
  ]);
  const asset: LibraryAsset = {
    sticker: new Uint8Array(transfers[0]), audio: new Uint8Array(transfers[1]),
    width: 512, height: 512, frames: 36, animated: true, durationMs: 3000,
    meta: { packName: 'Pacote sintético', publisher: 'Autor sintético' },
  };
  const urls: string[] = [], revoked: string[] = [], tests: string[] = [];
  const library = new BrowserLibrary({
    databaseName,
    createObjectURL: blob => { const url = URL.createObjectURL(blob); urls.push(url); return url; },
    revokeObjectURL: url => { revoked.push(url); URL.revokeObjectURL(url); },
  });
  check(JSON.stringify(await library.getSettings()) === JSON.stringify(DEFAULT_SETTINGS), 'Defaults de nome/autor/reconexão incorretos.');
  const item = await library.save(asset, { name: 'Figurinha sintética' });
  check(item.bytes === asset.sticker.length && item.hasAudio && item.frames === 36 && item.durationMs === 3000, 'Item não conservou os metadados.');
  check(item.title === 'Figurinha sintética' && item.publisher === 'Autor sintético', 'Nome ou autor não conservado.');
  const urlCount = urls.length;
  const list = await library.list();
  const saved = await library.get(item.id);
  check(list.length === 1 && saved && list[0].webpUrl === item.webpUrl && saved.item.oggUrl === item.oggUrl && urls.length === urlCount, 'List/get recriaram URLs ou duplicaram item.');
  check(equalBytes(new Uint8Array(await saved!.sticker.arrayBuffer()), asset.sticker), 'WebP foi alterado ao persistir.');
  check(saved!.audio && equalBytes(new Uint8Array(await saved!.audio.arrayBuffer()), asset.audio!), 'OGG foi alterado ao persistir.');
  const thumb = await fetch(item.thumbUrl).then(response => response.blob());
  const bitmap = await createImageBitmap(thumb);
  check(bitmap.width === 240 && bitmap.height === 240, 'Miniatura estática não foi produzida.'); bitmap.close();
  tests.push('Blobs e metadados atômicos, bytes idênticos, miniatura estática e cache de URLs');

  await Promise.all([library.patchSettings({ autoConnect: false }), library.patchSettings({ publisher: '' })]);
  const settings = await library.getSettings();
  check(settings.autoConnect === false && settings.publisher === '' && settings.packName === DEFAULT_SETTINGS.packName, 'Atualizações concorrentes de preferências perderam valores ou impediram autor vazio.');
  tests.push('Preferências concorrentes preservadas, incluindo autor vazio');

  for (const [fault, code] of [['quota', 'QUOTA'], ['abort', 'TRANSACTION']] as const) {
    const failing = new BrowserLibrary({ databaseName, indexedDB: failingFactory(fault) });
    try {
      await rejects(failing.save(asset, { name: 'Não deve persistir' }), code);
      check((await library.list()).length === 1, `Falha ${fault} deixou um item incompleto ou apagou o anterior.`);
    } finally { failing.dispose(); }
  }
  const settingsFailure = new BrowserLibrary({ databaseName, indexedDB: failingFactory('settings-quota') });
  try {
    await rejects(settingsFailure.patchSettings({ publisher: 'Não deve persistir' }), 'QUOTA');
    check((await library.getSettings()).publisher === '', 'Falha da transação de preferências sobrescreveu o valor anterior.');
  } finally { settingsFailure.dispose(); }
  await rejects(library.save({ ...asset, audio: undefined, hasAudio: true }), 'INVALID');
  check((await library.list()).length === 1, 'Validação de par incompleto alterou a biblioteca.');
  tests.push('Quota e aborto depois do add não deixam item parcial; falha de settings mantém estado anterior');

  const originalBitmap = globalThis.createImageBitmap;
  let bitmapCalls = 0;
  globalThis.createImageBitmap = ((...args: unknown[]) => { bitmapCalls++; return Reflect.apply(originalBitmap, globalThis, args); }) as typeof createImageBitmap;
  try {
    const early = new AbortController(); early.abort();
    await rejectsAbort(library.save(asset, { name: 'Cancelado antes da miniatura' }, early.signal));
    check(bitmapCalls === 0, 'Cancelamento antecipado ainda iniciou a miniatura.');
    const thumbnail = new AbortController();
    const pendingThumbnail = library.save(asset, { name: 'Cancelado durante a miniatura' }, thumbnail.signal);
    thumbnail.abort();
    await rejectsAbort(pendingThumbnail);
    check(bitmapCalls === 1, 'O teste não alcançou a preparação da miniatura.');
    check((await library.list()).length === 1, 'Cancelamento da miniatura gravou um item.');
  } finally { globalThis.createImageBitmap = originalBitmap; }

  const abortController = new AbortController();
  const cancellable = new BrowserLibrary({ databaseName, indexedDB: failingFactory('signal', abortController) });
  try {
    await rejectsAbort(cancellable.save(asset, { name: 'Cancelado com transação ativa' }, abortController.signal));
    check(abortController.signal.aborted && (await library.list()).length === 1, 'AbortController não desfez a transação ativa.');
    const resumed = await cancellable.save(asset, { name: 'Gravação depois do cancelamento' });
    check((await library.list()).length === 2 && (await library.get(resumed.id))?.audio, 'A biblioteca não retomou a gravação após cancelar.');
    await library.remove(resumed.id);
  } finally { cancellable.dispose(); }

  const lateController = new AbortController();
  const committed = new BrowserLibrary({ databaseName, indexedDB: failingFactory('committed-signal', lateController) });
  try {
    const completed = await committed.save(asset, { name: 'Commit anterior ao cancelamento' }, lateController.signal);
    check(lateController.signal.aborted && (await library.list()).length === 2, 'Cancelamento após o commit fingiu que a figurinha não foi salva.');
    await library.remove(completed.id);
  } finally { committed.dispose(); }
  tests.push('AbortController impede miniatura/gravação pendente, aborta transação real e permite retomar; commit concluído não vira falso cancelamento');

  operationLog.clear();
  operationLog.add('connection', 'pairingCode: ABCD-EFGH', { pairingCode: 'ABCD-EFGH', token: 'secret', phone: '5511000000000', code: 401, count: 3 });
  const diagnostic = JSON.stringify(operationLog.read());
  check(!diagnostic.includes('ABCD-EFGH') && !diagnostic.includes('5511000000000') && !diagnostic.includes('secret'), 'Diagnóstico expôs código, telefone ou token.');
  check(diagnostic.includes('401') && diagnostic.includes('count'), 'Sanitização apagou métricas úteis.');
  check(!safeOperationText('Código de pareamento: 12345678').includes('12345678'), 'Código português não foi protegido.');
  const cursor = operationLog.read().latestCursor;
  operationLog.clear(); operationLog.add('system', 'Depois da limpeza.');
  check(operationLog.read().entries[0].id > cursor, 'Limpar log reutilizou cursor.');
  for (let index = 0; index < 1004; index++) operationLog.add('system', 'Etapa sintética.', { index });
  check(operationLog.read().entries.length === 1000, 'Log ultrapassou limite de memória.');
  tests.push('Logs protegem QR/códigos/credenciais, preservam métricas e cursores e limitam 1.000 entradas');

  library.dispose();
  check(revoked.length === urls.length && new Set(revoked).size === urls.length, 'Dispose deixou URLs sem revogação ou revogou duas vezes.');
  await rejects(library.get(item.id), 'DISPOSED');
  tests.push('Dispose revoga URLs, encerra a instância e preserva dados persistidos');
  return { databaseName, id: item.id, webpBytes: asset.sticker.length, audioBytes: asset.audio!.length, tests };
}

export async function verifyStorageAfterReload(checkpoint: { databaseName: string; id: string; webpBytes: number; audioBytes: number }): Promise<string[]> {
  check(checkpoint.databaseName.startsWith('figurinhas-pilas-storage-check-'), 'Não apagar uma base que não pertence ao teste.');
  const library = new BrowserLibrary({ databaseName: checkpoint.databaseName });
  const stored = await library.get(checkpoint.id);
  check(stored && stored.sticker.size === checkpoint.webpBytes && stored.audio?.size === checkpoint.audioBytes, 'Reload perdeu a figurinha ou o áudio.');
  const settings = await library.getSettings();
  check(settings.publisher === '' && settings.autoConnect === false, 'Reload perdeu preferências.');
  check(stored!.item.webpUrl.startsWith('blob:') && stored!.item.oggUrl?.startsWith('blob:'), 'Reload não recuperou URLs locais.');
  await library.remove(checkpoint.id);
  check((await library.list()).length === 0 && await library.get(checkpoint.id) === undefined, 'Remoção não persistiu.');
  library.dispose();
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase(checkpoint.databaseName);
    request.onsuccess = () => resolve(); request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('O teste deixou conexão IndexedDB aberta.'));
  });
  return ['Reload real restaura WebP, áudio, nomes e preferências', 'Remover apaga o par e cleanup remove somente a base temporária do teste'];
}
