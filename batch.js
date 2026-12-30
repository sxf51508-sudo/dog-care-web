import {GROUPS,TYPES,groupPhotoStatus,collagePages,collageText} from './core.js';
import {renderCollage} from './imaging.js';
export const fileName=name=>String(name).replace(/[\\/:*?"<>|\u0000-\u001f]/g,'_');
export function batchPlan(record,width){
 const tasks=[],skipped=[];
 for(const group of GROUPS.filter(g=>record.groups[g.id].selected)){
  const {missing,filled,unused,error}=groupPhotoStatus(record,group);
  if(record.type==='care'&&unused)continue;
  if(missing.length||!filled.length||error){skipped.push({group:group.name,reason:missing.length?`缺少必拍照片：${missing.map(i=>i.part+'·'+i.label).join('、')}`:error||'没有照片'});continue;}
  const pages=collagePages(filled);
  pages.forEach((items,i)=>tasks.push({group,items,width,...collageText(record,group),name:fileName(`${record.dog}_${TYPES[record.type]}_${group.name}_${record.date}${pages.length>1?`_${i+1}-${pages.length}`:''}.jpg`)}));
 }
 return {tasks,skipped};
}
export async function generateBatch(record,plan,{load,render=renderCollage,progress=()=>{},cancelled=()=>false}={}){
 const files=[],failed=[];let processed=0;
 for(const task of plan.tasks){
  if(cancelled())break;
  progress({processed,total:plan.tasks.length,name:task.name,files,failed});
  try{const result=await render({...task,load:key=>load(record.photos[key])});files.push({...result,name:task.name});}
  catch(e){failed.push({name:task.name,error:e?.message||'生成失败'});}
  processed++;progress({processed,total:plan.tasks.length,name:task.name,files,failed});
 }
 return {files,failed,processed,total:plan.tasks.length,cancelled:processed<plan.tasks.length,skipped:plan.skipped};
}
