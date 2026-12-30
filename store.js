let connection;
export const TRASH_RETENTION_MS=30*24*60*60*1000;

export function openDB(){return connection ||=new Promise((resolve,reject)=>{const q=indexedDB.open('dog-care-collage-v1',1);q.onupgradeneeded=()=>{q.result.createObjectStore('records',{keyPath:'id'});q.result.createObjectStore('photos',{keyPath:'id'});};q.onsuccess=()=>{q.result.onversionchange=()=>{q.result.close();connection=null;};resolve(q.result);};q.onerror=()=>{connection=null;reject(q.error);};q.onblocked=()=>{connection=null;reject(Error('请关闭其他打开本网站的页面后重试'));};});}
export async function read(store,id){const db=await openDB();return new Promise((resolve,reject)=>{const q=db.transaction(store).objectStore(store).get(id);q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error);});}
export async function allRecordsRaw(){const db=await openDB();return new Promise((resolve,reject)=>{const q=db.transaction('records').objectStore('records').getAll();q.onsuccess=()=>resolve(q.result.sort((a,b)=>b.updatedAt-a.updatedAt));q.onerror=()=>reject(q.error);});}
export async function allRecords(){const list=await allRecordsRaw();return list.filter(r=>!r.deletedAt);}
export async function trashedRecords(){const list=await allRecordsRaw();return list.filter(r=>!!r.deletedAt).sort((a,b)=>b.deletedAt-a.deletedAt);}
export async function commit(record,photo){const db=await openDB();return new Promise((resolve,reject)=>{const tx=db.transaction(photo?['records','photos']:['records'],'readwrite');tx.objectStore('records').put(record);if(photo)tx.objectStore('photos').put(photo);tx.oncomplete=()=>resolve();tx.onabort=()=>reject(tx.error||Error('保存中断'));tx.onerror=()=>{};});}
export async function savePhoto(photo){const db=await openDB();return new Promise((resolve,reject)=>{const tx=db.transaction('photos','readwrite');tx.objectStore('photos').put(photo);tx.oncomplete=()=>resolve();tx.onabort=()=>reject(tx.error||Error('保存照片失败'));tx.onerror=()=>{};});}
export async function updatePhoto(photo){return savePhoto(photo);}

function collectItemPhotoIds(list,out){
 if(!Array.isArray(list))return;
 for(const item of list){
  if(!item||typeof item!=='object')continue;
  for(const arr of [item.photos,item.arrivalPhotos,item.checkoutPhotos]){
   if(!Array.isArray(arr))continue;
   for(const p of arr){
    const id=typeof p==='string'?p:(p?.photoId||p?.id);
    if(id)out.push(id);
   }
  }
 }
}

export function recordPhotoIds(record){
 const ids=[
  ...Object.values(record?.photos||{}),
  ...(Array.isArray(record?.originals)?record.originals:[]).map(p=>p&&typeof p==='object'?p.id:p)
 ];
 collectItemPhotoIds(record?.items,ids);
 collectItemPhotoIds(record?.snapshotItems,ids);
 collectItemPhotoIds(record?.addedItems,ids);
 if(Array.isArray(record?.versions)){
  for(const ver of record.versions){
   collectItemPhotoIds(ver?.snapshotItems,ids);
   collectItemPhotoIds(ver?.addedItems,ids);
  }
 }
 return new Set(ids.filter(id=>(typeof id==='string'&&id.length>0)||typeof id==='number'));
}

export function deletionPlan(records,id){
 const record=records.find(r=>r.id===id);if(!record)return null;
 const candidates=recordPhotoIds(record),usedElsewhere=new Set();
 for(const other of records)if(other.id!==id)for(const photo of recordPhotoIds(other))usedElsewhere.add(photo);
 return {record,remove:[...candidates].filter(p=>!usedElsewhere.has(p)),retain:[...candidates].filter(p=>usedElsewhere.has(p))};
}

export async function moveToTrash(id){
 const record=await read('records',id);
 if(!record)return {trashed:false};
 record.deletedAt=Date.now();
 await commit(record);
 return {trashed:true,record};
}

export async function restoreFromTrash(id){
 const record=await read('records',id);
 if(!record)return {restored:false};
 delete record.deletedAt;
 record.updatedAt=Date.now();
 await commit(record);
 return {restored:true,record};
}

export function deleteRecordFromDB(db,id){
 return new Promise((resolve,reject)=>{
  const tx=db.transaction(['records','photos'],'readwrite'),recordStore=tx.objectStore('records'),photoStore=tx.objectStore('photos');
  let cause,outcome={deleted:false,photosDeleted:0,photosRetained:0};
  const abort=e=>{cause=e;try{tx.abort();}catch{}};
  tx.oncomplete=()=>resolve(outcome);tx.onabort=()=>reject(cause||tx.error||Error('删除未完成，已撤回本次操作'));tx.onerror=()=>{};
  const request=recordStore.getAll();request.onsuccess=()=>{
   try{
    const plan=deletionPlan(request.result,id);if(!plan)return;
    outcome.deleted=true;outcome.photosRetained=plan.retain.length;recordStore.delete(id);
    for(const photoId of plan.remove){const q=photoStore.get(photoId);q.onsuccess=()=>{try{if(q.result!==undefined){photoStore.delete(photoId);outcome.photosDeleted++;}}catch(e){abort(e);}};}
   }catch(e){abort(e);}
  };
 });
}

export async function deleteRecord(id){return deleteRecordFromDB(await openDB(),id);}

export async function purgeExpiredTrash(now=Date.now()){
 const trashed=await trashedRecords();
 let purged=0;
 for(const rec of trashed){
  if(now-(rec.deletedAt||0)>=TRASH_RETENTION_MS){
   await deleteRecord(rec.id);
   purged++;
  }
 }
 return purged;
}
