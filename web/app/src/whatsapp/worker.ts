// SPDX-License-Identifier: MPL-2.0
/// <reference lib="webworker" />
import makeWASocket, { createAuthenticationState, setLoggerSink, type HostWASocket } from '@oxidezap/baileyrs/host';
import { initSync, encodeProto, type WasmWhatsAppClient } from '@oxidezap/whatsapp-rust-bridge/host';
import wasmUrl from '@oxidezap/whatsapp-rust-bridge/wasm?url';
import { persistentStore } from '../../../poc-whatsapp/src/store';
import { officialVersion } from '../../../poc-whatsapp/src/version';
import { sidecar, soundEnvelope } from './sound';
import { RecipientCollection, normalizeRecipientId } from '../../../poc-whatsapp/src/recipients';
import { assertGroupPermission, pairingCode, pairingPhone, safeError } from './policy';
import type { RpcRequest, WhatsAppEvent, WhatsAppLogEntry, WhatsAppRecipient, WhatsAppStatus } from './types';

const scope = self as unknown as DedicatedWorkerGlobalScope;
const post = (event: WhatsAppEvent) => scope.postMessage(event);
let state: WhatsAppStatus = { state: 'offline', hasSession: false, autoConnect: true };
let socket: HostWASocket | undefined;
let generation = 0, desired = false, retries = 0, initialized = false, sending = false;
let initialization: Promise<void> | undefined;
let storePromise: ReturnType<typeof persistentStore> | undefined;
let releaseLock: (() => void) | undefined;
let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
let codeTimer: ReturnType<typeof setTimeout> | undefined;
let qrReady: Promise<void> | undefined;
let announceQrReady: (() => void) | undefined;
let qrReceived = false, codeRequested = false;
let activePairingPhone: string | undefined;
let codeRequestedAt = 0;
const recipients = new RecipientCollection();
let groupsAt = 0;
const secrets = new Set<string>();
// A compatibilidade entrega refresh do código somente por este trace específico.
// Nunca encaminhar os objetos de protocolo ou o logger Rust indiscriminadamente.
function socketLogger(expected:number):any{return{level:'warn',child(){return this;},
  trace(...args:unknown[]){if(generation===expected)sdkLog('debug',args);},debug(){},info(){},
  warn(...args:unknown[]){if(generation===expected)sdkLog('warn',args);},error(...args:unknown[]){if(generation===expected)sdkLog('error',args);},fatal(...args:unknown[]){if(generation===expected)sdkLog('error',args);}};}

function invalidateCode(message:string,expired=false){
  clearTimeout(codeTimer);codeRequested=false;
  update({qr:undefined,pairingCode:undefined,pairingExpiresAt:undefined,pairingPhase:expired?'expired':'failed',pairingMessage:message,error:message});
}
function sdkLog(level:WhatsAppLogEntry['level'],args:unknown[]){
  const message=args.find(value=>typeof value==='string');
  const fields=args.find(value=>value&&typeof value==='object') as Record<string,unknown>|undefined;
  if(message==='bridge event acknowledged (no Baileys equivalent)'&&fields?.bridgeType==='pairing_code_refresh'){
    const automatic=fields.detail==='automatic';
    if(state.state==='connecting'&&!state.hasSession){
      invalidateCode('O WhatsApp não concluiu esta confirmação e pediu um novo código. Gere outro manualmente e volte ao site imediatamente após confirmar no celular.');
    }
    log('WhatsApp pediu renovação do código de pareamento.',{automatic},'warn');return;
  }
  const operationalMessages=new Set(['pairing failed; the engine will retry','connect failure; the engine will retry','stream error: the server rate limited this session; the engine will retry with an extended backoff','stream error; the connection is preserved']);
  if(level==='debug'||typeof message!=='string'||!operationalMessages.has(message))return;
  const details:NonNullable<WhatsAppLogEntry['details']>={};
  for(const key of ['code','reason','rejection','backoff']){
    const value=fields?.[key];
    if(typeof value==='number'&&Number.isFinite(value))details[key]=value;
    else if(typeof value==='string'&&/^\d{1,5}$/.test(value))details[key]=Number(value);
  }
  if(message==='pairing failed; the engine will retry'&&state.state==='connecting'&&!state.hasSession)
    invalidateCode('O WhatsApp recusou ou interrompeu esta confirmação. O código anterior não deve ser usado. Veja o log e gere outro quando a conexão estiver pronta.');
  log(`WhatsApp: ${safeError(message,secrets)}`,details,level);
}

function showPairingCode(value:string,requestedAt=codeRequestedAt||Date.now()){
  const code=pairingCode(value);secrets.add(code);clearTimeout(codeTimer);
  const expires=requestedAt+180000,expected=generation;
  if(expires<=Date.now()){invalidateCode('Este código já expirou durante a solicitação. Gere outro.',true);return;}
  codeRequested=true;
  update({pairingCode:code,pairingExpiresAt:expires,pairingPhase:'waiting',pairingMessage:'Confirme o código no WhatsApp e volte imediatamente a esta aba, mesmo se o WhatsApp ainda mostrar conectando.',error:undefined});
  codeTimer=setTimeout(()=>{if(generation===expected&&state.state==='connecting'&&!state.hasSession){invalidateCode('O prazo deste código terminou sem conexão confirmada. Gere um novo código.',true);log('O código expirou sem confirmação de conexão.',undefined,'warn');}},Math.max(1,expires-Date.now()));
}

function log(message: string, details?: WhatsAppLogEntry['details'], level: WhatsAppLogEntry['level'] = 'info') {
  post({ type: 'log', entry: { at: new Date().toISOString(), level, message, details } });
}
function update(change: Partial<WhatsAppStatus>) {
  state = { ...state, ...change };
  post({ type: 'status', status: { ...state, me: state.me && { ...state.me } } });
}
function identity(user = socket?.user) {
  if (!user?.id) return undefined;
  const phone = (user.phoneNumber || user.id).split('@')[0].split(':')[0];
  return { phone, name: user.name || user.verifiedName };
}
function destinationList(): WhatsAppRecipient[] {
  const { self, groups, contacts } = recipients.partitions();
  const own = new Set([socket?.user?.id, socket?.user?.lid].map(normalizeRecipientId).filter(Boolean));
  return [self, ...groups, ...contacts.filter(item => !own.has(item.id))].map(item => ({ ...item, type: item.kind }));
}
function publishRecipients() { post({ type: 'recipients', recipients: destinationList() }); }
function requireConnection(owner: HostWASocket, expected: number) {
  if (socket !== owner || generation !== expected || state.state !== 'connected' || !owner.isLoggedIn || !owner.user?.id)
    throw new Error('A conexão mudou durante a operação. Conecte novamente e tente esta figurinha.');
}
async function initialize() {
  if (initialized) return;
  if (initialization) return initialization;
  initialization = (async () => {
    log('Carregando o núcleo WhatsApp no navegador.');
    const response = await fetch(wasmUrl);
    if (!response.ok) throw new Error('Não consegui carregar o núcleo WhatsApp. Atualize a página e tente novamente.');
    initSync({ module: await WebAssembly.compile(await response.arrayBuffer()) });
    setLoggerSink(() => {});
    initialized = true;
    log('Núcleo WhatsApp pronto no Worker.', { singleBrowser: true, crossOriginIsolated: scope.crossOriginIsolated });
  })();
  try { await initialization; } finally { initialization = undefined; }
}
async function authState() {
  await initialize();
  storePromise ??= persistentStore(() => log('Sessão confirmada em transação local.', undefined, 'debug'));
  return createAuthenticationState(await storePromise);
}
async function probe() {
  const auth = await authState();
  update({ hasSession: auth.creds.registered });
  return state;
}
async function acquireLock(expected: number) {
  if (releaseLock) return;
  if (!navigator.locks) throw new Error('Este navegador não oferece o bloqueio necessário para proteger sua sessão. Use uma versão atual do navegador.');
  await new Promise<void>((resolve, reject) => {
    void navigator.locks.request('figurinhas-pilas-whatsapp-poc', { ifAvailable: true }, async lock => {
      if (!lock) { reject(new Error('Sua sessão está aberta em outra aba. Desconecte ou feche a prova de conexão antes de conectar aqui.')); return; }
      if (generation !== expected) { reject(new Error('Conexão cancelada.')); return; }
      await new Promise<void>(release => { releaseLock = release; resolve(); });
    }).catch(reject);
  });
}
function releaseSessionLock() { releaseLock?.(); releaseLock = undefined; }
function clearPairing() {
  clearTimeout(codeTimer);
  codeRequested = false;
  activePairingPhone = undefined;
  update({ qr: undefined, pairingCode: undefined, pairingExpiresAt: undefined,pairingPhase:undefined,pairingMessage:undefined });
}
async function connect(restoreAfterNavigation = false) {
  if (state.state === 'connecting' || state.state === 'connected') return state;
  desired = true;
  const expected = ++generation;
  clearTimeout(reconnectTimer);
  update({ state: 'connecting', error: undefined, qr: undefined, pairingCode: undefined, pairingExpiresAt: undefined, restored: false });
  try {
    await initialize();
    if (generation !== expected) return state;
    await acquireLock(expected);
    if (generation !== expected) return state;
    const previous = socket; socket = undefined;
    await previous?.end();
    const auth = await authState();
    if (generation !== expected) return state;
    const restoring = restoreAfterNavigation && auth.creds.registered;
    update({ hasSession: auth.creds.registered });
    let version: [number, number, number];
    try { version = (await officialVersion()).version; log('Versão do WhatsApp consultada na fonte oficial.', { version: version.join('.') }); }
    catch { version = [2, 3000, 1056845507]; log('Fonte oficial de versão indisponível; usando revisão de reserva.', undefined, 'warn'); }
    if (generation !== expected) return state;
    qrReceived = false; codeRequested = false; activePairingPhone = undefined;
    qrReady = new Promise<void>(resolve => { announceQrReady = resolve; });
    const owner = makeWASocket({ auth, logger:socketLogger(expected), version, connectTimeoutMs: 30000, defaultQueryTimeoutMs: 30000, browser: ['Pilas Web', 'Chrome', '1.0'] });
    socket = owner;
    owner.ev.on('connection.update', change => {
      if (generation !== expected || socket !== owner) return;
      if(change.connection==='connecting'){
        const changed=state.state!=='connecting';
        update({state:'connecting',...(Object.hasOwn(change,'qr')&&!change.qr?{qr:undefined}:{})});
        if(changed)log('O núcleo WhatsApp está retomando a conexão. As credenciais foram mantidas.');
      }
      if (change.qr) {
        secrets.add(change.qr);
        qrReceived = true; announceQrReady?.();
        if(/^[a-z0-9]{8}$/i.test(change.qr))showPairingCode(change.qr);
        else{update({ qr: change.qr });log('QR de pareamento disponível.');}
      }
      if (change.connection === 'open') {
        retries = 0; clearPairing();
        update({ state: 'connected', error: undefined, hasSession: true, me: identity(owner.user), restored: restoring });
        log(restoring ? 'Sessão recuperada após abrir a página.' : 'WhatsApp conectado diretamente pelo navegador.');
      }
      if (change.connection === 'close') {
        clearPairing();
        const code = (change.lastDisconnect?.error as any)?.output?.statusCode ?? null;
        const registered = auth.creds.registered || state.hasSession;
        update({ state: 'offline', me: undefined, hasSession: code === 401 ? false : registered });
        recipients.clear(); groupsAt = 0; publishRecipients();
        log('Conexão WhatsApp encerrada.', { code });
        if (desired && code !== 401 && code !== 440 && registered && retries < 6) {
          const delay = code === 515 ? 500 : Math.min(30000, 1000 * 2 ** retries++);
          log('Reconexão agendada.', { delayMs: delay });
          reconnectTimer = setTimeout(() => void connect(restoring).catch(error => {
            update({ state: 'error', error: safeError(error, secrets) });
            log('Não consegui reconectar.', undefined, 'error');
          }), delay);
        } else releaseSessionLock();
      }
    });
    owner.ev.on('creds.update',credentials=>{
      if(generation!==expected||socket!==owner||credentials.registered!==true||state.state==='connected')return;
      clearTimeout(codeTimer);codeRequested=false;
      update({hasSession:true,pairingCode:undefined,pairingExpiresAt:undefined,pairingPhase:'confirming',pairingMessage:'O WhatsApp confirmou o vínculo. Finalizando a conexão e a sincronização; mantenha esta aba aberta.',error:undefined});
      log('Vínculo confirmado pelo WhatsApp; finalizando conexão e sincronização.');
    });
    owner.ev.on('app-state-sync.failed',report=>{
      if(generation!==expected||socket!==owner)return;
      log('A sincronização informou coleções pendentes.',{fatalCount:report.fatal.length,retryableCount:report.retryable.length,skippedCount:report.skipped.length,connected:report.connected},'warn');
      if(!report.connected)update({pairingMessage:'O vínculo foi confirmado, mas a sincronização ainda está pendente. Mantenha esta aba aberta e confira o diagnóstico.'});
    });
    owner.ev.on('chats.upsert', (chats: unknown) => { if (generation === expected && socket === owner) { recipients.merge(chats, 'chats'); publishRecipients(); } });
    owner.ev.on('messaging-history.set', (history: { chats?: unknown }) => { if (generation === expected && socket === owner) { recipients.merge(history?.chats, 'chats'); publishRecipients(); } });
    const invalidateGroups = () => { if (generation === expected && socket === owner) groupsAt = 0; };
    owner.ev.on('groups.upsert', invalidateGroups);
    owner.ev.on('groups.update', invalidateGroups);
    owner.ev.on('group-participants.update', invalidateGroups);
    return state;
  } catch (error) {
    if (generation === expected) { desired = false; releaseSessionLock(); update({ state: 'error', error: safeError(error, secrets) }); }
    throw error;
  }
}
async function disconnect(logout = false) {
  desired = false; generation++;
  clearTimeout(reconnectTimer); clearPairing(); announceQrReady?.();
  const owner = socket; socket = undefined;
  try { if (logout && owner) await owner.logout(); else await owner?.end(); }
  finally {
    releaseSessionLock(); recipients.clear(); groupsAt = 0; publishRecipients();
    update({ state: 'offline', me: undefined, error: undefined, ...(logout ? { hasSession: false } : {}) });
    log(logout ? 'Conexão encerrada. Remova também o aparelho no WhatsApp se quiser confirmar a revogação remota.' : 'WhatsApp desconectado; sessão local preservada.');
  }
  return state;
}
async function listRecipients(refresh = false) {
  const owner = socket, expected = generation;
  if (!owner) throw new Error('Conecte o WhatsApp para consultar seus destinos.');
  requireConnection(owner, expected);
  if (!refresh && groupsAt && Date.now() - groupsAt < 60000) return destinationList();
  log('Consultando grupos e conversas disponíveis.');
  const raw = await owner.groupFetchAllParticipating() as Record<string, { id: string; subject?: string; isCommunity?: boolean }>;
  requireConnection(owner, expected);
  const groups = Object.values(raw).filter(group => !group.isCommunity);
  const contacts = recipients.partitions().contacts;
  recipients.clear();
  recipients.merge(contacts, 'chats');
  recipients.merge(groups, 'groups'); groupsAt = Date.now(); publishRecipients();
  log('Destinos atualizados.', { groups: recipients.partitions().groups.length, contacts: recipients.partitions().contacts.length });
  return destinationList();
}
async function requestCode(rawPhone: unknown) {
  const phone = pairingPhone(rawPhone); secrets.add(phone);
  if (state.hasSession) throw new Error('Há uma sessão salva. Use Conectar ou apague a sessão local antes de vincular pelo telefone.');
  if (state.state !== 'connecting') await connect();
  const owner = socket, expected = generation;
  if (!owner) throw new Error('O pareamento foi interrompido. Conecte novamente para solicitar o código.');
  if (owner.isLoggedIn || state.state === 'connected') throw new Error('Esta conta já está conectada. Desconecte e apague a sessão local para vincular outra.');
  if (codeRequested && activePairingPhone !== phone) throw new Error('Já existe um pedido de pareamento para outro número. Cancele a conexão antes de trocar o telefone.');
  if (codeRequested && state.pairingCode && (state.pairingExpiresAt ?? 0) > Date.now()) return state.pairingCode;
  if (codeRequested) throw new Error('Já estou solicitando o código. Aguarde a resposta do WhatsApp.');
  codeRequested = true;
  activePairingPhone = phone;
  try {
    // The pinned upstream requests the code only once QR refs are available.
    if (!qrReceived) await Promise.race([qrReady, new Promise<never>((_, reject) => setTimeout(() => reject(new Error('O WhatsApp ainda não preparou o pareamento. Tente novamente em alguns segundos.')), 35000))]);
    if (socket !== owner || generation !== expected || state.state !== 'connecting') throw new Error('O pareamento foi interrompido. Conecte novamente.');
    log('Solicitando código de vinculação diretamente ao WhatsApp.');
    codeRequestedAt=Date.now();
    update({pairingPhase:'preparing',pairingMessage:'Solicitando um código ao WhatsApp. Mantenha esta aba aberta.',error:undefined});
    const requestedAt=codeRequestedAt;
    const code = pairingCode(await owner.requestPairingCode(phone));
    if (socket !== owner || generation !== expected || state.state !== 'connecting') throw new Error('O pareamento foi interrompido.');
    // O prazo começa ANTES do PBKDF2/IQ, como no núcleo Rust.
    showPairingCode(code,requestedAt);
    log('Código de oito caracteres disponível para confirmação no celular.');
    return code;
  } catch (error) {
    if (socket === owner && generation === expected) { codeRequested = false; activePairingPhone = undefined; }
    throw error;
  }
}
async function sendAsset(data: { recipientId?: unknown; webp?: unknown; audio?: unknown; durationMs?: unknown }) {
  if (sending) throw new Error('Já estou enviando uma figurinha. Aguarde a conclusão.');
  const owner = socket, expected = generation;
  if (!owner) throw new Error('Conecte o WhatsApp antes de enviar.');
  requireConnection(owner, expected);
  const id = typeof data.recipientId === 'string' ? data.recipientId : 'self';
  const webp = data.webp instanceof ArrayBuffer ? new Uint8Array(data.webp) : undefined;
  const audio = data.audio instanceof ArrayBuffer ? new Uint8Array(data.audio) : undefined;
  if (!webp || !webp.length || webp.length > 1000000 || (audio && (!audio.length || audio.length > 16 * 1024 * 1024))) throw new Error('A figurinha ou o áudio excede os limites de envio.');
  const durationMs = Number(data.durationMs);
  if (audio && (!Number.isFinite(durationMs) || durationMs < 200 || durationMs > 30050)) throw new Error('A duração da figurinha sonora precisa ficar entre 0,2 e 30 segundos.');
  sending = true;
  try {
    if (id !== 'self' && !recipients.has(id)) await listRecipients();
    requireConnection(owner, expected);
    let recipient = destinationList().find(item => item.id === id);
    if (!recipient) throw new Error('Esse destino não está mais disponível. Atualize a lista antes de enviar.');
    if (recipient.kind === 'group') {
      log('Conferindo participação e permissão atual no grupo.', undefined, 'debug');
      const group = await owner.groupMetadata(id) as { subject?: string };
      requireConnection(owner, expected); assertGroupPermission(group, owner.user!);
      recipient = { ...recipient, name: group.subject?.trim() || recipient.name };
    }
    const jid = id === 'self' ? normalizeRecipientId(owner.user!.id) : normalizeRecipientId(id);
    if (!jid) throw new Error('Destino inválido. Atualize a lista.');
    const client = owner.waClient as WasmWhatsAppClient;
    log('Enviando WebP cifrado diretamente ao WhatsApp.', { bytes: webp.length });
    const visual = await client.uploadMedia(webp, 'sticker');
    requireConnection(owner, expected);
    let message: Uint8Array;
    if (audio) {
      log('Upload do WebP concluído. Enviando OGG/Opus cifrado.', { bytes: audio.length });
      const uploaded = await client.uploadMedia(audio, 'audio');
      requireConnection(owner, expected);
      const stream = await sidecar(audio, uploaded);
      requireConnection(owner, expected);
      message = soundEnvelope(visual, uploaded, stream, Math.max(1, Math.ceil(durationMs / 1000)));
      log('Áudio enviado; envelope sonoro e sidecar conferidos.');
    } else message = encodeProto('Message', { stickerMessage: { ...visual, width: 512, height: 512, mimetype: 'image/webp', isAnimated: true } });
    requireConnection(owner, expected);
    const receipt = await client.relayMessageBytes(jid, message);
    requireConnection(owner, expected);
    log('Figurinha enviada pelo transporte direto.', { hasAudio: !!audio });
    return { id: typeof receipt === 'string' ? receipt : String(receipt ?? ''), recipient, transportAccepted: true, hasAudio: !!audio, stages: { webpUpload: true, audioUpload: !!audio, relay: true } };
  } finally { sending = false; }
}

scope.onmessage = async ({ data: request }: MessageEvent<RpcRequest>) => {
  try {
    let data: unknown;
    const args = (request.data ?? {}) as Record<string, unknown>;
    switch (request.command) {
      case 'probe': data = await probe(); break;
      case 'connect': data = await connect(args.restoreAfterNavigation === true); break;
      case 'disconnect': data = await disconnect(); break;
      case 'logout': data = await disconnect(true); break;
      case 'recipients': data = await listRecipients(args.refresh === true); break;
      case 'pairingCode': data = await requestCode(args.phone); break;
      case 'send': data = await sendAsset(args); break;
      case 'autoConnect': update({ autoConnect: args.enabled === true }); data = state; break;
      case 'refreshState':
        {const client=socket?.waClient as WasmWhatsAppClient|undefined;if(client){const phase=client.reachability();log('Aba retomada; estado atual do transporte consultado.',{phase},'debug');}}
        update({});data=state;break;
      default: throw new Error('Operação WhatsApp desconhecida.');
    }
    scope.postMessage({ type: 'result', id: request.id, ok: true, data });
  } catch (error) {
    const message = safeError(error, secrets);
    log('Não consegui concluir a operação WhatsApp.', { operation: request.command, error: message }, 'error');
    scope.postMessage({ type: 'result', id: request.id, ok: false, error: message });
  }
};
