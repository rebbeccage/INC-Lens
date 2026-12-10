/* Personal reading marks use source offsets, separate from the text and revision history. */
function setupWorkspaceHighlights({store, paperLayouts, editorMap, getEditorProjection, notice}) {
 const button=document.getElementById('markSelection');
 const editor=document.getElementById('editor');
 const papers=[document.getElementById('leftPreview'),editor,document.getElementById('reference')];
 const records=new Map();
 const storagePrefix='inc-lens:yellow:';
 let pending=null,frame=0;

 function merge(ranges){
  const result=[];
  for(const [start,end] of ranges.sort((a,b)=>a[0]-b[0])){
   if(start>=end)continue;
   const last=result.at(-1);
   if(last&&start<=last[1])last[1]=Math.max(last[1],end);
   else result.push([start,end]);
  }
  return result;
 }
 function remove(ranges,cuts){
  for(const [a,b] of cuts)ranges=ranges.flatMap(([x,y])=>y<=a||x>=b?[[x,y]]:[[x,a],[b,y]].filter(([i,j])=>i<j));
  return ranges;
 }
 function record(doc){
  const key=storagePrefix+doc.id+':'+(doc.textSha256||PactResearch.hash(doc.text));
  if(!records.has(key)){
   let data={};
   try{data=JSON.parse(localStorage.getItem(key))||{};}catch{}
   const valid=r=>Array.isArray(r)?r.filter(v=>Array.isArray(v)&&v.length===2&&v.every(Number.isSafeInteger)&&v[0]>=0&&v[1]>v[0]):[];
   records.set(key,{key,base:merge(valid(data.base)),extra:merge(valid(data.extra)),version:data.version});
  }
  return records.get(key);
 }
 function persist(r){
  try{
   if(!r.base.length&&!r.extra.length)localStorage.removeItem(r.key);
   else localStorage.setItem(r.key,JSON.stringify({base:r.base,extra:r.extra,version:r.version}));
  }catch{notice('标黄仅在本次打开期间保留。');}
 }
 // Map only characters shared by the two texts. Insertions keep their own draft offsets.
 function project(ranges,segments,backwards=false){
  let from=0,to=0;const result=[];
  for(const s of segments){
   const n=s.text.length;
   if(s.type==='equal'){
    for(const [a,b] of ranges){const x=Math.max(from,a),y=Math.min(from+n,b);if(x<y)result.push([to+x-from,to+y-from]);}
    from+=n;to+=n;
   }else if((s.type==='delete')!==backwards)from+=n;
   else to+=n;
  }
  return merge(result);
 }
 function context(root){
  const draft=root===editor,doc=store.doc(root.id==='reference'?store.right:store.left);
  const r=record(doc),work=draft?store.work():null;
  const spans=work?.revision.count?work.revision.segments:null;
  const extra=draft&&r.extra.length&&r.version===PactResearch.hash(work.text)?r.extra:[];
  const marked=draft&&spans?merge([...project(r.base,spans),...extra]):r.base;
  return {r,work,spans,marked};
 }
 function moveDraftMarks(oldText,newText){
  const r=record(store.doc(store.left));
  if(!r.extra.length||oldText===newText)return;
  if(r.version!==PactResearch.hash(oldText)){r.extra=[];}
  else{
   let a=0,b=0;
   while(a<oldText.length&&a<newText.length&&oldText[a]===newText[a])a++;
   while(b<oldText.length-a&&b<newText.length-a&&oldText[oldText.length-1-b]===newText[newText.length-1-b])b++;
   const middle=Workbench.diff(oldText.slice(a,oldText.length-b),newText.slice(a,newText.length-b));
   r.extra=project(r.extra,[{type:'equal',text:oldText.slice(0,a)},...middle.segments,{type:'equal',text:oldText.slice(oldText.length-b)}]);
  }
  r.version=PactResearch.hash(newText);persist(r);
 }
 function textRuns(block){
  const w=document.createTreeWalker(block,NodeFilter.SHOW_TEXT),runs=[];let node,start=0;
  while(node=w.nextNode()){runs.push({node,start,end:start+node.length});start+=node.length;}
  return runs;
 }
 function usable(node){return !node.parentElement.closest('button,[hidden],[inert],[aria-hidden="true"],[data-deleted]');}
 // Both the formatted page and the live editor can split a sentence across many DOM nodes.
 function visit(root,selection,visitRun){
  const layout=paperLayouts.get(root);if(!layout)return;
  if(root===editor){
   const projection=getEditorProjection();
   for(const run of editorMap().runs)if(usable(run.node)&&(!selection||selection.intersectsNode(run.node)))visitRun(run,projection);
  }else{
   for(const {node,block} of layout.nodes){
    if(!node.isConnected||node.hidden||(selection&&!selection.intersectsNode(node)))continue;
    for(const run of textRuns(node)){
     if(usable(run.node)&&(!selection||selection.intersectsNode(run.node)))
      visitRun({...run,start:block.displayStart+run.start,end:block.displayStart+run.end},layout.projection);
    }
   }
  }
 }
 function selectionInfo(){
  const selection=getSelection();if(store.view==='clean'||!selection.rangeCount||selection.isCollapsed)return null;
  const range=selection.getRangeAt(0),root=papers.find(p=>!p.hidden&&p.contains(range.commonAncestorContainer));
  if(!root||!range.toString().trim())return null;
  const selected=[];
  visit(root,range,(run,projection)=>{
   const a=run.start+(range.startContainer===run.node?range.startOffset:0);
   const b=range.endContainer===run.node?run.start+range.endOffset:run.end;
   if(b>a)selected.push([projection.boundaries[a],projection.boundaries[b]]);
  });
  const intervals=merge(selected);if(!intervals.length)return null;
  const state=context(root);
  return {root,intervals,clear:!remove(intervals,state.marked).length,range};
 }
 function refreshButton(){
  pending=selectionInfo();button.hidden=!pending;if(!pending)return;
  button.textContent=pending.clear?'取消标黄':'标黄';
  const rect=pending.range.getBoundingClientRect(),h=button.offsetHeight;
  const region=pending.root.closest('.document').getBoundingClientRect();
  if(rect.bottom<region.top||rect.top>region.bottom){button.hidden=true;return;}
  button.style.left=Math.max(6,Math.min(innerWidth-button.offsetWidth-6,rect.left))+'px';
  button.style.top=Math.max(5,Math.min(innerHeight-h-5,rect.top>=region.top+h+6?rect.top-h-5:Math.min(rect.bottom+5,region.bottom-h)))+'px';
 }
 function scheduleButton(){cancelAnimationFrame(frame);frame=requestAnimationFrame(refreshButton);}
 const native=!!(window.CSS?.highlights&&window.Highlight);
 function paint(){
  const output=[];
  if(!native){
   for(const root of papers)for(const m of root.querySelectorAll('.personal-yellow'))m.replaceWith(...m.childNodes);
  }
  if(store.view!=='clean')for(const root of papers){
   if(root.hidden)continue;
   const {marked}=context(root);if(!marked.length)continue;
   let currentProjection=null,display=[];
   visit(root,null,(run,projection)=>{
    if(currentProjection!==projection){
     display=marked.map(([a,b])=>[DocumentLayout.displayOffset(projection,a),DocumentLayout.displayOffset(projection,b)]);
     currentProjection=projection;
    }
    for(const [a,b] of display){
     const x=Math.max(a,run.start),y=Math.min(b,run.end);
     if(x>=y)continue;
     const range=new Range();range.setStart(run.node,x-run.start);range.setEnd(run.node,y-run.start);output.push(range);
    }
   });
  }
  if(native)CSS.highlights.set('personal-yellow',new Highlight(...output));
  else for(const range of output.reverse()){const m=document.createElement('span');m.className='personal-yellow';range.surroundContents(m);}
  scheduleButton();
 }
 function apply(){
  const target=selectionInfo()||pending;if(!target||store.view==='clean')return;
  const {root,intervals,clear}=target,{r,work,spans}=context(root);
  const base=spans?project(intervals,spans,true):intervals;
  const update=(before,values)=>clear?remove(before,values):merge([...before,...values]);
  r.base=update(r.base,base);
  if(work&&spans){
   const extra=remove(intervals,project(base,spans));
   r.extra=update(r.version===PactResearch.hash(work.text)?r.extra:[],extra);
   r.version=PactResearch.hash(work.text);
  }
  persist(r);getSelection().collapseToEnd();button.hidden=true;pending=null;paint();
 }
 button.addEventListener('pointerdown',e=>e.preventDefault());
 button.addEventListener('click',apply);
 document.addEventListener('selectionchange',scheduleButton);
 document.addEventListener('scroll',()=>{if(pending)scheduleButton();},true);
 window.addEventListener('resize',scheduleButton);
 document.addEventListener('keydown',e=>{
  if(!e.isComposing&&e.altKey&&e.shiftKey&&e.code==='KeyH'&&selectionInfo()){e.preventDefault();apply();}
 });
 window.addEventListener('storage',e=>{
  if(!e.key||e.key.startsWith(storagePrefix)){if(e.key)records.delete(e.key);else records.clear();paint();}
 });
 return {paint,moveDraftMarks};
}
