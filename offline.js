import './offline-shared.js';
const O=globalThis.DogCareOffline;
export class OfflineManager{
 constructor({serviceWorker=globalThis.navigator?.serviceWorker,storage=globalThis.caches,base=globalThis.location?.href,secure=globalThis.isSecureContext,onState=()=>{},deadline=45000,probe=3000}={}){
  this.sw=serviceWorker;this.storage=storage;this.base=new URL('./',base).href;this.secure=secure;this.onState=onState;this.deadline=deadline;this.probe=Math.min(probe,deadline);this.generation=0;this.running=false;this.info={version:O.VERSION};
  this.sw?.addEventListener('message',e=>{
   const d=e.data;if(d?.type!=='DOG_CARE_OFFLINE_PROGRESS'||d.version!==O.VERSION)return;this.latest=d;
   if(this.running&&this.state==='preparing'&&d.phase==='caching')this.show('preparing',`正在缓存 ${d.done} / ${d.total}：${d.file}`);
   if(!this.running&&d.phase==='cached')this.start();
  });
  this.sw?.addEventListener('controllerchange',()=>{if(!this.running)this.start();});
 }
 show(state,detail){this.state=state;this.info.state=state;this.info.detail=detail;this.onState({state,detail,info:this.info});}
 async check(){
  const audit=await O.timeout(O.audit(this.storage,this.base),Math.min(8000,this.deadline),'读取或校验本机缓存超时');this.info.cache=audit;
  const controller=this.sw.controller;this.info.controller=controller?{script:controller.scriptURL,state:controller.state}:null;
  if(!controller||controller.state!=='activated')return {ready:false,reason:'页面尚未被已激活的 Service Worker 接管'};
  if(controller.scriptURL!==new URL('./sw.js',this.base).href)return {ready:false,reason:'当前页面仍由其他工作线程接管，需要本项目工作线程接管后才能离线使用'};
  const reply=await new Promise(resolve=>{
   const channel=new MessageChannel();let ended=false;const finish=v=>{if(ended)return;ended=true;clearTimeout(timer);channel.port1.close();channel.port2.close();resolve(v);};
   const timer=setTimeout(()=>finish(null),this.probe);channel.port1.onmessage=e=>finish(e.data);
   try{controller.postMessage({type:'DOG_CARE_VERSION'},[channel.port2]);}catch{finish(null);}
  });
  this.info.workerReply=reply;
  return {ready:reply?.cache===O.VERSION&&reply?.ready===true&&audit.ready,reason:reply?.cache!==O.VERSION?'旧版缓存尚未更新或当前工作线程没有响应':audit.reason};
 }
 start({repair=false}={}){
  if(this.running)return this.promise;
  this.running=true;const ticket=++this.generation,started=Date.now();this.latest=null;this.show('preparing','正在检查注册、页面接管和完整资源…');
  this.promise=O.timeout(this.run(ticket,started,repair),this.deadline,'缓存安装或接管超时，请检查网络后重试。在线拍照和拼图仍可使用。').catch(e=>{
   if(ticket===this.generation){this.generation++;this.show('failed',e.message||'缓存准备失败，请重试');}return false;
  }).finally(()=>{this.running=false;});return this.promise;
 }
 async run(ticket,started,repair){
  const active=()=>ticket===this.generation;
  if(!this.secure)throw Error('当前页面不是安全连接，需要 HTTPS 才能准备离线缓存');
  if(!this.sw||!this.storage)throw Error('当前浏览器没有开放离线缓存，请使用 Safari 普通浏览模式');
  const before=await this.check();if(!active())return false;
  if(before.ready){this.show('ready','全部必要资源已校验，当前页面已由对应版本接管。请再在飞行模式下重新打开实测。');return true;}
  this.show('preparing','正在注册或更新缓存工作线程…');
  let registration;
  try{registration=await O.timeout(this.sw.register(new URL('./sw.js',this.base).href,{scope:this.base,updateViaCache:'none'}),Math.min(12000,this.deadline),'工作线程注册超时，网站或脚本可能无法访问');}
  catch(e){throw Error(`工作线程注册失败：${e.message}`);}
  if(!active())return false;
  if(repair&&this.info.workerReply?.cache===O.VERSION)registration.active?.postMessage({type:'DOG_CARE_OFFLINE_RETRY'});
  if(repair&&registration.active&&!registration.installing){try{await O.timeout(registration.update(),Math.min(12000,this.deadline),'检查新版本超时');}catch(e){this.info.updateError=e.message;}}
  while(active()&&Date.now()-started<this.deadline){
   this.info.workers=Object.fromEntries(['installing','waiting','active'].map(k=>[k,registration[k]?{state:registration[k].state,script:registration[k].scriptURL}:null]));
   registration.waiting?.postMessage({type:'DOG_CARE_SKIP_WAITING'});
   const result=await this.check();if(!active())return false;
   if(result.ready){this.show('ready','全部必要资源已校验，当前页面已由对应版本接管。请在飞行模式下重新打开实测。');return true;}
   const status=await O.timeout(O.lastStatus(this.storage,this.base),Math.min(2000,this.deadline),'读取缓存结果超时');this.info.installResult=status;
   if(!active())return false;
   if(status?.version===O.VERSION&&status.phase==='failed'&&Date.parse(status.time)>=started-500)throw Error(`${status.file||'资源'}：${status.error}`);
   if(registration.installing?.state==='redundant')throw Error(status?.error?`${status.file}：${status.error}`:'缓存安装失败，工作线程已停止，请重试');
   if(!this.latest||this.latest.phase!=='caching')this.show('preparing',result.reason);
   await new Promise(resolve=>setTimeout(resolve,250));
  }
  throw Error('缓存安装或页面接管超时，请检查网络后重新尝试');
 }
}
export function attachOfflineUI({status=document.querySelector('#offline-status'),detail=document.querySelector('#offline-detail'),retry=document.querySelector('#offline-retry'),onState=()=>{}}={}){
 const manager=new OfflineManager({onState:update=>{
  status.textContent=update.state==='ready'?'离线缓存已就绪':update.state==='failed'?'离线缓存失败':'离线缓存准备中';
  status.dataset.state=update.state;if(detail)detail.textContent=update.detail;
  if(retry){retry.hidden=update.state!=='failed';retry.disabled=update.state==='preparing';}
  onState(update);
 }});
 if(retry)retry.onclick=()=>manager.start({repair:true});manager.start();return manager;
}
export async function networkProbe(base=location.href){
 const start=Date.now(),controller=new AbortController(),timer=setTimeout(()=>controller.abort(),10000);
 try{
  const url=new URL('./network-probe.json',base);url.searchParams.set('check',Date.now());
  const r=await fetch(url,{cache:'no-store',credentials:'same-origin',redirect:'manual',signal:controller.signal});
  if(r.type==='opaqueredirect'||r.status===0)return {ok:false,ms:Date.now()-start,error:'请求被重定向，可能需要重新登录或遇到访问验证'};
  if(!r.ok)return {ok:false,http:r.status,ms:Date.now()-start,error:`网站返回 HTTP ${r.status}；这不是缓存准备成功的证明`};
  const type=r.headers.get('content-type')||'';if(!type.includes('json'))return {ok:false,http:r.status,ms:Date.now()-start,error:'收到的不是网站探测文件，可能是登录或网络拦截页面'};
  const data=await r.json();return {ok:data.app==='dog-care-network-probe',http:r.status,ms:Date.now()-start,version:data.version,error:data.app==='dog-care-network-probe'?'':'探测文件内容不正确'};
 }catch(e){return {ok:false,ms:Date.now()-start,error:e.name==='AbortError'?'连接超时，可能无法访问该域名或当前网络中断':e.message};}
 finally{clearTimeout(timer);}
}
