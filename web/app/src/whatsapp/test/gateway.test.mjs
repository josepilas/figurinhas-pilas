// SPDX-License-Identifier: MPL-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import { BrowserWhatsAppGateway } from '../index.ts';

test('gateway conserva conta/destino e cancela leitura quando a conexão muda; limpar protege outra aba', async () => {
  const saved = new Map(), commands = [], workers = [];
  let lockAvailable = true, deleted = 0;
  globalThis.localStorage = { getItem: key => saved.get(key) ?? null, setItem: (key, value) => saved.set(key, value), removeItem: key => saved.delete(key) };
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { locks: { request: async (_name, _options, callback) => callback(lockAvailable ? {} : null) } } });
  globalThis.indexedDB = { deleteDatabase() { deleted++; const request = {}; queueMicrotask(() => request.onsuccess?.()); return request; } };
  class FakeWorker {
    constructor() { this.terminated = false; workers.push(this); }
    terminate() { this.terminated = true; }
    event(event) { this.onmessage?.({ data: event }); }
    postMessage(request) {
      commands.push(request);
      queueMicrotask(() => {
        let data;
        if (request.command === 'probe') data = { state: 'offline', hasSession: deleted === 0, autoConnect: true };
        if (request.command === 'autoConnect') { data = { state: 'offline', hasSession: deleted === 0, autoConnect: request.data.enabled }; this.event({ type: 'status', status: data }); }
        if (request.command === 'connect') { data = { state: 'connected', hasSession: true, autoConnect: true, me: { phone: '5511999999999' } }; this.event({ type: 'status', status: data }); }
        if (request.command === 'disconnect') { data = { state: 'offline', hasSession: true, autoConnect: true }; this.event({ type: 'status', status: data }); }
        if (request.command === 'pairingCode') data = 'ABCD1234';
        if (request.command === 'send') data = { id: 'synthetic-receipt', transportAccepted: true };
        this.event({ type: 'result', id: request.id, ok: true, data });
      });
    }
  }
  globalThis.Worker = FakeWorker;
  const offline = new BrowserWhatsAppGateway({ autoConnect: false });
  await offline.ready;
  assert.equal(offline.statusSnapshot().autoConnect, false);
  assert.equal(commands.filter(command => command.command === 'connect').length, 0, 'configuração explícita false deve prevalecer sobre probe e storage');
  offline.dispose();
  workers.length = 0;
  commands.length = 0;
  const gateway = new BrowserWhatsAppGateway({ autoConnect: true });
  await gateway.ready;
  assert.equal(gateway.statusSnapshot().state, 'connected');
  assert.equal(commands.filter(command => command.command === 'connect')[0].data.restoreAfterNavigation, true);
  let finishRead;
  const blob = new Blob(['test']);
  blob.arrayBuffer = () => new Promise(resolve => { finishRead = resolve; });
  const sending = gateway.sendAsset('self', { webp: blob, durationMs: 3000 });
  await new Promise(resolve => setImmediate(resolve));
  workers[0].event({ type: 'status', status: { state: 'offline', hasSession: true, autoConnect: true } });
  workers[0].event({ type: 'status', status: { state: 'connected', hasSession: true, autoConnect: true, me: { phone: '5521888888888' } } });
  finishRead(new ArrayBuffer(4));
  await assert.rejects(sending, error => error.name === 'AbortError');
  assert.equal(commands.filter(command => command.command === 'send').length, 0);
  lockAvailable = false;
  await assert.rejects(gateway.clearLocalSession(), /outra aba/);
  assert.equal(deleted, 0, 'a sessão usada por outra aba não deve ser apagada');
  assert.equal(workers.length, 2, 'a falha de limpeza precisa deixar o gateway utilizável');
  lockAvailable = true;
  await gateway.clearLocalSession();
  assert.equal(deleted, 1);
  assert.equal(gateway.statusSnapshot().state, 'offline');
  assert.equal(gateway.statusSnapshot().hasSession, false);
  gateway.dispose();
});
