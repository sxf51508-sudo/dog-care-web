import {cropRect,cropGeometry,safeLayout,itemLabels} from './core.js';
export const JPEG_QUALITY=0.98;
export function decode(blob){return new Promise((resolve,reject)=>{const url=URL.createObjectURL(blob),img=new Image();img.onload=()=>resolve({image:img,width:img.naturalWidth,height:img.naturalHeight,close(){img.src='';URL.revokeObjectURL(url);}});img.onerror=()=>{URL.revokeObjectURL(url);reject(Error('这张图片无法读取。请从相册重新选择，或改用 JPEG / PNG；已保存的照片不会被替换。'));};img.src=url;});}
export function toBlob(canvas,type='image/jpeg',quality=JPEG_QUALITY){return new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error('图片生成失败，请选择标准清晰度后重试')),type,quality));}
export function drawCrop(ctx,image,w,h,crop,x,y,tw,th){
 const r=cropGeometry(w,h,crop);
 if(!r.rotation){const old=cropRect(w,h,crop);ctx.drawImage(image,old.sx,old.sy,old.sw,old.sh,x,y,tw,th);return;}
 ctx.save();try{ctx.beginPath();ctx.rect(x,y,tw,th);ctx.clip();ctx.translate(x+tw/2,y+th/2);ctx.scale(tw/r.sw,th/r.sh);ctx.rotate(r.rotation*Math.PI/180);ctx.drawImage(image,-r.cx,-r.cy,w,h);}finally{ctx.restore();}
}
export async function thumbnail(photo,decoded){const d=decoded||await decode(photo.blob);const c=document.createElement('canvas');c.width=300;c.height=400;try{drawCrop(c.getContext('2d'),d.image,d.width,d.height,photo.crop,0,0,300,400);return await toBlob(c,'image/jpeg',.82);}finally{c.width=c.height=1;if(!decoded)d.close();}}
export async function renderCollage({items,width,title,subtitle,load}){
 const l=safeLayout(items.length,width),c=document.createElement('canvas');c.width=l.width;c.height=l.height;
 try{const ctx=c.getContext('2d');if(!ctx)throw Error('无法创建图片，请关闭其他页面后重试');ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);ctx.textBaseline='middle';
 const titleLines=Array.isArray(title)?title:[title],subtitleLines=Array.isArray(subtitle)?subtitle:[subtitle];
 const headerLine=(text,y,size,color,weight='400')=>{ctx.fillStyle=color;ctx.font=`${weight} ${Math.round(l.width*size)}px -apple-system, sans-serif`;ctx.fillText(text,l.padding,l.width*y,l.width-l.padding*2);};
 headerLine(titleLines[0],.029,.025,'#171d1b','600');if(titleLines[1])headerLine(titleLines[1],.055,.017,'#39463e');headerLine(subtitleLines[0],.082,.014,'#68716d');if(subtitleLines[1])headerLine(subtitleLines[1],.101,.012,'#68716d');
 for(let i=0;i<items.length;i++){const item=items[i],photo=await load(item.key);if(!photo)throw Error('照片丢失，请重新导入后生成');const d=await decode(photo.blob);try{const x=l.padding+(i%l.cols)*(l.cw+l.gap),y=l.header+Math.floor(i/l.cols)*(l.ch+l.label+l.gap);ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';drawCrop(ctx,d.image,d.width,d.height,photo.crop,x,y,l.cw,l.ch);const labels=itemLabels(item);ctx.textAlign='center';ctx.fillStyle='#303a34';ctx.font=`${Math.round(l.width*.018)}px -apple-system, sans-serif`;ctx.fillText(labels.zh,x+l.cw/2,y+l.ch+l.label*.31,l.cw);ctx.fillStyle='#59665d';ctx.font=`${Math.round(l.width*.014)}px -apple-system, sans-serif`;ctx.fillText(labels.en,x+l.cw/2,y+l.ch+l.label*.73,l.cw);ctx.textAlign='left';}finally{d.close();}}
 const blob=await toBlob(c,'image/jpeg',JPEG_QUALITY);if(blob.type!=='image/jpeg')throw Error('当前浏览器未能生成 JPG，请重新打开后重试');return {blob,width:c.width,height:c.height};
 }finally{c.width=c.height=1;}
}
