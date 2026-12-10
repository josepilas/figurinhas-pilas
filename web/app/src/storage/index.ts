// SPDX-License-Identifier: MPL-2.0
/** Biblioteca pessoal: somente Blobs e metadados. Nunca contém autenticação. */
export const LIBRARY_DATABASE = 'figurinhas-pilas-library-v1';
const DATABASE_VERSION = 1;
const SETTINGS_KEY = 'preferences';

export type LibraryItem = {
  id: string; title: string; webpUrl: string; oggUrl?: string; thumbUrl: string;
  bytes: number; durationMs: number; frames: number; animated: boolean; hasAudio: boolean;
  createdAt: string; modifiedMs: number; packName?: string; publisher?: string;
};

export type LibraryAsset = {
  sticker: Uint8Array; audio?: Uint8Array; durationMs: number;
  width: number; height: number; frames: number; animated: boolean; hasAudio?: boolean;
  meta?: { packName?: string; publisher?: string; [key: string]: unknown };
  compression?: unknown; preservation?: unknown; thumbnail?: Blob;
};

export type SaveLibraryOptions = { name?: string; packName?: string; publisher?: string };
export type BrowserSettings = { autoConnect: boolean; packName: string; publisher: string };
export const DEFAULT_SETTINGS: Readonly<BrowserSettings> = Object.freeze({
  autoConnect: true, packName: 'Figurinhas do Pilas', publisher: 'Criador de Figurinhas do Pilas',
});

export type LibraryStorageErrorCode = 'QUOTA' | 'UNAVAILABLE' | 'BLOCKED' | 'INVALID' | 'TRANSACTION' | 'DISPOSED';
export class LibraryStorageError extends Error {
  readonly code: LibraryStorageErrorCode;
  constructor(message: string, code: LibraryStorageErrorCode, cause?: unknown) {
    super(message, { cause }); this.name = 'LibraryStorageError'; this.code = code;
  }
}

export type StoredLibraryAsset = { item: LibraryItem; sticker: Blob; audio?: Blob };
type StoredItem = Omit<LibraryItem, 'webpUrl' | 'oggUrl' | 'thumbUrl'> & {
  sticker: Blob; audio?: Blob; thumbnail?: Blob; width: number; height: number;
};
type CacheEntry = { modifiedMs: number; item: LibraryItem; urls: string[] };
export type LibraryOptions = {
  databaseName?: string; indexedDB?: IDBFactory;
  createObjectURL?: (blob: Blob) => string; revokeObjectURL?: (url: string) => void;
};

function storageError(error: unknown): LibraryStorageError {
  if (error instanceof LibraryStorageError) return error;
  const name = error && typeof error === 'object' && 'name' in error ? String(error.name) : '';
  if (name === 'QuotaExceededError') return new LibraryStorageError(
    'O armazenamento deste navegador está cheio. Exporte a biblioteca ou apague algumas figurinhas e tente novamente.', 'QUOTA', error);
  if (name === 'SecurityError' || name === 'NotSupportedError' || name === 'InvalidStateError') return new LibraryStorageError(
    'O navegador não permitiu abrir o armazenamento local. Use uma aba normal e confira se os dados do site estão permitidos.', 'UNAVAILABLE', error);
  return new LibraryStorageError('Não consegui concluir a gravação local. A biblioteca anterior foi mantida. Tente novamente.', 'TRANSACTION', error);
}

function copyBlob(bytes: Uint8Array, mime: string): Blob {
  return new Blob([new Uint8Array(bytes).buffer], { type: mime });
}

function cancelled(): DOMException { return new DOMException('Operação cancelada.', 'AbortError'); }
function checkCancellation(signal?: AbortSignal): void { if (signal?.aborted) throw cancelled(); }

function cleanTitle(input: unknown): string {
  if (input !== undefined && typeof input !== 'string') throw new LibraryStorageError('O nome da figurinha precisa ser um texto.', 'INVALID');
  const title = String(input ?? '').normalize('NFC').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  if (title.length > 200) throw new LibraryStorageError('O nome da figurinha pode ter até 200 caracteres.', 'INVALID');
  return title || 'Figurinha';
}

function metadataText(value: unknown): string | undefined { return typeof value === 'string' ? value : undefined; }

function validateAsset(asset: LibraryAsset): void {
  if (!asset || !(asset.sticker instanceof Uint8Array) || !asset.sticker.byteLength)
    throw new LibraryStorageError('A figurinha está vazia ou não contém os bytes WebP esperados.', 'INVALID');
  if (asset.audio !== undefined && (!(asset.audio instanceof Uint8Array) || !asset.audio.byteLength))
    throw new LibraryStorageError('O áudio está vazio ou não contém os bytes OGG esperados.', 'INVALID');
  if (asset.hasAudio && !asset.audio) throw new LibraryStorageError('A figurinha indica áudio, mas o arquivo de som está ausente.', 'INVALID');
  if (!Number.isFinite(asset.durationMs) || asset.durationMs < 0 || !Number.isInteger(asset.frames) || asset.frames < 1
    || !Number.isInteger(asset.width) || !Number.isInteger(asset.height) || asset.width < 1 || asset.height < 1
    || asset.width > 512 || asset.height > 512)
    throw new LibraryStorageError('As dimensões, os quadros ou a duração da figurinha são inválidos.', 'INVALID');
}

function settingsValue(value: unknown): BrowserSettings {
  const record = value && typeof value === 'object' ? value as Partial<BrowserSettings> : {};
  return {
    autoConnect: typeof record.autoConnect === 'boolean' ? record.autoConnect : DEFAULT_SETTINGS.autoConnect,
    packName: typeof record.packName === 'string' && record.packName.trim() && record.packName.length <= 100 ? record.packName : DEFAULT_SETTINGS.packName,
    publisher: typeof record.publisher === 'string' && record.publisher.length <= 100 ? record.publisher : DEFAULT_SETTINGS.publisher,
  };
}

function settingsPatch(patch: Partial<BrowserSettings>): Partial<BrowserSettings> {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw new LibraryStorageError('As preferências são inválidas.', 'INVALID');
  const next: Partial<BrowserSettings> = {};
  if ('autoConnect' in patch) {
    if (typeof patch.autoConnect !== 'boolean') throw new LibraryStorageError('A reconexão automática precisa estar ativada ou desativada.', 'INVALID');
    next.autoConnect = patch.autoConnect;
  }
  for (const key of ['packName', 'publisher'] as const) if (key in patch) {
    const text = patch[key];
    if (typeof text !== 'string' || text.length > 100) throw new LibraryStorageError('Nome e autor precisam ser textos de até 100 caracteres.', 'INVALID');
    next[key] = key === 'packName' ? text.trim() || DEFAULT_SETTINGS.packName : text.trim();
  }
  return next;
}

async function thumbnailFor(sticker: Blob): Promise<Blob | undefined> {
  // A miniatura não altera o WebP original; falhar aqui não impede guardar o par.
  if (typeof createImageBitmap !== 'function') return;
  let bitmap: ImageBitmap | undefined;
  try {
    bitmap = await createImageBitmap(sticker);
    if (typeof OffscreenCanvas === 'function') {
      const canvas = new OffscreenCanvas(240, 240), context = canvas.getContext('2d');
      if (!context) return;
      const ratio = Math.min(240 / bitmap.width, 240 / bitmap.height);
      const width = bitmap.width * ratio, height = bitmap.height * ratio;
      context.drawImage(bitmap, (240 - width) / 2, (240 - height) / 2, width, height);
      return await canvas.convertToBlob({ type: 'image/png' });
    }
    if (typeof document !== 'undefined') {
      const canvas = document.createElement('canvas'); canvas.width = 240; canvas.height = 240;
      const context = canvas.getContext('2d'); if (!context) return;
      const ratio = Math.min(240 / bitmap.width, 240 / bitmap.height);
      const width = bitmap.width * ratio, height = bitmap.height * ratio;
      context.drawImage(bitmap, (240 - width) / 2, (240 - height) / 2, width, height);
      return await new Promise<Blob | undefined>(resolve => canvas.toBlob(blob => resolve(blob ?? undefined), 'image/png'));
    }
  } catch { /* o cartão usa o próprio WebP quando a miniatura não está disponível */ }
  finally { bitmap?.close(); }
}

/** Sessão do WhatsApp fica em outra base. dispose nunca apaga dados persistidos. */
export class BrowserLibrary {
  private readonly name: string;
  private readonly factory: IDBFactory | undefined;
  private readonly createUrl: (blob: Blob) => string;
  private readonly revokeUrl: (url: string) => void;
  private opening?: Promise<IDBDatabase>;
  private database?: IDBDatabase;
  private disposed = false;
  private readonly transactions = new Set<IDBTransaction>();
  private readonly urls = new Map<string, CacheEntry>();

  constructor(options: LibraryOptions = {}) {
    this.name = options.databaseName ?? LIBRARY_DATABASE;
    this.factory = options.indexedDB ?? globalThis.indexedDB;
    this.createUrl = options.createObjectURL ?? (blob => URL.createObjectURL(blob));
    this.revokeUrl = options.revokeObjectURL ?? (url => URL.revokeObjectURL(url));
  }

  private active(): void {
    if (this.disposed) throw new LibraryStorageError('Esta instância da biblioteca foi encerrada. Reabra a página para continuar.', 'DISPOSED');
  }

  private async open(): Promise<IDBDatabase> {
    this.active();
    if (this.database) return this.database;
    if (this.opening) return this.opening;
    const factory = this.factory;
    if (!factory) throw new LibraryStorageError('Este navegador não oferece IndexedDB para guardar sua biblioteca.', 'UNAVAILABLE');
    this.opening = new Promise<IDBDatabase>((resolve, reject) => {
      let request: IDBOpenDBRequest;
      let rejected = false;
      try { request = factory.open(this.name, DATABASE_VERSION); }
      catch (error) { reject(storageError(error)); return; }
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains('items')) db.createObjectStore('items', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('settings')) db.createObjectStore('settings', { keyPath: 'key' });
      };
      request.onblocked = () => {
        rejected = true;
        reject(new LibraryStorageError('Outra aba está usando uma versão antiga da biblioteca. Feche essa aba e tente novamente.', 'BLOCKED'));
      };
      request.onerror = () => { rejected = true; reject(storageError(request.error)); };
      request.onsuccess = () => {
        const db = request.result;
        if (this.disposed || rejected) { db.close(); if (this.disposed) reject(new LibraryStorageError('A biblioteca foi encerrada.', 'DISPOSED')); return; }
        db.onversionchange = () => { db.close(); this.database = undefined; this.opening = undefined; };
        db.onclose = () => { if (this.database === db) { this.database = undefined; this.opening = undefined; } };
        this.database = db; resolve(db);
      };
    });
    try { return await this.opening; }
    catch (error) { this.opening = undefined; throw error; }
  }

  private async run<T>(mode: IDBTransactionMode, store: 'items' | 'settings', operation: (store: IDBObjectStore) => IDBRequest<T>, signal?: AbortSignal): Promise<T> {
    checkCancellation(signal);
    const db = await this.open(); this.active(); checkCancellation(signal);
    return new Promise<T>((resolve, reject) => {
      let transaction: IDBTransaction;
      try { transaction = db.transaction(store, mode); } catch (error) { reject(storageError(error)); return; }
      this.transactions.add(transaction);
      let result: T, failure: unknown, finished = false, abortedBySignal = false;
      const abort = () => {
        if (finished) return;
        try { transaction.abort(); abortedBySignal = true; }
        catch { /* Um commit já concluído deve resolver, mesmo se o sinal chegou depois. */ }
      };
      const cleanup = () => { finished = true; this.transactions.delete(transaction); signal?.removeEventListener('abort', abort); };
      transaction.oncomplete = () => { cleanup(); resolve(result); };
      transaction.onabort = () => { cleanup(); reject(abortedBySignal ? cancelled() : storageError(failure ?? transaction.error)); };
      transaction.onerror = () => { failure ??= transaction.error; };
      signal?.addEventListener('abort', abort, { once: true });
      if (signal?.aborted) { abort(); return; }
      try {
        const request = operation(transaction.objectStore(store));
        request.onsuccess = () => { result = request.result; };
        request.onerror = () => { failure = request.error; };
      } catch (error) {
        failure = error;
        try { transaction.abort(); } catch { cleanup(); reject(storageError(error)); }
      }
    });
  }

  private itemFor(record: StoredItem): LibraryItem {
    this.active();
    const cached = this.urls.get(record.id);
    if (cached?.modifiedMs === record.modifiedMs) return { ...cached.item };
    if (cached) this.dropUrls(record.id);
    const made: string[] = [];
    try {
      const webpUrl = this.createUrl(record.sticker); made.push(webpUrl);
      const oggUrl = record.audio ? this.createUrl(record.audio) : undefined; if (oggUrl) made.push(oggUrl);
      const thumbUrl = record.thumbnail ? this.createUrl(record.thumbnail) : webpUrl; if (record.thumbnail) made.push(thumbUrl);
      const item: LibraryItem = {
        id: record.id, title: record.title, webpUrl, ...(oggUrl ? { oggUrl } : {}), thumbUrl,
        bytes: record.bytes, durationMs: record.durationMs, frames: record.frames,
        animated: record.animated, hasAudio: !!record.audio, createdAt: record.createdAt,
        modifiedMs: record.modifiedMs, ...(record.packName !== undefined ? { packName: record.packName } : {}),
        ...(record.publisher !== undefined ? { publisher: record.publisher } : {}),
      };
      this.urls.set(record.id, { modifiedMs: record.modifiedMs, item, urls: made });
      return { ...item };
    } catch (error) { for (const url of made) this.revokeUrl(url); throw storageError(error); }
  }

  private dropUrls(id: string): void {
    const cached = this.urls.get(id); if (!cached) return;
    for (const url of cached.urls) this.revokeUrl(url);
    this.urls.delete(id);
  }

  async save(asset: LibraryAsset, options: SaveLibraryOptions = {}, signal?: AbortSignal): Promise<LibraryItem> {
    this.active(); checkCancellation(signal); validateAsset(asset);
    const title = cleanTitle(options.name);
    const slug = title.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'figurinha';
    const now = Date.now(), sticker = copyBlob(asset.sticker, 'image/webp');
    const audio = asset.audio ? copyBlob(asset.audio, 'audio/ogg; codecs=opus') : undefined;
    const thumbnail = asset.thumbnail instanceof Blob ? asset.thumbnail : await thumbnailFor(sticker);
    checkCancellation(signal); this.active();
    const record: StoredItem = {
      id: `${slug}-${crypto.randomUUID()}`, title, bytes: sticker.size, sticker, ...(audio ? { audio } : {}),
      ...(thumbnail ? { thumbnail } : {}), width: asset.width, height: asset.height,
      durationMs: asset.durationMs, frames: asset.frames, animated: !!asset.animated, hasAudio: !!audio,
      createdAt: new Date(now).toISOString(), modifiedMs: now,
      packName: metadataText(options.packName ?? asset.meta?.packName ?? asset.meta?.['sticker-pack-name']),
      publisher: metadataText(options.publisher ?? asset.meta?.publisher ?? asset.meta?.['sticker-pack-publisher']),
    };
    await this.run('readwrite', 'items', store => store.add(record), signal);
    return this.itemFor(record);
  }

  async list(): Promise<LibraryItem[]> {
    const records = await this.run<StoredItem[]>('readonly', 'items', store => store.getAll());
    this.active();
    const present = new Set(records.map(record => record.id));
    for (const id of this.urls.keys()) if (!present.has(id)) this.dropUrls(id);
    return records.sort((a, b) => b.modifiedMs - a.modifiedMs || a.id.localeCompare(b.id)).map(record => this.itemFor(record));
  }

  async get(id: string): Promise<StoredLibraryAsset | undefined> {
    const record = await this.run<StoredItem | undefined>('readonly', 'items', store => store.get(id));
    this.active();
    if (!record) { this.dropUrls(id); return; }
    return { item: this.itemFor(record), sticker: record.sticker, ...(record.audio ? { audio: record.audio } : {}) };
  }

  async remove(id: string): Promise<void> {
    if (typeof id !== 'string' || !id) throw new LibraryStorageError('Escolha uma figurinha válida para apagar.', 'INVALID');
    await this.run('readwrite', 'items', store => store.delete(id));
    this.dropUrls(id);
  }

  async getSettings(): Promise<BrowserSettings> {
    const record = await this.run<{ key: string; value: BrowserSettings } | undefined>('readonly', 'settings', store => store.get(SETTINGS_KEY));
    return settingsValue(record?.value);
  }

  async patchSettings(patch: Partial<BrowserSettings>): Promise<BrowserSettings> {
    const changes = settingsPatch(patch), db = await this.open(); this.active();
    return new Promise<BrowserSettings>((resolve, reject) => {
      let transaction: IDBTransaction;
      try { transaction = db.transaction('settings', 'readwrite'); } catch (error) { reject(storageError(error)); return; }
      this.transactions.add(transaction);
      let value: BrowserSettings, failure: unknown;
      transaction.oncomplete = () => { this.transactions.delete(transaction); resolve({ ...value }); };
      transaction.onabort = () => { this.transactions.delete(transaction); reject(storageError(failure ?? transaction.error)); };
      transaction.onerror = () => { failure ??= transaction.error; };
      try {
        const store = transaction.objectStore('settings'), get = store.get(SETTINGS_KEY);
        get.onerror = () => { failure = get.error; };
        get.onsuccess = () => {
          try {
            value = { ...settingsValue(get.result?.value), ...changes };
            const put = store.put({ key: SETTINGS_KEY, value });
            put.onerror = () => { failure = put.error; };
          } catch (error) { failure = error; transaction.abort(); }
        };
      } catch (error) { failure = error; try { transaction.abort(); } catch { this.transactions.delete(transaction); reject(storageError(error)); } }
    });
  }

  dispose(): void {
    if (this.disposed) return; this.disposed = true;
    for (const transaction of this.transactions) try { transaction.abort(); } catch { /* já concluiu */ }
    this.transactions.clear();
    this.database?.close(); this.database = undefined;
    for (const id of this.urls.keys()) this.dropUrls(id);
  }
}
