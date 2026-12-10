// SPDX-License-Identifier: MPL-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import {libraryZip} from '../src/export-library.ts';
test('biblioteca ZIP preserva bytes, nomes UTF-8 e diretório central sem sessão',async()=>{
  const files=[{name:'figurinha-ação.webp',blob:new Blob([new Uint8Array([0,255,42,13,10])])},{name:'figurinha-ação.ogg',blob:new Blob(['audio-sintetico'])}];
  const zip=new Uint8Array(await(await libraryZip(files)).arrayBuffer()),view=new DataView(zip.buffer);
  const central=view.getUint32(zip.length-6,true);assert.equal(view.getUint32(central,true),0x02014b50);
  let at=0;for(const file of files){assert.equal(view.getUint32(at,true),0x04034b50);const length=view.getUint32(at+18,true),nameSize=view.getUint16(at+26,true);assert.equal(new TextDecoder().decode(zip.subarray(at+30,at+30+nameSize)),file.name);assert.deepEqual(zip.slice(at+30+nameSize,at+30+nameSize+length),new Uint8Array(await file.blob.arrayBuffer()));at+=30+nameSize+length;}
  assert.equal(at,central);assert.equal(view.getUint16(zip.length-14,true),2);
});
