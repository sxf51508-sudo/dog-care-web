import {openDB} from './store.js';
import {snapshot,createBackup,inspectBackup,importBackup} from './backup.js';
export function migrationUI({prepare,finish}){
 const dialog=document.createElement('dialog');dialog.id='migration-dialog';
 dialog.innerHTML='<div class="dialog-top"><h2>档案备份与迁移</h2><button class="icon-button" id="migration-close" aria-label="关闭迁移">×</button></div><p>旧网址和新网址的本机档案互不相通。请先在有历史记录的 Safari 或主屏幕 App 内导出，再到新网址导入。</p><p class="hint">包括全部检查文字、品种、裁剪位置、原图、缩略图，以及被替换或移出拼图的原图。文件只在本机处理，不上传。</p><button class="primary wide" id="backup-create">生成完整备份</button><div id="backup-ready" hidden><p class="hint" id="backup-summary"></p><div class="button-row"><a class="secondary" id="backup-download" download>下载备份文件</a><button class="secondary" id="backup-share">存储到「文件」</button></div><p class="hint">生成不等于已保存。请确认「文件」App 中存在备份；可用下方选择文件再次校验。备份含原始照片，请妥善保管。</p></div><hr><label>选择已保存的备份文件<input type="file" id="backup-input" accept=".dogcare,application/octet-stream" aria-label="选择犬只护理备份文件"></label><p class="hint" id="backup-preview"></p><button class="primary wide" id="backup-import" disabled>导入并核对原图</button><p class="hint">导入会保留已有档案；若有相同编号则整次停止，避免覆盖。请关闭本网站的其他标签页，并保留旧站和备份，直至新站照片、文案、拼图全部核对完成。Safari 与主屏幕的数据可能分开，需要分别检查、导出和导入。</p><p id="migration-status" role="status" aria-live="polite" class="hint"></p>';
 document.body.append(dialog);
 const $=s=>dialog.querySelector(s),status=text=>{$('#migration-status').textContent=text;};
 let running=false,checked=null,archive=null,url=null;
 const error=e=>e.name==='QuotaExceededError'?'手机空间不足，导入未完成。本次新增内容已撤回，请保留旧站和备份。':e.message||'操作失败，请保留旧站和备份';
 function controls(){dialog.querySelectorAll('button,input').forEach(el=>el.disabled=running);$('#backup-import').disabled=running||!checked;$('#backup-share').disabled=running||!archive||!navigator.canShare?.({files:[archive]});$('#backup-download').style.pointerEvents=running?'none':'';}
 async function task(work){if(running)return;running=true;controls();let changed=false,acquired=false;try{await prepare();acquired=true;changed=await work();}catch(e){status(error(e));}finally{running=false;if(acquired)await finish(!!changed);controls();}}
 $('#migration-close').onclick=()=>dialog.close();dialog.addEventListener('cancel',e=>{if(running)e.preventDefault();});
 $('#backup-create').onclick=()=>task(async()=>{
  status('正在读取本机全部档案…');const db=await openDB(),data=await snapshot(db);
  const out=await createBackup(data,{origin:location.origin,progress:status});
  if(url)URL.revokeObjectURL(url);
  archive=new File([out.blob],`犬只护理_完整备份_${new Date().toISOString().replace(/[:.]/g,'-')}.dogcare`,{type:'application/octet-stream'});url=URL.createObjectURL(archive);
  $('#backup-download').href=url;$('#backup-download').download=archive.name;$('#backup-ready').hidden=false;
  $('#backup-summary').textContent=`${out.records} 条记录 · ${out.photos} 张原图（含历史原图） · ${(archive.size/1048576).toFixed(1)} MB`;
  status('备份已生成。请下载或存储到「文件」，原站数据仍然保留。');return false;
 });
 $('#backup-share').onclick=()=>{if(!archive||running)return;navigator.share({files:[archive],title:'犬只护理完整备份'}).then(()=>status('已交给系统，请确认已在「文件」App 中存储备份。')).catch(e=>status(e.name==='AbortError'?'已取消，仍可下载备份文件。':error(e)));};
 $('#backup-input').onchange=()=>task(async()=>{
  checked=null;$('#backup-preview').textContent='';const file=$('#backup-input').files[0];if(!file)return false;
  status('正在校验备份文件…');checked=await inspectBackup(file,status);
  $('#backup-preview').textContent=`校验通过：${checked.records.length} 条记录、${checked.photos.length} 张原图。备份时间：${checked.manifest.createdAt}`;
  status('文件完整、照片校验通过。确认在目标网址后，点「导入并核对原图」。');return false;
 });
 $('#backup-import').onclick=()=>task(async()=>{
  if(!checked)return false;status('正在导入，请勿关闭页面…');
  const out=await importBackup(await openDB(),checked,status);checked=null;
  status(`导入并读回校验完成：${out.records} 条记录、${out.photos} 张原图。请打开档案核对照片、文案，并生成一张拼图。旧站和备份请继续保留。`);return true;
 });
 return {open(){dialog.showModal();controls();}};
}
