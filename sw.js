// Scripts retain the browser's normal update behaviour. Only immutable versioned
// reading assets use the app cache. A first visit needs a network connection.
const cacheName='inc-lens-assets-v1:'+self.registration.scope;
const catalogue=new URL('assets/library-8ff0d2f32400.json.gz',self.registration.scope).href;
self.addEventListener('fetch',event=>{
 const request=event.request;
 if(request.method!=='GET'||request.url!==catalogue)return;
 event.respondWith((async()=>{
  const cache=await caches.open(cacheName),saved=await cache.match(request);
  if(saved)return saved;
  const response=await fetch(request);
  if(response.ok)await cache.put(request,response.clone());
  return response;
 })().catch(()=>fetch(request)));
});
