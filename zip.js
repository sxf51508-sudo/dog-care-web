// ZIP STORE: retain every JPG byte, UTF-8 names, bounded CRC read buffers.
const table=Uint32Array.from({length:256},(_,n)=>{for(let k=0;k<8;k++)n=n&1?0xedb88320^(n>>>1):n>>>1;return n>>>0;});
export async function crc32(blob){let crc=0xffffffff;for(let start=0;start<blob.size;start+=1048576){const bytes=new Uint8Array(await blob.slice(start,start+1048576).arrayBuffer());for(const b of bytes)crc=table[(crc^b)&255]^(crc>>>8);}return (crc^0xffffffff)>>>0;}
const block=size=>{const bytes=new Uint8Array(size);return {bytes,v:new DataView(bytes.buffer)};};
export async function zipJpgs(files,progress=()=>{}){
 if(!files.length)throw Error('没有已生成的 JPG 可打包');
 if(files.length>65535)throw Error('单个 ZIP 文件数量超出格式上限，请分批导出');
 const chunks=[],central=[],names=new Set();let offset=0,centralSize=0;
 for(let i=0;i<files.length;i++){
  const {name,blob}=files[i],filename=new TextEncoder().encode(name);
  if(!blob?.size||blob.type!=='image/jpeg'||names.has(name)||/[\\/]/.test(name)||filename.length>65535)throw Error('JPG 文件或名称无效，未完成打包');
  names.add(name);if(offset+blob.size+filename.length+30>0xffffffff)throw Error('ZIP 超过 4GB，请分批导出');
  progress(`正在打包 ${i+1} / ${files.length}`);const crc=await crc32(blob),local=block(30),v=local.v;
  v.setUint32(0,0x04034b50,true);v.setUint16(4,20,true);v.setUint16(6,0x800,true);v.setUint16(12,33,true);v.setUint32(14,crc,true);v.setUint32(18,blob.size,true);v.setUint32(22,blob.size,true);v.setUint16(26,filename.length,true);
  chunks.push(local.bytes,filename,blob);
  const directory=block(46),d=directory.v;d.setUint32(0,0x02014b50,true);d.setUint16(4,20,true);d.setUint16(6,20,true);d.setUint16(8,0x800,true);d.setUint16(14,33,true);d.setUint32(16,crc,true);d.setUint32(20,blob.size,true);d.setUint32(24,blob.size,true);d.setUint16(28,filename.length,true);d.setUint32(42,offset,true);
  central.push(directory.bytes,filename);centralSize+=46+filename.length;offset+=30+filename.length+blob.size;
 }
 if(offset+centralSize+22>0xffffffff)throw Error('ZIP 超过 4GB，请分批导出');
 const end=block(22),e=end.v;e.setUint32(0,0x06054b50,true);e.setUint16(8,files.length,true);e.setUint16(10,files.length,true);e.setUint32(12,centralSize,true);e.setUint32(16,offset,true);
 return new Blob([...chunks,...central,end.bytes],{type:'application/zip'});
}
