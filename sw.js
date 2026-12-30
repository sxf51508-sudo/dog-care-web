importScripts('./offline-shared.js');
const O=globalThis.DogCareOffline,BASE=self.registration.scope,STAGING=O.VERSION+'-pending';
let warming=null,selectedCache=null;
const clientVersions=new Map();
async function publish(data){
 const status={version:O.VERSION,time:new Date().toISOString(),...data};
 try{await(await caches.open(O.STATUS_CACHE)).put(new URL(O.STATUS_PATH,BASE),new Response(JSON.stringify(status),{headers:{'Content-Type':'application/json'}}));}catch{}
 for(const client of await self.clients.matchAll({includeUncontrolled:true,type:'window'}))client.postMessage({type:'DOG_CARE_OFFLINE_PROGRESS',...status});
}
async function fetchFile(path,signal){
 if(signal.aborted)throw Error('缓存下载超时');
 const url=new URL(path,BASE),controller=new AbortController(),abort=()=>controller.abort();signal.addEventListener('abort',abort,{once:true});const timer=setTimeout(abort,12000);
 try{
  const r=await fetch(new Request(url,{cache:'no-store',credentials:'same-origin',redirect:'follow',signal:controller.signal}));
  if(r.url){const final=new URL(r.url);if(final.origin!==url.origin||!O.expectedPath(path,final.pathname,BASE))throw Error('资源被重定向到登录或其他页面');}
  const bytes=await r.arrayBuffer();return new Response(bytes,{status:r.status,statusText:r.statusText,headers:r.headers});
 }catch(e){throw Error(e.name==='AbortError'?'下载超时或连接中断':e.message||'无法连接网站');}
 finally{clearTimeout(timer);signal.removeEventListener('abort',abort);}
}
async function warm(){
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),40000);let failedFile=O.MANIFEST;
 try{
  await publish({phase:'caching',done:0,total:O.FILES.length,file:O.MANIFEST});
  const mr=await fetchFile(O.MANIFEST,controller.signal);
  if(!mr.ok||!/(?:application\/(?:manifest\+)?json|text\/json)/.test(mr.headers.get('content-type')||''))throw Error(`资源清单 HTTP ${mr.status} 或类型错误，可能被登录/网络拦截`);
  const manifest=O.manifestValid(await mr.clone().json()),stage=await caches.open(STAGING);await stage.put(new URL(O.MANIFEST,BASE),mr);
  let done=0,index=0,firstFailure;
  await Promise.allSettled(Array.from({length:3},async()=>{
   while(index<manifest.files.length){
    const file=manifest.files[index++];try{
     const response=await fetchFile(file.path,controller.signal);await O.validate(response,file,BASE);await stage.put(new URL(file.path,BASE),response);
     await publish({phase:'caching',done:++done,total:O.FILES.length,file:file.path});
    }catch(e){e.file=file.path;firstFailure ||=e;controller.abort();throw e;}
   }
  }));
  if(firstFailure)throw firstFailure;
  const staged=await O.audit(caches,BASE,{marker:false,cacheName:STAGING});if(!staged.ready)throw Error(staged.reason);
  const target=await caches.open(O.VERSION);
  for(const path of [O.MANIFEST,...O.FILES])await target.put(new URL(path,BASE),await stage.match(new URL(path,BASE).href));
  const verified=await O.audit(caches,BASE,{marker:false});if(!verified.ready)throw Error(verified.reason);
  await target.put(new URL(O.MARKER,BASE),new Response(JSON.stringify({version:O.VERSION,count:O.FILES.length,time:Date.now()}),{headers:{'Content-Type':'application/json'}}));
  await caches.delete(STAGING);
  selectedCache=null;
  await publish({phase:'cached',done:O.FILES.length,total:O.FILES.length});
 }catch(e){controller.abort();failedFile=e.file||failedFile;await publish({phase:'failed',file:failedFile,error:e.message});throw e;}
 finally{clearTimeout(timer);}
}
function warmCache(){if(!warming)warming=warm().finally(()=>{warming=null;});return warming;}
self.addEventListener('install',event=>event.waitUntil(warmCache().then(()=>self.skipWaiting())));
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
self.addEventListener('fetch',event=>{
 const u=new URL(event.request.url);if(event.request.method!=='GET'||u.origin!==self.location.origin)return;
 const path=O.cachedPath(u.href,BASE)||(u.pathname===new URL(O.MANIFEST,BASE).pathname?O.MANIFEST:null);if(!path)return;
 event.respondWith((async()=>{
  // A navigation chooses one fully verified release before any of its scripts load.
  // A failed update, a missing file, or HTTP 403 must not splice releases together.
  const navigation=event.request.mode==='navigate';
  if(navigation||!selectedCache)selectedCache=O.bestCache(caches,BASE);
  const clientId=event.clientId,chosen=navigation?await selectedCache:clientVersions.get(clientId)||await selectedCache;
  if(navigation){const id=event.resultingClientId||clientId;if(id&&chosen)clientVersions.set(id,chosen);}
  if(chosen){
   const chosenPath=path===O.MANIFEST?O.MANIFEST:O.cachedPathFor(u.href,BASE,chosen.files);
   if(chosenPath){const cached=await(await caches.open(chosen.name)).match(new URL(chosenPath,BASE).href);if(cached)return cached;}
   if(!clientVersions.has(clientId))selectedCache=null;
  }
  return fetch(event.request);
 })());
});
self.addEventListener('message',event=>{
 if(event.data?.type==='DOG_CARE_VERSION')event.waitUntil((async()=>{const chosen=await O.bestCache(caches,BASE);const audit=chosen?await O.audit(caches,BASE,{cacheName:chosen.name,version:chosen.name}):await O.audit(caches,BASE);event.ports[0]?.postMessage({cache:chosen?.name||O.VERSION,...audit});})());
 if(event.data?.type==='DOG_CARE_OFFLINE_RETRY')event.waitUntil(warmCache().catch(()=>{}));
 if(event.data?.type==='DOG_CARE_SKIP_WAITING')event.waitUntil(self.skipWaiting());
});
