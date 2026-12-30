import {recordPhotoIds} from './store.js';
// Local-only, lossless archive. No image decoding, re-encoding or network requests.
const MAGIC=new TextEncoder().encode('DOGCARE-BACKUP1\n');
const BASE=MAGIC.length+4+32,MAX_HEADER=16*1024*1024;
const encode=value=>new TextEncoder().encode(JSON.stringify(value));
const hash=async blob=>new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer()));
const hex=bytes=>Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
const fail=text=>{throw Error(text);};
const object=value=>value&&typeof value==='object'&&!Array.isArray(value);
const validId=id=>typeof id==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,255}$/.test(id);
const VALID_TYPES=new Set(['entry','exit','care','arrival_items','checkout_items']);
function validateReferences(records,photos){
 const ids=new Set(photos.map(p=>p.id));
 if(ids.size!==photos.length||new Set(records.map(r=>r.id)).size!==records.length)fail('备份中有重复编号');
 for(const p of photos)if(!object(p)||!validId(p.id))fail('照片编号无效');
 for(const r of records){
  if(!object(r)||!validId(r.id)||typeof r.dog!=='string'||!VALID_TYPES.has(r.type)||(r.photos&&(!object(r.photos)||Object.keys(r.photos).some(key=>!validId(key))))||(r.originals&&!Array.isArray(r.originals)))fail('检查记录格式无效');
  const refs=recordPhotoIds(r);
  for(const id of refs)if(!ids.has(id))fail('有记录缺少原图，已停止迁移，请保留旧站并检查');
 }
}
export async function snapshot(db){
 return new Promise((resolve,reject)=>{
  const tx=db.transaction(['records','photos'],'readonly'),r=tx.objectStore('records').getAll(),p=tx.objectStore('photos').getAll();
  tx.oncomplete=()=>resolve({records:r.result,photos:p.result});
  tx.onabort=()=>reject(tx.error||Error('读取本机档案失败'));tx.onerror=()=>{};
 });
}
export async function createBackup(data,{origin='',progress=()=>{}}={}){
 validateReferences(data.records,data.photos);
 const chunks=[],photos=[];let offset=0;
 async function part(blob){
  if(!(blob instanceof Blob))fail('照片文件无法读取，已停止备份');
  const descriptor={offset,size:blob.size,type:blob.type,sha256:hex(await hash(blob))};
  chunks.push(blob);offset+=blob.size;return descriptor;
 }
 for(let i=0;i<data.photos.length;i++){
  const {blob,preview,...meta}=data.photos[i];
  if(!blob?.size)fail('存在空的原图文件，已停止备份');
  photos.push({meta,original:await part(blob),preview:preview?await part(preview):null});
  progress(`正在校验原图 ${i+1} / ${data.photos.length}`);
 }
 const manifest={format:'dog-care-backup',version:1,appVersion:'2.0',createdAt:new Date().toISOString(),origin,records:data.records,photos};
 const bytes=encode(manifest);if(bytes.length>MAX_HEADER)fail('档案目录过大，请保留旧站并联系维护人员');
 const length=new Uint8Array(4);new DataView(length.buffer).setUint32(0,bytes.length,true);
 const blob=new Blob([MAGIC,length,await hash(new Blob([bytes])),bytes,...chunks],{type:'application/octet-stream'});
 return {blob,records:data.records.length,photos:photos.length};
}
export async function inspectBackup(file,progress=()=>{}){
 if(!(file instanceof Blob)||file.size<BASE)fail('不是完整的犬只护理备份文件');
 const head=new Uint8Array(await file.slice(0,BASE).arrayBuffer());
 if(!MAGIC.every((b,i)=>head[i]===b))fail('备份格式无法识别');
 const size=new DataView(head.buffer).getUint32(MAGIC.length,true);
 if(!size||size>MAX_HEADER||BASE+size>file.size)fail('备份目录损坏或文件不完整');
 const header=file.slice(BASE,BASE+size);
 if(hex(await hash(header))!==hex(head.slice(MAGIC.length+4)))fail('备份目录校验失败，未导入任何内容');
 let manifest;try{manifest=JSON.parse(await header.text());}catch{fail('无法读取备份目录');}
 if(manifest.format!=='dog-care-backup'||manifest.version!==1||!Array.isArray(manifest.records)||!Array.isArray(manifest.photos))fail('备份版本不支持');
 let offset=0;const photos=[];
 async function part(desc){
  if(!object(desc)||!Number.isSafeInteger(desc.size)||desc.size<0||desc.offset!==offset||typeof desc.type!=='string'||!/^[a-f0-9]{64}$/.test(desc.sha256))fail('照片目录无效');
  const start=BASE+size+offset;offset+=desc.size;
  if(start+desc.size>file.size)fail('备份文件不完整，未导入任何内容');
  const blob=file.slice(start,start+desc.size,desc.type);
  if(hex(await hash(blob))!==desc.sha256)fail('照片校验失败，未导入任何内容，请重新从旧站导出');
  return blob;
 }
 for(let i=0;i<manifest.photos.length;i++){
  const p=manifest.photos[i];if(!object(p.meta)||!validId(p.meta.id)||!p.original?.size)fail('照片记录无效');
  const photo={...p.meta,blob:await part(p.original)};
  if(p.preview)photo.preview=await part(p.preview);
  photos.push(photo);progress(`正在校验备份照片 ${i+1} / ${manifest.photos.length}`);
 }
 if(BASE+size+offset!==file.size)fail('备份文件长度校验失败');
 validateReferences(manifest.records,photos);
 return {manifest,records:manifest.records,photos,file};
}
export async function importBackup(db,checked,progress=()=>{}){
 // add(), never put(): any ID conflict or quota failure rolls back the whole archive.
 validateReferences(checked.records,checked.photos);
 await new Promise((resolve,reject)=>{
  const tx=db.transaction(['records','photos'],'readwrite');
  for(const r of checked.records)tx.objectStore('records').add(r);
  for(const p of checked.photos)tx.objectStore('photos').add(p);
  tx.oncomplete=resolve;tx.onerror=()=>{};
  tx.onabort=()=>reject(tx.error?.name==='ConstraintError'?Error('本机已有相同编号的档案或照片，未覆盖、未新增任何内容。可能已导入过，请先核对本机记录。'):tx.error||Error('导入未完成，本次新增内容已全部撤回'));
 });
 // Read back and hash the committed original bytes, as well as thumbnails.
 const saved=await snapshot(db),recordMap=new Map(saved.records.map(r=>[r.id,r])),photoMap=new Map(saved.photos.map(p=>[p.id,p]));
 const stable=v=>JSON.stringify(v,(_,x)=>object(x)?Object.fromEntries(Object.keys(x).sort().map(k=>[k,x[k]])):x);
 for(const r of checked.records)if(stable(r)!==stable(recordMap.get(r.id)))fail('导入后记录核对失败，请保留备份和旧站');
 for(let i=0;i<checked.photos.length;i++){
  const expected=checked.manifest.photos[i],p=photoMap.get(expected.meta.id);
  if(!p?.blob||hex(await hash(p.blob))!==expected.original.sha256||(expected.preview&&(!p.preview||hex(await hash(p.preview))!==expected.preview.sha256)))fail('导入后照片核对失败，请保留备份和旧站');
  const {blob,preview,...meta}=p;
  if(stable(meta)!==stable(expected.meta))fail('导入后裁剪信息核对失败，请保留备份和旧站');
  progress(`已写入，正在读回校验 ${i+1} / ${checked.photos.length}`);
 }
 return {records:checked.records.length,photos:checked.photos.length};
}
