// SPDX-License-Identifier: MPL-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createCipheriv, createHash, createHmac } from 'node:crypto';
import { initSync, decodeProto, encodeProto } from '@oxidezap/whatsapp-rust-bridge/host';
import { getMediaKeys } from '@oxidezap/baileyrs/host';
import { sidecar, soundEnvelope } from '../sound.ts';
initSync({ module: readFileSync(new URL(import.meta.resolve('@oxidezap/whatsapp-rust-bridge/wasm'))) });

test('o módulo sonoro da aplicação conserva a criptografia e o envelope usados na prova real', async () => {
  const mediaKey = Uint8Array.from({ length: 32 }, (_, index) => index + 1);
  const { iv, cipherKey, macKey } = await getMediaKeys(mediaKey, 'audio');
  for (const length of [17, 65536, 65553, 131101]) {
    const audio = Uint8Array.from({ length }, (_, index) => index % 251);
    const cipher = createCipheriv('aes-256-cbc', cipherKey, iv);
    const encrypted = Buffer.concat([cipher.update(audio), cipher.final()]);
    const mac = createHmac('sha256', macKey).update(iv).update(encrypted).digest().subarray(0, 10);
    const fileEncSha256 = createHash('sha256').update(encrypted).update(mac).digest();
    const expected = [];
    for (let offset = 0; offset < encrypted.length; offset += 65536)
      expected.push(createHmac('sha256', macKey).update(offset === 0 ? iv : encrypted.subarray(offset - 16, offset)).update(encrypted.subarray(offset, offset + 65536)).digest().subarray(0, 10));
    const stream = await sidecar(audio, { mediaKey, fileEncSha256 });
    assert.deepEqual(Buffer.from(stream), Buffer.concat(expected));
    const upload = { url: 'https://mmg.whatsapp.net/synthetic', directPath: '/synthetic', mediaKey, fileEncSha256, fileSha256: new Uint8Array(32), fileLength: length };
    const decoded = decodeProto('Message', soundEnvelope(upload, upload, stream, 3));
    const roundtrip = decodeProto('Message', encodeProto('Message', decoded));
    assert.deepEqual(roundtrip.audioStickerMessage.message.stickerMessage.audioMessage.streamingSidecar, stream);
    assert.equal(roundtrip.audioStickerMessage.message.stickerMessage.audioMessage.seconds, 3);
  }
});
