// SPDX-License-Identifier: MPL-2.0
/** ZIP sem recompressão: WebP/Opus já comprimidos, sem dependência ou servidor. */
type Entry = {name:string;blob:Blob};
const table=Uint32Array.from({length:256},(_,value)=>{
  for(let bit=0;bit<8;bit++)value=value&1?0xedb88320^(value>>>1):value>>>1;
  return value>>>0;
});
function crc32(bytes:Uint8Array){let crc=0xffffffff;for(const byte of bytes)crc=table[(crc^byte)&255]^(crc>>>8);return(crc^0xffffffff)>>>0;}
export async function libraryZip(entries:Entry[]):Promise<Blob>{
  if(entries.length>65535)throw new Error('Esta biblioteca excede o limite do formato ZIP. Baixe em partes menores.');
  const parts:BlobPart[]=[],directory:BlobPart[]=[];let offset=0,directoryLength=0;
  for(const entry of entries){
    const name=new TextEncoder().encode(entry.name),bytes=new Uint8Array(await entry.blob.arrayBuffer());
    if(offset+bytes.length+name.length+30>0xffffffff)throw new Error('A biblioteca excede 4 GB. Baixe em partes menores.');
    const crc=crc32(bytes),header=new Uint8Array(30+name.length),view=new DataView(header.buffer);
    view.setUint32(0,0x04034b50,true);view.setUint16(4,20,true);view.setUint16(6,0x800,true);
    view.setUint32(14,crc,true);view.setUint32(18,bytes.length,true);view.setUint32(22,bytes.length,true);view.setUint16(26,name.length,true);header.set(name,30);
    parts.push(header.buffer,bytes.buffer);
    const central=new Uint8Array(46+name.length),cv=new DataView(central.buffer);
    cv.setUint32(0,0x02014b50,true);cv.setUint16(4,20,true);cv.setUint16(6,20,true);cv.setUint16(8,0x800,true);
    cv.setUint32(16,crc,true);cv.setUint32(20,bytes.length,true);cv.setUint32(24,bytes.length,true);cv.setUint16(28,name.length,true);cv.setUint32(42,offset,true);central.set(name,46);
    directory.push(central.buffer);directoryLength+=central.length;offset+=header.length+bytes.length;
  }
  const end=new Uint8Array(22),ev=new DataView(end.buffer);ev.setUint32(0,0x06054b50,true);ev.setUint16(8,entries.length,true);ev.setUint16(10,entries.length,true);ev.setUint32(12,directoryLength,true);ev.setUint32(16,offset,true);
  return new Blob([...parts,...directory,end.buffer],{type:'application/zip'});
}
export function downloadBlob(blob:Blob,name:string){
  const url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download=name;link.hidden=true;document.body.append(link);link.click();link.remove();
  setTimeout(()=>URL.revokeObjectURL(url),60000);
}
