// Load the catalogue while the browser parses the other workspace scripts.
const sourcePayload=fetch('assets/library-8ff0d2f32400.json.gz').then(async response=>{
 if(!response.ok)throw new Error('catalogue unavailable');
 const stream=response.body.pipeThrough(new DecompressionStream('gzip'));
 return new Response(stream).json();
}).catch(()=>null);
function workspaceScript(path){
 return new Promise((resolve,reject)=>{
  const script=document.createElement('script');script.src=path;script.onload=resolve;script.onerror=reject;document.body.append(script);
 });
}
document.addEventListener('DOMContentLoaded',async()=>{
 const status=document.getElementById('saveStatus');status.textContent='正在载入案文…';
 try{
  const documents=await sourcePayload;
  if(Array.isArray(documents)&&documents.length)window.SourceDocuments=documents;
  else await workspaceScript('source-documents.js?v=contents-2');
  await workspaceScript('data.js?v=contents-2');
  await workspaceScript('app.js?v=zh-marks-1');
 }catch{
  const retry=document.createElement('button');retry.textContent='重新载入';retry.onclick=()=>location.reload();status.replaceChildren('案文载入失败 ',retry);
 }
});
