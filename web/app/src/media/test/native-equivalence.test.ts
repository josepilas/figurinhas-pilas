// SPDX-License-Identifier: MPL-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {inspectWebp as nativeInspect,readStickerMetadata as nativeMetadata} from '../../../../../src/webp.js';
import {fitWebpTimeline as nativeTimeline} from '../../../../../src/webp-timeline.js';
import {oggOpusDurationMs as nativeAudioDuration} from '../../../../../src/import-pair.js';
import {inspectWebp,readStickerMetadata,addStickerMetadata} from '../webp.js';
import {fitWebpTimeline} from '../webp-timeline.js';
import {oggOpusDurationMs} from '../import-pair.js';
const sample=await readFile(new URL('../../../../poc-whatsapp/public/samples/pilas-teste.webp',import.meta.url));
const audio=await readFile(new URL('../../../../poc-whatsapp/public/samples/pilas-teste.ogg',import.meta.url));
test('porta Uint8 preserva parser WebP e duração audível Opus do núcleo nativo',()=>{
  assert.deepEqual(inspectWebp(new Uint8Array(sample)),nativeInspect(sample));
  assert.equal(oggOpusDurationMs(new Uint8Array(audio)),nativeAudioDuration(audio));
  assert.equal(oggOpusDurationMs(new Uint8Array(audio)),3000);
});
test('corte/repetição preservam bytes e decisões exatamente como a versão nativa',()=>{
  for(const milliseconds of [1000,1999,2000,3000,3001,4500,6000]){
    const browser=fitWebpTimeline(new Uint8Array(sample),milliseconds),native=nativeTimeline(sample,milliseconds);
    assert.deepEqual(Buffer.from(browser.sticker),native.sticker,`duração ${milliseconds}`);
    assert.equal(browser.adjustment,native.adjustment);assert.equal(browser.timingAdjusted,native.timingAdjusted);assert.equal(browser.bytePreserved,native.bytePreserved);
  }
});
test('EXIF browser é legível no parser nativo e preserva quadros e autor Unicode',()=>{
  const result=addStickerMetadata(new Uint8Array(sample),{packName:'Pilas 🦜',publisher:'José Pilas'});
  assert.deepEqual(inspectWebp(result),nativeInspect(sample));
  assert.deepEqual(readStickerMetadata(result),nativeMetadata(Buffer.from(result)));
  assert.equal(readStickerMetadata(result)?.['sticker-pack-name'],'Pilas 🦜');
  assert.equal(readStickerMetadata(result)?.['sticker-pack-publisher'],'José Pilas');
});
