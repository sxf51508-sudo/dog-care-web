export const GROUPS=[
 {id:'ears',name:'耳朵',parts:['左耳','右耳']},
 {id:'teeth',name:'牙齿',parts:['正面牙齿','左侧牙齿','右侧牙齿']},
 {id:'eyes',name:'眼睛',parts:['左眼','右眼']},
 {id:'limbs',name:'四肢脚底',parts:['左前脚','右前脚','左后脚','右后脚']},
 {id:'body',name:'综合检查',parts:['全身','皮肤','其他部位']}
];
export const TYPES={entry:'入校检查',exit:'离校检查',care:'在校护理',arrival_items:'到校物品图',checkout_items:'离校物品核对'};
export const TYPE_EN={entry:'Check-in Inspection',exit:'Check-out Inspection',care:'In-school Care',arrival_items:'Arrival Items',checkout_items:'Check-out Items'};
export const BODY_PARTS=[{id:'coat',name:'皮毛'},{id:'headneck',name:'头颈'},{id:'trunk',name:'躯干'},{id:'anus',name:'肛门'}];
export const GROUP_EN={ears:'Ears',teeth:'Teeth',eyes:'Eyes',limbs:'Paws',body:'Comprehensive Inspection'};
export const PART_EN={
 '左耳':'Left Ear','右耳':'Right Ear','左眼':'Left Eye','右眼':'Right Eye','牙齿':'Teeth',
 '正面牙齿':'Front Teeth','左侧牙齿':'Left Teeth','右侧牙齿':'Right Teeth',
 '左前脚':'Left Front Paw','右前脚':'Right Front Paw','左后脚':'Left Rear Paw','右后脚':'Right Rear Paw',
 '左前肢':'Left Front Paw','右前肢':'Right Front Paw','左后肢':'Left Rear Paw','右后肢':'Right Rear Paw',
 '四肢脚底':'Paws','四肢':'Paws','体重':'Weight','皮毛':'Coat','头颈':'Head and Neck','躯干':'Trunk','肛门':'Anus',
 '全身':'Whole Body','皮肤':'Skin','其他部位':'Other Area','自定义部位':'Custom Area'
};
export const STATUS={normal:'正常',inspection:'检查照片',before:'护理前',after:'护理后'};
export const STATUS_EN={normal:'Normal',inspection:'Inspection Photo',before:'Before',after:'After'};
export const clamp=(v,min,max)=>Math.min(max,Math.max(min,v));
export const isInspection=record=>record.type==='entry'||record.type==='exit';
export const angle=value=>{const n=Number(value);return Number.isFinite(n)?((n+180)%360+360)%360-180:0;};
export function cropGeometry(w,h,crop={}){
 const rotation=angle(crop.rotation),r=rotation*Math.PI/180,c=Math.abs(Math.cos(r)),s=Math.abs(Math.sin(r));
 const zoom=clamp(Number(crop.zoom)||1,1,4),x=clamp(Number(crop.x)||0,-1,1),y=clamp(Number(crop.y)||0,-1,1);
 const unit=Math.min(w/(3*c+4*s),h/(3*s+4*c))/zoom,sw=3*unit,sh=4*unit,bw=c*sw+s*sh,bh=s*sw+c*sh;
 return {rotation,sw,sh,bw,bh,cx:bw/2+Math.max(0,w-bw)*(x+1)/2,cy:bh/2+Math.max(0,h-bh)*(y+1)/2};
}
export function cropRect(w,h,crop={}){
 const zoom=clamp(Number(crop.zoom)||1,1,4),x=clamp(Number(crop.x)||0,-1,1),y=clamp(Number(crop.y)||0,-1,1);
 let sw=w,sh=w*4/3;if(sh>h){sh=h;sw=h*3/4;}sw/=zoom;sh/=zoom;
 return {sx:(w-sw)*(x+1)/2,sy:(h-sh)*(y+1)/2,sw,sh};
}
export function photoItem(key,part,stage,required=true){return {key,part,stage,label:STATUS[stage],required};}
export function keysFor(group,mode){return group.parts.flatMap((part,i)=>(mode==='compare'?['before','after']:['normal']).map(stage=>photoItem(`${group.id}:${i}:${stage}`,part,stage)));}
export function itemLabels(item){
 if(item.supplement)return {zh:item.name?.trim()||`补充照片 ${item.sequence}`,en:item.nameEn?.trim()||`Supplementary Photo ${item.sequence}`};
 const part={zh:item.part,en:PART_EN[item.part]||'Custom Area'};
 return ['normal','inspection'].includes(item.stage)?part:{zh:`${part.zh} · ${STATUS[item.stage]||item.label}`,en:`${part.en} · ${STATUS_EN[item.stage]||'Inspection Photo'}`};
}
export function supplementItems(record,group){return Object.keys(record.photos).filter(key=>key.startsWith(group.id+':extra:')).map((key,i)=>({...photoItem(key,'补充照片','supplement',false),supplement:true,sequence:i+1,name:record.supplements?.[key]?.name,nameEn:record.supplements?.[key]?.nameEn}));}
export function supplementKeys(record,groupId,count){
 if(!GROUPS.slice(0,4).some(g=>g.id===groupId))throw Error('该分组不支持补充照片');
 return Array.from({length:count},()=>`${groupId}:extra:${crypto.randomUUID()}`);
}
export function groupItems(record,group){
 if(!isInspection(record)||group.id!=='body')return keysFor(group,record.groups[group.id].mode).concat(supplementItems(record,group));
 const items=[photoItem('body:weight:inspection','体重','inspection',false)];
 for(const part of BODY_PARTS){
  const mode=record.details?.[part.id]?.mode||'normal',active=mode==='compare'?['before','after']:['inspection'];
  for(const stage of ['inspection','before','after']){
   const base=`body:${part.id}:${stage}`,keys=Object.keys(record.photos).filter(key=>key===base||key.startsWith(base+':'));
   if(!keys.length&&active.includes(stage))keys.push(base);
   keys.forEach((key,index)=>items.push({...photoItem(key,part.name,stage,false),sequence:index+1}));
  }
 }
 // Numeric body keys belong to the original three-slot template. Preserve their identity.
 const body=GROUPS.find(g=>g.id==='body');
 for(const item of keysFor(body,'normal').concat(keysFor(body,'compare'))){if(record.photos[item.key])items.push({...item,required:false,legacy:true});}
 return items;
}
export function photoLabelForKey(record,key){
 const [groupId,partId,stage]=key.split(':'),g=GROUPS.find(g=>g.id===groupId);
 if(partId==='extra')return supplementItems(record,g).find(i=>i.key===key)||{...photoItem(key,'补充照片','supplement',false),supplement:true,sequence:1,...record.supplements?.[key]};
 const part=groupId==='body'?(partId==='weight'?'体重':BODY_PARTS.find(p=>p.id===partId)?.name||g?.parts[Number(partId)]):g?.parts[Number(partId)];
 return photoItem(key,part||'照片',stage);
}
export function appendPhotoKeys(record,base,count){
 const [group,part,stage,extra]=base.split(':');
 if(group!=='body'||!BODY_PARTS.some(p=>p.id===part)||!['inspection','before','after'].includes(stage)||extra!==undefined)throw Error('该位置不支持追加多张照片');
 const reserved=new Set(Object.keys(record.photos));return Array.from({length:count},()=>{let key=base;while(reserved.has(key))key=base+':'+crypto.randomUUID();reserved.add(key);return key;});
}
export function collagePages(items){return Array.from({length:Math.ceil(items.length/12)},(_,i)=>items.slice(i*12,(i+1)*12));}
export function collageText(record,group){return {title:[group.name,GROUP_EN[group.id]],subtitle:[`${TYPES[record.type]}  |  ${record.date}`,TYPE_EN[record.type]]};}
export function identityLine(record){return [record.dog,record.breed].map(s=>String(s??'').replace(/[\r\n]+/g,' ').trim()).filter(Boolean).join(' ');}
export function latestDogInfo(records,dog){const found=records.filter(r=>r.dog===dog.trim()).sort((a,b)=>b.updatedAt-a.updatedAt);return {breed:found.find(r=>r.breed?.trim())?.breed||'',cycle:found[0]?.cycle};}
export function layout(count,width=1800){
 if(!Number.isInteger(count)||count<1||count>20)throw Error('每组需有 1–20 张照片');
 const cols=count===1?1:2,rows=Math.ceil(count/cols),padding=width*.024,gap=width*.014,header=width*.118,label=width*.059,footer=width*.035;
 const cw=(width-padding*2-gap*(cols-1))/cols,ch=cw*4/3,height=Math.ceil(header+rows*(ch+label)+gap*(rows-1)+footer);
 return {width,height,cols,rows,padding,gap,header,label,footer,cw,ch};
}
export function safeLayout(count,width){let l=layout(count,width);if(l.width*l.height>10000000){l=layout(count,Math.floor(width*Math.sqrt(10000000/(l.width*l.height))));}return l;}
export function normalizeRecord(record){
 const r=structuredClone(record);
 r.breed=String(r.breed??'').trim();
 r.photos ||= {};
 if(isInspection(r)){
  r.weight ??= '';r.details ||= {};
  for(const p of BODY_PARTS)r.details[p.id]={note:'',mode:'normal',...r.details[p.id]};
  if((r.schemaVersion||1)<2&&r.groups?.body?.note?.trim()){r.legacyInspectionNote=r.groups.body.note;r.legacyReviewed=false;}
 }
 if(r.type==='arrival_items'){
  r.items=Array.isArray(r.items)?r.items:[];
 }
 if(r.type==='checkout_items'){
  r.snapshotItems=Array.isArray(r.snapshotItems)?r.snapshotItems:[];
  r.addedItems=Array.isArray(r.addedItems)?r.addedItems:[];
  r.versions=Array.isArray(r.versions)?r.versions:[];
  r.overallNote=String(r.overallNote??'');
 }
 r.supplements ||= {};r.schemaVersion=5;return r;
}
export function recordProgressText(record){
 if(!record)return '';
 if(isInspection(record)){
  const requiredSlots=GROUPS.filter(g=>g.id!=='body').flatMap(g=>keysFor(g,record.groups?.[g.id]?.mode||'normal'));
  const filledCount=requiredSlots.filter(i=>record.photos?.[i.key]).length;
  const totalParts=GROUPS.slice(0,4).reduce((n,g)=>n+g.parts.length,0);
  const doneParts=GROUPS.slice(0,4).reduce((n,g)=>n+g.parts.filter((_,idx)=>{
   const mode=record.groups?.[g.id]?.mode||'normal';
   if(mode==='compare')return record.photos?.[`${g.id}:${idx}:before`]&&record.photos?.[`${g.id}:${idx}:after`];
   return !!record.photos?.[`${g.id}:${idx}:normal`];
  }).length,0);
  const weightDone=validWeight(record.weight)?1:0;
  return `${TYPES[record.type]} · 检查进度 ${doneParts+weightDone}/${totalParts+1}项${record.complete?' · 已完成':' · 待继续'}`;
 }
 if(record.type==='care'){
  const count=Object.keys(record.photos||{}).length;
  return `在校护理 · 已拍 ${count} 张照片${record.complete?' · 已完成':' · 待继续'}`;
 }
 if(record.type==='arrival_items'){
  const items=Array.isArray(record.items)?record.items:[];
  const photoCount=items.reduce((n,it)=>n+(it.photos?.length||0),0);
  return `到校物品图 · ${items.length} 件物品 / ${photoCount} 张照片${record.complete?' · 已完成':' · 待继续'}`;
 }
 if(record.type==='checkout_items'){
  const snap=Array.isArray(record.snapshotItems)?record.snapshotItems:[];
  const added=Array.isArray(record.addedItems)?record.addedItems:[];
  const checked=snap.filter(it=>it.checkoutPhotos?.length>0).length;
  const vCount=Array.isArray(record.versions)?record.versions.length:0;
  const vTag=vCount?` · V${vCount}`:'';
  return `离校物品核对 · 已拍 ${checked}/${snap.length} 件${added.length?` (+${added.length}新增)`:''}${vTag}${record.complete?' · 已完成':' · 待继续'}`;
 }
 return TYPES[record.type]||'记录';
}
export function formatTime(ts){
 if(!ts)return '';
 const d=new Date(ts),pad=n=>String(n).padStart(2,'0');
 return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
export function makeRecord(type,dog,date,cycle,breed=''){
 return normalizeRecord({id:crypto.randomUUID(),type,dog:dog.trim(),breed:breed.trim(),date,cycle:cycle||date,createdAt:Date.now(),updatedAt:Date.now(),complete:false,photos:{},groups:Object.fromEntries(GROUPS.map(g=>[g.id,{selected:type!=='care'||g.id==='ears',mode:type==='care'?'compare':'normal',note:''}]))});
}
export function validWeight(value){const s=String(value??'').trim();return /^(?:\d+(?:\.\d+)?|\.\d+)$/.test(s)&&Number.isFinite(Number(s))&&Number(s)>0;}
export function inspectionError(record){
 if(!isInspection(record))return '';
 if(!validWeight(record.weight))return '请在综合检查中填写大于 0 的体重数字，单位 kg';
 if(record.legacyInspectionNote&&!record.legacyReviewed)return '请先核对旧版综合说明，并将内容填写到各独立项目';
 return '';
}
export function groupPhotoStatus(record,group){
 let items=groupItems(record,group),unused=false;
 if(record.type==='care'){
  const active=new Set();
  if(record.groups[group.id].selected)group.parts.forEach((_,index)=>{if(['normal','before','after'].some(stage=>record.photos[`${group.id}:${index}:${stage}`]))active.add(String(index));});
  items=record.groups[group.id].selected?items.filter(item=>item.supplement||active.has(item.key.split(':')[1])):[];
  unused=active.size===0&&!items.some(item=>item.supplement);
 }
 const missing=items.filter(item=>item.required&&!record.photos[item.key]),filled=items.filter(item=>record.photos[item.key]);
 let error='';
 if(record.type==='care'){
  if(missing.length)error=`请先补齐：${missing.map(item=>`${item.part}·${item.label}`).join('、')}，再生成护理拼图。`;
  else if(!filled.length)error='请先为本次实际护理的部位添加照片，再生成拼图。';
  else if(!filled.some(item=>!item.supplement))error='补充照片不能代替护理部位照片，请先拍摄本次护理部位的必要照片。';
 }
 return {items,missing,filled,unused,error};
}
export function missingRequiredPhotos(record){return GROUPS.filter(g=>record.groups[g.id].selected).flatMap(g=>groupPhotoStatus(record,g).missing.map(i=>`${g.name}·${i.part}·${i.label}`));}
export function completionPhotoError(record){
 if(record.type==='care'){
  const active=GROUPS.filter(g=>record.groups[g.id].selected).map(group=>({group,status:groupPhotoStatus(record,group)})).filter(entry=>!entry.status.unused);
  if(!active.length)return '请先为本次实际护理的部位添加照片，再完成护理。';
  const invalid=active.find(entry=>entry.status.error);return invalid?`${invalid.group.name}：${invalid.status.error}`:'';
 }
 const missing=missingRequiredPhotos(record);return missing.length?`还有 ${missing.length} 张照片未完成：${missing.join('、')}。可继续拍摄；已填完整的组可以先生成。`:'';
}
export function report(record){
 if(isInspection(record)){
  const error=inspectionError(record);if(error)throw Error(error);
  const note=id=>record.groups[id]?.note?.trim()||'无异常',detail=id=>record.details?.[id]?.note?.trim()||'无异常';
  const line=value=>String(value??'').replace(/[\r\n]+/g,' ').trim();
  const custom=(Array.isArray(record.customChecks)?record.customChecks:[]).filter(p=>p?.note?.trim()).map(p=>`${line(p.name)||'自定义检查'}：${line(p.note)}`);
  return [`${identityLine(record)}${TYPES[record.type]}🧸`,`1️⃣体重：${Number(record.weight)}kg`,`2️⃣耳朵：${line(note('ears'))}`,`3️⃣牙齿：${line(note('teeth'))}`,`4️⃣眼睛：${line(note('eyes'))}`,`5️⃣皮毛：${line(detail('coat'))}`,`6️⃣头颈：${line(detail('headneck'))}`,`7️⃣躯干：${line(detail('trunk'))}`,`8️⃣四肢：${line(note('limbs'))}`,`9️⃣肛门：${line(detail('anus'))}`,...custom,`日期：${record.date}`].join('\n');
 }
 const notes=GROUPS.filter(g=>record.groups[g.id].selected).map(g=>record.groups[g.id].note).filter(note=>typeof note==='string'&&note.trim());
 return [`${identityLine(record)} 护理`,...notes].join('\n');
}
