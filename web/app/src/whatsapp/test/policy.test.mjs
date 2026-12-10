// SPDX-License-Identifier: MPL-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import { pairingPhone, pairingCode, assertGroupPermission, safeError } from '../policy.ts';

test('pareamento aceita número internacional formatado sem inventar DDI e código alfanumérico de oito caracteres', () => {
  assert.equal(pairingPhone('+55 (11) 99999-9999'), '5511999999999');
  assert.equal(pairingCode('abcd-1234'), 'ABCD1234');
  for (const phone of ['', 'abc5511999999999', '001234567890', '1', '+99999999999999999', null]) assert.throws(() => pairingPhone(phone));
  for (const code of ['', '123456', '123456789', '<script>']) assert.throws(() => pairingCode(code));
});
test('permissão de grupo considera PN/LID, saída do grupo, comunidade e restrição de administradores', () => {
  const user = { id: '5511999999999:2@s.whatsapp.net', lid: '800000000000001:2@lid' };
  assert.doesNotThrow(() => assertGroupPermission({ participants: [{ id: '800000000000001@lid' }] }, user));
  assert.doesNotThrow(() => assertGroupPermission({ announce: true, participants: [{ phoneNumber: '5511999999999', admin: 'admin' }] }, user));
  assert.throws(() => assertGroupPermission({ participants: [] }, user), /participa/);
  assert.throws(() => assertGroupPermission({ isCommunity: true, participants: [{ id: user.id }] }, user), /disponível/);
  assert.throws(() => assertGroupPermission({ announce: true, participants: [{ id: user.id }] }, user), /administradores/);
});
test('diagnóstico remove QR, código, telefone, tokens e chaves sem esconder o erro operacional', () => {
  const qr = 'qrref,' + 'a'.repeat(32) + ',' + 'b'.repeat(32);
  const error = new Error(`HTTP 429 falhou; qr=${qr}; pairingCode=ABCD1234; phoneNumber=5511999999999; token=secret-value; key=` + 'x'.repeat(64));
  const message = safeError(error, [qr, 'ABCD1234']);
  for (const secret of [qr, 'ABCD1234', '5511999999999', 'secret-value', 'x'.repeat(64)]) assert.ok(!message.includes(secret));
  assert.match(message, /HTTP 429 falhou/);
});
