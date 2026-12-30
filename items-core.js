import {collagePages} from './core.js';
import {fileName,generateBatch} from './batch.js';
import {decode,drawCrop,toBlob,JPEG_QUALITY} from './imaging.js';

export function localDate(date=new Date()){
 return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
}

export function makeArrivalItemsRecord({dog='',breed='',date=localDate(),cycle=''}={}){
 const d=date||localDate();
 return {
  id:crypto.randomUUID(),
  type:'arrival_items',
  dog:String(dog).trim(),
  breed:String(breed).trim(),
  date:d,
  cycle:cycle||d,
  createdAt:Date.now(),
  updatedAt:Date.now(),
  complete:false,
  photos:{},
  originals:[],
  items:[{id:crypto.randomUUID(),name:'',photos:[]}],
  schemaVersion:5
 };
}

export function flattenArrivalItemsPhotos(record){
 const list=[];
 for(const item of (record.items||[])){
  const itemName=(item.name||'').trim();
  const photos=Array.isArray(item.photos)?item.photos:[];
  photos.forEach((p,idx)=>{
   const photoId=typeof p==='string'?p:p.photoId;
   if(!photoId)return;
   const label=itemName?(photos.length>1?`${itemName} (${idx+1}/${photos.length})`:itemName):'';
   list.push({key:photoId,photoId,itemId:item.id,name:label,rawItemName:itemName});
  });
 }
 return list;
}

export function itemsError(draft){
 if(!String(draft.dog||'').trim())return '请填写狗狗名字';
 if(!String(draft.breed||'').trim())return '请填写狗狗品种';
 const count=Array.isArray(draft.items)?flattenArrivalItemsPhotos(draft).length:(draft.photos?.length||0);
 if(!count)return '请先拍摄或添加至少一张物品照片';
 return '';
}

export function itemsTitle(draft,suffix='到校物品图'){
 return `${String(draft.dog||'').trim()} ${String(draft.breed||'').trim()} ${suffix}`.trim();
}

export function itemsPlan(draft,width,date=draft.date||localDate(),suffix='到校物品图'){
 const error=itemsError(draft);if(error)throw Error(error);
 const flat=Array.isArray(draft.items)
  ? flattenArrivalItemsPhotos(draft)
  : (draft.photos||[]).map(p=>({key:p.id,name:p.itemName||''}));
 const pages=collagePages(flat);
 return {
  tasks:pages.map((photos,i)=>({
   items:photos.map(p=>({key:p.key,name:p.name||''})),
   width,
   title:itemsTitle(draft,suffix),
   date,
   name:fileName(`${String(draft.dog||'').trim()}_${String(draft.breed||'').trim()}_${suffix}_${date}_${i+1}-${pages.length}.jpg`)
  })),
  skipped:[]
 };
}

// Measure without truncating or inventing names. Empty names have no label block.
export function textLines(text,maxWidth,measure){
 if(!text)return [];
 const lines=[];
 for(const paragraph of String(text).split('\n')){
  let line='';for(const character of paragraph){if(line&&measure(line+character)>maxWidth){lines.push(line);line='';}line+=character;}
  lines.push(line);
 }
 return lines;
}

export function itemsLayout(items,width,title,measure=(text,size)=>[...text].length*size,footerText=''){
 if(!items.length||items.length>12)throw Error('每张物品图需有 1–12 张照片');
 if(!Number.isFinite(width)||width<600||width>2400)throw Error('导出尺寸无效');
 const cols=items.length===1?1:2,padding=width*.024,gap=width*.018,cw=(width-2*padding-gap*(cols-1))/cols,ch=cw*4/3;
 const titleSize=width*.028,labelSize=width*.021,noteSize=width*.018;
 const titleLines=textLines(title,width-2*padding,t=>measure(t,titleSize));
 const header=padding+titleLines.length*titleSize*1.4+width*.05;
 const bottoms=Array(cols).fill(header),cells=items.map((item,i)=>{
  const col=i%cols,x=padding+col*(cw+gap),y=bottoms[col];
  const lines=textLines(item.name,cw,t=>measure(t,labelSize));
  const noteLines=item.note?textLines(item.note,cw,t=>measure(t,noteSize)):[];
  const labelHeight=lines.length?width*.009+lines.length*labelSize*1.35:0;
  const noteHeight=noteLines.length?width*.008+noteLines.length*noteSize*1.38:0;
  bottoms[col]=y+ch+labelHeight+noteHeight+gap;
  return {key:item.key,x,y,w:cw,h:ch,lines,noteLines,labelHeight,noteHeight};
 });
 const footerLines=footerText?textLines(footerText,width-2*padding,t=>measure(t,noteSize)):[];
 const footerTop=Math.max(...bottoms)-gap+(footerLines.length?width*.02:0);
 const footerHeight=footerLines.length?width*.02+footerLines.length*noteSize*1.45:0;
 return {
  width,
  height:Math.ceil(footerTop+footerHeight+padding),
  padding,header,titleLines,titleSize,labelSize,noteSize,cells,footerLines,footerTop
 };
}

export async function renderItemsCollage({items,width,title,date,load,footerText=''}){
 const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
 if(!ctx)throw Error('无法创建图片，请关闭其他页面后重试');
 const measure=(text,size)=>{ctx.font=`${size}px -apple-system, sans-serif`;return ctx.measureText(text).width;};
 let layout=itemsLayout(items,width,title,measure,footerText);
 while(layout.width*layout.height>10000000){
  width=Math.floor(width*Math.sqrt(9900000/(layout.width*layout.height)));
  layout=itemsLayout(items,width,title,measure,footerText);
 }
 canvas.width=layout.width;canvas.height=layout.height;
 try{
  ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.textBaseline='top';
  ctx.fillStyle='#263746';ctx.font=`600 ${layout.titleSize}px -apple-system, sans-serif`;
  layout.titleLines.forEach((line,i)=>ctx.fillText(line,layout.padding,layout.padding+i*layout.titleSize*1.4));
  ctx.fillStyle='#748390';ctx.font=`${layout.width*.018}px -apple-system, sans-serif`;
  ctx.fillText(date,layout.padding,layout.padding+layout.titleLines.length*layout.titleSize*1.4+layout.width*.008);
  for(const cell of layout.cells){
   const photo=await load(cell.key);if(!photo)throw Error('物品照片无法读取，请重新选择');
   const decoded=await decode(photo.blob);
   try{
    ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';
    drawCrop(ctx,decoded.image,decoded.width,decoded.height,photo.crop,cell.x,cell.y,cell.w,cell.h);
   }finally{decoded.close();}
   let curY=cell.y+cell.h;
   if(cell.lines.length){
    ctx.fillStyle='#263746';ctx.textAlign='center';ctx.font=`600 ${layout.labelSize}px -apple-system, sans-serif`;
    cell.lines.forEach((line,i)=>ctx.fillText(line,cell.x+cell.w/2,curY+layout.width*.009+i*layout.labelSize*1.35));
    curY+=cell.labelHeight;
   }
   if(cell.noteLines.length){
    ctx.fillStyle='#5c6e7e';ctx.textAlign='left';ctx.font=`${layout.noteSize}px -apple-system, sans-serif`;
    cell.noteLines.forEach((line,i)=>ctx.fillText(line,cell.x,curY+layout.width*.008+i*layout.noteSize*1.38));
   }
   ctx.textAlign='left';
  }
  if(layout.footerLines.length){
   ctx.strokeStyle='#e4e9ef';ctx.lineWidth=Math.max(1,layout.width*0.0012);
   ctx.beginPath();ctx.moveTo(layout.padding,layout.footerTop);ctx.lineTo(layout.width-layout.padding,layout.footerTop);ctx.stroke();
   ctx.fillStyle='#263746';ctx.textAlign='left';ctx.font=`${layout.noteSize}px -apple-system, sans-serif`;
   layout.footerLines.forEach((line,i)=>ctx.fillText(line,layout.padding,layout.footerTop+layout.width*.016+i*layout.noteSize*1.45));
  }
  const blob=await toBlob(canvas,'image/jpeg',JPEG_QUALITY);
  if(blob.type!=='image/jpeg')throw Error('当前浏览器未能生成 JPG，请重试');
  return {blob,width:canvas.width,height:canvas.height};
 }finally{canvas.width=canvas.height=1;}
}

export function generateItems(draft,plan,options={}){
 const loadPhoto=options.load||(async id=>draft.photos?.find(p=>p.id===id));
 const recordProxy={photos:Object.fromEntries(plan.tasks.flatMap(t=>t.items.map(i=>[i.key,i.key])))};
 return generateBatch(recordProxy,plan,{load:loadPhoto,render:renderItemsCollage,...options});
}
