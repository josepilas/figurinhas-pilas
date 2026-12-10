// SPDX-License-Identifier: MPL-2.0 AND MIT
// Port do núcleo original: algoritmos e limites preservados; I/O virtual e bytes de navegador.
import {bytes,concat,readUint,writeUint,readBigUint,decode,writeAscii,indexOfAscii,randomUUID} from './binary';
export type StickerMetadata = {
    packName: string;
    publisher?: string;
    emojis?: string[];
};
function chunk(type: string, payload: Uint8Array): Uint8Array {
    const header = new Uint8Array(8);
    writeAscii(header, type, 0, 'ascii');
    writeUint(header, payload.length, 4, 4);
    return concat([header, payload, payload.length % 2 ? new Uint8Array(1) : new Uint8Array(0)]);
}
/**
 * Grava nome do pacote e autor no bloco EXIF do WebP, no formato que o WhatsApp lê
 * (um JSON dentro de um TIFF mínimo, na tag 0x5741). É o texto mostrado ao tocar na figurinha.
 */
export function addStickerMetadata(webp: Uint8Array, meta: StickerMetadata): Uint8Array {
    const info = inspectWebp(webp);
    const json = bytes(JSON.stringify({
        'sticker-pack-id': randomUUID(),
        'sticker-pack-name': meta.packName,
        'sticker-pack-publisher': meta.publisher ?? '',
        emojis: meta.emojis ?? [''],
    }), 'utf8');
    // TIFF little-endian com um único campo: tag 0x5741, tipo UNDEFINED, valor no offset 22.
    const tiff = bytes([0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00, 0x01, 0x00, 0x41, 0x57, 0x07, 0x00,
        0x00, 0x00, 0x00, 0x00, 0x16, 0x00, 0x00, 0x00]);
    writeUint(tiff, json.length, 14, 4);
    const exif = chunk('EXIF', concat([tiff, json]));
    const chunks: Uint8Array[] = [];
    let offset = 12, hasVp8x = false, hasAlpha = false;
    while (offset < webp.length) {
        const type = decode(webp, 'ascii', offset, offset + 4), size = readUint(webp, offset + 4, 4);
        const end = offset + 8 + size + (size % 2);
        if (type === 'ALPH' || type === 'VP8L')
            hasAlpha = true;
        if (type !== 'EXIF')
            chunks.push(bytes(webp.subarray(offset, end)));
        if (type === 'VP8X')
            hasVp8x = true;
        offset = end;
    }
    if (!hasVp8x) {
        // WebP simples não tem cabeçalho estendido; cria um para poder anunciar o EXIF.
        const vp8x = new Uint8Array(10);
        vp8x[0] = hasAlpha ? 0x10 : 0;
        writeUint(vp8x, info.width - 1, 4, 3);
        writeUint(vp8x, info.height - 1, 7, 3);
        chunks.unshift(chunk('VP8X', vp8x));
    }
    chunks[0]![8] = chunks[0]![8]! | 0x08; // VP8X: flag "tem EXIF"
    const body = concat([bytes('WEBP', 'ascii'), ...chunks, exif]);
    const riff = new Uint8Array(8);
    writeAscii(riff, 'RIFF', 0, 'ascii');
    writeUint(riff, body.length, 4, 4);
    return concat([riff, body]);
}
/** Lê de volta o JSON do EXIF (para testes e conferência). */
export function readStickerMetadata(webp: Uint8Array): Record<string, unknown> | undefined {
    const at = indexOfAscii(webp, 'EXIF', 12, 'ascii');
    if (at < 0)
        return undefined;
    const size = readUint(webp, at + 4, 4), payload = webp.subarray(at + 8, at + 8 + size);
    return JSON.parse(decode(payload.subarray(22, 22 + readUint(payload, 14, 4)), 'utf8'));
}
export type WebpInfo = {
    width: number;
    height: number;
    animated: boolean;
    frames: number;
    durationMs: number;
};
/** Lê os blocos RIFF de um WebP sem decodificar imagens. Lança erro se o arquivo estiver malformado. */
export function inspectWebp(data: Uint8Array): WebpInfo {
    if (data.length < 20 || decode(data, 'ascii', 0, 4) !== 'RIFF' || decode(data, 'ascii', 8, 12) !== 'WEBP')
        throw new Error('Não é um arquivo WebP.');
    if (readUint(data, 4, 4) + 8 !== data.length)
        throw new Error('Tamanho RIFF inconsistente.');
    let offset = 12, width = 0, height = 0, animated = false, frames = 0, durationMs = 0;
    while (offset + 8 <= data.length) {
        const type = decode(data, 'ascii', offset, offset + 4);
        const size = readUint(data, offset + 4, 4);
        const body = offset + 8;
        if (body + size > data.length)
            throw new Error('Bloco WebP truncado.');
        if (type === 'VP8X') {
            animated = (data[body]! & 0x02) !== 0;
            width = readUint(data, body + 4, 3) + 1;
            height = readUint(data, body + 7, 3) + 1;
        }
        else if (type === 'ANMF') {
            frames++;
            durationMs += readUint(data, body + 12, 3);
        }
        else if ((type === 'VP8 ' || type === 'VP8L') && !width) {
            // WebP simples sem VP8X: a dimensão fica dentro do bitstream.
            if (type === 'VP8L') {
                const bits = readUint(data, body + 1, 4);
                width = (bits & 0x3fff) + 1;
                height = ((bits >> 14) & 0x3fff) + 1;
            }
            else {
                width = readUint(data, body + 6, 2) & 0x3fff;
                height = readUint(data, body + 8, 2) & 0x3fff;
            }
            frames = 1;
        }
        offset = body + size + (size % 2);
    }
    if (offset !== data.length)
        throw new Error('Final do WebP inconsistente.');
    if (!animated && !frames)
        frames = 1;
    return { width, height, animated, frames, durationMs };
}
