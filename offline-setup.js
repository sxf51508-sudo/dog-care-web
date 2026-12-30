(()=>{
 const $=s=>document.querySelector(s);let manager,api,attempt=0,network=null;
 const context={入口:window.matchMedia('(display-mode: standalone)').matches||navigator.standalone?'主屏幕网页App':'浏览器',安全连接:isSecureContext,浏览器:navigator.userAgent};
 $('#context-info').textContent=`当前入口：${context.入口}。本机检查不等于另一入口已就绪。`;
 function report(){const data={context,...manager?.info,network};$('#offline-diagnostics').value=JSON.stringify(data,null,2);}
 async function load(){
  const ticket=++attempt;$('#offline-retry').disabled=true;
  let timer;try{
   api=await Promise.race([import(`./offline.js?repair=v6-${ticket}`),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('缓存检查组件加载超时，请检查网站连接')),15000);})]);
   clearTimeout(timer);if(ticket!==attempt)return;
   manager=api.attachOfflineUI({onState:report});report();
  }catch(e){clearTimeout(timer);$('#offline-status').textContent='离线缓存失败';$('#offline-detail').textContent=e.message;$('#offline-retry').hidden=false;$('#offline-retry').disabled=false;$('#offline-retry').onclick=load;}
 }
 $('#offline-retry').onclick=load;
 $('#network-check').onclick=async()=>{
  $('#network-check').disabled=true;$('#network-result').textContent='正在直接连接网站，最多等待10秒…';
  try{network={环境:$('#network-kind').value,...await probe()};$('#network-result').textContent=network.ok?`${network.环境}：本次直接连接成功（HTTP ${network.http}，${network.ms}毫秒）。`:`${network.环境}：${network.error}。`;}catch(e){network={ok:false,error:e.message};$('#network-result').textContent='网站连接测试未完成，请重试。';}
  finally{$('#network-check').disabled=false;report();}
 };
 async function probe(){
  if(api)return api.networkProbe();
  const start=Date.now(),c=new AbortController(),timer=setTimeout(()=>c.abort(),10000);
  try{const r=await fetch('./network-probe.json?check='+Date.now(),{cache:'no-store',credentials:'same-origin',redirect:'manual',signal:c.signal});if(!r.ok)return {ok:false,http:r.status,error:'网站返回错误或要求登录（HTTP '+r.status+'）',ms:Date.now()-start};const d=await r.json();return {ok:d.app==='dog-care-network-probe',http:r.status,ms:Date.now()-start,error:d.app==='dog-care-network-probe'?'':'未收到正确的探测文件'};}catch(e){return {ok:false,ms:Date.now()-start,error:e.name==='AbortError'?'直接连接超时':e.message};}finally{clearTimeout(timer);}
 }
 $('#copy-diagnostics').onclick=async()=>{try{await navigator.clipboard.writeText($('#offline-diagnostics').value);$('#copy-result').textContent='检查结果已复制（不含狗狗档案或照片）。';}catch{$('#offline-diagnostics').focus();$('#offline-diagnostics').select();$('#copy-result').textContent='请长按上方文字手动复制。';}};
 load();
})();
