import {decode,thumbnail} from './imaging.js';
import {fileName} from './batch.js';
import {zipJpgs} from './zip.js';
import {read,commit,savePhoto,updatePhoto,allRecords} from './store.js';
import {formatTime} from './core.js';
import {localDate} from './items-core.js';
import {
 makeCheckoutRecord,createFormalVersion,compareEligibleItems,
 standaloneCheckoutEntries,checkoutComparePlan,checkoutStandalonePlan,generateCheckoutExport
} from './checkout-core.js';

export function createCheckoutPage({main,home,openCropPhoto,showOriginal,setBusy,toast,onSaved}){
 let record=null,viewingVersion=null,urls=[],resultURLs=[],files=[],running=false,stop=false,active=false,writeQueue=Promise.resolve();
 let showItemNotes=false,showOverallNote=false;
 const $=s=>main.querySelector(s);
 const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

 function cleanup(){urls.forEach(URL.revokeObjectURL);urls=[];resultURLs.forEach(URL.revokeObjectURL);resultURLs=[];files=[];}
 function url(blob,result=false){const u=URL.createObjectURL(blob);(result?resultURLs:urls).push(u);return u;}
 function invalidate(){resultURLs.forEach(URL.revokeObjectURL);resultURLs=[];files=[];const r=$('#co-result');if(r)r.replaceChildren();}

 async function persist(){
  if(!record)return true;
  const snap=structuredClone(record);
  snap.updatedAt=Date.now();
  record.updatedAt=snap.updatedAt;
  const work=writeQueue.then(()=>commit(snap));
  writeQueue=work.catch(()=>{});
  try{
   await work;
   const el=$('#co-save-state');
   if(el)el.textContent='已自动保存';
   onSaved?.();
   return true;
  }catch(e){
   toast(e?.message||'保存失败，请重试');
   return false;
  }
 }

 const photoInput=(targetType,itemId,camera)=>`<label class="input-button sm-input">${camera?'拍照':'相册多选'}<input type="file" accept="image/*" ${camera?'capture="environment"':'multiple'} data-co-add="${targetType}:${itemId}" aria-label="${camera?'拍摄离校照片':'相册添加离校照片'}"></label>`;

 async function renderPicker(){
  cleanup();active=true;
  const all=await allRecords();
  const arrivalList=all.filter(r=>r.type==='arrival_items').sort((a,b)=>b.updatedAt-a.updatedAt);
  main.innerHTML=`
   <section class="record-head">
    <div class="head-nav">
     <button class="back" id="co-pick-back">← 返回首页</button>
    </div>
    <div class="record-heading">
     <div>
      <h1>新建离校物品核对</h1>
      <p>优先选择本次入校周期的到校物品记录（生成只读快照），也可直接创建独立离校物品图。</p>
     </div>
    </div>
   </section>

   <section class="card-block">
    <h2 class="sub-h2">方式一：关联已有到校物品记录 <span class="count">${arrivalList.length} 条</span></h2>
    ${arrivalList.length?`
     <div class="pick-list">
      ${arrivalList.map(r=>{
       const photoCount=(r.items||[]).reduce((n,it)=>n+(it.photos?.length||0),0);
       return `<button class="pick-row" data-pick-arrival="${esc(r.id)}">
        <div>
         <strong>${esc(r.dog)}</strong> ${r.breed?`<span class="breed">${esc(r.breed)}</span>`:''}
         <p class="hint">记录日期 ${esc(r.date)} · 入校周期 ${esc(r.cycle)} · ${(r.items||[]).length} 件物品 / ${photoCount} 张到校照</p>
        </div>
        <span class="pill">关联核对 →</span>
       </button>`;
      }).join('')}
     </div>
    `:`<div class="empty compact">暂无到校物品记录。你可以直接使用下方方式二创建独立离校物品图。</div>`}
   </section>

   <section class="card-block">
    <h2 class="sub-h2">方式二：无到校记录，直接创建独立离校物品图</h2>
    <form id="co-standalone-form">
     <div class="items-identity">
      <label class="field">狗狗名字 <span class="required">必填</span>
       <input id="co-new-dog" required maxlength="40" placeholder="例如：buddy">
      </label>
      <label class="field">狗狗品种 <span class="required">必填</span>
       <input id="co-new-breed" required maxlength="60" placeholder="例如：金毛">
      </label>
     </div>
     <div class="items-identity">
      <label class="field">离校日期
       <input id="co-new-date" type="date" value="${localDate()}" required>
      </label>
      <label class="field">入校周期
       <input id="co-new-cycle" type="date" value="${localDate()}" required>
      </label>
     </div>
     <button class="primary wide" type="submit">创建独立离校物品核对 →</button>
    </form>
   </section>
  `;
  $('#co-pick-back').onclick=home;
  main.querySelectorAll('[data-pick-arrival]').forEach(btn=>btn.onclick=async()=>{
   const arr=arrivalList.find(r=>r.id===btn.dataset.pickArrival);
   if(!arr)return;
   record=makeCheckoutRecord({dog:arr.dog,breed:arr.breed,date:localDate(),cycle:arr.cycle,arrivalRecord:arr});
   viewingVersion=null;
   await commit(structuredClone(record));
   onSaved?.();
   await render();
  });
  $('#co-standalone-form').onsubmit=async e=>{
   e.preventDefault();
   const dog=$('#co-new-dog').value.trim(),breed=$('#co-new-breed').value.trim();
   const date=$('#co-new-date').value,cycle=$('#co-new-cycle').value;
   if(!dog||!breed)return;
   record=makeCheckoutRecord({dog,breed,date,cycle});
   record.addedItems.push({id:crypto.randomUUID(),name:'',checkoutPhotos:[],note:''});
   viewingVersion=null;
   await commit(structuredClone(record));
   onSaved?.();
   await render();
  };
 }

 async function render(){
  if(!record)return;
  cleanup();active=true;
  const source=viewingVersion||record;
  const readonly=!!viewingVersion;
  const compareItems=compareEligibleItems(source);
  const standaloneItems=standaloneCheckoutEntries(source,false);
  const versions=Array.isArray(record.versions)?record.versions:[];

  main.innerHTML=`
   <section class="record-head">
    <div class="head-nav">
     <button class="back" id="co-back">← 返回首页</button>
     <span id="co-save-state" class="save-state">${readonly?`只读查看 · 正式版本 V${viewingVersion.version}`:'已自动保存'}</span>
    </div>
    <div class="record-heading">
     <div>
      <h1>${esc(record.dog)} <span class="count">/ 离校物品核对</span></h1>
      ${record.breed?`<div class="record-breed">${esc(record.breed)}</div>`:''}
      <p>离校日期 ${esc(source.date||record.date)} · 入校周期 ${esc(record.cycle)}${record.sourceArrivalId?` · 已锁定到校快照（${esc(record.sourceArrivalDate||'')}）`:' · 独立离校记录'}</p>
     </div>
    </div>
   </section>

   ${readonly?`
    <div class="notice version-banner">
     <div><strong>正在只读查看正式版本 V${viewingVersion.version}</strong>（完成于 ${formatTime(viewingVersion.createdAt)}）。历史版本不可修改或回滚，但可查看原图并重新导出拼图。</div>
     <button class="secondary sm-btn" id="co-exit-version">返回当前草稿</button>
    </div>
   `:''}

   <p id="co-import-state" class="hint" role="status"></p>

   ${source.snapshotItems.length?`
    <div class="section-bar">
     <h2 class="items-count">到校物品核对 <span class="count">共 ${source.snapshotItems.length} 件 · 已拍离校 ${compareItems.length} 件</span></h2>
    </div>
    <p class="hint">左侧到校照片为只读快照；右侧离校照片选拍（可多张），未拍不影响完成记录。</p>
    <div class="item-card-list">
     ${source.snapshotItems.map((item,idx)=>`
      <article class="item-card checkout-card" data-snap-card="${item.id}">
       <div class="item-card-head">
        <strong>${item.name?esc(item.name):`到校物品 ${idx+1}（未命名）`}</strong>
        ${!readonly?`<div class="item-card-actions">${photoInput('snap',item.id,true)}${photoInput('snap',item.id,false)}</div>`:''}
       </div>
       <div class="compare-columns">
        <div class="compare-col arrival-col">
         <div class="col-tag arrival-tag">到校（只读 · ${item.arrivalPhotos.length} 张）</div>
         <div class="mini-grid">
          ${item.arrivalPhotos.map((p,i)=>`
           <div class="mini-photo">
            <button class="open-photo" data-co-orig="${p.photoId}" aria-label="查看到校原图 ${i+1}">
             <img data-co-thumb="${p.photoId}" alt="到校照片 ${i+1}">
            </button>
           </div>
          `).join('')}
         </div>
        </div>
        <div class="compare-col checkout-col">
         <div class="col-tag checkout-tag">离校（选拍 · ${item.checkoutPhotos.length} 张）</div>
         ${item.checkoutPhotos.length?`
          <div class="mini-grid">
           ${item.checkoutPhotos.map((p,i)=>`
            <div class="mini-photo">
             <button class="open-photo" ${readonly?`data-co-orig="${p.photoId}"`:`data-co-crop="${p.photoId}"`} aria-label="${readonly?'查看原图':'裁剪离校照片'} ${i+1}">
              <img data-co-thumb="${p.photoId}" alt="离校照片 ${i+1}">
             </button>
             ${!readonly?`<button class="mini-rm" data-co-rm="snap:${item.id}:${p.photoId}" aria-label="删除离校照片">×</button>`:''}
            </div>
           `).join('')}
          </div>
         `:`<div class="empty mini-empty">${readonly?'未拍离校照片':'按需拍照或相册添加'}</div>`}
        </div>
       </div>
       <label class="field compact-field">单件物品备注（选填）
        <textarea class="compact-textarea" data-co-note="snap:${item.id}" maxlength="500" ${readonly?'readonly':''} placeholder="例如：狗粮剩余约半袋">${esc(item.note||'')}</textarea>
       </label>
      </article>
     `).join('')}
    </div>
   `:''}

   <div class="section-bar">
    <h2 class="items-count">离校新增物品 <span class="count">${source.addedItems.length} 件</span></h2>
    ${!readonly?`<button class="secondary sm-btn" id="co-add-new-item">＋ 新增离校物品</button>`:''}
   </div>
   <p class="hint">寄养期间家长补送的衣服、玩具等可在此添加；仅纳入独立离校物品图，不进入对比图，也不影响原到校记录。</p>

   <div class="item-card-list">
    ${source.addedItems.length?source.addedItems.map((item,idx)=>`
     <article class="item-card" data-added-card="${item.id}">
      <div class="item-card-head">
       <strong>新增物品 ${idx+1} <span class="count">(${item.checkoutPhotos.length} 张)</span></strong>
       ${!readonly?`
        <div class="item-card-actions">
         ${photoInput('added',item.id,true)}
         ${photoInput('added',item.id,false)}
         <button class="text-danger" data-co-del-added="${item.id}">删除</button>
        </div>
       `:''}
      </div>
      ${item.checkoutPhotos.length?`
       <div class="photo-grid">
        ${item.checkoutPhotos.map((p,i)=>`
         <article class="photo-slot">
          <div class="slot-label">离校照片 ${i+1}</div>
          <div class="photo-content">
           <button class="open-photo" ${readonly?`data-co-orig="${p.photoId}"`:`data-co-crop="${p.photoId}"`}>
            <img data-co-thumb="${p.photoId}" alt="新增物品照片 ${i+1}">
           </button>
           <span class="filled-label">${readonly?'查看原图':'裁剪/旋转'}</span>
          </div>
          ${!readonly?`<div class="slot-actions"><button data-co-orig="${p.photoId}">看原图</button><button data-co-rm="added:${item.id}:${p.photoId}">删除</button></div>`:''}
         </article>
        `).join('')}
       </div>
      `:`<div class="empty compact">${readonly?'无照片':'拍照或相册多选添加新增物品照片'}</div>`}
      <label class="field compact-field">物品名称（选填）
       <input class="supplement-name" data-co-added-name="${item.id}" value="${esc(item.name||'')}" maxlength="80" ${readonly?'readonly':''} placeholder="例如：新买的粉色毛衣">
      </label>
      <label class="field compact-field">物品备注（选填）
       <textarea class="compact-textarea" data-co-note="added:${item.id}" maxlength="500" ${readonly?'readonly':''} placeholder="选填备注">${esc(item.note||'')}</textarea>
      </label>
     </article>
    `).join(''):`<div class="empty compact">暂无离校新增物品。</div>`}
   </div>

   <section class="card-block">
    <label class="field compact-field">整次离校核对整体备注（选填）
     <textarea id="co-overall-note" maxlength="1000" ${readonly?'readonly':''} placeholder="例如：所有自带物品已清点装袋，狗粮剩约 1/3 袋">${esc(source.overallNote||'')}</textarea>
    </label>
   </section>

   <section class="card-block export-card">
    <h2 class="sub-h2">拼图导出与备注开关</h2>
    <div class="switch-row">
     <label class="toggle-item"><input type="checkbox" id="co-toggle-item-notes" ${showItemNotes?'checked':''}> 显示物品备注</label>
     <label class="toggle-item"><input type="checkbox" id="co-toggle-overall-note" ${showOverallNote?'checked':''}> 显示整体备注</label>
    </div>
    <p class="hint">默认均关闭；开启后将自动换行显示在拼图对应位置，无论是否开启备注均会完整保存。</p>
    <div class="export-bar compact-bar">
     <select id="co-quality" aria-label="导出清晰度">
      <option value="2400">更高清 · 2400 像素宽</option>
      <option value="1800" selected>高清 · 1800 像素宽</option>
      <option value="1200">标准 · 1200 像素宽</option>
     </select>
    </div>
    <div class="button-row">
     <button class="primary" id="co-export-compare" ${compareItems.length?'':'disabled'}>导出到校/离校对比图 (${compareItems.length}件)</button>
     <button class="secondary" id="co-export-standalone" ${standaloneItems.length?'':'disabled'}>导出独立离校物品图 (${standaloneItems.length}张)</button>
    </div>
    ${!compareItems.length?'<p class="hint">对比图说明：需至少 1 件物品同时拥有到校和离校照片后启用。</p>':''}
    ${!standaloneItems.length?'<p class="hint">独立离校图说明：拍摄至少 1 张离校照片（含新增物品）后启用。</p>':''}
    <p id="co-progress" class="hint" role="status"></p>
    <button id="co-stop" class="secondary" hidden>停止生成</button>
    <div id="co-result"></div>
   </section>

   ${!readonly?`
    <div class="record-bottom">
     <button class="primary" id="co-finish">完成核对（生成正式版本 V${versions.length+1}）</button>
    </div>
   `:''}

   <section class="card-block">
    <h2 class="sub-h2">正式历史版本 <span class="count">${versions.length} 个</span></h2>
    <p class="hint">每次点击「完成核对」会固化一个只读正式版本，后续补拍或改备注后再次完成将生成新版本，旧版本永不覆盖。</p>
    ${versions.length?`
     <div class="version-list">
      ${[...versions].reverse().map(v=>`
       <button class="pick-row ${viewingVersion?.version===v.version?'active-version':''}" data-view-version="${v.version}">
        <div>
         <strong>正式版本 V${v.version}</strong>
         <p class="hint">${formatTime(v.createdAt)} · 对比可出 ${compareEligibleItems(v).length} 件 · 离校照 ${standaloneCheckoutEntries(v).length} 张</p>
        </div>
        <span class="pill">${viewingVersion?.version===v.version?'查看中':'只读查看 →'}</span>
       </button>
      `).join('')}
     </div>
    `:`<div class="empty compact">尚未生成正式版本。当前为自动保存草稿，核对完毕后点击上方「完成核对」即可生成 V1。</div>`}
   </section>
  `;

  $('#co-back').onclick=async()=>{if(!readonly)await persist();home();};
  if($('#co-exit-version'))$('#co-exit-version').onclick=()=>{viewingVersion=null;invalidate();render();};

  if(!readonly){
   main.querySelectorAll('[data-co-add]').forEach(el=>el.onchange=()=>{
    const [kind,itemId]=el.dataset.coAdd.split(':');
    addPhotos(kind,itemId,[...el.files]);
   });
   main.querySelectorAll('[data-co-rm]').forEach(el=>el.onclick=async()=>{
    const [kind,itemId,photoId]=el.dataset.coRm.split(':');
    const arr=kind==='snap'?record.snapshotItems:record.addedItems;
    const it=arr.find(x=>x.id===itemId);
    if(it){it.checkoutPhotos=it.checkoutPhotos.filter(p=>p.photoId!==photoId);invalidate();await persist();await render();}
   });
   main.querySelectorAll('[data-co-crop]').forEach(el=>el.onclick=async()=>{
    const photo=await read('photos',el.dataset.coCrop);
    if(!photo){toast('原图不存在');return;}
    openCropPhoto(photo,async changed=>{await updatePhoto(changed);invalidate();await render();});
   });
   main.querySelectorAll('[data-co-note]').forEach(el=>el.oninput=e=>{
    const [kind,itemId]=el.dataset.coNote.split(':');
    const arr=kind==='snap'?record.snapshotItems:record.addedItems;
    const it=arr.find(x=>x.id===itemId);
    if(it){it.note=e.target.value;invalidate();persist();}
   });
   main.querySelectorAll('[data-co-added-name]').forEach(el=>el.oninput=e=>{
    const it=record.addedItems.find(x=>x.id===el.dataset.coAddedName);
    if(it){it.name=e.target.value;invalidate();persist();}
   });
   main.querySelectorAll('[data-co-del-added]').forEach(el=>el.onclick=async()=>{
    record.addedItems=record.addedItems.filter(x=>x.id!==el.dataset.coDelAdded);
    invalidate();await persist();await render();
   });
   if($('#co-add-new-item'))$('#co-add-new-item').onclick=async()=>{
    record.addedItems.push({id:crypto.randomUUID(),name:'',checkoutPhotos:[],note:''});
    await persist();await render();
   };
   if($('#co-overall-note'))$('#co-overall-note').oninput=e=>{record.overallNote=e.target.value;invalidate();persist();};
   if($('#co-finish'))$('#co-finish').onclick=async()=>{
    const ver=createFormalVersion(record);
    record.versions ||= [];
    record.versions.push(ver);
    record.complete=true;
    await persist();
    toast(`已生成正式版本 V${ver.version}，后续仍可继续补充并生成新版本`);
    await render();
   };
  }

  main.querySelectorAll('[data-co-orig]').forEach(el=>el.onclick=async()=>{
   const photo=await read('photos',el.dataset.coOrig);
   if(photo)showOriginal(photo);else toast('原图不存在');
  });
  main.querySelectorAll('[data-view-version]').forEach(el=>el.onclick=()=>{
   const num=Number(el.dataset.viewVersion);
   viewingVersion=versions.find(v=>v.version===num)||null;
   invalidate();render();
  });
  $('#co-toggle-item-notes').onchange=e=>{showItemNotes=e.target.checked;invalidate();};
  $('#co-toggle-overall-note').onchange=e=>{showOverallNote=e.target.checked;invalidate();};
  $('#co-quality').onchange=invalidate;
  $('#co-export-compare').onclick=()=>runExport('compare',source);
  $('#co-export-standalone').onclick=()=>runExport('standalone',source);
  $('#co-stop').onclick=()=>{stop=true;$('#co-stop').textContent='正在停止…';};

  // Async load all thumbnails
  const cur=record,curVer=viewingVersion;
  const thumbIds=new Set();
  for(const it of source.snapshotItems){
   it.arrivalPhotos.forEach(p=>thumbIds.add(p.photoId));
   it.checkoutPhotos.forEach(p=>thumbIds.add(p.photoId));
  }
  for(const it of source.addedItems){
   it.checkoutPhotos.forEach(p=>thumbIds.add(p.photoId));
  }
  for(const pid of thumbIds){
   if(record!==cur||viewingVersion!==curVer)return;
   const saved=await read('photos',pid);
   if(saved?.preview){
    const u=url(saved.preview);
    main.querySelectorAll(`[data-co-thumb="${pid}"]`).forEach(img=>{img.src=u;});
   }
  }
 }

 async function addPhotos(kind,itemId,sources){
  if(running||!sources.length)return;
  const arr=kind==='snap'?record.snapshotItems:record.addedItems;
  const it=arr.find(x=>x.id===itemId);
  if(!it)return;
  running=true;setBusy(true);let added=0;const failures=[];
  try{
   await writeQueue;
   for(const source of sources){
    const state=$('#co-import-state');
    if(state)state.textContent=`正在保存 ${added+failures.length+1} / ${sources.length} 张离校照片…`;
    try{
     if(!source.size||source.size>50*1024*1024)throw Error('照片为空或超过 50 MB');
     const decoded=await decode(source);
     try{
      if(!decoded.width||!decoded.height||decoded.width*decoded.height>100000000)throw Error('照片尺寸过大');
      const photo={
       id:crypto.randomUUID(),
       blob:source,
       name:source.name||'checkout.jpg',
       type:source.type||'application/octet-stream',
       width:decoded.width,
       height:decoded.height,
       crop:{zoom:1,x:0,y:0,rotation:0},
       createdAt:Date.now()
      };
      photo.preview=await thumbnail(photo,decoded);
      await savePhoto(photo);
      it.checkoutPhotos.push({photoId:photo.id});
      record.originals ||= [];
      record.originals.push({id:photo.id,key:`checkout:${kind}:${it.id}`});
      await persist();
      added++;
     }finally{decoded.close();}
    }catch(e){failures.push(`${source.name||'照片'}：${e.message}`);}
   }
  }finally{
   running=false;setBusy(false);invalidate();await render();
   const state=$('#co-import-state');
   if(state)state.textContent=`已保存 ${added} 张离校原图${failures.length?`；失败 ${failures.length} 张：${failures.join('；')}`:''}。`;
  }
 }

 function shareFiles(){return files.map(f=>new File([f.blob],f.name,{type:'image/jpeg'}));}
 function canShare(){try{return !!(navigator.share&&files.length&&navigator.canShare?.({files:shareFiles()}));}catch{return false;}}

 async function runExport(mode,source){
  if(running)return;
  const width=Number($('#co-quality').value);
  let plan;
  try{
   const opts={showItemNotes,showOverallNote};
   plan=mode==='compare'
    ? checkoutComparePlan(record,source,width,opts)
    : checkoutStandalonePlan(record,source,width,opts);
  }catch(e){
   $('#co-progress').textContent=e.message;
   $('#co-progress').classList.add('error');
   return;
  }
  invalidate();running=true;stop=false;setBusy(true);
  $('#co-stop').hidden=false;$('#co-stop').disabled=false;$('#co-progress').classList.remove('error');
  try{
   const result=await generateCheckoutExport(plan,mode,{
    load:id=>read('photos',id),
    cancelled:()=>stop,
    progress:p=>$('#co-progress').textContent=`正在生成 ${p.processed} / ${p.total} 张 · ${p.name}`
   });
   files=result.files;
   $('#co-progress').textContent=`已生成 ${files.length} / ${result.total} 张 JPG · 失败 ${result.failed.length} 张${result.cancelled?' · 已停止':''}`;
   $('#co-progress').classList.toggle('error',!!result.failed.length||result.cancelled);
   if(!files.length)return;
   const container=$('#co-result');
   container.innerHTML=`
    <div class="button-row">
     <button class="primary" id="co-share">系统分享全部JPG</button>
     <a class="secondary" id="co-zip" hidden download>打包下载全部JPG</a>
    </div>
    <p class="hint">iPhone 可点「系统分享」选「存储图像」或微信；也可长按下方图片保存或下载 ZIP。</p>
    <p id="co-share-status" class="hint" role="status"></p>
    ${files.map((f,i)=>`<figure class="items-preview"><figcaption>第 ${i+1} 张 · ${f.width} × ${f.height} 像素 · JPG</figcaption><img src="${url(f.blob,true)}" alt="第${i+1}张离校拼图"></figure>`).join('')}
   `;
   $('#co-share').disabled=!canShare();
   $('#co-share').onclick=()=>navigator.share({files:shareFiles(),title:plan.tasks[0].title}).then(()=>$('#co-share-status').textContent='已交给系统分享，请确认保存结果。').catch(e=>$('#co-share-status').textContent=e.name==='AbortError'?'已取消分享，仍可下载 ZIP。':'系统分享未完成，请使用 ZIP 或长按图片保存。');
   try{
    const zip=await zipJpgs(files,text=>$('#co-share-status').textContent=text);
    const link=$('#co-zip');
    link.href=url(zip,true);
    const label=mode==='compare'?'离校物品对比':'离校物品图';
    link.download=fileName(`${record.dog.trim()}_${label}_${source.date||record.date}_JPG.zip`);
    link.textContent=result.failed.length||result.cancelled?'打包下载已生成JPG':'打包下载全部JPG';
    link.hidden=false;
    $('#co-share-status').textContent='ZIP 已备好，包含上方所有成功生成的独立 JPG。';
   }catch(e){$('#co-share-status').textContent=`ZIP 打包失败：${e.message}。仍可系统分享或长按保存上方图片。`;}
  }catch(e){
   $('#co-progress').textContent=`生成失败：${e.message}`;
   $('#co-progress').classList.add('error');
  }finally{
   running=false;setBusy(false);$('#co-stop').hidden=true;
   const share=$('#co-share');if(share)share.disabled=!canShare();
  }
 }

 return {
  async open(existingRecord=null){
   viewingVersion=null;
   if(existingRecord){
    record=structuredClone(existingRecord);
    await render();
   }else{
    record=null;
    await renderPicker();
   }
  },
  leave(){active=false;record=null;viewingVersion=null;cleanup();},
  get pending(){return active&&running;}
 };
}
