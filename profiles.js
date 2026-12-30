import {TYPES,identityLine,recordProgressText,formatTime} from './core.js';
import {allRecords,trashedRecords,moveToTrash,restoreFromTrash,deleteRecord,TRASH_RETENTION_MS} from './store.js';

export function createProfilesPage({main,home,openRecord,toast}){
 const $=s=>main.querySelector(s);
 const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

 function groupByDog(records){
  const map=new Map();
  for(const r of records){
   const key=`${(r.dog||'').trim()}||${(r.breed||'').trim()}`;
   if(!map.has(key))map.set(key,{key,dog:r.dog||'未命名',breed:r.breed||'',records:[],updatedAt:0});
   const entry=map.get(key);
   entry.records.push(r);
   if((r.updatedAt||0)>entry.updatedAt)entry.updatedAt=r.updatedAt||0;
  }
  return [...map.values()].sort((a,b)=>b.updatedAt-a.updatedAt);
 }

 async function openProfiles(filterText=''){
  const records=await allRecords();
  const dogs=groupByDog(records);
  main.innerHTML=`
   <section class="record-head">
    <div class="head-nav">
     <button class="back" id="prof-back">← 返回首页</button>
    </div>
    <div class="record-heading">
     <div>
      <h1>狗狗档案 <span class="count">${dogs.length} 只</span></h1>
      <p>按最近操作时间倒序排列；点击进入查看各入校周期的完整检查、护理与物品记录。</p>
     </div>
    </div>
   </section>
   <div class="search-bar">
    <input id="prof-search" class="search-input" type="search" value="${esc(filterText)}" placeholder="搜索狗狗名字或品种…" aria-label="搜索狗狗名字或品种">
   </div>
   <div id="prof-list" class="dog-list"></div>
  `;
  $('#prof-back').onclick=home;
  const renderList=()=>{
   const q=$('#prof-search').value.trim().toLowerCase();
   const matched=dogs.filter(d=>`${d.dog} ${d.breed}`.toLowerCase().includes(q));
   $('#prof-list').innerHTML=matched.length?matched.map(d=>`
    <button class="dog-row" data-dog-key="${esc(d.key)}">
     <div class="dog-row-main">
      <strong>${esc(d.dog)}</strong>
      ${d.breed?`<span class="dog-row-breed">${esc(d.breed)}</span>`:''}
      <span class="dog-row-meta">${d.records.length} 条记录</span>
     </div>
     <span class="row-arrow">›</span>
    </button>
   `).join(''):`<div class="empty">${q?'没有找到匹配的狗狗档案':'还没有档案记录，返回首页即可开始记录。'}</div>`;
   main.querySelectorAll('[data-dog-key]').forEach(btn=>btn.onclick=()=>{
    const found=dogs.find(d=>d.key===btn.dataset.dogKey);
    if(found)openDogDetail(found.dog,found.breed);
   });
  };
  $('#prof-search').oninput=renderList;
  renderList();
 }

 async function openDogDetail(dog,breed){
  const all=await allRecords();
  const list=all.filter(r=>(r.dog||'').trim()===dog&&(r.breed||'').trim()===breed).sort((a,b)=>b.updatedAt-a.updatedAt);
  const cycles=new Map();
  const unlinked=[];
  for(const r of list){
   if(r.cycle){
    if(!cycles.has(r.cycle))cycles.set(r.cycle,[]);
    cycles.get(r.cycle).push(r);
   }else{
    unlinked.push(r);
   }
  }
  const sortedCycles=[...cycles.entries()].sort((a,b)=>b[0].localeCompare(a[0]));
  const typeOrder={entry:1,arrival_items:2,care:3,exit:4,checkout_items:5};

  const renderRecRow=r=>`
   <div class="cycle-rec-row">
    <button class="cycle-rec-main" data-open-rec="${esc(r.id)}">
     <div>
      <span class="type-tag type-${esc(r.type)}">${esc(TYPES[r.type]||'记录')}</span>
      <span class="rec-date">${esc(r.date||'')}</span>
      <p class="hint">${esc(recordProgressText(r))}</p>
     </div>
     <span class="row-arrow">›</span>
    </button>
    <button class="text-danger sm-del" data-trash-rec="${esc(r.id)}">删除</button>
   </div>
  `;

  main.innerHTML=`
   <section class="record-head">
    <div class="head-nav">
     <button class="back" id="det-back">← 狗狗档案</button>
    </div>
    <div class="record-heading">
     <div>
      <h1>${esc(dog)} ${breed?`<span class="count">/ ${esc(breed)}</span>`:''}</h1>
      <p>共 ${list.length} 条记录 · ${sortedCycles.length} 个入校周期</p>
     </div>
    </div>
   </section>

   ${sortedCycles.map(([cycle,recs],idx)=>{
    const ordered=[...recs].sort((a,b)=>(typeOrder[a.type]||9)-(typeOrder[b.type]||9)||b.updatedAt-a.updatedAt);
    return `<details class="cycle-card" ${idx===0?'open':''}>
     <summary class="cycle-summary">
      <div><strong>入校周期 · ${esc(cycle)}</strong><span class="count">${ordered.length} 条记录</span></div>
      <span class="cycle-toggle">展开 / 收起</span>
     </summary>
     <div class="cycle-body">${ordered.map(renderRecRow).join('')}</div>
    </details>`;
   }).join('')}

   ${unlinked.length?`
    <details class="cycle-card" open>
     <summary class="cycle-summary">
      <div><strong>未关联记录</strong><span class="count">${unlinked.length} 条</span></div>
     </summary>
     <div class="cycle-body">${unlinked.map(renderRecRow).join('')}</div>
    </details>
   `:''}

   ${!list.length?'<div class="empty">该狗狗暂无有效记录。</div>':''}
  `;
  $('#det-back').onclick=()=>openProfiles();
  main.querySelectorAll('[data-open-rec]').forEach(btn=>btn.onclick=()=>openRecord(btn.dataset.openRec));
  main.querySelectorAll('[data-trash-rec]').forEach(btn=>btn.onclick=async()=>{
   if(!confirm('确认将这条记录移入回收站？（保留 30 天，可在回收站恢复，已导出的相册图片不受影响）'))return;
   await moveToTrash(btn.dataset.trashRec);
   toast('已移入回收站（保留 30 天）');
   await openDogDetail(dog,breed);
  });
 }

 async function openTrash(){
  const trashed=await trashedRecords();
  const now=Date.now();
  main.innerHTML=`
   <section class="record-head">
    <div class="head-nav">
     <button class="back" id="trash-back">← 返回首页</button>
    </div>
    <div class="record-heading">
     <div>
      <h1>回收站 <span class="count">${trashed.length} 条</span></h1>
      <p>删除的记录会在此保留 30 天，到期后自动清理。永久清理时会自动保护仍被其他记录或历史版本引用的原图。</p>
     </div>
    </div>
   </section>
   <div class="trash-list">
    ${trashed.length?trashed.map(r=>{
     const leftDays=Math.max(1,Math.ceil((TRASH_RETENTION_MS-(now-(r.deletedAt||now)))/(24*60*60*1000)));
     return `<div class="trash-card">
      <div>
       <strong>${esc(identityLine(r))}</strong> <span class="type-tag type-${esc(r.type)}">${esc(TYPES[r.type]||'记录')}</span>
       <p class="hint">记录日期 ${esc(r.date||'')} · 删除于 ${formatTime(r.deletedAt)} · 剩余 ${leftDays} 天</p>
      </div>
      <div class="trash-actions">
       <button class="secondary sm-btn" data-restore="${esc(r.id)}">恢复</button>
       <button class="text-danger sm-btn" data-purge="${esc(r.id)}">永久删除</button>
      </div>
     </div>`;
    }).join(''):'<div class="empty">回收站是空的。</div>'}
   </div>
  `;
  $('#trash-back').onclick=home;
  main.querySelectorAll('[data-restore]').forEach(btn=>btn.onclick=async()=>{
   await restoreFromTrash(btn.dataset.restore);
   toast('记录已恢复到狗狗档案');
   await openTrash();
  });
  main.querySelectorAll('[data-purge]').forEach(btn=>btn.onclick=async()=>{
   if(!confirm('确认永久删除这条记录？永久删除后无法恢复（仍被其他记录引用的原图会自动保留）。'))return;
   await deleteRecord(btn.dataset.purge);
   toast('已永久删除');
   await openTrash();
  });
 }

 return {openProfiles,openDogDetail,openTrash};
}
