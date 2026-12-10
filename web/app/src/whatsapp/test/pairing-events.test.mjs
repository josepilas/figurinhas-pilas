// SPDX-License-Identifier: MPL-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { makeEventHandler } from '@oxidezap/baileyrs/lib/Socket/events-core.js';

// Drive the installed SDK's real bridge adapter and dispatcher. No client,
// transport, WASM initialization or account is needed for these control events.
function sdkEvents() {
  const ev = new EventEmitter(), updates = [], logs = [];
  ev.on('connection.update', update => updates.push(update));
  const logger = Object.fromEntries(['trace', 'debug', 'info', 'warn', 'error'].map(level => [
    level, (...args) => logs.push({ level, args })
  ]));
  const onEvent = makeEventHandler({
    ev,
    logger,
    fullConfig: {},
    reportUnexpectedError(error, context) { assert.fail(`${context}: ${error.message}`); }
  });
  return { onEvent, updates, logs };
}

for (const [forceManual, detail] of [[false, 'automatic'], [true, 'force_manual']]) {
  test(`SDK entrega renovação de código ${detail} somente pelo logger de eventos sem equivalente`, () => {
    const sdk = sdkEvents();
    sdk.onEvent({ type: 'pairing_code_refresh', data: { force_manual: forceManual } });

    assert.deepEqual(sdk.updates, [], 'o SDK não emite connection.update para invalidar o código');
    assert.deepEqual(sdk.logs, [{
      level: 'trace',
      args: [
        { bridgeType: 'pairing_code_refresh', detail },
        'bridge event acknowledged (no Baileys equivalent)'
      ]
    }], 'a renovação oculta precisa continuar chegando ao observador seguro do Worker');
  });
}

test('SDK informa recusa de pareamento no logger e limpa o QR com connecting sem encerrar o socket', () => {
  const sdk = sdkEvents();
  sdk.onEvent({
    type: 'pairing_code_error',
    data: { error: 'synthetic pairing rejection', rejection: 429, backoff: 30 }
  });

  assert.deepEqual(sdk.updates, [{
    connection: 'connecting', qr: undefined, receivedPendingNotifications: false
  }]);
  assert.deepEqual(sdk.logs, [{
    level: 'error',
    args: [
      { err: 'synthetic pairing rejection', rejection: 429, backoff: 30 },
      'pairing failed; the engine will retry'
    ]
  }]);
});

test('SDK usa o mesmo campo qr para código de oito caracteres e QR completo', () => {
  const sdk = sdkEvents();
  const code = 'TEST1234';
  const qr = 'test-only-ref,test-only-noise,test-only-identity,test-only-adv';
  sdk.onEvent({ type: 'qr', data: { code: qr } });
  sdk.onEvent({ type: 'pairing_code', data: { code, timeout: { secs: 150, nanos: 0 } } });

  assert.deepEqual(sdk.updates, [{ qr }, { qr: code }],
    'o Worker precisa distinguir os conteúdos; o SDK não conserva o tipo nem o prazo restante');
  assert.deepEqual(sdk.logs, []);
});
