// SPDX-License-Identifier: MPL-2.0 AND MIT
// Port byte-identical to the validated PoC and src/sound-sticker.ts.
// Keep the bridge import in this application: WASM initialization is per module.
import { getMediaKeys } from '@oxidezap/baileyrs/host';
import { encodeProto, type UploadMediaResult } from '@oxidezap/whatsapp-rust-bridge/host';
const concat = (...parts: Uint8Array[]) => {
  const output = new Uint8Array(parts.reduce((size, part) => size + part.length, 0));
  let offset = 0;
  for (const part of parts) { output.set(part, offset); offset += part.length; }
  return output;
};
const bytes = (value: Uint8Array) => Uint8Array.from(value).buffer;
const varint = (number: number) => {
  const output = [];
  do { let byte = number % 128; number = Math.floor(number / 128); if (number) byte |= 128; output.push(byte); } while (number);
  return new Uint8Array(output);
};
const field = (number: number, payload: Uint8Array) => concat(varint(number * 8 + 2), varint(payload.length), payload);

export async function sidecar(audio: Uint8Array, upload: UploadMediaResult): Promise<Uint8Array> {
  const { iv, cipherKey, macKey } = await getMediaKeys(upload.mediaKey, 'audio');
  if (!macKey) throw new Error('Derivação de chaves de áudio incompleta.');
  const aes = await crypto.subtle.importKey('raw', bytes(cipherKey), 'AES-CBC', false, ['encrypt']);
  const encrypted = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-CBC', iv: bytes(iv) }, aes, bytes(audio)));
  const hmacKey = await crypto.subtle.importKey('raw', bytes(macKey), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const hmac = async (value: Uint8Array) => new Uint8Array(await crypto.subtle.sign('HMAC', hmacKey, bytes(value))).slice(0, 10);
  const mac = await hmac(concat(iv, encrypted));
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes(concat(encrypted, mac))));
  if (digest.length !== upload.fileEncSha256.length || digest.some((byte, index) => byte !== upload.fileEncSha256[index]))
    throw new Error('O áudio cifrado não corresponde ao upload.');
  const chunks = [];
  for (let offset = 0; offset < encrypted.length; offset += 65536)
    chunks.push(await hmac(concat(offset === 0 ? iv : encrypted.slice(offset - 16, offset), encrypted.slice(offset, offset + 65536))));
  return concat(...chunks);
}
export function soundEnvelope(sticker: UploadMediaResult, audio: UploadMediaResult, streamingSidecar: Uint8Array, seconds: number): Uint8Array {
  const visual = encodeProto('Message.StickerMessage', { ...sticker, width: 512, height: 512, isAnimated: true, mimetype: 'image/webp' });
  const sound = encodeProto('Message.AudioMessage', { ...audio, mimetype: 'audio/ogg; codecs=opus', seconds, streamingSidecar });
  return field(134, field(1, field(26, concat(visual, field(26, sound)))));
}
