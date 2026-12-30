import {decode,thumbnail} from './imaging.js';
import {fileName} from './batch.js';
import {zipJpgs} from './zip.js';
import {read,commit,savePhoto,updatePhoto} from './store.js';
import {localDate,itemsError,itemsPlan,generateItems,makeArrivalItemsRecord,flattenArrivalItemsPhotos} from './items-core.js';

export function createItemsPage({main,home,openCropPhoto,showOriginal,setBusy,toast,onSaved}){
 let record=null,urls=[],resultURLs=[],files=[],running=false,stop=false,active=false,writeQueue=Promise.resolve();
 const $=s=>main.querySelector(s);
 const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

 function cleanup(){urls.forEach(URL.revokeObjectURL);urls=[];resultURLs.forEach(URL.revokeObjectURL);resultURLs=[];files=[];}
 function url(blob,result=false){const u=URL.createObjectURL(blob);(result?resultURLs:urls).push(u);return u;}
 function invalidate(){resultURLs.forEach(URL.revokeObjectURL);resultURLs=[];files=[];const result=$('#items-result');if(result)result.replaceChildren();}

 async function persist(){
  if(!record)return true;
  const snap=structuredClone(record);
  snap.updatedAt=Date.now();
  record.updatedAt=snap.updatedAt;
  const work=writeQueue.then(()=>commit(snap));
  writeQueue=work.catch(()=>{});
  try{
   await work;
   const el=$('#items-save-state');
   if(el)el.textContent='已自动保存';
   onSaved?.();
   return true;
  }catch(e){
   toast(e?.message||'保存失败，请重试');
   return false;
  }
 }

 const input=(itemId,camera)=>`<label class="input-button">${camera?'拍照':'相册多选'}<input type="file" accept="image/*" ${camera?'capture="environment"':'multiple'} data-item-add="${itemId}" aria-label="${camera?'拍摄物品照片':'相册添加物品照片'}"></label>`;

 async function render(){
  if(!record)return;
  cleanup();active=true;
  const totalPhotos=flattenArrivalItemsPhotos(record).length;
  main.innerHTML=`
   <section class="record-head">
    <div class="head-nav">
     <button class="back" id="items-back">← 返回首页</button>
     <span id="items-save-state" class="save-state">已自动保存</span>
    </div>
    <div class="record-heading">
     <div>
      <h1>到校物品图</h1>
      <p>每件物品可拍多张照片（正面、背面、日期等），自动保存并归入狗狗档案。</p>
     </div>
    </div>
   </section>

   <section class="card-block">
    <div class="items-identity">
     <label class="field">狗狗名字 <span class="required">必填</span>
      <input id="items-dog" required maxlength="40" autocomplete="off" value="${esc(record.dog)}" placeholder="例如：buddy">
     </label>
     <label class="field">狗狗品种 <span class="required">必填</span>
      <input id="items-breed" required maxlength="60" autocomplete="off" value="${esc(record.breed)}" placeholder="例如：金毛">
     </label>
    </div>
    <div class="items-identity">
     <label class="field">记录日期
      <input id="items-date" type="date" value="${esc(record.date)}">
     </label>
     <label class="field">入校周期
      <input id="items-cycle" type="date" value="${esc(record.cycle)}">
     </label>
    </div>
   </section>

   <p id="items-import-state" class="hint" role="status"></p>

   <div class="section-bar">
    <h2 class="items-count">物品条目 <span class="count">${record.items.length} 件 · 共 ${totalPhotos} 张照片</span></h2>
    <button class="secondary sm-btn" id="items-add-entry">＋ 新增一件物品</button>
   </div>

   <div class="item-card-list">
    ${record.items.map((item,idx)=>`
     <article class="item-card" data-item-card="${item.id}">
      <div class="item-card-head">
       <strong>物品 ${idx+1} <span class="count">(${item.photos.length} 张)</span></strong>
       <div class="item-card-actions">
        ${input(item.id,true)}
        ${input(item.id,false)}
        ${record.items.length>1?`<button class="text-danger" data-del-item="${item.id}">删除条目</button>`:''}
       </div>
      </div>
      ${item.photos.length?`
       <div class="photo-grid">
        ${item.photos.map((p,pIdx)=>`
         <article class="photo-slot" data-item-photo="${p.photoId}">
          <div class="slot-label">照片 ${pIdx+1}</div>
          <div class="photo-content">
           <button class="open-photo" data-crop-photo="${p.photoId}" aria-label="调整第${pIdx+1}张裁剪">
            <img data-item-thumb="${p.photoId}" alt="物品照片 ${pIdx+1}">
           </button>
           <span class="filled-label">点按裁剪/旋转</span>
          </div>
          <div class="slot-actions">
           <button data-orig-photo="${p.photoId}">看原图</button>
           <button data-rm-photo="${item.id}:${p.photoId}">删除</button>
          </div>
         </article>
        `).join('')}
       </div>
      `:`<div class="empty compact">点击上方「拍照」或「相册多选」为此物品添加照片（支持多张）。</div>`}
      <label class="field compact-field">物品名称（选填，留空导出时不显示标签）
       <input class="supplement-name" data-item-name="${item.id}" value="${esc(item.name)}" maxlength="80" placeholder="例如：渴望狗粮、红色牵引绳、鱼油">
      </label>
     </article>
    `).join('')}
   </div>

   <div class="export-bar">
    <select id="items-quality" aria-label="物品图导出清晰度">
     <option value="2400">更高清 · 2400 像素宽</option>
     <option value="1800" selected>高清 · 1800 像素宽</option>
     <option value="1200">标准 · 1200 像素宽</option>
    </select>
    <button class="primary" id="items-export">一键生成到校物品图 ↗</button>
   </div>
   <p class="hint export-hint">标题为「名字 品种 到校物品图」，自动按 12 张分页，保留高清 JPG 与 ZIP 下载。</p>
   <p id="items-progress" class="hint" role="status"></p>
   <button id="items-stop" class="secondary" hidden>停止生成</button>
   <div id="items-result"></div>

   <div class="record-bottom">
    <button class="secondary" id="items-complete">${record.complete?'重新编辑':'完成到校物品图'}</button>
   </div>
  `;

  $('#items-back').onclick=async()=>{await persist();home();};
  for(const key of ['dog','breed','date','cycle']){
   $('#items-'+key).oninput=e=>{
    record[key]=e.target.value;
    if(key==='date'&&!record.cycle)record.cycle=e.target.value;
    record.complete=false;
    invalidate();
    persist();
   };
  }
  $('#items-add-entry').onclick=async()=>{
   record.items.push({id:crypto.randomUUID(),name:'',photos:[]});
   record.complete=false;
   await persist();
   await render();
  };
  main.querySelectorAll('[data-del-item]').forEach(el=>el.onclick=async()=>{
   record.items=record.items.filter(it=>it.id!==el.dataset.delItem);
   if(!record.items.length)record.items.push({id:crypto.randomUUID(),name:'',photos:[]});
   record.complete=false;
   invalidate();
   await persist();
   await render();
  });
  main.querySelectorAll('[data-item-name]').forEach(el=>el.oninput=e=>{
   const it=record.items.find(x=>x.id===el.dataset.itemName);
   if(it){it.name=e.target.value;record.complete=false;invalidate();persist();}
  });
  main.querySelectorAll('[data-item-add]').forEach(el=>el.onchange=()=>addPhotos(el.dataset.itemAdd,[...el.files]));
  main.querySelectorAll('[data-rm-photo]').forEach(el=>el.onclick=async()=>{
   const [itemId,photoId]=el.dataset.rmPhoto.split(':');
   const it=record.items.find(x=>x.id===itemId);
   if(it){it.photos=it.photos.filter(p=>p.photoId!==photoId);record.complete=false;invalidate();await persist();await render();}
  });
  main.querySelectorAll('[data-crop-photo]').forEach(el=>el.onclick=async()=>{
   const photo=await read('photos',el.dataset.cropPhoto);
   if(!photo){toast('原图不存在');return;}
   openCropPhoto(photo,async changed=>{await updatePhoto(changed);invalidate();await render();});
  });
  main.querySelectorAll('[data-orig-photo]').forEach(el=>el.onclick=async()=>{
   const photo=await read('photos',el.dataset.origPhoto);
   if(photo)showOriginal(photo);else toast('原图不存在');
  });
  $('#items-export').onclick=exportAll;
  $('#items-quality').onchange=invalidate;
  $('#items-stop').onclick=()=>{stop=true;$('#items-stop').textContent='正在停止…';};
  $('#items-complete').onclick=async()=>{
   if(record.complete){record.complete=false;await persist();await render();return;}
   const err=itemsError(record);
   if(err){toast(err);return;}
   record.complete=true;
   await persist();
   toast('到校物品图已标记完成并归档');
   await render();
  };

  // Load thumbnails asynchronously
  const cur=record;
  for(const it of cur.items){
   for(const p of it.photos){
    if(record!==cur)return;
    const saved=await read('photos',p.photoId);
    const img=main.querySelector(`[data-item-thumb="${p.photoId}"]`);
    if(img&&saved?.preview)img.src=url(saved.preview);
   }
  }
 }

 async function addPhotos(itemId,sources){
  if(running||!sources.length)return;
  const it=record.items.find(x=>x.id===itemId);
  if(!it)return;
  running=true;setBusy(true);let added=0;const failures=[];
  try{
   await writeQueue;
   for(const source of sources){
    const state=$('#items-import-state');
    if(state)state.textContent=`正在保存 ${added+failures.length+1} / ${sources.length} 张原图…`;
    try{
     if(!source.size||source.size>50*1024*1024)throw Error('照片为空或超过 50 MB');
     const decoded=await decode(source);
     try{
      if(!decoded.width||!decoded.height||decoded.width*decoded.height>100000000)throw Error('照片尺寸过大');
      const photo={
       id:crypto.randomUUID(),
       blob:source,
       name:source.name||'item.jpg',
       type:source.type||'application/octet-stream',
       width:decoded.width,
       height:decoded.height,
       crop:{zoom:1,x:0,y:0,rotation:0},
       createdAt:Date.now()
      };
      photo.preview=await thumbnail(photo,decoded);
      await savePhoto(photo);
      it.photos.push({photoId:photo.id});
      record.originals ||= [];
      record.originals.push({id:photo.id,key:`item:${it.id}`});
      record.complete=false;
      await persist();
      added++;
     }finally{decoded.close();}
    }catch(e){failures.push(`${source.name||'照片'}：${e.message}`);}
   }
  }finally{
   running=false;setBusy(false);invalidate();await render();
   const state=$('#items-import-state');
   if(state)state.textContent=`已保存 ${added} 张原图${failures.length?`；失败 ${failures.length} 张：${failures.join('；')}`:'，已自动归档'}。`;
  }
 }

 function shareFiles(){return files.map(f=>new File([f.blob],f.name,{type:'image/jpeg'}));}
 function canShare(){try{return !!(navigator.share&&files.length&&navigator.canShare?.({files:shareFiles()}));}catch{return false;}}

 async function exportAll(){
  if(running)return;
  const error=itemsError(record);
  if(error){$('#items-progress').textContent=error;$('#items-progress').classList.add('error');return;}
  await persist();
  const date=record.date||localDate();
  const plan=itemsPlan(record,Number($('#items-quality').value),date,'到校物品图');
  invalidate();running=true;stop=false;setBusy(true);
  $('#items-stop').hidden=false;$('#items-stop').disabled=false;$('#items-progress').classList.remove('error');
  try{
   const result=await generateItems(record,plan,{
    load:id=>read('photos',id),
    cancelled:()=>stop,
    progress:p=>$('#items-progress').textContent=`正在生成 ${p.processed} / ${p.total} 张 · ${p.name}`
   });
   files=result.files;
   $('#items-progress').textContent=`已生成 ${files.length} / ${result.total} 张 JPG · 失败 ${result.failed.length} 张${result.cancelled?' · 已停止':''}`;
   $('#items-progress').classList.toggle('error',!!result.failed.length||result.cancelled);
   if(!files.length)return;
   const container=$('#items-result');
   container.innerHTML=`
    <div class="button-row">
     <button class="primary" id="items-share">系统分享全部JPG</button>
     <a class="secondary" id="items-zip" hidden download>打包下载全部JPG</a>
    </div>
    <p class="hint">iPhone 可在系统分享中选择“存储图像”或微信；也可长按下方图片保存或下载 ZIP。</p>
    <p id="items-share-status" class="hint" role="status"></p>
    ${files.map((f,i)=>`<figure class="items-preview"><figcaption>第 ${i+1} 张 · ${f.width} × ${f.height} 像素 · JPG</figcaption><img src="${url(f.blob,true)}" alt="第${i+1}张到校物品图"></figure>`).join('')}
   `;
   $('#items-share').disabled=!canShare();
   $('#items-share').onclick=()=>navigator.share({files:shareFiles(),title:plan.tasks[0].title}).then(()=>$('#items-share-status').textContent='已交给系统分享，请确认保存结果。').catch(e=>$('#items-share-status').textContent=e.name==='AbortError'?'已取消分享，可继续下载 ZIP。':'系统分享未完成，请使用 ZIP 或长按图片保存。');
   try{
    const zip=await zipJpgs(files,text=>$('#items-share-status').textContent=text);
    const link=$('#items-zip');
    link.href=url(zip,true);
    link.download=fileName(`${record.dog.trim()}_到校物品图_${date}_JPG.zip`);
    link.textContent=result.failed.length||result.cancelled?'打包下载已生成JPG':'打包下载全部JPG';
    link.hidden=false;
    $('#items-share-status').textContent='ZIP 已备好，包含上方所有成功生成的独立 JPG。';
   }catch(e){$('#items-share-status').textContent=`ZIP 打包失败：${e.message}。仍可系统分享或长按保存上方图片。`;}
  }catch(e){
   $('#items-progress').textContent=`生成失败：${e.message}。原图不受影响，可重试。`;
   $('#items-progress').classList.add('error');
  }finally{
   running=false;setBusy(false);$('#items-stop').hidden=true;
   const share=$('#items-share');if(share)share.disabled=!canShare();
  }
 }

 return {
  async open(existingRecord=null,init={}){
   if(existingRecord){
    record=structuredClone(existingRecord);
    if(!Array.isArray(record.items)||!record.items.length)record.items=[{id:crypto.randomUUID(),name:'',photos:[]}];
   }else{
    record=makeArrivalItemsRecord(init);
    await commit(structuredClone(record));
    onSaved?.();
   }
   await render();
  },
  leave(){active=false;record=null;cleanup();},
  get pending(){return active&&running;}
 };
}
