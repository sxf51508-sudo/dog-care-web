// Shared by the classic worker and the page. Never accesses the records database.
(()=>{
 const VERSION='dog-care-shell-v12';
 const PREVIOUS_FILES=['./','./index.html','./style.css','./app.js','./core.js','./store.js','./backup.js','./migration.js','./imaging.js','./batch.js','./zip.js','./manifest.webmanifest','./icon-192.png','./icon-512.png','./offline-shared.js','./offline.js','./offline-setup.html','./offline-setup.js'];
 const FILES=[...PREVIOUS_FILES,'./items-core.js','./items.js','./checkout-core.js','./checkout.js','./profiles.js'];
 const LEGACY_FILES={'dog-care-shell-v11':[...PREVIOUS_FILES,'./items-core.js','./items.js'],'dog-care-shell-v10':PREVIOUS_FILES,'dog-care-shell-v9':PREVIOUS_FILES,'dog-care-shell-v8':PREVIOUS_FILES,'dog-care-shell-v7':PREVIOUS_FILES.filter(path=>!['./batch.js','./zip.js'].includes(path))};
 const MANIFEST='./offline-manifest.json',MARKER='./__offline_complete__',STATUS_CACHE='dog-care-offline-status',STATUS_PATH='./__offline_status__';
 function timeout(work,ms,label='操作超时'){
  return new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error(label)),ms);Promise.resolve(work).then(v=>{clearTimeout(timer);resolve(v);},e=>{clearTimeout(timer);reject(e);});});
 }
 function expectedPath(path,actual,base){const wanted=new URL(path,base).pathname;return actual===wanted||(path.endsWith('.html')&&actual===wanted.slice(0,-5))||(['./','./index.html'].includes(path)&&actual===new URL('./',base).pathname);}
 function cachedPathFor(url,base,files=FILES){const u=new URL(url);if(u.origin!==new URL(base).origin)return null;return files.find(path=>expectedPath(path,u.pathname,base))||null;}
 function cachedPath(url,base){return cachedPathFor(url,base);}
 function manifestValid(m,version=VERSION,required=version===VERSION?FILES:LEGACY_FILES[version]){
  if(m?.version!==version||!Array.isArray(m.files)||!m.files.length||new Set(m.files.map(f=>f.path)).size!==m.files.length||required&&(m.files.length!==required.length||required.some(path=>!m.files.some(f=>f.path===path))))throw Error('缓存资源清单版本或项目不完整');
  if(!m.files.some(f=>f.path==='./')||!m.files.some(f=>f.path==='./index.html')||!m.files.some(f=>f.path==='./offline-shared.js')||!m.files.some(f=>f.path==='./offline.js'))throw Error('缓存缺少启动所需文件');
  for(const f of m.files)if(typeof f.path!=='string'||!f.path.startsWith('./')||f.path.includes('..')||f.path.includes('?')||f.path.includes('#'))throw Error('缓存资源路径无效');
  for(const f of m.files)if(!['html','js','css','json','png'].includes(f.kind)||typeof f.sha256!=='string'||(f.kind!=='html'&&!/^[a-f0-9]{64}$/.test(f.sha256)))throw Error('缓存资源清单无效');
  return m;
 }
 async function validate(response,file,base,version=VERSION){
  if(!response?.ok||response.type==='opaque'||response.type==='opaqueredirect')throw Error(`HTTP ${response?.status||0}，无法取得文件`);
  if(response.url){const u=new URL(response.url);if(u.origin!==new URL(base).origin||!expectedPath(file.path,u.pathname,base))throw Error('资源被重定向到登录或其他页面');}
  const type=(response.headers.get('content-type')||'').toLowerCase(),allowed={html:/text\/html/,js:/(?:java|ecma)script/,css:/text\/css/,json:/(?:application\/(?:manifest\+)?json|text\/json)/,png:/image\/png/};
  if(!allowed[file.kind].test(type))throw Error(`文件类型不正确（${type||'未知'}），可能收到登录或拦截页面`);
  if(file.kind==='html'){
   const text=await response.clone().text();if(!text.includes(`name="dog-care-offline" content="${version}"`)||!text.includes('id="offline-status"'))throw Error('网页版本不正确或收到登录、拦截页面');return;
  }
  const bytes=file.kind==='png'?await response.clone().arrayBuffer():new TextEncoder().encode((await response.clone().text()).replace(/\r\n/g,'\n'));
  const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join('');
  if(digest!==file.sha256)throw Error('文件内容与本次版本不一致，请重试更新');
 }
 async function audit(storage,base,{marker=true,cacheName=VERSION,version=VERSION}={}){
  const missing=[],invalid=[];let verified=0;
  if(!(await storage.keys()).includes(cacheName))return {ready:false,verified,total:version===VERSION?FILES.length:0,missing:version===VERSION?[...FILES]:[],invalid,reason:'本次版本尚未缓存'};
  const cache=await storage.open(cacheName),manifestResponse=await cache.match(new URL(MANIFEST,base).href);
  let manifest;try{if(!manifestResponse?.ok)throw Error();manifest=manifestValid(await manifestResponse.json(),version);}catch{return {ready:false,verified,total:version===VERSION?FILES.length:0,missing:[MANIFEST],invalid,reason:'缺少有效的资源清单'};}
  for(const file of manifest.files){
   const response=await cache.match(new URL(file.path,base).href);if(!response){missing.push(file.path);continue;}
   try{await validate(response,file,base,version);verified++;}catch(e){invalid.push({file:file.path,error:e.message});}
  }
  let committed=!marker;
  if(marker){try{const r=await cache.match(new URL(MARKER,base).href),m=r&&await r.json();committed=m?.version===version&&m.count===manifest.files.length;}catch{}}
  const ready=committed&&!missing.length&&!invalid.length;
  return {ready,verified,total:manifest.files.length,files:manifest.files.map(f=>f.path),missing,invalid,committed,reason:ready?'全部必要资源已校验':invalid[0]?`${invalid[0].file}：${invalid[0].error}`:missing.length?`缺少 ${missing.join('、')}`:'尚未完成整套缓存提交'};
 }
 async function bestCache(storage,base){
  const current=await audit(storage,base);if(current.ready)return {name:VERSION,files:current.files};
  const versionNumber=Number(VERSION.match(/-v(\d+)$/)?.[1]||0);
  const older=(await storage.keys()).map(name=>({name,number:Number(name.match(/^dog-care-shell-v(\d+)$/)?.[1]||0)})).filter(item=>LEGACY_FILES[item.name]&&item.number<versionNumber).sort((a,b)=>b.number-a.number);
  for(const item of older){const result=await audit(storage,base,{cacheName:item.name,version:item.name});if(result.ready)return {name:item.name,files:result.files};}
  return null;
 }
 async function lastStatus(storage,base){try{const r=await(await storage.open(STATUS_CACHE)).match(new URL(STATUS_PATH,base).href);return r?await r.json():null;}catch{return null;}}
 globalThis.DogCareOffline={VERSION,FILES,MANIFEST,MARKER,STATUS_CACHE,STATUS_PATH,timeout,expectedPath,cachedPath,cachedPathFor,manifestValid,validate,audit,bestCache,lastStatus};
})();
