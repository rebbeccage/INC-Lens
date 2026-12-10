'use strict';
const $=id=>document.getElementById(id),store=HomeLibrary.load(),{HomeState,meetings,get:meeting,ready,enrich}=MeetingData;
store.docs=store.docs.map(enrich);
let saved={};try{saved=JSON.parse(sessionStorage.getItem('plastic-home-state-v2'))||{};if(!saved.choice)saved.choice=JSON.parse(sessionStorage.getItem('plastic-home-choice'))||{};}catch{}
if(new URLSearchParams(location.search).has('return'))saved.choice={left:store.left,right:store.right};
if(HomeCatalog.length&&saved.filter===undefined)saved.filter=null;
const libraryDocs=()=>store.docs;
const state=new HomeState(libraryDocs(),saved),reduced=()=>matchMedia('(prefers-reduced-motion: reduce)').matches;
let listMode=false,entering=false,detailsId=null,renderer,camera,scene,world,cards=[],hovered=null,pointer=null,sceneGeneration=0,flyTimeline=null;
const spring={stiffness:1200,damping:80,mass:1};
function persist(){try{sessionStorage.setItem('plastic-home-state-v2',JSON.stringify(state.snapshot()));sessionStorage.setItem('plastic-home-choice',JSON.stringify(state.choice));}catch{}}
function report(text){$('homeMessage').textContent=text||'';}
function title(d){if(!d)return '选择一份案文';const languages=store.docs.filter(x=>x.bilingualGroup&&x.bilingualGroup===d.bilingualGroup);return (d.shortTitle||d.name)+(languages.length>1?' · '+DocumentLanguage.label(d.language):'');}
function shortTitle(d){return d?(d.shortTitle||d.name):'选择案文';}
function conference(d){return meeting(d?.meetingId);}
function fileCaption(d){
 return [conference(d)?.shortName||'本地',DocumentLanguage.label(d.language),MeetingData.publicationLabel(d)].filter(Boolean).join(' · ');
}
function node(tag,text,cls){const n=document.createElement(tag);n.textContent=text??'';if(cls)n.className=cls;return n;}
function renderTimeline(){if(!$('timeline').children.length){for(const m of meetings){const b=node('button',null,'timeline-node');b.dataset.meeting=m.id;b.append(node('span',null,'dot'),node('span',m.shortName,'conference-short'),node('span',m.displayDate,'conference-date'),node('span',m.country+'／'+m.city,'conference-place'));b.setAttribute('aria-label','筛选 '+m.shortName);b.onclick=()=>filter(m.id);$('timeline').append(b);}}
 for(const b of $('timeline').children){const selected=b.dataset.meeting===state.filter;b.setAttribute('aria-pressed',String(selected));b.tabIndex=selected||!state.filter&&b=== $('timeline').firstElementChild?0:-1;}
 $('allMeetings').setAttribute('aria-pressed',String(state.filter===null));revealTimeline();}
function revealTimeline(){const bar=$('timeline'),active=bar.querySelector('[aria-pressed=true]');if(!active)return;const r=active.getBoundingClientRect(),bounds=bar.getBoundingClientRect();if(r.left<bounds.left||r.right>bounds.right)bar.scrollLeft+=r.left-bounds.left-(bar.clientWidth-active.offsetWidth)/2;}
function renderSelection(){for(const side of ['left','right']){const d=store.doc(state.choice[side]),m=conference(d),slot=$(side+'Slot');slot.classList.toggle('active',state.target===side);slot.setAttribute('aria-pressed',String(state.target===side));slot.setAttribute('aria-label',`${side==='left'?'主案文':'参考案文'}：${d?title(d):'未选择'}`);$(side+'SlotName').textContent=shortTitle(d);$(side+'SlotMeeting').textContent=d?[m?.shortName||'本地',DocumentLanguage.label(d.language)].filter(Boolean).join(' · '):'';}
 $('enterWorkspace').disabled=!ready(store.doc(state.choice.left))||!ready(store.doc(state.choice.right))||entering;
 $('chooseFocused').textContent=state.target==='left'?'设为主案文':'设为参考案文';
 for(const b of document.querySelectorAll('.select-file')){b.textContent=$('chooseFocused').textContent;b.setAttribute('aria-label',title(store.doc(b.closest('.index-row').dataset.id))+'，'+b.textContent);}
 persist();}
function renderInfo(){for(const button of $('homeLanguages').children)button.setAttribute('aria-pressed',String(button.dataset.language===(state.language||'')));
 const d=state.focused,empty=!d;document.body.classList.toggle('empty',empty);document.body.classList.toggle('list-view',listMode);$('emptyState').hidden=!empty;$('focusInfo').hidden=empty||listMode;$('gl').hidden=empty||listMode||!renderer;
 if(!d){$('emptyState').querySelector('p').textContent=state.language?'暂无'+(state.language==='en'?'英文':'中文')+'案文':'暂无案文';$('resetFilters').hidden=!(state.language||state.filter)||!state.docs.some(ready);return;}$('focusedCardName').textContent=shortTitle(d);
 $('meetingName').textContent=fileCaption(d);
 $('filePosition').textContent=`${state.visible.findIndex(x=>x.id===d.id)+1} / ${state.visible.length}`;
 $('previousCard').disabled=$('nextCard').disabled=state.visible.length<2;
 for(const row of document.querySelectorAll('.index-row'))row.classList.toggle('focused',row.dataset.id===d.id);
}
function renderList(){const visible=listMode?state.visible:[];$('index').hidden=!listMode||!visible.length;$('indexList').replaceChildren(...visible.map(d=>{const row=node('div',null,'index-row');row.dataset.id=d.id;row.draggable=true;const browse=node('button');browse.setAttribute('aria-label','浏览'+title(d));browse.append(node('strong',shortTitle(d)),node('small',fileCaption(d)));browse.onclick=()=>browseFile(d.id);const select=node('button',state.target==='left'?'设为主案文':'设为参考案文','select-file');select.setAttribute('aria-label',title(d)+'，'+select.textContent);select.onclick=()=>selectFile(d.id);if(d.previewUrl){const image=document.createElement('img');image.loading='lazy';image.decoding='async';image.src=previewSrc(d);image.alt='';row.append(image);}row.append(browse,select);row.ondragstart=e=>{e.dataTransfer.setData('application/x-workbench',d.id);e.dataTransfer.effectAllowed='copy';};return row;}));}
function browseFile(id){state.browse(id);clearHover();renderInfo();if(!renderer||!$('fallback').hidden)makeFallback();else refreshTextures();persist();}
function step(direction){const docs=state.visible;if(!docs.length)return;const i=docs.findIndex(d=>d.id===state.focusedId);browseFile(docs[(i+direction+docs.length)%docs.length].id);}
function filter(id){state.setFilter(id);clearHover();report('');renderTimeline();renderList();renderInfo();renderSelection();rebuildScene();}
function selectFile(id,side=state.target){if(entering||!state.choose(id,side))return;renderSelection();report('');}
function locateSlot(side){state.target=side;const id=state.choice[side];if(id){state.locate(id);renderTimeline();renderList();renderInfo();rebuildScene();}renderSelection();}
function setMode(list){listMode=list;$('indexMode').setAttribute('aria-pressed',String(list));$('overviewMode').setAttribute('aria-pressed',String(!list));renderList();renderInfo();rebuildScene();persist();}
for(const button of $('homeLanguages').children)button.onclick=()=>{state.setLanguage(button.dataset.language||null);filter(state.filter);};
$('allMeetings').onclick=()=>filter(null);$('overviewMode').onclick=()=>setMode(false);$('indexMode').onclick=()=>setMode(true);
$('previousCard').onclick=()=>step(-1);$('nextCard').onclick=()=>step(1);$('chooseFocused').onclick=()=>{if(state.focused)selectFile(state.focused.id);};
$('leftSlot').onclick=()=>locateSlot('left');$('rightSlot').onclick=()=>locateSlot('right');$('swap').onclick=()=>{[state.choice.left,state.choice.right]=[state.choice.right,state.choice.left];renderSelection();};
$('timeline').addEventListener('wheel',e=>{const bar=$('timeline');if(bar.scrollWidth>bar.clientWidth&&Math.abs(e.deltaY)>Math.abs(e.deltaX)){e.preventDefault();bar.scrollLeft+=e.deltaY;}},{passive:false});
$('timeline').onkeydown=e=>{const buttons=Array.from($('timeline').children),i=buttons.indexOf(document.activeElement);if(i<0||!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;e.preventDefault();e.stopPropagation();const next=e.key==='Home'?0:e.key==='End'?buttons.length-1:(i+(e.key==='ArrowRight'?1:-1)+buttons.length)%buttons.length;buttons[next].focus();buttons[next].click();buttons[next].scrollIntoView({block:'nearest',inline:'nearest'});};
for(const side of ['left','right']){const slot=$(side+'Slot');slot.ondragover=e=>{if(e.dataTransfer.types.includes('application/x-workbench')){e.preventDefault();slot.classList.add('drop-target');}};slot.ondragleave=()=>slot.classList.remove('drop-target');slot.ondrop=e=>{e.preventDefault();slot.classList.remove('drop-target');selectFile(e.dataTransfer.getData('application/x-workbench'),side);};}
$('resetFilters').onclick=()=>{state.setLanguage(null);filter(null);};
function showDetails(){const d=state.focused,m=conference(d);if(!d)return;detailsId=d.id;$('detailsTitle').textContent=title(d);const content=$('detailsContent');content.replaceChildren();function item(label,text){content.append(node('dt',label),node('dd',text));}
 item('原文件',d.name);if(d.documentSymbol)item('文件号',d.documentSymbol);
 item('发布日期',[d.publishedDate,d.publishedTime].filter(Boolean).join(' · ')||'未提供');if(d.importedAt)item('导入时间',new Date(d.importedAt).toLocaleString());if(d.extractionNote)item('文本来源',d.extractionNote);
 if(d.fileType==='PDF')item('版式核对','复杂分栏、图像和表格请对照原文件。');item('文件',[DocumentLanguage.label(d.language),d.fileType,d.pageCount?d.pageCount+' 页':''].filter(Boolean).join(' · ')||'纯文本');
 $('associationLabel').hidden=!!d.demo||!!d.bundledSource;const options=[node('option','未关联会议'),...meetings.map(m=>{const o=node('option',m.shortName+' · '+m.name);o.value=m.id;return o;})];options[0].value='';$('association').replaceChildren(...options);$('association').value=d.meetingId||'';
 $('originalFile').hidden=!d.originalUrl;if(d.originalUrl){$('originalFile').href=d.originalUrl;$('originalFile').download=d.name;}const sourceLink=d.sourceInformationUrl||(d.bundledSource&&m?.officialUrl);$('officialSource').hidden=!sourceLink;$('officialSource').href=sourceLink||'';$('officialSource').textContent=d.sourceInformationUrl?'查看来源 ↗':'官方会议页面 ↗';QuietUI.open($('details'),$('detailsToggle'));}
$('detailsToggle').onclick=showDetails;$('closeDetails').onclick=()=>QuietUI.close(true);$('association').onchange=e=>{const i=store.docs.findIndex(d=>d.id===detailsId);if(i<0||store.docs[i].demo||store.docs[i].bundledSource)return;store.docs[i]=Object.freeze({...store.docs[i],meetingId:e.target.value||null});state.docs=libraryDocs();state.locate(detailsId);renderTimeline();if(!HomeLibrary.associate(detailsId,e.target.value))report('会议设置仅在本次打开期间保留。');renderSelection();renderInfo();renderList();showDetailsContentOnly();rebuildScene();};
function showDetailsContentOnly(){QuietUI.close();showDetails();}
$('enterWorkspace').onclick=()=>{if(entering||!ready(store.doc(state.choice.left))||!ready(store.doc(state.choice.right)))return;store.left=state.choice.left;store.right=state.choice.right;store.view='compare';store.scope='original';persist();entering=true;renderSelection();document.body.classList.add('entering');const next=()=>{location.href='workspace.html?'+new URLSearchParams({left:state.choice.left,right:state.choice.right,view:'compare'});};const c=cards.find(c=>c.doc.id===state.focusedId);if(!c||!renderer||reduced()||listMode){next();return;}clearHover();cards.forEach(x=>x.holder.visible=x===c);requestPaint();flyTimeline=gsap.timeline();flyTimeline.to(c.holder.position,{x:0,y:0,z:0,duration:.7,ease:'expo.out'},0).to(c.holder.rotation,{y:0,duration:.7,ease:'expo.inOut'},0).to(camera.position,{x:0,y:0,z:20,duration:.8,ease:'expo.inOut',onUpdate:()=>camera.lookAt(0,0,0),onComplete:next},0);};
const coverImages=new Map();
const previewSrc=d=>d.catalogEntry?d.previewUrl.replace('/previews/','/covers/').replace(/\.jpg$/i,'.webp'):d.previewUrl;
const compactGallery=matchMedia('(max-width:700px), (pointer:coarse)').matches;
function loadScript(name){return new Promise((resolve,reject)=>{const s=document.createElement('script');s.src=name;s.onload=resolve;s.onerror=reject;document.head.append(s);});}
let graphics;
async function loadCovers(documents){await Promise.all(documents.filter(d=>d.previewUrl).map(d=>{if(coverImages.has(previewSrc(d)))return coverImages.get(previewSrc(d)).promise;const entry={image:null,promise:null};entry.promise=new Promise(resolve=>{const img=new Image();img.onload=()=>{entry.image=img;resolve();};img.onerror=()=>{report('部分首页预览未加载，可在详情下载原文件。');resolve();};img.src=previewSrc(d);});coverImages.set(previewSrc(d),entry);return entry.promise;}));}
function cover(doc){if(doc.previewUrl){const image=coverImages.get(previewSrc(doc))?.image;if(image)return image;const placeholder=document.createElement('canvas');placeholder.width=8;placeholder.height=12;const ctx=placeholder.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,768,1024);ctx.fillStyle='#718599';ctx.font='28px sans-serif';ctx.fillText('首页预览未加载',120,500);return placeholder;}const canvas=document.createElement('canvas');canvas.width=768;canvas.height=1024;const c=canvas.getContext('2d');c.fillStyle='#ffffff';c.fillRect(0,0,768,1024);c.strokeStyle='#dce5ee';c.lineWidth=2;c.strokeRect(1,1,766,1022);c.fillStyle='#6e8397';c.font='22px sans-serif';c.fillText(conference(doc)?.shortName||'未关联会议',64,82);c.textAlign='right';c.font='17px sans-serif';c.fillStyle='#8c9eaf';c.fillText(doc.demo?'示例':'本地文件',704,82);c.textAlign='left';c.strokeStyle='#e3eaf1';c.beginPath();c.moveTo(64,117);c.lineTo(704,117);c.stroke();c.fillStyle='#102e4a';c.font='500 47px sans-serif';c.fillText('塑料污染',64,209);c.fillText('国际文书',64,273);c.font='28px sans-serif';c.fillStyle='#476781';let t=title(doc);while(c.measureText(t).width>625)t=t.slice(0,-1);c.fillText(t,64,345);c.strokeStyle='#d3dfeb';c.beginPath();c.moveTo(64,395);c.lineTo(124,395);c.stroke();c.fillStyle='#6b7e90';c.font='22px sans-serif';let y=459;for(const para of doc.text.split('\n\n')){let line='';for(const ch of para){if(c.measureText(line+ch).width>615){c.fillText(line,64,y);y+=38;line='';if(y>837)break;}line+=ch;}if(y>837)break;if(line){c.fillText(line,64,y);y+=38;}y+=20;if(y>837)break;}c.fillStyle='#a0afbd';c.font='17px sans-serif';c.fillText(doc.demo?'研究示例 · 非官方文件':'独立研究工作副本',64,961);return canvas;}
function nearby(){
 const docs=state.visible,index=docs.findIndex(d=>d.id===state.focusedId);
 if(index<0)return [];
 const offsets=docs.length===1?[0]:docs.length===2?[0,index===0?1:-1]:[0,-1,1];
 return offsets.map(offset=>({doc:docs[(index+offset+docs.length)%docs.length],offset}));
}
function makeFallback(){
 const root=$('fallback');root.hidden=listMode||!state.visible.length;$('gl').hidden=true;
 if(root.hidden)return;
 const existing=new Map([...root.children].map(b=>[b.dataset.id,b]));
 for(const {doc,offset} of nearby()){
  let b=existing.get(doc.id);existing.delete(doc.id);
  if(!b){
   b=node('button');b.dataset.id=doc.id;b.setAttribute('aria-label','浏览'+title(doc));b.draggable=true;
   const img=new Image();img.alt=title(doc);img.decoding='async';img.fetchPriority=offset===0?'high':'low';
   if(doc.previewUrl){img.onerror=()=>{img.onerror=null;img.src=doc.previewUrl;};img.src=previewSrc(doc);}else img.src=cover(doc).toDataURL();
   b.append(img);b.ondragstart=e=>e.dataTransfer.setData('application/x-workbench',doc.id);b.onclick=()=>browseFile(doc.id);root.append(b);
  }
  b.style.setProperty('--offset',offset);b.classList.toggle('focused',offset===0);
 }
 existing.forEach(b=>b.remove());
}
function refreshTextures(){
 if(!renderer)return;requestPaint();
 const focus=cards.findIndex(c=>c.doc.id===state.focusedId);
 for(const [i,c] of cards.entries()){
  const distance=Math.abs(i-focus);
  if(Math.min(distance,cards.length-distance)>2||c.loading||!c.doc.previewUrl)continue;
  c.loading=true;
  loadCovers([c.doc]).then(()=>{if(!cards.includes(c))return;const img=coverImages.get(previewSrc(c.doc))?.image;if(img){c.mesh.material.map.image=img;c.mesh.material.map.needsUpdate=true;requestPaint();}});
 }
}
function placeCamera(){camera.position.set(0,2.1,22);camera.lookAt(0,0,0);}
function resize(){if(!renderer)return;const r=$('gallery').getBoundingClientRect();renderer.setSize(r.width,r.height,false);camera.aspect=r.width/Math.max(1,r.height);camera.updateProjectionMatrix();if(!entering)placeCamera();requestPaint();}
function clearHover(){hovered=null;document.body.classList.remove('hovered');}
function pick(e){if(!renderer||!state.visible.length||listMode||entering)return null;const r=$('gl').getBoundingClientRect(),ray=new THREE.Raycaster();ray.setFromCamera(new THREE.Vector2((e.clientX-r.left)/r.width*2-1,-(e.clientY-r.top)/r.height*2+1),camera);const hit=ray.intersectObjects(cards.filter(c=>c.holder.visible).map(c=>c.mesh))[0];return cards.find(c=>c.mesh===hit?.object)||null;}
async function rebuildScene(){const generation=++sceneGeneration;clearHover();if(listMode){$('gl').hidden=true;$('fallback').hidden=true;return;}if(!state.visible.length){if(world)world.visible=false;$('fallback').hidden=true;return;}
 makeFallback();
 if(compactGallery)return;
 try{graphics??=Promise.all([loadScript('vendor/three.min.js'),loadScript('vendor/gsap.min.js')]);await graphics;await loadCovers([state.focused].filter(Boolean));}catch{return;}
 if(generation!==sceneGeneration||listMode)return;
 try{if(!renderer){renderer=new THREE.WebGLRenderer({canvas:$('gl'),antialias:true,alpha:false});renderer.setClearColor('#f7f9fb');renderer.setPixelRatio(Math.min(devicePixelRatio,2));camera=new THREE.PerspectiveCamera(7,1,.1,100);scene=new THREE.Scene();world=new THREE.Group();scene.add(world);resize();requestPaint();}
 if(generation!==sceneGeneration)return;world.visible=true;for(const c of cards){c.mesh.geometry.dispose();c.mesh.material.map.dispose();c.mesh.material.dispose();}world.clear();cards=[];
 for(const d of state.visible){const texture=new THREE.CanvasTexture(cover(d)),material=new THREE.MeshBasicMaterial({map:texture,transparent:true,opacity:1,side:THREE.DoubleSide}),mesh=new THREE.Mesh(new THREE.PlaneGeometry(2.27*(d.previewWidth&&d.previewHeight?d.previewWidth/d.previewHeight:1.70/2.27),2.27),material),holder=new THREE.Group();holder.add(mesh);world.add(holder);cards.push({doc:d,mesh,holder,vx:0,x:0});}
 $('fallback').hidden=true;$('gl').hidden=listMode;resize();layout(.01,true);refreshTextures();
 }catch(error){console.warn('Using document-card fallback.',error);makeFallback();}}
function layout(dt,snap=false){const N=cards.length,index=cards.findIndex(c=>c.doc.id===state.focusedId);cards.forEach((c,i)=>{let d=i-index;if(N>2){if(d>N/2)d-=N;if(d<-N/2)d+=N;}const target=d*1.72;const velocity=c.vx+(spring.stiffness*(target-c.x)-spring.damping*c.vx)/spring.mass*dt;const next=c.x+velocity*dt;if(snap||reduced()||(target-c.x)*(target-next)<=0){c.x=target;c.vx=0;}else{c.x=next;c.vx=velocity;}c.holder.position.set(c.x,-Math.abs(d)*.08+d*.03,-Math.abs(d)*.4);c.holder.rotation.set(0,-.09-d*.04,0);c.holder.visible=Math.abs(d)<3;c.holder.scale.setScalar(d===0?1.06:.91);c.mesh.material.opacity=d===0?1:.52;});}
let previousTime=0,frameId=0;
function requestPaint(){if(renderer&&!frameId)frameId=requestAnimationFrame(frame);}
function frame(time){
 frameId=0;if(!renderer||document.hidden||listMode||!state.visible.length)return;
 const dt=Math.min((time-(previousTime||time-8))/1000,.016);previousTime=time;
 if(!entering)layout(dt);
 renderer.render(scene,camera);
 if(entering||cards.some(c=>Math.abs(c.vx)>.002))requestPaint();
}
document.addEventListener('visibilitychange',()=>{if(!document.hidden)requestPaint();});
function slotAt(x,y){for(const side of ['left','right']){const r=$(side+'Slot').getBoundingClientRect();if(x>=r.left&&x<=r.right&&y>=r.top&&y<=r.bottom)return side;}return null;}
const canvas=$('gl');canvas.onpointerdown=e=>{if(entering)return;const card=pick(e);pointer={x:e.clientX,y:e.clientY,id:card?.doc.id,drag:false};canvas.setPointerCapture(e.pointerId);};canvas.onpointermove=e=>{if(!pointer){const c=pick(e);hovered=c;document.body.classList.toggle('hovered',!!c);return;}if(Math.hypot(e.clientX-pointer.x,e.clientY-pointer.y)>6){pointer.drag=true;document.body.classList.add('dragging');const gallery=$('gallery').getBoundingClientRect();if(e.clientY>gallery.bottom-20&&pointer.id){$('dragGhost').hidden=false;$('dragGhost').textContent=title(store.doc(pointer.id));$('dragGhost').style.transform=`translate(${e.clientX-70}px,${e.clientY-45}px)`;}}
 for(const side of ['left','right'])$(side+'Slot').classList.toggle('drop-target',slotAt(e.clientX,e.clientY)===side);};
canvas.onpointerup=e=>{if(!pointer)return;const p=pointer;pointer=null;if(canvas.hasPointerCapture(e.pointerId))canvas.releasePointerCapture(e.pointerId);$('dragGhost').hidden=true;document.body.classList.remove('dragging');for(const side of ['left','right'])$(side+'Slot').classList.remove('drop-target');const side=slotAt(e.clientX,e.clientY);if(p.drag&&side&&p.id){selectFile(p.id,side);return;}if(p.drag){if(Math.abs(e.clientX-p.x)>35)step(e.clientX>p.x?-1:1);}else if(p.id)browseFile(p.id);};
canvas.onpointercancel=()=>{pointer=null;$('dragGhost').hidden=true;document.body.classList.remove('dragging');for(const side of ['left','right'])$(side+'Slot').classList.remove('drop-target');};canvas.onpointerleave=()=>{if(!pointer)clearHover();};
let wheelLock=0;canvas.addEventListener('wheel',e=>{const now=performance.now();if(now-wheelLock>300&&Math.abs(e.deltaX+e.deltaY)>8){step(e.deltaX+e.deltaY>0?1:-1);wheelLock=now;}},{passive:true});
const nativeGallery=$('fallback');
let touchStart=null,suppressClick=false;
nativeGallery.addEventListener('pointerdown',e=>{
 if(e.pointerType==='mouse')return;
 touchStart={x:e.clientX,y:e.clientY,id:e.target.closest('button')?.dataset.id};
});
nativeGallery.addEventListener('pointerup',e=>{
 if(!touchStart)return;
 const {x,y,id}=touchStart;touchStart=null;
 const side=slotAt(e.clientX,e.clientY),dx=e.clientX-x;
 if(id&&side){selectFile(id,side);suppressClick=true;}
 else if(Math.abs(dx)>35&&Math.abs(dx)>Math.abs(e.clientY-y)){step(dx>0?-1:1);suppressClick=true;}
 if(suppressClick)setTimeout(()=>suppressClick=false,250);
});
nativeGallery.addEventListener('pointercancel',()=>touchStart=null);
nativeGallery.addEventListener('click',e=>{if(suppressClick){e.preventDefault();e.stopImmediatePropagation();}},true);
nativeGallery.addEventListener('wheel',e=>{const now=performance.now();if(now-wheelLock>300&&Math.abs(e.deltaX+e.deltaY)>8){step(e.deltaX+e.deltaY>0?1:-1);wheelLock=now;}},{passive:true});
window.addEventListener('resize',()=>{resize();revealTimeline();});document.addEventListener('keydown',e=>{if($('details').open||$('helpDialog').open)return;if(['ArrowLeft','ArrowRight'].includes(e.key)&&!e.target.closest('.timeline')&&!['INPUT','SELECT'].includes(e.target.tagName)){e.preventDefault();step(e.key==='ArrowRight'?1:-1);}if(e.key==='Escape'&&entering){flyTimeline?.kill();entering=false;document.body.classList.remove('entering');if(camera)placeCamera();renderSelection();}});
window.addEventListener('pagehide',()=>{persist();});window.addEventListener('pageshow',e=>{if(e.persisted){flyTimeline?.kill();entering=false;Object.assign(store,HomeLibrary.load());store.docs=store.docs.map(enrich);state.docs=libraryDocs();state.setFilter(state.filter);document.body.classList.remove('entering');renderTimeline();renderList();renderInfo();renderSelection();rebuildScene();}});
renderTimeline();renderList();renderInfo();renderSelection();rebuildScene();
