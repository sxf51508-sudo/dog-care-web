import {GROUPS,TYPES,BODY_PARTS,STATUS,appendPhotoKeys,supplementKeys,collagePages,collageText,identityLine,latestDogInfo,groupItems,makeRecord,normalizeRecord,isInspection,validWeight,inspectionError,groupPhotoStatus,completionPhotoError,photoLabelForKey,report,cropGeometry,angle,clamp,recordProgressText,formatTime} from './core.js';
import {allRecords,trashedRecords,read,commit,updatePhoto,moveToTrash,purgeExpiredTrash} from './store.js';
import {decode,thumbnail,drawCrop,renderCollage} from './imaging.js';
import {migrationUI} from './migration.js';
import {batchPlan,generateBatch,fileName} from './batch.js';
import {zipJpgs} from './zip.js';
import {createItemsPage} from './items.js';
import {createCheckoutPage} from './checkout.js';
import {createProfilesPage} from './profiles.js';

const $=s=>document.querySelector(s),main=$('#main');
let records=[],current=null,groupId='ears',newType='entry',busy=false,writeQueue=Promise.resolve(),pendingWrites=0,saveFailed=false,viewURLs=[],resultURL=null,resultFile=null,cropPhoto=null,cropDecoded=null,cropValue=null,toastTimer,resultPageContext=null,resultPageIndex=0,resultTicket=0,lastAutofilledBreed='',showAllUnfinished=false;
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const today=()=>{const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;};
function toast(message){$('#toast').textContent=message;$('#toast').classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('#toast').classList.remove('show'),4000);}
function message(error){return error?.name==='QuotaExceededError'?'本机空间不足，保存失败。请先保存重要图片到系统，释放空间后重试。':error?.message||'操作失败，请重试';}

const itemsPage=createItemsPage({
 main,home,openCropPhoto,
 showOriginal:photo=>showResult({blob:photo.blob,name:photo.name,width:photo.width,height:photo.height,original:true}),
 setBusy,toast
});
const checkoutPage=createCheckoutPage({
 main,home,openCropPhoto,
 showOriginal:photo=>showResult({blob:photo.blob,name:photo.name,width:photo.width,height:photo.height,original:true}),
 setBusy,toast
});
const profilesPage=createProfilesPage({
 main,home,openRecord:openRecordById,toast
});

const FEATURE_ICONS={
 entry:'<svg viewBox="0 0 24 24"><path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2"/><rect x="9" y="3" width="6" height="4" rx="1"/><path d="M9 14l2 2 4-4"/></svg>',
 exit:'<svg viewBox="0 0 24 24"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>',
 care:'<svg viewBox="0 0 24 24"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78L12 21.23l8.84-8.84a5.5 5.5 0 0 0 0-7.78z"/></svg>',
 arrival_items:'<svg viewBox="0 0 24 24"><path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z"/><line x1="3" y1="6" x2="21" y2="6"/><path d="M16 10a4 4 0 0 1-8 0"/></svg>',
 checkout_items:'<svg viewBox="0 0 24 24"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><path d="M9 15l2 2 4-4"/></svg>',
 profiles:'<svg viewBox="0 0 24 24"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>'
};

function status(){const el=$('#save-state');if(el){el.textContent=saveFailed?'保存失败，请重试':pendingWrites?'正在保存…':'已自动保存';el.classList.toggle('error',saveFailed);}}
async function save(){if(!current)return true;const snapshot=structuredClone(current);snapshot.updatedAt=Date.now();current.updatedAt=snapshot.updatedAt;pendingWrites++;status();const work=writeQueue.then(()=>commit(snapshot));writeQueue=work.catch(()=>{});try{await work;saveFailed=false;return true;}catch(e){saveFailed=true;toast(message(e));return false;}finally{pendingWrites--;status();}}
function revokeViews(){viewURLs.forEach(URL.revokeObjectURL);viewURLs=[];}
function imageURL(blob){const url=URL.createObjectURL(blob);viewURLs.push(url);return url;}

async function openRecordById(id){
 if(busy)return;
 const saved=await read('records',id);
 if(!saved){toast('这条记录已不存在');await home();return;}
 if(saved.type==='arrival_items'){current=null;await itemsPage.open(saved);return;}
 if(saved.type==='checkout_items'){current=null;await checkoutPage.open(saved);return;}
 current=normalizeRecord(saved);
 groupId=GROUPS.find(g=>current.groups?.[g.id]?.selected)?.id||'ears';
 await renderRecord();
}

function renderHomeShell(unfinished=[],trashedCount=0){
 const visibleUnfinished=showAllUnfinished?unfinished:unfinished.slice(0,1);
 main.innerHTML=`
  <div class="home-grid" aria-label="核心功能入口">
   <button class="feature-card" data-entry="entry">
    <span class="feature-icon">${FEATURE_ICONS.entry}</span>
    <span class="feature-label">入校检查</span>
   </button>
   <button class="feature-card" data-entry="exit">
    <span class="feature-icon">${FEATURE_ICONS.exit}</span>
    <span class="feature-label">离校检查</span>
   </button>
   <button class="feature-card" data-entry="care">
    <span class="feature-icon">${FEATURE_ICONS.care}</span>
    <span class="feature-label">在校护理</span>
   </button>
   <button class="feature-card" data-entry="arrival_items">
    <span class="feature-icon">${FEATURE_ICONS.arrival_items}</span>
    <span class="feature-label">到校物品图</span>
   </button>
   <button class="feature-card" data-entry="checkout_items">
    <span class="feature-icon">${FEATURE_ICONS.checkout_items}</span>
    <span class="feature-label">离校物品核对</span>
   </button>
   <button class="feature-card" data-entry="profiles">
    <span class="feature-icon">${FEATURE_ICONS.profiles}</span>
    <span class="feature-label">狗狗档案</span>
   </button>
  </div>

  <section class="home-section">
   <div class="home-section-head">
    <h2>未完成记录 (${unfinished.length})</h2>
    ${unfinished.length>1?`<button class="text-button" id="toggle-unfinished">${showAllUnfinished?'收起':'查看全部'}</button>`:''}
   </div>
   ${visibleUnfinished.length?visibleUnfinished.map(r=>`
    <button class="unfinished-card" data-open-rec="${esc(r.id)}">
     <div style="flex:1;min-width:0">
      <div class="unfinished-top">
       <strong>${esc(identityLine(r))}</strong>
       <span class="unfinished-time">${formatTime(r.updatedAt)}</span>
      </div>
      <p class="unfinished-sub">${esc(recordProgressText(r))}</p>
     </div>
     <span class="row-arrow">›</span>
    </button>
   `).join(''):`<div class="empty compact">当前没有未完成的草稿记录。</div>`}
  </section>

  <section class="home-section">
   <div class="home-section-head"><h2>数据管理</h2></div>
   <div class="data-mgmt-card">
    <button class="data-mgmt-btn" id="home-backup">备份与恢复</button>
    <div class="data-mgmt-divider"></div>
    <button class="data-mgmt-btn" id="home-trash">回收站 ${trashedCount?`<span class="badge-num">${trashedCount}</span>`:''}</button>
   </div>
  </section>

  <section class="home-section aux-box">
   <p class="aux-title">数据安全提示</p>
   <p class="hint">全部照片、文案、物品快照与历史版本仅保存在当前设备浏览器，不上传云端。清除浏览器网站数据会导致记录丢失，请定期使用上方「备份与恢复」导出完整备份。</p>
  </section>
 `;

 main.querySelectorAll('[data-entry]').forEach(btn=>btn.onclick=()=>{
  const id=btn.dataset.entry;
  if(['entry','exit','care'].includes(id))openNew(id);
  else if(id==='arrival_items')itemsPage.open(null,{date:today(),cycle:today()});
  else if(id==='checkout_items')checkoutPage.open(null);
  else if(id==='profiles')profilesPage.openProfiles();
 });
 main.querySelectorAll('[data-open-rec]').forEach(btn=>btn.onclick=()=>openRecordById(btn.dataset.openRec));
 if($('#toggle-unfinished'))$('#toggle-unfinished').onclick=()=>{showAllUnfinished=!showAllUnfinished;home();};
 $('#home-backup').onclick=()=>migration.open();
 $('#home-trash').onclick=()=>profilesPage.openTrash();
}

async function home(){
 if(busy)return;
 itemsPage.leave();
 checkoutPage.leave();
 if(current&&!await save())return;
 current=null;
 revokeViews();
 renderHomeShell(records.filter(r=>!r.complete),0);
 try{
  records=await allRecords();
  const trashed=await trashedRecords();
  if(!current&&!itemsPage.pending&&!checkoutPage.pending){
   renderHomeShell(records.filter(r=>!r.complete),trashed.length);
  }
 }catch(e){
  toast(`本机存储读取异常：${message(e)}`);
 }
}

let deleteTarget=null,deleteRunning=false,deletePromptPending=false,deleteFocus=null;
async function askDelete(id,button){
 if(busy||deleteRunning||deletePromptPending||$('#delete-record-dialog').open)return;deletePromptPending=true;
 try{const record=await read('records',id);if(!record){toast('这条记录已不存在');return;}deleteTarget=record;deleteFocus=button;$('#delete-record-name').textContent=record.dog;$('#delete-record-type').textContent=TYPES[record.type]||'记录';$('#delete-record-date').textContent=record.date;$('#delete-record-error').textContent='';$('#delete-record-dialog').showModal();$('#delete-record-cancel').focus();}catch(e){toast(message(e));}finally{deletePromptPending=false;}
}
$('#delete-record-cancel').onclick=()=>{if(!deleteRunning)$('#delete-record-dialog').close();};
$('#delete-record-dialog').addEventListener('cancel',e=>{if(deleteRunning)e.preventDefault();});
$('#delete-record-dialog').addEventListener('close',()=>{deleteTarget=null;if(deleteFocus?.isConnected)deleteFocus.focus();deleteFocus=null;});
$('#delete-record-confirm').onclick=async()=>{
 if(deleteRunning||!deleteTarget)return;const chosen=deleteTarget;deleteRunning=true;setBusy(true);$('#delete-record-confirm').disabled=true;$('#delete-record-cancel').disabled=true;$('#delete-record-error').textContent='正在移入回收站…';
 try{await writeQueue;await moveToTrash(chosen.id);$('#delete-record-dialog').close();current=null;toast('已移入 30 天回收站，可在回收站恢复');await home();}
 catch(e){$('#delete-record-error').textContent=`操作失败：${message(e)}`;}
 finally{deleteRunning=false;setBusy(false);$('#delete-record-confirm').disabled=false;$('#delete-record-cancel').disabled=false;}
};

function openNew(type){newType=type;$('#new-title').textContent=TYPES[type];$('#record-date').value=today();$('#cycle').value=today();$('#dog').value='';$('#breed').value='';lastAutofilledBreed='';$('#dog-list').innerHTML=[...new Set(records.map(r=>r.dog))].map(n=>`<option value="${esc(n)}"></option>`).join('');$('#new-dialog').showModal();}
function fillDogInfo(){const prior=latestDogInfo(records,$('#dog').value),input=$('#breed');if(!input.value.trim()||input.value===lastAutofilledBreed)input.value=prior.breed;lastAutofilledBreed=prior.breed;if(prior.cycle&&newType!=='entry')$('#cycle').value=prior.cycle;}
$('#dog').oninput=$('#dog').onchange=fillDogInfo;
$('#new-form').onsubmit=async e=>{e.preventDefault();const dog=$('#dog').value.trim(),date=$('#record-date').value,cycle=$('#cycle').value;if(!dog||!date||!cycle)return;if(cycle>date){toast('入校日期不能晚于记录日期');return;}const r=makeRecord(newType,dog,date,cycle,$('#breed').value.trim());const b=e.submitter;b.disabled=true;try{await commit(r);current=r;groupId='ears';$('#new-dialog').close();await renderRecord();}catch(err){toast(message(err));}finally{b.disabled=false;}};

function inputButton(key,camera=false,label){return `<label class="input-button">${label||(camera?'拍照':'选照片')}<input type="file" accept="image/*" ${camera?'capture="environment"':''} data-photo-key="${key}" aria-label="${esc(label||(camera?'拍照':'选照片'))}"></label>`;}
function renderPhotoSlot(item,record){
 return `<article class="photo-slot" data-slot="${item.key}"><div class="slot-label">${item.part}<span>${item.label}${item.required?'':' · 可选'}</span></div><div class="photo-content">${record.photos[item.key]?`<button class="open-photo" data-crop="${item.key}" aria-label="调整${item.part}${item.label}裁剪"><img alt="${item.part} ${item.label}" data-thumb="${item.key}"></button><span class="filled-label">点按裁剪/旋转</span>`:`<div class="add-photo"><span class="plus">＋</span>${inputButton(item.key,true)}${inputButton(item.key)}<p>自动 3:4 竖版取景</p></div>`}</div>${record.photos[item.key]?`<div class="slot-actions">${inputButton(item.key,false,'更换照片')}<button data-remove="${item.key}">移出拼图</button></div>`:''}</article>`;
}
function renderAppendTile(part,stage){
 const base=`body:${part.id}:${stage}`;
 const input=camera=>`<label class="input-button">${camera?'拍照':'相册多选'}<input type="file" accept="image/*" ${camera?'capture="environment"':'multiple'} data-append-base="${base}" aria-label="${part.name}${STATUS[stage]}${camera?'继续拍照':'添加照片'}"></label>`;
 return `<article class="photo-slot add-photo-tile"><div class="slot-label">${part.name}<span>${STATUS[stage]} · 继续添加</span></div><div class="photo-content"><div class="add-photo"><span class="plus">＋</span>${input(true)}${input(false)}<p>可重复添加 · 原图保存</p></div></div></article>`;
}
function renderSupplements(record,g,items){
 if(g.id==='body')return '';
 const extras=items.filter(i=>i.supplement),input=camera=>`<label class="input-button">${camera?'拍摄补充照片':'相册多选'}<input type="file" accept="image/*" ${camera?'capture="environment"':'multiple'} data-extra-group="${g.id}" aria-label="${g.name}${camera?'拍摄补充照片':'添加补充照片'}"></label>`;
 return `<section class="supplement-section"><h3>＋添加补充照片 <span class="count">${extras.length} 张</span></h3><p class="hint">先排列必拍照片，再排列补充照片。补充照片不代替必拍；删除仅移出拼图，原图仍在原图清单。</p><div class="supplement-add">${input(true)}${input(false)}</div><div class="photo-grid">${extras.map(item=>`<div>${renderPhotoSlot({...item,part:item.name||`补充照片 ${item.sequence}`,label:'补充照片'},record).replace('移出拼图','删除补充照片')}<label class="field">图片名称（可选）<input class="supplement-name" data-extra-name="${item.key}" value="${esc(item.name||'')}" maxlength="40" placeholder="例如：左耳清洁物" aria-label="补充照片 ${item.sequence} 图片名称"></label><button class="text-button" data-extra-original="${item.key}">查看原图 ↗</button></div>`).join('')}</div></section>`;
}
function renderInspectionBody(record,items){
 const weight=items.find(i=>i.key==='body:weight:inspection'),legacy=items.filter(i=>i.legacy);
 return `<section class="inspection-part" id="weight-section"><div class="part-heading"><h3>体重</h3><span class="hint">数值必填 · 照片最多 1 张</span></div><div class="photo-grid single-photo">${renderPhotoSlot(weight,record)}</div><label class="weight-field" for="weight" style="margin-top:12px">体重 <span class="required">必填</span><div class="weight-input"><input id="weight" type="number" inputmode="decimal" min="0" step="any" required value="${esc(record.weight)}" placeholder="例如 8.5" aria-label="体重（kg，必填）"><span>kg</span></div></label></section>${BODY_PARTS.map(part=>{
  const detail=record.details[part.id],photos=items.filter(i=>i.key.startsWith(`body:${part.id}:`)&&record.photos[i.key]),stages=detail.mode==='compare'?['before','after']:['inspection'];
  return `<section class="inspection-part" data-inspection-part="${part.id}"><div class="part-heading"><h3>${part.name} <span class="count">${photos.length} 张</span></h3><div class="segmented"><button data-body-mode="${part.id}" data-value="normal" class="${detail.mode==='normal'?'active':''}">检查照片</button><button data-body-mode="${part.id}" data-value="compare" class="${detail.mode==='compare'?'active':''}">护理前后</button></div></div><div class="photo-grid">${photos.map(i=>renderPhotoSlot(i,record)).join('')}${stages.map(stage=>renderAppendTile(part,stage)).join('')}</div><label class="field">${part.name}说明<textarea data-detail-note="${part.id}" maxlength="2000" placeholder="默认：无异常">${esc(detail.note)}</textarea></label></section>`;
 }).join('')}${record.legacyInspectionNote?`<div class="notice"><strong>旧版综合说明已保留</strong><p class="legacy-note">${esc(record.legacyInspectionNote)}</p><p>请核对并将说明填写到上方各独立项目，导出文案将按九项分别输出。</p><label class="legacy-check"><input type="checkbox" id="legacy-reviewed" ${record.legacyReviewed?'checked':''}>已核对旧版说明并填写到各独立项目</label></div>`:''}${legacy.length?`<section class="inspection-part"><h3>旧版综合照片</h3><p class="hint">沿用原有部位标签，可继续调整、替换或移出拼图；原图始终保留。</p><div class="photo-grid">${legacy.map(i=>renderPhotoSlot(i,record)).join('')}</div></section>`:''}`;
}
async function renderRecord(){
 if(!current)return;revokeViews();
 const record=current,g=GROUPS.find(g=>g.id===groupId),cfg=record.groups[g.id],items=groupItems(record,g),splitBody=isInspection(record)&&g.id==='body';
 main.innerHTML=`<section class="record-head"><div class="head-nav"><button class="back" id="back">← 返回首页</button><div style="display:flex;align-items:center;gap:8px"><button id="save-state" class="save-state">已自动保存</button><button class="text-danger" id="rec-trash-btn">删除</button></div></div><div class="record-heading"><div><h1>${esc(record.dog)} <span class="count">/ ${TYPES[record.type]}</span></h1>${record.breed?`<div class="record-breed">${esc(record.breed)}</div>`:''}<p>${esc(record.date)} · 入校周期 ${esc(record.cycle)}</p></div></div>${isInspection(record)&&!splitBody?`<button class="text-button" id="go-weight">体重：${validWeight(record.weight)?`${esc(record.weight)} kg`:'未填写'} · 去综合检查填写 →</button>`:''}</section>${record.type==='care'?`<div class="care-groups">${GROUPS.map(gr=>`<label><input type="checkbox" data-select="${gr.id}" ${record.groups[gr.id].selected?'checked':''}>${gr.name}</label>`).join('')}</div><p class="hint">只检查已拍摄的护理部位；完全未拍的部位无需补齐。护理前后须成对，补充照片不能代替。</p>`:''}<nav class="group-tabs" aria-label="检查部位">${GROUPS.filter(gr=>record.groups[gr.id].selected).map(gr=>`<button class="group-tab ${gr.id===g.id?'active':''}" data-group="${gr.id}">${gr.name}</button>`).join('')}</nav><div class="group-bar"><h2>${g.name}</h2>${splitBody?'<span class="hint">项目分别记录 · 照片可合并拼图</span>':`<div class="segmented"><button data-mode="normal" class="${cfg.mode==='normal'?'active':''}">正常</button><button data-mode="compare" class="${cfg.mode==='compare'?'active':''}">护理前后</button></div>`}</div>${splitBody?renderInspectionBody(record,items):`<div class="photo-grid">${items.filter(item=>!item.supplement).map(item=>renderPhotoSlot(item,record)).join('')}</div>`}${splitBody?'<p class="hint export-hint">请在各部位下继续拍照或相册多选。所有已添加的照片都会加入综合检查拼图；体重仍最多一张。</p>':'<div class="batch"><label class="input-button">批量选照片<input id="batch-input" type="file" accept="image/*" multiple aria-label="批量选择照片"></label><span>按显示顺序填入空位</span></div>'}${renderSupplements(record,g,items)}${splitBody?'':`<label class="field">${g.name}检查 / 护理说明<textarea id="note" maxlength="2000" placeholder="${cfg.mode==='normal'?'默认：无异常':'记录护理情况…'}">${esc(cfg.note)}</textarea></label>`}<div class="export-bar"><select id="quality" aria-label="导出清晰度"><option value="2400">更高清 · 2400 像素宽</option><option value="1800" selected>高清 · 1800 像素宽</option><option value="1200">标准 · 1200 像素宽</option></select><button class="primary" id="export">生成本组拼图 ↗</button></div><button class="primary export-all" id="export-all">一键导出全部JPG ↗</button><p class="hint export-hint">JPG · 高质量 · 中英双语标签 · 白底。较大的组沿用画布内存上限，预览显示实际尺寸。</p><div id="missing" role="status"></div><div class="record-bottom"><button class="secondary" id="copy-report">复制文案</button><button class="secondary" id="originals">原图清单</button><button class="secondary" id="complete">${record.complete?'重新编辑':record.type==='care'?'完成护理':'完成检查'}</button></div>`;
 $('#back').onclick=home;$('#save-state').onclick=()=>save();$('#rec-trash-btn').onclick=e=>askDelete(record.id,e.currentTarget);
 if($('#go-weight'))$('#go-weight').onclick=async()=>{if(!await save())return;groupId='body';await renderRecord();$('#weight').focus();};
 main.querySelectorAll('[data-group]').forEach(b=>b.onclick=async()=>{if(!await save())return;groupId=b.dataset.group;await renderRecord();});
 main.querySelectorAll('[data-mode]').forEach(b=>b.onclick=async()=>{cfg.mode=b.dataset.mode;record.complete=false;if(await save())await renderRecord();});
 main.querySelectorAll('[data-select]').forEach(b=>b.onchange=async()=>{if(!b.checked&&GROUPS.filter(gr=>record.groups[gr.id].selected).length===1){b.checked=true;toast('请至少保留一个护理部位');return;}record.groups[b.dataset.select].selected=b.checked;record.complete=false;if(!record.groups[groupId].selected)groupId=GROUPS.find(gr=>record.groups[gr.id].selected).id;if(await save())await renderRecord();});
 if($('#note'))$('#note').oninput=()=>{cfg.note=$('#note').value;record.complete=false;save();};
 if($('#weight'))$('#weight').oninput=()=>{record.weight=$('#weight').value;$('#weight').setCustomValidity(validWeight(record.weight)?'':'请填写大于 0 的体重数字，单位 kg');record.complete=false;save();};
 main.querySelectorAll('[data-detail-note]').forEach(input=>input.oninput=()=>{record.details[input.dataset.detailNote].note=input.value;record.complete=false;save();});
 main.querySelectorAll('[data-body-mode]').forEach(b=>b.onclick=async()=>{record.details[b.dataset.bodyMode].mode=b.dataset.value;record.complete=false;if(await save())await renderRecord();});
 if($('#legacy-reviewed'))$('#legacy-reviewed').onchange=e=>{record.legacyReviewed=e.target.checked;record.complete=false;save();};
 main.querySelectorAll('[data-photo-key]').forEach(input=>input.onchange=()=>importFiles([...input.files],[input.dataset.photoKey]));
 main.querySelectorAll('[data-append-base]').forEach(input=>input.onchange=()=>{if(busy)return;const files=[...input.files];importFiles(files,appendPhotoKeys(current,input.dataset.appendBase,files.length));});
 if($('#batch-input'))$('#batch-input').onchange=e=>{const missing=items.filter(item=>!item.supplement&&!record.photos[item.key]).map(item=>item.key);if(!missing.length){e.target.value='';toast('本组已填满，可点更换照片');return;}importFiles([...e.target.files],missing);};
 main.querySelectorAll('[data-crop]').forEach(b=>b.onclick=()=>openCrop(b.dataset.crop));
 main.querySelectorAll('[data-remove]').forEach(b=>b.onclick=async()=>{delete record.photos[b.dataset.remove];if(record.supplements)delete record.supplements[b.dataset.remove];record.complete=false;if(await save())await renderRecord();});
 main.querySelectorAll('[data-extra-group]').forEach(input=>input.onchange=()=>{if(busy)return;const files=[...input.files];importFiles(files,supplementKeys(record,input.dataset.extraGroup,files.length));});
 main.querySelectorAll('[data-extra-name]').forEach(input=>input.oninput=()=>{record.supplements[input.dataset.extraName]={name:input.value.trim()};save();});
 main.querySelectorAll('[data-extra-original]').forEach(b=>b.onclick=async()=>{const p=await read('photos',record.photos[b.dataset.extraOriginal]);if(p)showResult({blob:p.blob,name:p.name,width:p.width,height:p.height,original:true});else toast('原图不存在');});
 $('#export-all').onclick=exportAll;
 $('#export').onclick=()=>exportGroup(g);$('#copy-report').onclick=copyReport;$('#originals').onclick=openOriginals;
 $('#complete').onclick=async()=>{if(record.complete){record.complete=false;if(await save())await renderRecord();return;}if(!await requireInspectionFields())return;const photoError=completionPhotoError(record);if(photoError){showMissing(photoError);return;}record.complete=true;if(await save()){toast(record.type==='care'?'护理已完成，可生成图片':'检查已完成，可逐组生成图片');await renderRecord();}};
 status();
 for(const item of items){if(current!==record)break;const id=record.photos[item.key];if(id){const p=await read('photos',id);const img=main.querySelector(`[data-thumb="${item.key}"]`);if(img){if(p?.preview)img.src=imageURL(p.preview);else img.alt='照片无法读取，请重新选择';}}}
}
async function requireInspectionFields(){
 const error=inspectionError(current);if(!error)return true;
 if(groupId!=='body'){if(!await save())return false;groupId='body';await renderRecord();}
 showMissing(error);toast(error);
 if(!validWeight(current.weight)){$('#weight').setCustomValidity(error);$('#weight').reportValidity();$('#weight').focus();}
 return false;
}
function showMissing(text){const el=$('#missing');if(el){el.className='notice';el.textContent=text;el.scrollIntoView({behavior:'smooth',block:'nearest'});}}
function setBusy(value){busy=value;main.querySelectorAll('button,input,textarea,select').forEach(el=>el.disabled=value);}
async function importFiles(files,keys){if(!files.length||busy)return;setBusy(true);let imported=0;try{await writeQueue;for(let i=0;i<Math.min(files.length,keys.length);i++){const file=files[i];if(!file.size)throw Error('照片文件为空，请重新选择');if(file.size>50*1024*1024)throw Error('单张照片超过 50 MB，请选择较小照片');const d=await decode(file);try{if(!d.width||!d.height||d.width*d.height>100000000)throw Error('这张照片尺寸过大，请选择小于一亿像素的照片');const photo={id:crypto.randomUUID(),blob:file,name:file.name||'photo.jpg',type:file.type||'application/octet-stream',width:d.width,height:d.height,crop:{zoom:1,x:0,y:0,rotation:0},createdAt:Date.now(),key:keys[i]};photo.preview=await thumbnail(photo,d);const candidate=structuredClone(current);candidate.photos[keys[i]]=photo.id;candidate.originals ||= [];candidate.originals.push({id:photo.id,key:keys[i]});candidate.complete=false;candidate.updatedAt=Date.now();await commit(candidate,photo);const verified=await read('photos',photo.id);if(verified?.blob?.size!==file.size)throw Error('原图保存校验失败，请重试');current=candidate;imported++;}finally{d.close();}}if(files.length>keys.length)toast(`已保存 ${imported} 张，多选的照片未导入`);else toast(`已保存 ${imported} 张原图，可点照片调整取景`);}catch(e){toast(`${imported?`已保存 ${imported} 张。`:''}${message(e)}`);}finally{setBusy(false);await renderRecord();}}
let cropCommit=null;
async function openCrop(key){if(busy)return;try{const photo=await read('photos',current.photos[key]);await openCropPhoto(photo,async changed=>{await updatePhoto(changed);await renderRecord();});}catch(e){toast(message(e));}}
async function openCropPhoto(photo,onSave){if(busy||$('#crop-dialog').open)return;try{if(!photo)throw Error('原图不存在，请重新导入');cropPhoto=photo;cropDecoded=await decode(photo.blob);cropCommit=onSave;cropValue={zoom:1,x:0,y:0,rotation:0,...cropPhoto.crop};cropValue.rotation=angle(cropValue.rotation);rotationBase=Math.round(cropValue.rotation/90)*90;$('#crop-title').textContent='调整 3:4 竖版取景';$('#original-info').textContent=`原图 ${cropPhoto.width} × ${cropPhoto.height}`;syncCropControls();drawCropPreview();$('#crop-dialog').showModal();}catch(e){cropDecoded?.close();cropDecoded=null;cropCommit=null;toast(message(e));}}
let rotationBase=0;
function syncCropControls(){$('#zoom').value=cropValue.zoom;$('#pan-x').value=cropValue.x;$('#pan-y').value=cropValue.y;$('#rotation').value=angle(cropValue.rotation-rotationBase);$('#rotation-value').textContent=`${cropValue.rotation.toFixed(1)}°`;}
$('#rotation').oninput=()=>{cropValue.rotation=angle(rotationBase+Number($('#rotation').value));$('#rotation-value').textContent=`${cropValue.rotation.toFixed(1)}°`;drawCropPreview();};
$('#rotation-reset').onclick=()=>{rotationBase=0;cropValue.rotation=0;syncCropControls();drawCropPreview();};
for(const [id,step]of [['rotate-left',-90],['rotate-right',90]])$('#'+id).onclick=()=>{rotationBase=angle(rotationBase+step);cropValue.rotation=angle(cropValue.rotation+step);syncCropControls();drawCropPreview();};
function drawCropPreview(){if(!cropDecoded)return;const c=$('#crop-canvas'),ctx=c.getContext('2d');ctx.clearRect(0,0,c.width,c.height);drawCrop(ctx,cropDecoded.image,cropDecoded.width,cropDecoded.height,cropValue,0,0,c.width,c.height);}
['zoom','pan-x','pan-y'].forEach((id,i)=>$('#'+id).oninput=()=>{cropValue[['zoom','x','y'][i]]=Number($('#'+id).value);drawCropPreview();});
$('#crop-reset').onclick=()=>{rotationBase=0;cropValue={zoom:1,x:0,y:0,rotation:0};syncCropControls();drawCropPreview();};
let drag=null;const cropCanvas=$('#crop-canvas');cropCanvas.onpointerdown=e=>{if(!cropValue)return;drag={px:e.clientX,py:e.clientY,x:cropValue.x,y:cropValue.y};cropCanvas.setPointerCapture(e.pointerId);};cropCanvas.onpointermove=e=>{if(!drag)return;const r=cropGeometry(cropDecoded.width,cropDecoded.height,cropValue),scale=cropCanvas.getBoundingClientRect().width/r.sw,a=r.rotation*Math.PI/180,dx=(e.clientX-drag.px)/scale,dy=(e.clientY-drag.py)/scale;cropValue.x=clamp(drag.x-2*(Math.cos(a)*dx+Math.sin(a)*dy)/(Math.max(0,cropDecoded.width-r.bw)||Infinity),-1,1);cropValue.y=clamp(drag.y-2*(-Math.sin(a)*dx+Math.cos(a)*dy)/(Math.max(0,cropDecoded.height-r.bh)||Infinity),-1,1);syncCropControls();drawCropPreview();};cropCanvas.onpointerup=cropCanvas.onpointercancel=()=>drag=null;
$('#crop-save').onclick=async()=>{const b=$('#crop-save');b.disabled=true;try{const changed={...cropPhoto,crop:{...cropValue}},persist=cropCommit;changed.preview=await thumbnail(changed,cropDecoded);await persist(changed);$('#crop-dialog').close();toast('裁剪已保存，原图保留');}catch(e){toast(message(e));}finally{b.disabled=false;}};
$('#crop-dialog').addEventListener('close',()=>{cropDecoded?.close();cropDecoded=null;cropPhoto=null;cropCommit=null;drag=null;cropCanvas.width=600;cropCanvas.height=800;});
$('#original-open').onclick=()=>{if(cropPhoto)showResult({blob:cropPhoto.blob,name:cropPhoto.name,width:cropPhoto.width,height:cropPhoto.height,original:true});};
async function exportGroup(g){
 if(busy||!await save())return;
 const photoStatus=groupPhotoStatus(current,g),allItems=photoStatus.items,missing=photoStatus.missing;
 if(current.type==='care'&&photoStatus.error){showMissing(photoStatus.error);return;}
 if(missing.length){showMissing(`请先补齐：${missing.map(i=>`${i.part}·${i.label}`).join('、')}，再生成本组拼图。`);return;}
 const items=allItems.filter(i=>current.photos[i.key]);
 if(!items.length){showMissing('请至少上传一张本组照片后再生成拼图；综合检查没有照片时，仍可按九项模板复制文案。');return;}
 const context={record:structuredClone(current),group:g,pages:collagePages(items),width:Number($('#quality').value)};
 const button=$('#export');button.textContent='正在生成…';
 try{await renderResultPage(0,context);}finally{button.textContent='生成本组拼图 ↗';}
}
let batchFiles=[],batchURL=null,batchRunning=false,batchStop=false;
function clearBatch(){if(batchURL)URL.revokeObjectURL(batchURL);batchURL=null;batchFiles=[];$('#batch-download').removeAttribute('href');}
function batchShareFiles(){return batchFiles.map(f=>new File([f.blob],f.name,{type:'image/jpeg'}));}
function canShareBatch(){try{return !!(navigator.share&&batchFiles.length&&navigator.canShare?.({files:batchShareFiles()}));}catch{return false;}}
async function exportAll(){
 if(busy||batchRunning)return;batchRunning=true;setBusy(true);if(!await save()){batchRunning=false;setBusy(false);return;}
 const record=structuredClone(current),plan=batchPlan(record,Number($('#quality').value));
 clearBatch();batchStop=false;batchRunning=true;setBusy(true);$('#batch-close').disabled=true;$('#batch-stop').hidden=false;$('#batch-share').disabled=true;$('#batch-download').hidden=true;$('#batch-summary').textContent='';$('#batch-files').textContent='';$('#batch-problems').textContent=plan.skipped.map(s=>`${s.group}未导出：${s.reason}`).join('\n');$('#batch-progress').textContent=`准备生成 ${plan.tasks.length} 张 JPG…`;$('#batch-dialog').showModal();
 try{
  const result=await generateBatch(record,plan,{load:id=>read('photos',id),cancelled:()=>batchStop,progress:p=>{$('#batch-progress').textContent=`生成进度 ${p.processed} / ${p.total} · ${p.name}`;}});
  batchFiles=result.files;$('#batch-summary').textContent=`已生成 ${result.files.length} / ${result.total} 张 JPG · 失败 ${result.failed.length} 张 · 未导出 ${result.skipped.length} 组${result.cancelled?' · 已停止':''}`;
  $('#batch-progress').textContent=result.total?'生成已结束':'没有符合条件的分组，请先补齐必拍照片';
  $('#batch-problems').textContent=[...result.skipped.map(s=>`${s.group}未导出：${s.reason}`),...result.failed.map(f=>`${f.name}：${f.error}`)].join('\n');
  $('#batch-files').textContent=batchFiles.map(f=>`${f.name} · ${f.width} × ${f.height}`).join('\n');
  if(batchFiles.length){
   try{const zip=await zipJpgs(batchFiles,text=>$('#batch-progress').textContent=text);batchURL=URL.createObjectURL(zip);$('#batch-download').href=batchURL;$('#batch-download').download=fileName(`${record.dog}_${TYPES[record.type]}_${record.date}_JPG.zip`);$('#batch-download').textContent=result.failed.length||result.cancelled||result.skipped.length?'打包下载已生成JPG':'打包下载全部JPG';$('#batch-download').hidden=false;$('#batch-progress').textContent=`${batchFiles.length} 张 JPG 已备好，可系统分享或下载 ZIP`;}catch(e){$('#batch-progress').textContent=`ZIP 打包失败：${message(e)}。可系统分享已生成图片，或关闭后重试。`;}
  }
 }catch(e){$('#batch-progress').textContent=`批量导出失败：${message(e)}。原图和记录不受影响。`;}
 finally{batchRunning=false;setBusy(false);$('#batch-close').disabled=false;$('#batch-stop').hidden=true;$('#batch-share').disabled=!canShareBatch();}
}
$('#batch-stop').onclick=()=>{batchStop=true;$('#batch-stop').textContent='正在停止…';};
$('#batch-close').onclick=()=>{if(!batchRunning)$('#batch-dialog').close();};
$('#batch-dialog').addEventListener('cancel',e=>{if(batchRunning)e.preventDefault();});
$('#batch-dialog').addEventListener('close',()=>{clearBatch();$('#batch-stop').textContent='停止生成';});
$('#batch-share').onclick=()=>{
 if(batchRunning||!canShareBatch())return;
 navigator.share({files:batchShareFiles(),title:'犬只检查与护理 JPG'}).then(()=>{$('#batch-progress').textContent='已交给系统分享界面，请确认保存结果。';}).catch(e=>{$('#batch-progress').textContent=e.name==='AbortError'?'已取消分享，仍可下载 ZIP。':'多图分享未完成，请改用 ZIP 下载，或单组导出。';});
};
function refreshPageNav(){
 const count=resultPageContext?.pages.length||0;$('#page-nav').hidden=count<2;
 $('#page-position').textContent=count?`第 ${resultPageIndex+1} / ${count} 张 · 请逐张保存`:'';
 $('#previous-page').disabled=busy||resultPageIndex===0;$('#next-page').disabled=busy||resultPageIndex>=count-1;
}
async function renderResultPage(index,context=resultPageContext){
 if(busy||!context||index<0||index>=context.pages.length)return;
 const ticket=++resultTicket;resultPageContext=context;setBusy(true);refreshPageNav();
 $('#share').disabled=true;$('#download').setAttribute('aria-disabled','true');$('#download').style.pointerEvents='none';
 if($('#result-dialog').open)$('#result-status').textContent=`正在生成第 ${index+1} 张…`;
 try{
  const {record,group,pages,width}=context;
  const result=await renderCollage({items:pages[index],width,...collageText(record,group),load:key=>read('photos',record.photos[key])});
  if(ticket!==resultTicket||resultPageContext!==context)return;
  resultPageIndex=index;const suffix=pages.length>1?`_${index+1}-${pages.length}`:'';
  showResult({...result,name:`${record.dog}_${TYPES[record.type]}_${group.name}_${record.date}${suffix}.jpg`,pageContext:context});
 }catch(e){if(ticket===resultTicket){const text=`${message(e)}。可改用标准清晰度后重试，原图不会受影响。`;if($('#result-dialog').open)$('#result-status').textContent=text;else showMissing(text);}}
 finally{setBusy(false);refreshPageNav();$('#download').removeAttribute('aria-disabled');$('#download').style.pointerEvents='';$('#share').disabled=!(resultFile&&navigator.share&&navigator.canShare?.({files:[resultFile]}));}
}
function showResult({blob,name,width,height,original=false,pageContext=null}){
 if(!pageContext)resultTicket++;resultPageContext=pageContext;
 if(resultURL)URL.revokeObjectURL(resultURL);resultURL=URL.createObjectURL(blob);resultFile=new File([blob],name.replace(/[\/:*?"<>|]/g,'_'),{type:blob.type||'application/octet-stream'});
 $('#result-title').textContent=original?'原始照片':'本组拼图已生成';$('#result-info').textContent=`${width} × ${height} 像素 · ${(blob.size/1048576).toFixed(2)} MB · ${original?'浏览器提供的原文件':'JPG / JPEG · 高质量'}`;
 $('#result-image').src=resultURL;$('#result-image').alt=original?'原始照片预览':'导出的护理拼图';$('#download').href=resultURL;$('#download').download=resultFile.name;
 $('#share').disabled=!(navigator.share&&navigator.canShare?.({files:[resultFile]}));$('#result-status').textContent=$('#share').disabled?'当前浏览器不支持文件分享，可下载或长按图片保存。':'';
 refreshPageNav();if(!$('#result-dialog').open)$('#result-dialog').showModal();
}
$('#previous-page').onclick=()=>renderResultPage(resultPageIndex-1);
$('#next-page').onclick=()=>renderResultPage(resultPageIndex+1);
$('#download').onclick=e=>{if(busy)e.preventDefault();};
$('#share').onclick=()=>{if(!resultFile)return;$('#result-status').textContent='';navigator.share({files:[resultFile],title:resultFile.name}).then(()=>{$('#result-status').textContent='已交给系统分享界面，请确认保存或发送结果。';}).catch(e=>{$('#result-status').textContent=e.name==='AbortError'?'已取消，图片仍可保存。':'分享未完成。可长按图片保存，或下载到「文件」App。';});};
$('#result-dialog').addEventListener('close',()=>{resultTicket++;resultPageContext=null;resultPageIndex=0;refreshPageNav();$('#result-image').removeAttribute('src');if(resultURL)URL.revokeObjectURL(resultURL);resultURL=null;resultFile=null;});
async function openOriginals(){let dlg=$('#originals-dialog');if(!dlg){dlg=document.createElement('dialog');dlg.id='originals-dialog';document.body.append(dlg);}const originals=current.originals||Object.entries(current.photos).map(([key,id])=>({id,key}));dlg.innerHTML=`<div class="dialog-top"><h2>本条记录的原图</h2><button class="icon-button" aria-label="关闭">×</button></div><p class="hint">更换或移出拼图的原图也保留在这里。请逐张保存到系统。</p><div>${originals.length?originals.map((p,i)=>{const item=photoLabelForKey(current,p.key);return `<button class="record-item" data-original="${p.id}"><span>${i+1}. ${esc(item.part)} · ${esc(item.label||'检查照片')}</span><span class="count">查看 ↗</span></button>`;}).join(''):'<p class="hint">还没有保存的原图</p>'}</div>`;dlg.querySelector('.icon-button').onclick=()=>dlg.close();dlg.querySelectorAll('[data-original]').forEach(b=>b.onclick=async()=>{const p=await read('photos',b.dataset.original);if(p)showResult({blob:p.blob,name:p.name,width:p.width,height:p.height,original:true});else toast('原图不存在');});dlg.showModal();}
async function copyReport(){if(!await requireInspectionFields()||!await save())return;const text=report(current);try{await navigator.clipboard.writeText(text);toast('检查文案已复制');}catch{let d=$('#text-dialog');if(!d){d=document.createElement('dialog');d.id='text-dialog';document.body.append(d);}d.innerHTML='<div class="dialog-top"><h2>检查文案</h2><button class="icon-button">×</button></div><p class="hint">长按下方文案选择并复制。</p><textarea readonly style="min-height:250px"></textarea>';d.querySelector('textarea').value=text;d.querySelector('button').onclick=()=>d.close();d.showModal();}}
document.querySelectorAll('[data-close]').forEach(b=>b.onclick=()=>b.closest('dialog').close());
$('#brand').onclick=e=>{e.preventDefault();home();};$('#help').onclick=async()=>{$('#help-dialog').showModal();const estimate=await navigator.storage?.estimate?.().catch(()=>null);$('#storage-info').textContent=estimate?`网站已用约 ${(estimate.usage/1048576).toFixed(1)} MB。请及时将重要照片保存到系统。`:'请及时将重要照片保存到系统。';};
const migration=migrationUI({prepare:async()=>{if(busy)throw Error('请等待当前照片处理完成');if(current&&!await save())throw Error('当前记录尚未保存，请先重试保存');await writeQueue;if(saveFailed)throw Error('记录保存失败，请先重试');setBusy(true);},finish:async changed=>{setBusy(false);if(changed){current=null;await home();}}});
$('#migration').onclick=()=>{if(busy){toast('请等待当前照片处理完成');return;}$('#help-dialog').close();migration.open();};
$('#persist').onclick=async()=>{try{const kept=await navigator.storage?.persist?.();$('#storage-info').textContent=kept?'浏览器已允许持久化保存；手动清除网站数据仍会删除记录。':'浏览器尚未允许持久化保存，请及时保存重要照片。';}catch{toast('当前浏览器无法申请，请及时保存重要照片');}};
function onlineState(){$('#connection').textContent=`${navigator.onLine?'本机保存 · 照片不上传':'当前离线 · 可继续记录拼图'}`;}window.addEventListener('online',onlineState);window.addEventListener('offline',onlineState);onlineState();
window.addEventListener('beforeunload',e=>{if(busy||pendingWrites||saveFailed||itemsPage.pending||checkoutPage.pending){e.preventDefault();e.returnValue='';}});

let offlineManager=null,offlineLoad=0;
async function offline(){
 if(offlineManager){offlineManager.start({repair:true});return;}
 const ticket=++offlineLoad;let timer;
 const retry=$('#offline-retry');retry.hidden=true;$('#offline-status').textContent='离线缓存准备中';
 try{
  const module=await Promise.race([import(`./offline.js?boot=v12-${ticket}`),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('缓存检查组件加载超时，在线拍照和拼图仍可使用')),15000);})]);
  clearTimeout(timer);if(ticket!==offlineLoad)return;offlineManager=module.attachOfflineUI();
 }catch(e){clearTimeout(timer);if(ticket!==offlineLoad)return;$('#offline-status').textContent='离线缓存失败';$('#offline-detail').textContent=e.message;retry.hidden=false;retry.disabled=false;retry.onclick=offline;}
}
offline();
home();
purgeExpiredTrash().catch(()=>{});
