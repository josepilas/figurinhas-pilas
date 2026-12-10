// SPDX-License-Identifier: MPL-2.0
import { pairingPhone, safeError } from './policy.ts';
import type { RpcResult, WhatsAppAsset, WhatsAppEvent, WhatsAppReceipt, WhatsAppRecipient, WhatsAppStatus } from './types';
export type * from './types';

const DB_NAME = 'figurinhas-pilas-whatsapp-poc-v1';
const LOCK_NAME = 'figurinhas-pilas-whatsapp-poc';
const AUTOCONNECT_KEY = 'pilas-poc-autoconnect';
const abortError = () => new DOMException('A sessão foi encerrada. A operação anterior foi cancelada.', 'AbortError');
type Pending = { resolve: (data: any) => void; reject: (error: Error) => void; timeout: ReturnType<typeof setTimeout> };
type GatewayOptions = { autoConnect?: boolean; onEvent?: (event: WhatsAppEvent) => void };

async function bytes(value: Blob | Uint8Array | ArrayBuffer): Promise<ArrayBuffer> {
  if (value instanceof Blob) return value.arrayBuffer();
  return value instanceof ArrayBuffer ? value.slice(0) : new Uint8Array(value).buffer;
}
function storedAutoConnect(): boolean {
  try { return localStorage.getItem(AUTOCONNECT_KEY) === '1'; } catch { return false; }
}

/** Browser-only gateway. Neither the UI nor the project host receives auth keys. */
export class BrowserWhatsAppGateway {
  readonly ready: Promise<WhatsAppStatus>;
  private worker!: Worker;
  private epoch = 0;
  private nextId = 0;
  private readonly pending = new Map<number, Pending>();
  private readonly listeners = new Set<(event: WhatsAppEvent) => void>();
  private status: WhatsAppStatus;
  private recipients: WhatsAppRecipient[] = [];
  private disposed = false;
  private autoConnectPreference: boolean;

  constructor(options: GatewayOptions = {}) {
    this.autoConnectPreference = options.autoConnect ?? storedAutoConnect();
    this.status = { state: 'offline', hasSession: false, autoConnect: this.autoConnectPreference };
    if (options.onEvent) this.listeners.add(options.onEvent);
    this.startWorker();
    this.ready = this.call<WhatsAppStatus>('probe').then(async status => {
      this.acceptStatus({ ...status, autoConnect: this.autoConnectPreference });
      await this.call('autoConnect', { enabled: this.autoConnectPreference });
      if (status.hasSession && this.autoConnectPreference) {
        await this.call('connect', { restoreAfterNavigation: true });
      }
      return this.statusSnapshot();
    }).catch(error => {
      this.acceptStatus({ ...this.status, state: 'error', error: safeError(error) });
      return this.statusSnapshot();
    });
  }
  private emit(event: WhatsAppEvent) {
    for (const listener of this.listeners) {
      try { listener(event); } catch { /* An observer must not break session persistence. */ }
    }
  }
  private acceptStatus(status: WhatsAppStatus) {
    status = { ...status, autoConnect: this.autoConnectPreference };
    if (this.status.state === 'connected' && (status.state !== 'connected' || status.me?.phone !== this.status.me?.phone)) this.epoch++;
    this.status = { ...status, me: status.me && { ...status.me } };
    try {
      if (status.state === 'connected' && status.autoConnect) localStorage.setItem(AUTOCONNECT_KEY, '1');
      if (!status.autoConnect) localStorage.removeItem(AUTOCONNECT_KEY);
    } catch { /* IndexedDB remains the source of authentication state. */ }
    this.emit({ type: 'status', status: this.statusSnapshot() });
  }
  private startWorker() {
    this.epoch++;
    const owner = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    this.worker = owner;
    owner.onmessage = ({ data }: MessageEvent<WhatsAppEvent | RpcResult>) => {
      if (this.worker !== owner || this.disposed) return;
      if (data.type === 'result') {
        const call = this.pending.get(data.id);
        if (!call) return;
        clearTimeout(call.timeout); this.pending.delete(data.id);
        if (data.ok) call.resolve(data.data); else call.reject(new Error(data.error));
      } else if (data.type === 'status') this.acceptStatus(data.status);
      else if (data.type === 'recipients') {
        this.recipients = data.recipients.map(recipient => ({ ...recipient }));
        this.emit({ type: 'recipients', recipients: this.recipients.map(recipient => ({ ...recipient })) });
      } else this.emit(data);
    };
    owner.onerror = () => {
      if (this.worker !== owner || this.disposed) return;
      const error = new Error('O Worker do WhatsApp falhou. Atualize a página para recuperar a sessão local.');
      this.rejectPending(error);
      this.acceptStatus({ ...this.status, state: 'error', qr: undefined, pairingCode: undefined, error: error.message });
    };
  }
  private call<T = unknown>(command: string, data?: unknown): Promise<T> {
    if (this.disposed) return Promise.reject(new Error('A conexão foi encerrada. Reabra a página.'));
    const id = ++this.nextId;
    return new Promise<T>((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(command === 'send'
          ? 'O WhatsApp ainda não confirmou o envio. Confira a conversa antes de tentar enviar novamente.'
          : 'O WhatsApp demorou para responder. Confira a conexão e tente novamente.'));
      }, command === 'send' ? 600000 : command === 'pairingCode' ? 90000 : 60000);
      this.pending.set(id, { resolve, reject, timeout });
      try { this.worker.postMessage({ id, command, data }); }
      catch (error) { clearTimeout(timeout); this.pending.delete(id); reject(error); }
    });
  }
  private rejectPending(error: Error) {
    for (const item of this.pending.values()) { clearTimeout(item.timeout); item.reject(error); }
    this.pending.clear();
  }
  statusSnapshot(): WhatsAppStatus { return { ...this.status, me: this.status.me && { ...this.status.me } }; }
  subscribe(listener: (event: WhatsAppEvent) => void): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }
  async connect(options: { restoreAfterNavigation?: boolean } = {}): Promise<WhatsAppStatus> {
    await this.ready;
    await this.call('connect', options);
    return this.statusSnapshot();
  }
  async disconnect(): Promise<void> {
    await this.ready;
    this.epoch++;
    await this.call('disconnect');
  }
  async setAutoConnect(enabled: boolean): Promise<WhatsAppStatus> {
    await this.ready;
    const previous = this.autoConnectPreference;
    this.autoConnectPreference = !!enabled;
    try { await this.call('autoConnect', { enabled: this.autoConnectPreference }); }
    catch (error) { this.autoConnectPreference = previous; throw error; }
    return this.statusSnapshot();
  }
  async requestPairingCode(phone: string): Promise<string> {
    const number = pairingPhone(phone);
    await this.ready;
    return this.call<string>('pairingCode', { phone: number });
  }
  async refreshConnectionState():Promise<WhatsAppStatus>{
    await this.ready;
    return this.call<WhatsAppStatus>('refreshState');
  }
  async listRecipients(refresh = false): Promise<WhatsAppRecipient[]> {
    await this.ready;
    const recipients = await this.call<WhatsAppRecipient[]>('recipients', { refresh });
    return recipients.map(recipient => ({ ...recipient }));
  }
  async sendAsset(recipientId: string, asset: WhatsAppAsset): Promise<WhatsAppReceipt> {
    await this.ready;
    const epoch = this.epoch;
    if (this.status.state !== 'connected') throw new Error('Conecte o WhatsApp antes de enviar.');
    // Keep the originally selected account/destination while local Blobs are read.
    const transfers = await Promise.allSettled([bytes(asset.webp), asset.audio ? bytes(asset.audio) : Promise.resolve(undefined)]);
    for (const transfer of transfers) if (transfer.status === 'rejected') throw transfer.reason;
    if (epoch !== this.epoch || this.status.state !== 'connected') throw abortError();
    const webp = (transfers[0] as PromiseFulfilledResult<ArrayBuffer>).value;
    const audio = (transfers[1] as PromiseFulfilledResult<ArrayBuffer | undefined>).value;
    return this.call<WhatsAppReceipt>('send', { recipientId, webp, audio, durationMs: asset.durationMs });
  }
  async clearLocalSession(): Promise<void> {
    await this.ready;
    this.epoch++;
    try { await this.call('disconnect'); }
    catch { this.emit({ type: 'log', entry: { at: new Date().toISOString(), level: 'warn', message: 'A conexão não confirmou o encerramento; o Worker foi parado para limpar a sessão local.' } }); }
    finally {
      this.worker.terminate(); this.rejectPending(abortError());
    }
    try {
      if (!navigator.locks) throw new Error('Não consegui proteger a limpeza da sessão. Feche as outras abas e use um navegador atualizado.');
      await navigator.locks.request(LOCK_NAME, { ifAvailable: true }, async lock => {
        if (!lock) throw new Error('A sessão está ativa em outra aba. Feche ou desconecte essa aba antes de apagar os dados locais.');
        await new Promise<void>((resolve, reject) => {
          const request = indexedDB.deleteDatabase(DB_NAME);
          request.onsuccess = () => resolve();
          request.onerror = () => reject(new Error('Não consegui apagar a sessão local. Tente novamente.'));
          request.onblocked = () => reject(new Error('Feche as outras abas desta aplicação antes de apagar a sessão.'));
        });
      });
      try { localStorage.removeItem(AUTOCONNECT_KEY); } catch { /* no auth keys in localStorage */ }
      this.recipients = [];
      this.acceptStatus({ state: 'offline', hasSession: false, autoConnect: this.status.autoConnect });
      this.emit({ type: 'recipients', recipients: [] });
      this.emit({ type: 'log', entry: { at: new Date().toISOString(), level: 'info', message: 'Dados locais da sessão apagados. A biblioteca foi preservada.' } });
    } finally {
      if (!this.disposed) { this.startWorker(); await this.call('autoConnect', { enabled: this.status.autoConnect }); }
    }
  }
  async logout(): Promise<void> {
    await this.ready;
    this.epoch++;
    try { await this.call('logout'); }
    finally { await this.clearLocalSession(); }
  }
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true; this.epoch++;
    this.worker.terminate(); this.rejectPending(abortError()); this.listeners.clear();
  }
}
