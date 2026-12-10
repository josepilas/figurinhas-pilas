// SPDX-License-Identifier: MPL-2.0
/** Operações binárias explícitas de RIFF/TIFF/OGG, sem Buffer ou APIs Node. */
const encoder = new TextEncoder(), decoder = new TextDecoder();
export function bytes(value: string | ArrayLike<number> | ArrayBuffer, _encoding?: string): Uint8Array {
  return typeof value === 'string' ? encoder.encode(value) : value instanceof ArrayBuffer ? new Uint8Array(value.slice(0)) : Uint8Array.from(value);
}
export function concat(parts: readonly Uint8Array[]): Uint8Array {
  const output = new Uint8Array(parts.reduce((sum, part) => sum + part.byteLength, 0));
  let at = 0;
  for (const part of parts) { output.set(part, at); at += part.byteLength; }
  return output;
}
export function readUint(data: Uint8Array, at: number, size: number): number {
  if (!Number.isSafeInteger(at) || at < 0 || at + size > data.length) throw new Error('Bloco binário incompleto.');
  let value = 0;
  for (let byte = 0; byte < size; byte++) value += data[at + byte] * 2 ** (byte * 8);
  return value;
}
export function writeUint(data: Uint8Array, value: number, at: number, size: number): void {
  if (!Number.isSafeInteger(at) || at < 0 || at + size > data.length || !Number.isSafeInteger(value) || value < 0 || value >= 2 ** (size * 8)) throw new Error('Valor binário inválido.');
  for (let byte = 0; byte < size; byte++) data[at + byte] = Math.floor(value / 2 ** (byte * 8)) & 255;
}
export function readBigUint(data: Uint8Array, at: number): bigint { return new DataView(data.buffer, data.byteOffset, data.byteLength).getBigUint64(at, true); }
export function decode(data: Uint8Array, _encoding = 'utf8', start = 0, end = data.length): string { return decoder.decode(data.subarray(start, end)); }
export function writeAscii(data: Uint8Array, text: string, at = 0, _encoding?: string): void { data.set(encoder.encode(text), at); }
export function indexOfAscii(data: Uint8Array, text: string, start = 0, _encoding?: string): number {
  const needle = encoder.encode(text);
  for (let at = start; at + needle.length <= data.length; at++) if (needle.every((value, index) => data[at + index] === value)) return at;
  return -1;
}
export const randomUUID = (): string => crypto.randomUUID();
