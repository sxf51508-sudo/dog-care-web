import {collagePages} from './core.js';
import {fileName} from './batch.js';
import {decode,drawCrop,toBlob,JPEG_QUALITY} from './imaging.js';
import {localDate,textLines,renderItemsCollage} from './items-core.js';

export function makeCheckoutRecord({dog='',breed='',date=localDate(),cycle='',arrivalRecord=null}={}){
 const d=date||localDate();
 const snapshotItems=arrivalRecord
  ? (arrivalRecord.items||[]).filter(it=>Array.isArray(it.photos)&&it.photos.length>0).map(it=>({
     id:crypto.randomUUID(),
     sourceItemId:it.id,
     name:String(it.name||'').trim(),
     arrivalPhotos:it.photos.map(p=>({photoId:typeof p==='string'?p:p.photoId})).filter(p=>p.photoId),
     checkoutPhotos:[],
     note:''
    }))
  : [];
 return {
  id:crypto.randomUUID(),
  type:'checkout_items',
  dog:String(dog||arrivalRecord?.dog||'').trim(),
  breed:String(breed||arrivalRecord?.breed||'').trim(),
  date:d,
  cycle:cycle||arrivalRecord?.cycle||d,
  sourceArrivalId:arrivalRecord?.id||null,
  sourceArrivalDate:arrivalRecord?.date||null,
  snapshotItems,
  addedItems:[],
  overallNote:'',
  versions:[],
  createdAt:Date.now(),
  updatedAt:Date.now(),
  complete:false,
  photos:{},
  originals:[],
  schemaVersion:5
 };
}

export function createFormalVersion(record){
 const nextNum=(Array.isArray(record.versions)?record.versions.length:0)+1;
 return {
  version:nextNum,
  createdAt:Date.now(),
  date:record.date||localDate(),
  snapshotItems:structuredClone(record.snapshotItems||[]),
  addedItems:structuredClone(record.addedItems||[]),
  overallNote:String(record.overallNote||'')
 };
}

export function compareEligibleItems(source){
 return (source.snapshotItems||[]).filter(it=>
  Array.isArray(it.arrivalPhotos)&&it.arrivalPhotos.length>0&&
  Array.isArray(it.checkoutPhotos)&&it.checkoutPhotos.length>0
 );
}

export function standaloneCheckoutEntries(source,showItemNotes=false){
 const list=[];
 const all=[...(source.snapshotItems||[]),...(source.addedItems||[])];
 for(const item of all){
  const photos=Array.isArray(item.checkoutPhotos)?item.checkoutPhotos:[];
  if(!photos.length)continue;
  const itemName=(item.name||'').trim();
  const note=showItemNotes?(item.note||'').trim():'';
  photos.forEach((p,idx)=>{
   const photoId=typeof p==='string'?p:p.photoId;
   if(!photoId)return;
   const label=itemName?(photos.length>1?`${itemName} (${idx+1}/${photos.length})`:itemName):'';
   list.push({
    key:photoId,
    name:label,
    note:idx===photos.length-1&&note?`备注：${note}`:''
   });
  });
 }
 return list;
}

export function checkoutStandalonePlan(record,source,width,{showItemNotes=false,showOverallNote=false}={}){
 const entries=standaloneCheckoutEntries(source,showItemNotes);
 if(!entries.length)throw Error('还没有拍摄任何离校物品照片，无法生成独立离校物品图');
 const date=source.date||record.date||localDate();
 const title=`${String(record.dog||'').trim()} ${String(record.breed||'').trim()} 离校物品图`.trim();
 const pages=collagePages(entries);
 const overall=showOverallNote&&String(source.overallNote||'').trim()?`整体备注：${String(source.overallNote).trim()}`:'';
 return {
  tasks:pages.map((items,i)=>({
   items,
   width,
   title,
   date,
   footerText:i===pages.length-1?overall:'',
   name:fileName(`${String(record.dog||'').trim()}_${String(record.breed||'').trim()}_离校物品图_${date}_${i+1}-${pages.length}.jpg`)
  })),
  skipped:[]
 };
}

// Group compare items into pages where each page holds <= 12 photos (or a single large item if >12)
export function paginateCompareItems(items,maxPhotosPerPage=12){
 const pages=[];
 let current=[],count=0;
 for(const item of items){
  const itemCount=(item.arrivalPhotos?.length||0)+(item.checkoutPhotos?.length||0);
  if(current.length&&count+itemCount>maxPhotosPerPage){
   pages.push(current);
   current=[];count=0;
  }
  current.push(item);
  count+=itemCount;
 }
 if(current.length)pages.push(current);
 return pages;
}

export function checkoutComparePlan(record,source,width,{showItemNotes=false,showOverallNote=false}={}){
 const eligible=compareEligibleItems(source);
 if(!eligible.length)throw Error('没有同时包含「到校照片」和「离校照片」的物品，无法生成对比拼图');
 const date=source.date||record.date||localDate();
 const title=`${String(record.dog||'').trim()} ${String(record.breed||'').trim()} 到校/离校物品对比`.trim();
 const pages=paginateCompareItems(eligible,12);
 const overall=showOverallNote&&String(source.overallNote||'').trim()?`整体备注：${String(source.overallNote).trim()}`:'';
 return {
  tasks:pages.map((items,i)=>({
   items,
   width,
   title,
   date,
   showItemNotes,
   footerText:i===pages.length-1?overall:'',
   pageIndex:i,
   pageTotal:pages.length,
   name:fileName(`${String(record.dog||'').trim()}_${String(record.breed||'').trim()}_离校物品对比_${date}_${i+1}-${pages.length}.jpg`)
  })),
  skipped:[]
 };
}

function compareLayout(items,width,title,measure,{showItemNotes=false,footerText=''}={}){
 const padding=Math.round(width*0.026);
 const colGap=Math.round(width*0.028);
 const innerGap=Math.round(width*0.012);
 const sectionGap=Math.round(width*0.026);
 const contentW=width-padding*2;
 const halfW=(contentW-colGap)/2;
 const titleSize=Math.round(width*0.027);
 const subSize=Math.round(width*0.017);
 const itemTitleSize=Math.round(width*0.021);
 const badgeSize=Math.round(width*0.017);
 const noteSize=Math.round(width*0.017);

 const titleLines=textLines(title,contentW,t=>measure(t,titleSize));
 let y=padding+titleLines.length*titleSize*1.38+Math.round(width*0.036);

 const colHeaderY=y;
 const colHeaderH=Math.round(badgeSize*2.1);
 y+=colHeaderH+Math.round(width*0.014);

 const blocks=[];
 for(const item of items){
  const blockTop=y;
  const itemName=(item.name||'').trim();
  const nameLines=itemName?textLines(itemName,contentW,t=>measure(t,itemTitleSize)):[];
  let innerY=blockTop+(nameLines.length?nameLines.length*itemTitleSize*1.35+Math.round(width*0.01):0);

  const placeSide=(photos,startX)=>{
   const cols=photos.length>=3?2:1;
   const cellW=(halfW-innerGap*(cols-1))/cols;
   const cellH=cellW*4/3;
   const placed=[];
   photos.forEach((p,idx)=>{
    const c=idx%cols,r=Math.floor(idx/cols);
    placed.push({
     photoId:typeof p==='string'?p:p.photoId,
     x:startX+c*(cellW+innerGap),
     y:innerY+r*(cellH+innerGap),
     w:cellW,
     h:cellH
    });
   });
   const rows=Math.ceil(photos.length/cols);
   return {placed,height:rows*cellH+Math.max(0,rows-1)*innerGap};
  };

  const left=placeSide(item.arrivalPhotos||[],padding);
  const right=placeSide(item.checkoutPhotos||[],padding+halfW+colGap);
  const photosBottom=innerY+Math.max(left.height,right.height);

  const noteText=showItemNotes&&(item.note||'').trim()?`备注：${item.note.trim()}`:'';
  const noteLines=noteText?textLines(noteText,contentW,t=>measure(t,noteSize)):[];
  const noteY=photosBottom+Math.round(width*0.012);
  const blockBottom=noteLines.length?noteY+noteLines.length*noteSize*1.4:photosBottom;

  blocks.push({
   blockTop,blockBottom,nameLines,
   left:left.placed,right:right.placed,
   noteLines,noteY
  });
  y=blockBottom+sectionGap;
 }

 const footerLines=footerText?textLines(footerText,contentW,t=>measure(t,noteSize)):[];
 const footerTop=y-sectionGap+(footerLines.length?Math.round(width*0.022):0);
 const footerHeight=footerLines.length?Math.round(width*0.018)+footerLines.length*noteSize*1.45:0;
 const height=Math.ceil(footerTop+footerHeight+padding);

 return {
  width,height,padding,colGap,halfW,contentW,
  titleSize,subSize,itemTitleSize,badgeSize,noteSize,
  titleLines,colHeaderY,colHeaderH,blocks,footerLines,footerTop
 };
}

export async function renderCompareCollage({items,width,title,date,showItemNotes=false,footerText='',load}){
 const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
 if(!ctx)throw Error('无法创建图片，请关闭其他页面后重试');
 const measure=(text,size)=>{ctx.font=`${size}px -apple-system, sans-serif`;return ctx.measureText(text).width;};
 let layout=compareLayout(items,width,title,measure,{showItemNotes,footerText});
 while(layout.width*layout.height>10000000){
  width=Math.floor(width*Math.sqrt(9900000/(layout.width*layout.height)));
  layout=compareLayout(items,width,title,measure,{showItemNotes,footerText});
 }
 canvas.width=layout.width;canvas.height=layout.height;
 try{
  ctx.fillStyle='#ffffff';ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.textBaseline='top';ctx.textAlign='left';

  // Header
  ctx.fillStyle='#263746';ctx.font=`600 ${layout.titleSize}px -apple-system, sans-serif`;
  layout.titleLines.forEach((line,i)=>ctx.fillText(line,layout.padding,layout.padding+i*layout.titleSize*1.38));
  ctx.fillStyle='#748390';ctx.font=`${layout.subSize}px -apple-system, sans-serif`;
  ctx.fillText(date,layout.padding,layout.padding+layout.titleLines.length*layout.titleSize*1.38+Math.round(layout.width*0.008));

  // Column badges: 到校 | 离校
  const drawColHeader=(x,text,bg,fg)=>{
   ctx.fillStyle=bg;
   ctx.fillRect(x,layout.colHeaderY,layout.halfW,layout.colHeaderH);
   ctx.fillStyle=fg;
   ctx.font=`600 ${layout.badgeSize}px -apple-system, sans-serif`;
   ctx.textAlign='center';ctx.textBaseline='middle';
   ctx.fillText(text,x+layout.halfW/2,layout.colHeaderY+layout.colHeaderH/2);
   ctx.textAlign='left';ctx.textBaseline='top';
  };
  drawColHeader(layout.padding,'到校 · Arrival','#EAF3FA','#24658E');
  drawColHeader(layout.padding+layout.halfW+layout.colGap,'离校 · Check-out','#E8F5EE','#1F6B48');

  // Item blocks
  for(let bIdx=0;bIdx<layout.blocks.length;bIdx++){
   const block=layout.blocks[bIdx];
   if(bIdx>0){
    ctx.strokeStyle='#E4E9EF';ctx.lineWidth=Math.max(1,layout.width*0.0012);
    const sepY=block.blockTop-Math.round(layout.width*0.013);
    ctx.beginPath();ctx.moveTo(layout.padding,sepY);ctx.lineTo(layout.width-layout.padding,sepY);ctx.stroke();
   }
   if(block.nameLines.length){
    ctx.fillStyle='#263746';ctx.font=`600 ${layout.itemTitleSize}px -apple-system, sans-serif`;
    block.nameLines.forEach((line,i)=>ctx.fillText(line,layout.padding,block.blockTop+i*layout.itemTitleSize*1.35));
   }
   for(const cell of [...block.left,...block.right]){
    const photo=await load(cell.photoId);
    if(!photo)throw Error('照片丢失，请检查原图后重试');
    const decoded=await decode(photo.blob);
    try{
     ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';
     drawCrop(ctx,decoded.image,decoded.width,decoded.height,photo.crop,cell.x,cell.y,cell.w,cell.h);
    }finally{decoded.close();}
   }
   if(block.noteLines.length){
    ctx.fillStyle='#5c6e7e';ctx.font=`${layout.noteSize}px -apple-system, sans-serif`;
    block.noteLines.forEach((line,i)=>ctx.fillText(line,layout.padding,block.noteY+i*layout.noteSize*1.4));
   }
  }

  // Overall footer note (last page only)
  if(layout.footerLines.length){
   ctx.strokeStyle='#E4E9EF';ctx.lineWidth=Math.max(1,layout.width*0.0012);
   ctx.beginPath();ctx.moveTo(layout.padding,layout.footerTop);ctx.lineTo(layout.width-layout.padding,layout.footerTop);ctx.stroke();
   ctx.fillStyle='#263746';ctx.font=`${layout.noteSize}px -apple-system, sans-serif`;
   layout.footerLines.forEach((line,i)=>ctx.fillText(line,layout.padding,layout.footerTop+Math.round(layout.width*0.014)+i*layout.noteSize*1.45));
  }

  const blob=await toBlob(canvas,'image/jpeg',JPEG_QUALITY);
  if(blob.type!=='image/jpeg')throw Error('当前浏览器未能生成 JPG，请重试');
  return {blob,width:canvas.width,height:canvas.height};
 }finally{canvas.width=canvas.height=1;}
}

export async function generateCheckoutExport(plan,mode,{load,progress=()=>{},cancelled=()=>false}={}){
 const files=[],failed=[];let processed=0;
 const renderFn=mode==='compare'?renderCompareCollage:renderItemsCollage;
 for(const task of plan.tasks){
  if(cancelled())break;
  progress({processed,total:plan.tasks.length,name:task.name});
  try{
   const result=await renderFn({...task,load});
   files.push({...result,name:task.name});
  }catch(e){
   failed.push({name:task.name,error:e?.message||'生成失败'});
  }
  processed++;
  progress({processed,total:plan.tasks.length,name:task.name});
 }
 return {files,failed,processed,total:plan.tasks.length,cancelled:processed<plan.tasks.length};
}
