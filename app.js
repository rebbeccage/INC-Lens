'use strict';
const $=id=>document.getElementById(id),{diff}=Workbench;
const {store,restoreNotice}=DocumentData.load();
const params=new URLSearchParams(location.search);
for(const side of ['left','right'])if(store.doc(params.get(side)))store[side]=params.get(side);
if(['research','compare','clean'].includes(params.get('view')))store.view=params.get('view');
store.scope='original';
if(!store.doc(params.get('right')))DocumentLanguage.syncReference(store);

let comparison,revision,current=-1,hits=[],hitIndex=-1,composing=false,scrollLock=false,ratio=50,targetRatio=50,velocity=0,springFrame=0,editTimer;
const histories=new Map();
function draftHistory(){if(!histories.has(store.left))histories.set(store.left,{items:[store.work().text],index:0});return histories.get(store.left);}
function save(){const saved=DocumentData.persist(store);$('saveStatus').textContent=saved?'已保存':'仅本次会话';if(!saved)notice(store.saveIssue||restoreNotice);}
function notice(text){$('notice').hidden=!text;$('notice').dataset.hint=text||'';$('statusMessage').textContent=text||'';}
function el(tag,text,cls){const n=document.createElement(tag);n.textContent=text??'';if(cls)n.className=cls;return n;}
let searchHighlightTerms=[];
const terms=['epr','生产者责任延伸','extended producer responsibility'];
function queryTerms(){if(searchHighlightTerms.length)return searchHighlightTerms;const q=$('search').value.trim().toLowerCase();return !q?[]:terms.includes(q)?terms:[q];}
function ranges(text){return DocumentLayout.findRanges(text,queryTerms());}
const paperLayouts=new WeakMap();
let editorProjection=null,editorDirty=false,editorOwner=null;
function numberedText(tag,text,kind='paragraph'){
 const node=el(tag),end=DocumentLayout.markerLength({text,kind});
 if(end)node.append(el('span',text.slice(0,end),'hierarchy-marker'));
 node.append(document.createTextNode(text.slice(end)));
 return node;
}
// Editor offsets refer to the accepted draft. Deleted text lives in a display-only
// attribute so reading, selecting and saving never put it back into the draft.
function editorMap(){
 const root=$('editor'),points=new WeakMap(),runs=[];let text='';
 function visit(n){
  if(n.nodeType===Node.TEXT_NODE){points.set(n,text.length);runs.push({node:n,start:text.length,end:text.length+n.length});text+=n.data;return;}
  const edges=[text.length];points.set(n,edges);
  if(n.hasAttribute?.('data-deleted'))return;
  if(n.nodeName==='BR'){text+='\n';return;}
  const placeholder=n.nodeName==='DIV'&&n!==root&&Array.from(n.childNodes).filter(c=>!c.hasAttribute?.('data-deleted')).every(c=>c.nodeName==='BR')&&n.querySelectorAll('br').length===1;
  for(const [i,c] of Array.from(n.childNodes).entries()){
   if(n===root&&i&&/^(DIV|P)$/.test(c.nodeName))text+=c.classList.contains('layout-block')?'\n\n':'\n';
   if(!placeholder)visit(c);edges.push(text.length);
  }
 }
 visit(root);
 function offset(n,i){const p=points.get(n);return typeof p==='number'?p+i:p?.[i]??text.length;}
 function point(at){
  const run=runs.find(r=>r.end>=at)||runs.at(-1);
  return run?[run.node,Math.max(0,Math.min(run.node.length,at-run.start))]:[root,root.childNodes.length];
 }
 return {text,runs,offset,point};
}
function readEditor(){return editorMap().text;}
function paintRevisions(){
 if(composing||store.view!=='research')return;
 const root=$('editor'),tracked=store.work().revision;
 if(!(store.showEdits&&tracked.count)&&!root.querySelector('[data-revision]'))return;
 const selection=getSelection(),before=editorMap();
 const caret=selection.rangeCount&&root.contains(selection.anchorNode)&&root.contains(selection.focusNode)
  ?[before.offset(selection.anchorNode,selection.anchorOffset),before.offset(selection.focusNode,selection.focusOffset)]:null;
 for(const n of root.querySelectorAll('del[data-deleted]'))n.remove();
 for(const n of root.querySelectorAll('ins[data-revision]'))n.replaceWith(...n.childNodes);
 // Join the fragments left by the previous decoration pass before applying new offsets.
 root.normalize();
 if(store.showEdits&&tracked.count){
  const map=editorMap(),adds=[],deletions=[];let raw=0;
  for(const s of tracked.segments){
   const start=DocumentLayout.displayOffset(editorProjection,raw);
   if(s.type==='delete'){deletions.push({at:start,text:s.text,id:s.change});continue;}
   raw+=s.text.length;
   if(s.type==='insert')adds.push({start,end:DocumentLayout.displayOffset(editorProjection,raw),id:s.change});
  }
  let i=0;
  for(const run of map.runs){
   while(i<adds.length&&adds[i].end<=run.start)i++;
   const spans=[];
   for(let j=i;j<adds.length&&adds[j].start<run.end;j++)spans.push(adds[j]);
   for(const span of spans.reverse()){
    const a=Math.max(0,span.start-run.start),b=Math.min(run.end,span.end)-run.start;
    if(a>=b)continue;
    const node=run.node;if(b<node.length)node.splitText(b);
    const chunk=a?node.splitText(a):node,ins=el('ins');ins.dataset.revision=span.id;
    chunk.replaceWith(ins);ins.append(chunk);
   }
  }
  const accepted=editorMap();
  for(const d of deletions.reverse()){
   const [node,offset]=accepted.point(d.at),range=document.createRange();
   const added=node.parentElement?.closest('ins[data-revision]');
   if(added&&offset===0)range.setStartBefore(added);
   else if(added&&offset===node.length)range.setStartAfter(added);
   else range.setStart(node,offset);
   range.collapse(true);
   const del=el('del');del.dataset.deleted=d.text;del.dataset.revision=d.id;del.contentEditable='false';del.setAttribute('aria-label','已删除：'+d.text);range.insertNode(del);
  }
 }
 if(caret){const current=editorMap();selection.setBaseAndExtent(...current.point(caret[0]),...current.point(caret[1]));}
}
function noteButton(note,rawLabel){
 const button=el('button',rawLabel,'footnote-ref');
 button.type='button';button.contentEditable='false';
 button.dataset.number=note.number;
 button.setAttribute('aria-label','脚注 '+note.number);button.setAttribute('aria-haspopup','dialog');
 button.onclick=()=>{
  $('noteTitle').textContent='脚注 '+note.number;
  $('noteText').textContent=note.body;
  $('noteDialog').showModal();
 };
 return button;
}
// Group existing reading blocks without copying text or changing evidence offsets.
function mountSourceTables(nodes,tables){
 const covered=new Set(),groups=new Map();
 for(const shape of [...tables].sort((a,b)=>(a.end-a.start)-(b.end-b.start))){
  const inside=nodes.filter(n=>n.block.rawStart>=shape.start&&n.block.rawEnd<=shape.end);
  if(!inside.length)continue;
  const wrap=el('div',null,'source-table-scroll'),table=el('table'),body=el('tbody');
  wrap.tabIndex=0;wrap.setAttribute('role','region');wrap.setAttribute('aria-label','原件表格');wrap.append(table);table.append(body);
  for(const [i,row]of shape.rows.entries()){
   const tr=el('tr');body.append(tr);
   for(const cell of row){
    const td=el(i===0?'th':'td');if(i===0)td.scope='col';td.rowSpan=cell.rowSpan||1;td.colSpan=cell.colSpan||1;tr.append(td);
    for(const [start,end]of cell.pieces)for(const item of inside){
     if(item.block.rawStart<start||item.block.rawEnd>end)continue;
     if(groups.has(item)){td.append(groups.get(item));groups.delete(item);}
     else if(!covered.has(item))td.append(item.node);
     covered.add(item);
    }
   }
  }
  groups.set(inside[0],wrap);
 }
 return {covered,groups};
}
function renderPaper(parent,text,source,annotations=[],searchable=true,editable=false){
 parent.lang=source.language||'zh-CN';
 const selectedRanges=store.view==='compare'&&activeSelection?activeRanges(parent.id==='reference'?'right':'left'):null;
 parent.replaceChildren();delete parent.dataset.textStart;
 if(selectedRanges&&!selectedRanges.length){paperLayouts.delete(parent);if(selectionResolution?.sectionName!=='序言')parent.append(el('p',selectionResolution?.unlocatedTranslation?'英文有对应条款，中文位置待核查':selectionResolution?.status==='pending'?'对应条款待确认':'无对应结果','no-counterpart'));return;}
 const projection=DocumentLayout.project(text,source),found=searchable?ranges(text):[],seen=new Set(),nodes=[];
 const labels=PactResearch.listLabels(source,text);let nextLabel=0;
 const side=parent.id==='reference'?'right':'left';
 const hints=store.view==='compare'?comparison.paragraphHints?.[side]:null;
 for(const block of projection.blocks){
  if(block.kind==='note-definition'&&!editable)continue;
  if(selectedRanges&&!selectedRanges.some(r=>block.rawEnd>r.start&&block.rawStart<r.end))continue;
  const p=el('p',null,'layout-block '+block.kind);p.dataset.layoutStart=block.displayStart;p.dataset.layoutEnd=block.displayEnd;p.dataset.rawStart=block.rawStart;p.dataset.rawEnd=block.rawEnd;
  if(hints?.length){
   const changes=hints.filter(h=>h.start>=block.rawStart&&h.start<block.rawEnd);
   if(changes.length){
    p.classList.add('needs-alignment');
    p.dataset.contextChanges=changes.map(h=>h.change).join(' ');
    p.title='英文有变化，中文仅定位到本段';
   }
  }
  if(block.kind==='note-definition'){p.hidden=true;p.contentEditable='false';}
  if(block.heading&&!editable){p.setAttribute('role','heading');p.setAttribute('aria-level',block.kind==='part'?'3':'4');}
  const local=(a,b)=>[Math.max(0,DocumentLayout.displayOffset(projection,a)-block.displayStart),Math.min(block.text.length,DocumentLayout.displayOffset(projection,b)-block.displayStart)];
  while(nextLabel<labels.length&&labels[nextLabel].start<block.rawStart)nextLabel++;
  const label=labels[nextLabel]?.start<block.rawEnd?labels[nextLabel]:null;if(label)p.dataset.listLabel=label.label;
  const article=block.heading?.displayNumber;
  const prefixEnd=article?block.heading.prefixLength:0;
  if(article)p.dataset.listLabel=(block.heading.displayLabel||'ARTICLE '+article)+' · '+block.heading.openBracket;
  const markerEnd=article?0:DocumentLayout.markerLength(block);
  const edits=annotations.filter(x=>x.end>block.rawStart&&x.start<block.rawEnd).map(x=>{const [a,b]=local(x.start,x.end);return {...x,a,b};}).filter(x=>x.b>x.a);
  const matches=found.map(([start,end],index)=>({start,end,index})).filter(x=>x.end>block.rawStart&&x.start<block.rawEnd).map(x=>{const [a,b]=local(x.start,x.end);return {...x,a,b};}).filter(x=>x.b>x.a);
  const within=items=>items.filter(n=>n.start>=block.rawStart&&n.end<=block.rawEnd).map(n=>{const [a,b]=local(n.start,n.end);return {...n,a,b};});
  const concepts=within(projection.annotations.terms),notes=within(projection.annotations.notes);
  if(block.definedTerm)concepts.push(block.definedTerm);
  const cuts=[...new Set([0,...concepts.concat(notes).flatMap(n=>[n.a,n.b]),prefixEnd,markerEnd,block.text.length,...edits.flatMap(x=>[x.a,x.b]),...matches.flatMap(x=>[x.a,x.b])])].sort((a,b)=>a-b);
  for(let i=0;i<cuts.length;i++){
   const a=cuts[i],b=cuts[i+1];
   // A reference restored from the attachment occupies no characters in a saved draft.
   for(const n of notes)if(n.a===a&&n.b===a)p.append(noteButton(n,''));
   if(b===undefined)break;
   const changes=edits.filter(x=>x.a<=a&&x.b>=b),change=changes[0],match=matches.find(x=>x.a<=a&&x.b>=b);
   const note=notes.find(n=>a>=n.a&&a<n.b);
   if(note){
    if(a===note.a)p.append(noteButton(note,block.text.slice(note.a,note.b)));
    continue;
   }
   let node=document.createTextNode(block.text.slice(a,b));
   if(match){const mark=el('mark');mark.append(node);node=mark;if(!seen.has(match.index)){hits.push({node:mark});seen.add(match.index);}}
   if(change){const wrap=el(change.type==='insert'?'ins':'del');wrap.dataset.change=change.change;if(changes.length>1)wrap.dataset.otherChanges=changes.slice(1).map(c=>c.change).join(' ');wrap.append(node);node=wrap;}
   if(b<=prefixEnd){const prefix=el('span',null,'source-article-prefix');prefix.setAttribute('aria-hidden','true');prefix.append(node);node=prefix;}
   if(b<=markerEnd){const marker=el('span',null,'hierarchy-marker');marker.append(node);node=marker;}
   if(concepts.some(t=>a>=t.a&&b<=t.b)){const term=el('strong',null,'glossary-concept');term.append(node);node=term;}
   p.append(node);
  }
  nodes.push({node:p,block});
 }
 const tables=mountSourceTables(nodes,!editable&&text===source.text?projection.tables:[]);
 const content=document.createDocumentFragment();
 for(const item of nodes){
  if(tables.groups.has(item))content.append(tables.groups.get(item));
  else if(!tables.covered.has(item))content.append(item.node);
 }
 parent.append(content);
 paperLayouts.set(parent,{projection,nodes});
 if(editable){editorProjection=projection;editorDirty=false;editorOwner=source.id;}
}
function renderPlain(parent,text,searchable=true){renderPaper(parent,text,store.doc(parent.id==='reference'?store.right:store.left),[],searchable);}
function finalizeEditor(){if(!editorDirty||composing)return;const scroll=$('leftDoc').scrollTop;renderPaper($('editor'),store.work().text,store.doc(store.left),[],false,true);paintRevisions();personalHighlights.paint();$('leftDoc').scrollTop=scroll;}
function compute(){revision=store.work().revision;const left=store.doc(store.left),right=store.doc(store.right),bilingual=left.language&&right.language&&left.language!==right.language;comparison=store.view==='compare'?(bilingual&&(!activeSelection||selectionResolution?.status==='confirmed')?{count:0,degraded:false,bilingual:true,leftAnnotations:[],rightAnnotations:[]}:computeScopedComparison(left,right)):{count:0,degraded:false};$('differenceNav').hidden=store.view!=='compare'||!!comparison.bilingual||!!comparison.missing;$('revisionCount').textContent=revision.count+' 处修订';$('revisionCount').hidden=store.view!=='research'||!revision.count;$('wordCount').textContent=Array.from(store.view==='compare'&&store.scope==='original'?left.text:store.work().text).length+' 字符';$('refCount').textContent=Array.from(right.text).length+' 字符';$('prev').disabled=$('next').disabled=store.view!=='compare'||!comparison.count;if(current>=comparison.count)current=-1;$('position').textContent=comparison.loading?'计算中':comparison.missing?'无对应结果':comparison.pending?'待确认':comparison.error?'比较未完成':!comparison.count?(comparison.technical?.length?'待核查':'无正文差异'):(current+1)+' / '+(store.view==='compare'?comparison.count:0);
 for(const side of ['left','right']){const d=store.doc(store[side]);$(side+'Name').title=[d.name,[d.publishedDate,d.publishedTime].filter(Boolean).join(' '),[DocumentLanguage.label(d.language),d.fileType,$(side==='left'?'wordCount':'refCount').textContent].filter(Boolean).join(' · ')].filter(Boolean).join('\n');}
 if(comparison.bilingual)notice('不同语言按条款并排阅读，不将译文的语言差异标为增删。查看版本增删时，请将两侧切换为同一语言。');else if(comparison.degraded&&store.view==='compare')notice('部分长段无法可靠对齐，可选择对应条款核对。');else if(revision.degraded&&store.view==='research')notice('修订核查已降级为整块显示，完整研究稿与原件仍然保留。');else notice(store.saveIssue||restoreNotice);
}
function renderText(){const scrolls=[$('leftDoc').scrollTop,$('rightDoc').scrollTop];hits=[];hitIndex=-1;selectionResolution=resolveSelection();compute();const research=store.view==='research',compare=store.view==='compare';$('editor').hidden=!research;$('leftPreview').hidden=research;
 if(research){if(!editorDirty&&!composing)renderPaper($('editor'),store.work().text,store.doc(store.left),[],false,true);paintRevisions();for(const [start,end]of ranges(store.work().text))hits.push({editor:true,start,end});}
 else if(compare)renderPaper($('leftPreview'),store.scope==='original'?store.doc(store.left).text:store.work().text,store.doc(store.left),comparison.leftAnnotations);else renderPaper($('leftPreview'),store.work().text,store.doc(store.left),[],false);
 if(compare)renderPaper($('reference'),store.doc(store.right).text,store.doc(store.right),comparison.rightAnnotations);else renderPlain($('reference'),store.doc(store.right).text);searchCount();refreshOutlines();refreshTools();personalHighlights.paint();$('leftDoc').scrollTop=scrolls[0];$('rightDoc').scrollTop=scrolls[1];}
function render(){
 
 for(const b of document.querySelectorAll('[data-view]')){const active=b.dataset.view===(store.view==='compare'?'compare':'research');b.setAttribute('aria-selected',active);b.classList.toggle('active',active);}
 $('revisionActions').hidden=store.view==='compare';$('cleanPreview').setAttribute('aria-pressed',String(store.view==='clean'));$('operationbar').hidden=store.view!=='compare';$('workspace').classList.toggle('clean-preview',store.view==='clean');$('sync').closest('label').hidden=store.view==='clean';$('reset').hidden=store.view==='clean';
 $('researchControls').hidden=store.view!=='research';$('differenceNav').hidden=store.view!=='compare';
 $('revisionCount').hidden=store.view!=='research';$('showEdits').checked=store.showEdits;
 $('leftName').textContent=store.doc(store.left).shortTitle||store.doc(store.left).name;$('rightName').textContent=store.doc(store.right).shortTitle||store.doc(store.right).name;
 for(const side of ['left','right'])$(side+'Meeting').textContent=(store.doc(store[side]).meetingId||'本地').replace(/^inc-/,'INC-').replace(/(INC-\d+)-(\d+)$/,'$1.$2');
 renderLanguageControls();
 renderText();
}
function changeView(view){if(composing)return;commitEdit();finalizeEditor();const positions={left:rememberReading('left'),right:store.view==='clean'?(readingStates.get(readingKey('right',view))||rememberReading('right')):rememberReading('right')};clearTimeout(searchTimer);dismissTools();closeExportMenu();$('settings').hidden=true;store.scope='original';store.view=view;params.set('view',view);try{window.history.replaceState(null,'','workspace.html?'+params.toString());}catch{}current=-1;render();for(const side of ['left','right']){if(view==='clean'&&side==='right')continue;const prior=positions[side],items=clauseState[side].items,target=view==='compare'&&activeSelection?selectionResolution?.[side]?.[0]:items.find(item=>prior.sectionKey&&DocumentLanguage.sectionKey(item)===prior.sectionKey);scrollProseTo(side,target||{start:prior.raw,end:prior.raw+1});clauseState[side].current=target?.id||null;renderOutline(side);}save();}
function searchCount(){$('searchCount').textContent=queryTerms().length?`${hitIndex+1} / ${hits.length}`:'';$('searchPrev').disabled=$('searchNext').disabled=!hits.length;}
function navigateSearch(step){if(!hits.length)return;hitIndex=(hitIndex+step+hits.length)%hits.length;document.querySelectorAll('mark.current').forEach(n=>n.classList.remove('current'));const hit=hits[hitIndex];if(hit.editor){scrollEditorTo(hit.start,hit.end);}else{hit.node.classList.add('current');hit.node.scrollIntoView({block:'center',behavior:'instant'});}searchCount();}
function navigate(step){if(store.view!=='compare'||!comparison.count)return;current=current<0?(step>0?0:comparison.count-1):(current+step+comparison.count)%comparison.count;
 const t=comparison.translated?.[current];
 for(const side of ['left','right'])window.CSS?.highlights?.delete(side+'-evidence');
 if(t&&!t.left.length&&!t.right.length){
  for(const side of ['left','right'])if(t.context[side])scrollProseTo(side,{...t.context[side],ranges:[t.context[side]]},true);
  notice(t.description);
 }else if(t)notice('');document.querySelectorAll('.change-current').forEach(n=>n.classList.remove('change-current'));document.querySelectorAll(`[data-change="${current}"],[data-other-changes~="${current}"]`).forEach(n=>{n.classList.add('change-current');n.scrollIntoView({block:'center',behavior:'instant'});});$('position').textContent=(current+1)+' / '+comparison.count;}
function commitEdit(input=false){if(!input&&!composing)return;if(store.view!=='research'||editorOwner!==store.left||$('editor').hidden)return;const visible=readEditor();if(!editorProjection||visible===editorProjection.text)return;const updated=DocumentLayout.edit(store.work().text,editorProjection,visible),value=updated.raw;editorProjection=updated.projection;editorDirty=true;if(value===store.work().text)return;personalHighlights.moveDraftMarks(store.work().text,value);store.edit(value);const h=draftHistory();h.items=h.items.slice(0,h.index+1);h.items.push(value);h.index++;save();clearTimeout(editTimer);editTimer=setTimeout(()=>{renderText();},120);}
$('editor').addEventListener('blur',()=>{if(!composing)finalizeEditor();});
$('editor').oncompositionstart=()=>composing=true;$('editor').oncompositionend=()=>{composing=false;commitEdit(true);};$('editor').oninput=()=>{if(!composing)commitEdit(true);};
function undo(redo){const h=draftHistory(),next=h.index+(redo?1:-1);if(next<0||next>=h.items.length)return;h.index=next;personalHighlights.moveDraftMarks(store.work().text,h.items[next]);store.edit(h.items[next]);editorDirty=false;save();renderText();}
$('editor').onkeydown=e=>{if(!composing&&(e.metaKey||e.ctrlKey)&&['z','y'].includes(e.key.toLowerCase())){e.preventDefault();undo(e.shiftKey||e.key.toLowerCase()==='y');}};
$('editor').addEventListener('beforeinput',e=>{if(e.inputType==='historyUndo'||e.inputType==='historyRedo'){e.preventDefault();undo(e.inputType==='historyRedo');}});

for(const btn of document.querySelectorAll('[data-view]'))btn.onclick=()=>changeView(btn.dataset.view);
$('cleanPreview').onclick=()=>changeView(store.view==='clean'?'research':'clean');
function closeExportMenu(focus=false){$('exportMenu').hidden=true;$('exportWord').setAttribute('aria-expanded','false');if(focus)$('exportWord').focus({preventScroll:true});}
function positionExportMenu(){const r=$('exportWord').getBoundingClientRect(),menu=$('exportMenu');menu.style.top=r.bottom+8+'px';menu.style.left=Math.max(12,Math.min(innerWidth-menu.offsetWidth-12,r.right-menu.offsetWidth))+'px';}
$('exportWord').onclick=()=>{const open=$('exportMenu').hidden;dismissTools();$('settings').hidden=true;closeExportMenu();if(open){$('exportMenu').hidden=false;$('exportWord').setAttribute('aria-expanded','true');positionExportMenu();$('exportTracked').focus();}};
function exportWord(tracked){if(composing){notice('请完成当前输入后再导出。');return;}try{commitEdit();finalizeEditor();save();const source=store.doc(store.left),work=store.work(),bytes=WordExport.build({source,base:work.base,final:work.text,tracked}),url=URL.createObjectURL(new Blob([bytes],{type:WordExport.mime})),a=el('a');a.href=url;a.download=WordExport.filename([source.meetingId?.replace('inc-','INC-').replace(/(INC-\d+)-(\d+)$/,'$1.$2'),source.shortTitle||source.name,source.language==='zh-CN'?'中文':source.language==='en'?'EN':''].filter(Boolean).join('-'),tracked);a.hidden=true;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);closeExportMenu(true);$('saveStatus').textContent=tracked?'已生成 Word 修订版':'已生成 Word 清理版';}catch{notice('Word 导出失败，请重试。');}}
$('exportTracked').onclick=()=>exportWord(true);$('exportClean').onclick=()=>exportWord(false);
$('exportMenu').onkeydown=e=>{if(['ArrowUp','ArrowDown','Home','End'].includes(e.key)){e.preventDefault();const options=[...$('exportMenu').querySelectorAll('button')],at=options.indexOf(document.activeElement),next=e.key==='Home'?0:e.key==='End'?options.length-1:(at+(e.key==='ArrowDown'?1:-1)+options.length)%options.length;options[next].focus();}else if(e.key==='Escape'){e.preventDefault();closeExportMenu(true);}};
document.addEventListener('pointerdown',e=>{if(!$('exportMenu').contains(e.target)&&!$('exportWord').contains(e.target))closeExportMenu();});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('exportMenu').hidden)closeExportMenu(true);});
window.addEventListener('resize',()=>{if(!$('exportMenu').hidden)positionExportMenu();});
$('showEdits').onchange=e=>{store.showEdits=e.target.checked;renderText();save();};
$('search').onkeydown=e=>{if(e.key==='Enter')navigateSearch(e.shiftKey?-1:1);};
$('searchPrev').onclick=()=>navigateSearch(-1);$('searchNext').onclick=()=>navigateSearch(1);$('prev').onclick=()=>navigate(-1);$('next').onclick=()=>navigate(1);
$('revisionCount').onclick=()=>{store.showEdits=true;$('showEdits').checked=true;renderText();$('editor').querySelector('[data-revision]')?.scrollIntoView({block:'center',behavior:'instant'});save();};
function togglePopover(id,button){const open=$(id).hidden;$('settings').hidden=$('searchPanel').hidden=true;for(const b of ['settingsToggle','searchToggle'])$(b).setAttribute('aria-expanded','false');$(id).hidden=!open;$(button).setAttribute('aria-expanded',open);if(open&&id==='searchPanel')$('search').focus();if(open&&id==='settings'){const r=$(button).getBoundingClientRect();$(id).style.top=r.bottom+8+'px';$(id).style.right=Math.max(12,innerWidth-r.right)+'px';}}
$('searchToggle').onclick=()=>togglePopover('searchPanel','searchToggle');$('settingsToggle').onclick=()=>togglePopover('settings','settingsToggle');
document.addEventListener('pointerdown',e=>{for(const [id,b]of [['settings','settingsToggle'],['searchPanel','searchToggle']])if(!$(id).contains(e.target)&&!$(b).contains(e.target)){$(id).hidden=true;$(b).setAttribute('aria-expanded','false');}});
$('theme').onclick=()=>{const dark=document.documentElement.dataset.theme!=='dark';document.documentElement.dataset.theme=dark?'dark':'light';$('theme').textContent=dark?'切换浅色外观':'切换深色外观';};
const reduced=()=>matchMedia('(prefers-reduced-motion: reduce)').matches;
function applyRatio(){ratio=Math.max(25,Math.min(75,ratio));$('workspace').style.gridTemplateColumns=`minmax(0,${ratio}fr) 16px minmax(0,${100-ratio}fr)`;$('splitter').setAttribute('aria-valuenow',Math.round(ratio));}
function setRatio(value){targetRatio=Math.max(25,Math.min(75,value));if(reduced()){ratio=targetRatio;applyRatio();return;}if(springFrame)return;let last;function tick(t){const dt=Math.min((t-(last||t-8))/1000,.016);last=t;velocity+=(1200*(targetRatio-ratio)-80*velocity)*dt;const next=ratio+velocity*dt;if((targetRatio-ratio)*(targetRatio-next)<=0){ratio=targetRatio;velocity=0;}else ratio=next;applyRatio();if(Math.abs(targetRatio-ratio)>.01||Math.abs(velocity)>.1)springFrame=requestAnimationFrame(tick);else{ratio=targetRatio;velocity=0;springFrame=0;applyRatio();}}springFrame=requestAnimationFrame(tick);}
$('splitter').onpointerdown=e=>{e.preventDefault();$('splitter').setPointerCapture(e.pointerId);};$('splitter').onpointermove=e=>{if(!$('splitter').hasPointerCapture(e.pointerId))return;const bounds=$('workspace').getBoundingClientRect();setRatio((e.clientX-bounds.left-8)/(bounds.width-16)*100);};$('splitter').onpointerup=e=>$('splitter').releasePointerCapture(e.pointerId);$('splitter').ondblclick=()=>setRatio(50);$('splitter').onkeydown=e=>{if(['ArrowLeft','ArrowRight','Home'].includes(e.key)){e.preventDefault();setRatio(e.key==='Home'?50:targetRatio+(e.key==='ArrowRight'?2:-2));}};$('reset').onclick=()=>setRatio(50);

// Independent scrolling is the default. Synchronization is an explicit reader choice.
for(const [a,b]of [['leftDoc','rightDoc'],['rightDoc','leftDoc']])$(a).onscroll=()=>{if(scrollLock||!$('sync').checked)return;scrollLock=true;const max=$(a).scrollHeight-$(a).clientHeight;$(b).scrollTop=max?$(a).scrollTop/max*($(b).scrollHeight-$(b).clientHeight):0;requestAnimationFrame(()=>scrollLock=false);};
document.addEventListener('visibilitychange',()=>{if(document.hidden){if(composing)commitEdit();save();}});
window.addEventListener('pagehide',()=>{if(composing)commitEdit();save();});
$('backHome').onclick=()=>{if(composing)commitEdit();save();};
document.addEventListener('keydown',e=>{if(e.key==='Escape'){for(const [id,b]of [['settings','settingsToggle'],['searchPanel','searchToggle']]){$(id).hidden=true;$(b).setAttribute('aria-expanded','false');}}});
const clauseState={left:{items:[],text:null,source:null,current:null},right:{items:[],text:null,source:null,current:null}};
function clauseText(side){return side==='right'?store.doc(store.right).text:store.view==='compare'&&store.scope==='original'?store.doc(store.left).text:store.work().text;}
function refreshOutlines(){for(const side of ['left','right'])renderOutline(side);if(window.CSS?.highlights){CSS.highlights.delete('left-clause');CSS.highlights.delete('right-clause');CSS.highlights.delete('left-evidence');CSS.highlights.delete('right-evidence');}}
function renderOutline(side){
 const state=clauseState[side],source=store.doc(store[side]),text=clauseText(side),compare=store.view==='compare';
 if(state.text!==text||state.source!==source.id||state.compare!==compare){state.compare=compare;state.items=compare?PactResearch.structure(source,text).entries:ClauseNavigation.build(text,source);state.text=text;state.source=source.id;state.current=null;}
 if(store.view==='compare'&&activeSelection)state.current=selectionResolution?.[side]?.[0]?.id??null;
 const filtered=PactResearch.filterArticles(state.items,$(side+'ClauseSearch').value),list=$(side+'ClauseList');
 $(side+'DocTop').textContent=compare?'全文':'回到开头 ↑';
 $(side+'ClauseCount').textContent=filtered.length===state.items.length?`${state.items.length} 条`:`${filtered.length} / ${state.items.length}`;
 const active=state.items.find(item=>item.id===state.current);$(side+'ClauseStatus').textContent=store.view==='compare'&&activeSelection&&!selectionResolution?.[side]?.length?(selectionResolution?.unlocatedTranslation?'中文位置待核查':selectionResolution?.status==='pending'?'待确认':'无对应条款'):(ClauseNavigation.sectionLabel(active)||'全文');
 $(side+'ClauseToggle').setAttribute('aria-label',(side==='left'?'主':'参考')+'案文条款定位，'+$(side+'ClauseStatus').textContent);
 list.replaceChildren();let group=list,previousPart='';
 for(const item of filtered){
  const part=compare?ClauseNavigation.partName(item.context):'';
  if(part!==previousPart){
   previousPart=part;group=list;
   if(part){group=el('div',null,'article-part');group.setAttribute('role','group');group.setAttribute('aria-label',part);group.append(el('h3',part));list.append(group);}
  }
  const button=el('button',null,'outline-item');button.dataset.level=item.level;button.dataset.start=item.start;button.dataset.end=item.end;button.setAttribute('aria-current',String(item.id===state.current));button.append(numberedText('span',(item.displayTitle||item.title).replace(/^第\d+(?:编|部分)/,match=>ClauseNavigation.partName(match))));if(item.context&&!part)button.append(el('small',item.context.replace(/^第\d+(?:编|部分)/,match=>ClauseNavigation.partName(match))));button.onclick=()=>jumpToClause(side,item);group.append(button);
 }
 if(!filtered.length){const empty=el('div',null,'outline-empty'),button=el('button',state.items.length?'清空搜索':'搜索正文');empty.append(el('p',state.items.length?'未找到条款。':'暂无条款目录。'),button);button.onclick=()=>{if(state.items.length){$(side+'ClauseSearch').value='';renderOutline(side);positionOutline(side);$(side+'ClauseSearch').focus();}else{closeOutline(side);togglePopover('searchPanel','searchToggle');}};list.append(empty);}
}
function positionOutline(side){
 const outline=$(side+'Outline'),bar=$(side+'ClauseToggle').closest('.clausebar');
 outline.style.top=(bar.offsetTop+bar.offsetHeight)+'px';
}
function closeOutline(side,focus=false){$(side+'Outline').hidden=true;$(side+'ClauseToggle').setAttribute('aria-expanded','false');if(focus)$(side+'ClauseToggle').focus({preventScroll:true});}
function pauseSync(){scrollLock=true;requestAnimationFrame(()=>requestAnimationFrame(()=>scrollLock=false));}
function textRange(container,start,end){
 const walker=document.createTreeWalker(container,NodeFilter.SHOW_TEXT),range=document.createRange();let node,offset=0,started=false;
 while(node=walker.nextNode()){const next=offset+node.data.length;if(!started&&start<next){range.setStart(node,Math.max(0,start-offset));started=true;}if(started&&end<=next){range.setEnd(node,Math.max(0,end-offset));return range;}offset=next;}
 return null;
}
function scrollEditorTo(start,end){finalizeEditor();return locateOnPaper($('editor'),$('leftDoc'),{start,end},true,'left');}
function locateOnPaper(root,doc,item,select=false,side='left',evidence=false){
 const layout=paperLayouts.get(root);if(!layout)return false;
 const first=item.ranges?.[0]||item;const start=DocumentLayout.displayOffset(layout.projection,first.start),end=DocumentLayout.displayOffset(layout.projection,first.end);
 const target=layout.nodes.find(x=>start>=x.block.displayStart&&start<x.block.displayEnd)||layout.nodes.find(x=>x.block.displayStart>=start);if(!target)return false;
 const a=Math.max(0,start-target.block.displayStart),b=Math.min(target.block.text.length,Math.max(a+1,end-target.block.displayStart)),range=textRange(target.node,a,b);
 const rect=range?.getClientRects()[0];if(!rect)return false;
 const tableArea=target.node.closest('.source-table-scroll');
 if(tableArea){const bounds=tableArea.getBoundingClientRect();if(rect.left<bounds.left||rect.right>bounds.right)tableArea.scrollLeft+=rect.left-bounds.left-8;}
 pauseSync();doc.scrollTop+=rect.top-doc.getBoundingClientRect().top-20;
 if(select){root.focus({preventScroll:true});const selection=getSelection();selection.removeAllRanges();selection.addRange(range);}
 else if(store.view!=='clean'&&(evidence||!target.block.heading)&&window.CSS?.highlights&&window.Highlight){
  const ranges=[];
  for(const span of item.ranges||[]){
   const from=DocumentLayout.displayOffset(layout.projection,span.start),to=DocumentLayout.displayOffset(layout.projection,span.end);
   for(const {block,node} of layout.nodes){if(block.displayEnd<=from||block.displayStart>=to)continue;
    const hit=textRange(node,Math.max(0,from-block.displayStart),Math.min(block.text.length,to-block.displayStart));if(hit)ranges.push(hit);}
  }
  CSS.highlights.set(side+(evidence?'-evidence':'-clause'),new Highlight(...(ranges.length?ranges:[range])));
 }
 return true;
}
function scrollProseTo(side,item,evidence=false){return locateOnPaper($(side==='left'?(store.view==='research'?'editor':'leftPreview'):'reference'),$(side+'Doc'),item,false,side,evidence);}
function jumpToClause(side,item){
 if(store.view==='compare'){selectArticle(side,item.id);closeOutline(side,true);return;}
 if(side==='left'&&store.view==='research')scrollEditorTo(item.start,item.end);
 else if(!scrollProseTo(side,item))return;
 clauseState[side].current=item.id;closeOutline(side);renderOutline(side);
 if(store.view==='research'){
  const other=side==='left'?'right':'left',source=store.doc(store[side]),target=store.doc(store[other]);
  const sourceText=clauseText(side),targetText=clauseText(other);
  const anchor=PactResearch.structure(source,sourceText).entries.find(a=>a.id===item.id);
  if(!anchor)return;
  const match=PactResearch.matchArticle(source,target,anchor,manualMappings,{sourceText,targetText});
  const next=match.items[0];
  if(next&&scrollProseTo(other,next)){clauseState[other].current=next.id;renderOutline(other);}
 }
}
for(const side of ['left','right']){
 $(side+'ClauseToggle').onclick=()=>{const open=$(side+'Outline').hidden;closeOutline(side==='left'?'right':'left');$(side+'Outline').hidden=!open;$(side+'ClauseToggle').setAttribute('aria-expanded',String(open));if(open){dismissTools();$(side+'ClauseSearch').value='';renderOutline(side);positionOutline(side);$(side+'ClauseSearch').focus({preventScroll:true});}};
 $(side+'ClauseSearch').oninput=()=>renderOutline(side);
 $(side+'ClauseSearch').onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){const first=PactResearch.filterArticles(clauseState[side].items,e.target.value)[0];if(first){e.preventDefault();jumpToClause(side,first);}}if(e.key==='ArrowDown'){$(side+'ClauseList').querySelector('button')?.focus();e.preventDefault();}};
 $(side+'ClauseList').onkeydown=e=>{if(!['ArrowDown','ArrowUp','Home','End'].includes(e.key))return;const buttons=[...$(side+'ClauseList').querySelectorAll('button')],index=buttons.indexOf(document.activeElement);if(index<0)return;e.preventDefault();buttons[e.key==='Home'?0:e.key==='End'?buttons.length-1:Math.max(0,Math.min(buttons.length-1,index+(e.key==='ArrowDown'?1:-1)))].focus();};
 $(side+'OutlineClose').onclick=()=>closeOutline(side,true);
 $(side+'DocTop').onclick=()=>{if(store.view==='compare'&&side==='right'&&activeSelection?.side==='left'){selectReference(null);closeOutline(side);return;}if(store.view==='compare')selectFullText();pauseSync();$(side+'Doc').scrollTop=0;clauseState[side].current=null;closeOutline(side);renderOutline(side);};
}
document.addEventListener('pointerdown',e=>{for(const side of ['left','right'])if(!$(side+'Outline').contains(e.target)&&!$(side+'ClauseToggle').contains(e.target))closeOutline(side);});
document.addEventListener('keydown',e=>{if(e.key==='Escape')for(const side of ['left','right'])if(!$(side+'Outline').hidden)closeOutline(side,true);});
const readingStates=new Map();
try{for(const [key,value] of Object.entries(JSON.parse(sessionStorage.getItem('plastic-language-reading-v1'))||{}))readingStates.set(key,value);}catch{}
function readingKey(side,view=store.view){return [side,store[side],view,store.scope].join(':');}
function readingRoot(side){return $(side==='left'?(store.view==='research'?'editor':'leftPreview'):'reference');}
function rememberReading(side){
 const doc=$(side+'Doc'),layout=paperLayouts.get(readingRoot(side)),top=doc.getBoundingClientRect().top;
 const first=layout?.nodes.find(x=>{const r=x.node.getBoundingClientRect();return r.height>0&&r.bottom>top+20;});
 const raw=first?.block.rawStart||0,items=clauseState[side].items,currentItem=items.filter(x=>x.start<=raw).at(-1)||items[0];
 const value={scroll:doc.scrollTop,width:doc.clientWidth,raw,currentId:clauseState[side].current,sectionKey:DocumentLanguage.sectionKey(currentItem)||DocumentLanguage.sectionKey(currentItem?.context)};
 readingStates.set(readingKey(side),value);return value;
}
function persistReadings(){try{sessionStorage.setItem('plastic-language-reading-v1',JSON.stringify(Object.fromEntries(readingStates)));}catch{}}
function renderLanguageControls(){
 for(const side of ['left','right']){const d=store.doc(store[side]),variants=DocumentLanguage.variants(store.docs,d),group=$(side+'LanguageSwitch');group.hidden=new Set(variants.map(x=>x.language)).size<2;
  for(const button of group.querySelectorAll('[data-language]')){button.setAttribute('aria-pressed',String(button.dataset.language===d.language));button.disabled=!variants.some(x=>x.language===button.dataset.language);}
  $(side+'Name').lang=d.language||'zh-CN';
 }
}
function initialClause(items){return items.find(item=>DocumentLanguage.sectionKey(item)==='article:1')||items[0];}
function restoreReadingPositions(){for(const side of ['left','right']){const items=clauseState[side].items,remembered=readingStates.get(readingKey(side)),first=initialClause(items);if(remembered){pauseSync();if(remembered.width===$(side+'Doc').clientWidth)$(side+'Doc').scrollTop=remembered.scroll;else scrollProseTo(side,{start:remembered.raw,end:remembered.raw+1});clauseState[side].current=items.some(x=>x.id===remembered.currentId)?remembered.currentId:null;}else if(first){scrollProseTo(side,first);clauseState[side].current=first.id;}renderOutline(side);}}
function switchLanguage(side,language){
 const next=DocumentLanguage.counterpart(store.docs,store[side],language);if(!next||next.id===store[side])return;
 $('editor').blur();if(composing){commitEdit();composing=false;}finalizeEditor();
 const previous={},before={left:store.left,right:store.right};for(const s of ['left','right'])previous[s]=rememberReading(s);save();
 const priorSelection=activeSelection,priorReference=selectionResolution?.right?.[0];DocumentLanguage.select(store,side,language);activeSelection=null;selectionResolution=null;clearSectionAddress();current=-1;editorDirty=false;if(before.left!==store.left)draftHistory();
 let anchor=null;if(priorSelection){const s=priorSelection.side,selected=clauseState[s].items.find(item=>item.articleId===priorSelection.articleId);anchor=before[s]===store[s]?selected:PactResearch.parallelSection(store.doc(before[s]),store.doc(store[s]),selected);if(anchor)activeSelection={side:s,articleId:anchor.articleId,titleKey:PactResearch.titleKey(anchor.title),title:anchor.title};}
 render();
 for(const s of ['left','right']){if(before[s]===store[s]){pauseSync();$(s+'Doc').scrollTop=previous[s].scroll;continue;}const remembered=readingStates.get(readingKey(s)),items=clauseState[s].items,destination=remembered?items.find(x=>x.id===remembered.currentId):items.find(item=>previous[s].sectionKey&&DocumentLanguage.sectionKey(item)===previous[s].sectionKey);if(remembered){pauseSync();if(remembered.width===$(s+'Doc').clientWidth)$(s+'Doc').scrollTop=remembered.scroll;else scrollProseTo(s,{start:remembered.raw,end:remembered.raw+1});}else if(destination||initialClause(items))scrollProseTo(s,destination||initialClause(items));clauseState[s].current=destination?.id||(!remembered?initialClause(items)?.id:null);renderOutline(s);}
 if(anchor){
  selectArticle(priorSelection.side,anchor.id);
  if(priorSelection.referenceId&&priorReference){
   if(priorReference.id==='full')selectReference(null);
   else{const ref=PactResearch.parallelSection(store.doc(before.right),store.doc(store.right),priorReference);if(ref)selectReference(ref);}
  }
 }updateAddress();for(const s of ['left','right'])rememberReading(s);persistReadings();save();
}
for(const button of document.querySelectorAll('[data-language-side]'))button.onclick=()=>switchLanguage(button.dataset.languageSide,button.dataset.language);
window.addEventListener('pagehide',()=>{rememberReading('left');rememberReading('right');persistReadings();});
window.addEventListener('pageshow',e=>{if(e.persisted){Object.assign(store,DocumentData.load().store);for(const side of ['left','right'])if(store.doc(params.get(side)))store[side]=params.get(side);histories.clear();editorDirty=false;draftHistory();render();save();requestAnimationFrame(restoreReadingPositions);}});
// Shared raw coordinates drive search, article selection, comparison and evidence.
let resultLimit=6,pendingEvidence=null;
let activeSelection=null,selectionResolution=null,manualMappings={},comparisonWorker=null,workerTicket=0,workerKey='',searchTimer,resultIndex=-1,topicResults=[],currentEvidence=[];
const asyncComparisons=new Map(),pendingComparisons=new Set(),evidenceCaches=new Map();
try{manualMappings=JSON.parse(localStorage.getItem('pactlens-article-links-v1'))||{};}catch{}
function originalLeftText(){return store.doc(store.left).text;}
function resolveSelection(){
 if(!activeSelection)return null;
 const side=activeSelection.side,source=store.doc(store[side]),text=side==='left'?originalLeftText():source.text,items=PactResearch.structure(source,text).entries;
 const anchor=items.find(a=>a.articleId===activeSelection.articleId)||items.find(a=>PactResearch.titleKey(a.title)===activeSelection.titleKey);
 if(!anchor)return {status:'pending',reason:'条款位置待核查',left:[],right:[]};
 const target=store.doc(store[side==='left'?'right':'left']);
 if(activeSelection.evidencePeerIds&&!activeSelection.referenceId){
  const peer=PactResearch.structure(target).entries.filter(a=>activeSelection.evidencePeerIds.includes(a.articleId));
  if(peer.length===activeSelection.evidencePeerIds.length)return {status:'confirmed',anchor,left:side==='left'?[anchor]:peer,right:side==='right'?[anchor]:peer};
 }
 if(side==='left'&&activeSelection.referenceId){
  const reference=activeSelection.referenceId==='全文'?{id:'full',articleId:'full',title:'全文',start:0,end:0,rangeEnd:target.text.length}:PactResearch.structure(target).entries.find(a=>a.articleId===activeSelection.referenceId);
  if(reference)return {status:'confirmed',anchor,left:[anchor],right:[reference]};
 }
 const match=PactResearch.matchArticle(source,target,anchor,manualMappings,{sourceText:text,targetText:side==='right'?originalLeftText():target.text});
 return {...match,anchor,left:side==='left'?[anchor]:match.items,right:side==='right'?[anchor]:match.items};
}
function activeRanges(side){const r=selectionResolution||resolveSelection();if(!r)return null;return (r[side]||[]).map(a=>({start:a.start,end:a.rangeEnd}));}
function englishPair(left,right){
 if(left.language!=='zh-CN'||right.language!=='zh-CN')return null;
 return {left:PactResearch.englishEdition(store.docs,left),right:PactResearch.englishEdition(store.docs,right)};
}
function computeScopedComparison(left,right){
 selectionResolution=resolveSelection();
 const english=englishPair(left,right),options={ignoreFormatting:true,ignoreNumbering:true};
 let sourceMatch=null,englishMissing=null;
 const unverified=()=>({count:0,leftAnnotations:[],rightAnnotations:[],technical:['英文原件或对应条款尚未核实，暂不统计译文差异。']});
 if(english&&(!english.left||!english.right))return unverified();
 const counterpart=(side,item)=>PactResearch.parallelSection(store.doc(store[side]),english[side],item);
 if(english&&activeSelection){
  const side=activeSelection.side,other=side==='left'?'right':'left';
  const anchor=selectionResolution.anchor&&counterpart(side,selectionResolution.anchor);
  if(!anchor)return unverified();
  if(!activeSelection.referenceId&&!manualMappings[PactResearch.mapKey(store.doc(store[side]),store.doc(store[other]),selectionResolution.anchor.articleId)]){
   const match=PactResearch.matchArticle(english[side],english[other],anchor,manualMappings);
   if(match.status==='confirmed'){
    const translated=match.items.map(item=>PactResearch.parallelSection(english[other],store.doc(store[other]),item));
    sourceMatch={[side]:[anchor],[other]:match.items};
    selectionResolution={...selectionResolution,status:'confirmed',[side]:[selectionResolution.anchor],[other]:translated.filter(Boolean),unlocatedTranslation:translated.some(a=>!a)};
   }else if(match.status==='pending'){selectionResolution={...selectionResolution,status:'pending',[other]:[],reason:'英文对应条款待确认'};}
   else if(match.status==='missing'){englishMissing=anchor;selectionResolution={...selectionResolution,status:'missing',[other]:[],sectionName:match.sectionName||selectionResolution.sectionName};}
  }
 }

 if(selectionResolution?.status==='missing'){
  if(english&&!englishMissing)return unverified();
  // Only the presence of the independent heading has been verified.
  const anchor=selectionResolution.anchor,side=activeSelection.side,doc=store.doc(store[side]);
  const ranges={[side+'Ranges']:[{start:anchor.start,end:anchor.end}],[side==='left'?'rightRanges':'leftRanges']:[]};
  const group={...ranges,change:0,kind:side==='left'?'add':'delete',description:(side==='left'?'新增':'删除')+(english?'“'+anchor.title+'”':selectionResolution.sectionName||'“'+anchor.title+'”')+'独立标题',
   leftStart:side==='left'?anchor.start:0,leftEnd:side==='left'?anchor.end:0,rightStart:side==='right'?anchor.start:0,rightEnd:side==='right'?anchor.end:0,
   inserted:side==='left'?doc.text.slice(anchor.start,anchor.end):'',deleted:side==='right'?doc.text.slice(anchor.start,anchor.end):''};
  return {count:1,missing:true,englishHeading:english?counterpart(side,anchor)?.title:null,groups:[group],leftAnnotations:ranges.leftRanges.map(r=>({...r,type:'insert',change:0})),rightAnnotations:ranges.rightRanges.map(r=>({...r,type:'delete',change:0}))};
 }
 if(selectionResolution?.status!=='confirmed')if(activeSelection)return {count:0,pending:true,leftAnnotations:[],rightAnnotations:[]};
 if(activeSelection){
  for(const side of ['left','right']){
   if(sourceMatch){options[side+'Ranges']=sourceMatch[side].map(item=>({start:item.start,end:item.rangeEnd}));continue;}
   const ranges=[];
   for(const item of selectionResolution[side]){
    if(english&&item.id==='full')ranges.push({start:0,end:english[side].text.length});
    else{
     const section=english?counterpart(side,item):item;if(!section)return unverified();
     ranges.push({start:section.start,end:section.rangeEnd});
    }
   }
   options[side+'Ranges']=ranges;
  }
 }
 const key=JSON.stringify([[left,right,...(english?[english.left,english.right]:[])].map(doc=>[doc.id,doc.textSha256||PactResearch.hash(doc.text),doc.textReady,doc.coverageComplete,doc.parseStatus]),options]);
 workerKey=key;
 if(asyncComparisons.has(key))return asyncComparisons.get(key);
 if(!comparisonWorker){const result=PactResearch.compareOriginals(left,right,options,english);asyncComparisons.set(key,result);return result;}
 if(!pendingComparisons.has(key)){pendingComparisons.add(key);comparisonWorker.postMessage({ticket:++workerTicket,key,left,right,options,english});}
 return {count:0,loading:true,leftAnnotations:[],rightAnnotations:[]};
}
function panel(id,open,returnFocus=false){const node=$(id),trigger={summaryPanel:'summaryToggle',searchPanel:'search'}[id];node.hidden=!open;node.classList.toggle('open',open);if(open&&id==='searchPanel'){const anchor=$('search').closest('.topic-field'),r=anchor.getBoundingClientRect(),width=node.getBoundingClientRect().width;node.style.left=Math.max(12,Math.min(r.left,innerWidth-width-12))+'px';node.style.top=(document.querySelector('.operationbar').getBoundingClientRect().bottom-2)+'px';}if(trigger)$(trigger).setAttribute('aria-expanded',String(open));if(!open&&id==='searchPanel')clearTimeout(searchTimer);if(!open&&returnFocus&&trigger)$(trigger).focus({preventScroll:true});}
function dismissTools(except){if(except!=='searchPanel')clearTimeout(searchTimer);for(const id of ['summaryPanel','searchPanel'])if(id!==except)panel(id,false);}
function clearCoordinates(){pendingEvidence=null;current=-1;hitIndex=-1;hits=[];document.querySelectorAll('.change-current').forEach(n=>n.classList.remove('change-current'));if(window.CSS?.highlights){CSS.highlights.delete('left-clause');CSS.highlights.delete('right-clause');CSS.highlights.delete('left-evidence');CSS.highlights.delete('right-evidence');}}
function selectArticle(side,id,preserveSearch=false){
 if(!preserveSearch)searchHighlightTerms=[];
 if(composing)return;finalizeEditor();const source=store.doc(store[side]),text=side==='left'?originalLeftText():source.text,article=PactResearch.structure(source,text).entries.find(a=>a.id===id||a.articleId===id);if(!article)return;
 if(side==='right'&&activeSelection?.side==='left'){selectReference(article);return;}
 params.delete('refSection');
 activeSelection={side,articleId:article.articleId,titleKey:PactResearch.titleKey(article.title),title:article.title};clearCoordinates();dismissTools();if(store.view!=='compare')changeView('compare');else renderText();
 for(const s of ['left','right']){const first=selectionResolution?.[s]?.[0];if(first){scrollProseTo(s,{start:first.start,end:first.end});clauseState[s].current=first.id;renderOutline(s);}}
 if(article.number&&!ClauseNavigation.partName(article.context)&&PactResearch.structure(source,text).entries.filter(a=>a.number===article.number).length===1){params.set('article',article.number);params.delete('section');}else{params.delete('article');params.set('section',article.id);}if(side==='right')params.set('sectionSide','right');else params.delete('sectionSide');updateAddress();
}
function selectReference(article){
 activeSelection.referenceId=article?.articleId||'全文';
 params.set('refSection',activeSelection.referenceId);clearCoordinates();dismissTools();renderText();
 if(article)scrollProseTo('right',article);else $('rightDoc').scrollTop=0;
 updateAddress();
}
function clearSectionAddress(){for(const key of ['article','section','sectionSide','refSection'])params.delete(key);}
function selectFullText(){for(const side of ['left','right']){clauseState[side].current=null;$(side+'Doc').scrollTop=0;}searchHighlightTerms=[];$('search').value='';activeSelection=null;selectionResolution=null;clearCoordinates();clearSectionAddress();updateAddress();dismissTools();renderText();}
function updateAddress(){for(const s of ['left','right'])params.set(s,store[s]);params.set('view',store.view);try{history.replaceState(null,'','workspace.html?'+params.toString());}catch{}}
function fileNature(d){return !d.bundledSource?'用户导入文本':['aid-to-negotiations-2026','aid-to-negotiations-second-2026'].includes(d.bilingualGroup)?'非正式参考文件':d.bilingualGroup==='inc52-chair'?'主席修订提案':d.bilingualGroup==='inc5-compilation'?'案文汇编':d.bilingualGroup==='unea-5-14'?'环境大会决议':d.bilingualGroup==='inc1-glossary'?'术语表':'草案或谈判材料';}
function sourceLabel(d){return DocumentLanguage.versionLabel(d);}
function refreshTools(){
 $('summaryToggle').disabled=store.view!=='compare';
 for(const side of ['left','right']){const select=$(side+'Version'),docs=DocumentLanguage.versionOptions(DocumentData.library(store),{side,leftId:store.left,meetings:MeetingData.meetings}),key=docs.map(d=>d.id).join('|')+'@'+store[side];if(select.dataset.options!==key){select.replaceChildren();if(!docs.some(d=>d.id===store[side])){const option=el('option',sourceLabel(store.doc(store[side])));option.value=store[side];option.hidden=true;option.disabled=true;select.append(option);}for(const doc of docs){const option=el('option',sourceLabel(doc));option.value=doc.id;select.append(option);}select.dataset.options=key;}select.value=store[side];}
 if(!$('summaryPanel').hidden)renderSummary();
}
function switchVersion(side,id){if(composing)return;clearTimeout(editTimer);finalizeEditor();save();store[side]=id;if(side==='left')DocumentLanguage.syncReference(store);editorDirty=false;if(side==='right'&&activeSelection?.side==='left'){delete activeSelection.referenceId;params.delete('refSection');}else{activeSelection=null;clearSectionAddress();}selectionResolution=null;searchHighlightTerms=[];clearCoordinates();draftHistory();render();updateAddress();save();restoreReadingPositions();dismissTools();}
function showTopicResults(preserveLimit=false){
 if(preserveLimit!==true)resultLimit=6;clearTimeout(searchTimer);
 const q=$('search').value.trim();resultIndex=-1;$('search').removeAttribute('aria-activedescendant');if(!q){panel('searchPanel',false);return;}
 const library=DocumentData.library(store),primary=store.doc(store.left);
 const drafts={[primary.id]:store.work().text};
 topicResults=PactResearch.search(library,q,{drafts}).sort((a,b)=>b.score-a.score||Number([store.left,store.right].includes(b.documentId))-Number([store.left,store.right].includes(a.documentId)));const results=$('topicResults');results.replaceChildren();$('resultCount').textContent=topicResults.length+' 条';
 const type={direct:'直接命中',synonym:'双语术语匹配',related:'议题关联'};
 for(const [index,result]of topicResults.slice(0,resultLimit).entries()){
  const d=store.doc(result.documentId),button=el('button',null,'topic-result');button.id='topic-result-'+index;button.setAttribute('role','option');button.setAttribute('aria-selected','false');
  button.append(numberedText('strong',result.article.displayTitle||result.article.title),el('small',[sourceLabel(d),ClauseNavigation.partName(result.article.context)].filter(Boolean).join(' · ')+(result.scope==='draft'?' · 研究稿':'')+(result.type==='related'?' · 关联':'')));button.append(el('small',result.snippet,'match-excerpt'));button.title=type[result.type]+'：'+result.term+'\n'+result.snippet+'\n'+fileNature(d);button.onclick=()=>chooseSearchResult(result);results.append(button);
 }
 if(topicResults.length>resultLimit){const more=el('button','显示更多');more.onclick=()=>{resultLimit+=6;showTopicResults(true);$('search').focus({preventScroll:true});};results.append(more);}
 const partial=library.some(d=>d.textReady===false||d.coverageComplete===false||/partial|failed|incomplete/i.test(d.parseStatus||''));if(partial)results.append(el('p','部分文件尚未完成解析，仅列出可检索正文。','empty-line'));
 if(!topicResults.length){results.append(el('p',partial?'已解析部分未检索到匹配。':'当前范围未检索到匹配。','empty-line'));const clear=el('button','清空搜索');clear.onclick=()=>{$('search').value='';panel('searchPanel',false);$('search').focus();};results.append(clear);}
 dismissTools('searchPanel');panel('searchPanel',true);
}
function chooseSearchResult(result){
 clearTimeout(searchTimer);
 if(composing)return;finalizeEditor();save();if(result.scope==='draft'){
  if(result.documentId!==store.left)return;activeSelection=null;clearSectionAddress();searchHighlightTerms=[result.match];changeView('research');scrollEditorTo(result.start,result.end);return;
 }
 let side=result.documentId===store.right?'right':'left';if(store[side]!==result.documentId){store[side]=result.documentId;editorDirty=false;draftHistory();}
 const peerSide=side==='left'?'right':'left',chosen=store.doc(store[side]),peer=store.doc(store[peerSide]);if(chosen.language&&peer.language&&chosen.language!==peer.language){const parallel=DocumentLanguage.counterpart(store.docs,peer.id,chosen.language);if(parallel){store[peerSide]=parallel.id;if(peerSide==='left'){editorDirty=false;draftHistory();}}}
 store.scope='original';searchHighlightTerms=[result.match];if(side!=='right'||activeSelection?.side!=='left')activeSelection=null;clearCoordinates();if(store.view!=='compare')changeView('compare');else render();if(result.article.outsideOutline){activeSelection=null;clearSectionAddress();dismissTools();renderText();}else selectArticle(side,result.articleId,true);
 scrollProseTo(side,{start:result.start,end:result.end},true);updateAddress();save();
}
function pageLabel(page){return page?'p.'+page.start+(page.end!==page.start?'–'+page.end:''):'页码未提供';}
function renderMapping(container){
 container.append(el('p',selectionResolution?.reason||'对应条款待确认','empty-line'));const side=activeSelection?.side||'left',other=side==='left'?'right':'left',target=store.doc(store[other]),choices=el('div',null,'mapping-options');
 for(const a of PactResearch.structure(target,other==='left'?originalLeftText():target.text).entries){const label=el('label'),box=document.createElement('input');box.type='checkbox';box.value=a.articleId;box.checked=selectionResolution?.[other]?.some(x=>x.articleId===a.articleId)||false;label.append(box,document.createTextNode(ClauseNavigation.sectionLabel(a)));choices.append(label);}container.append(choices);const confirm=el('button','确认对应条款');confirm.onclick=()=>{const chosen=[...choices.querySelectorAll('input:checked')].map(x=>x.value);if(!chosen.length)return;const source=store.doc(store[side]),anchor=selectionResolution?.anchor;if(!anchor)return;for(const entry of PactResearch.structure(target,other==='left'?originalLeftText():target.text).entries){const reverse=PactResearch.mapKey(target,source,entry.articleId);if(manualMappings[reverse]){manualMappings[reverse]=manualMappings[reverse].filter(id=>id!==anchor.articleId);if(!manualMappings[reverse].length)delete manualMappings[reverse];}}manualMappings[PactResearch.mapKey(source,target,anchor.articleId)]=chosen;for(const id of chosen)manualMappings[PactResearch.mapKey(target,source,id)]=[...new Set([...(manualMappings[PactResearch.mapKey(target,source,id)]||[]),anchor.articleId])];try{localStorage.setItem('pactlens-article-links-v1',JSON.stringify(manualMappings));}catch{notice('对应关系仅在本次会话中保存。');}clearCoordinates();renderText();for(const s of ['left','right']){const a=selectionResolution?.[s]?.[0];if(a)scrollProseTo(s,a);}};container.append(confirm);
}
function evidenceQuote(text,source,location,modelText){
 const quote=el('blockquote'),labels=PactResearch.listLabels(source,modelText);
 const {hidden,notes}=DocumentLayout.readingAnnotations(modelText,source);
 const base=location.start,stop=base+text.length;
 const events=[...hidden,...notes].filter(r=>r.start<stop&&r.end>base).sort((a,b)=>a.start-b.start);
 // An evidence excerpt can straddle a page break with footnotes in between.
 // Render the excerpt in source order; use the unmodified range for navigation.
 for(const block of DocumentLayout.project(text).blocks){
  const start=base+block.rawStart,end=base+block.rawEnd;
  const label=labels.find(x=>x.start>=start&&x.start<end);
  const intersect=events.filter(r=>r.end>start&&r.start<end);
  if(!intersect.length){quote.append(numberedText('p',(label?label.label+' ':'')+block.text,block.kind));continue;}
  const p=el('p');let at=start;
  for(const r of intersect){
   const prefix=modelText.slice(at,Math.max(at,r.start)).replace(/\s+/gu,' ');
   p.append(document.createTextNode(prefix));
   if(r.number&&r.start>=start)p.append(noteButton(r,modelText.slice(r.start,r.end)));
   at=Math.min(end,r.end);
  }
  p.append(document.createTextNode(modelText.slice(at,end).replace(/\s+/gu,' ')));
  if(!p.textContent.trim())continue;
  if(label)p.prepend(el('span',label.label+' ','hierarchy-marker'));
  quote.append(p);
 }
 return quote;
}
function renderSummary(){
 const box=$('summaryContent');box.replaceChildren();currentEvidence=[];$('summaryTitle').textContent='有什么区别';$('summaryDirection').hidden=!!comparison.pending;
 
 if(comparison.missing){
  const record=comparison.groups[0];
  if(comparison.englishHeading)box.append(el('p','按英文原文核验','summary-meta'));
  for(const kind of PactResearch.changeKinds){const heading=el('h3',kind.label,'summary-group-title');heading.append(el('span',(kind.id===record.kind?1:0)+' 项'));box.append(heading);
   if(kind.id===record.kind){box.append(el('p',record.description));const locate=el('button','定位原文');
    locate.onclick=()=>{panel('summaryPanel',false);scrollProseTo(activeSelection.side,{...selectionResolution.anchor,ranges:record[activeSelection.side+'Ranges']},true);};box.append(locate);}
  }return;
 }
 if(comparison.pending){box.append(el('p','对应条款待确认。','empty-line'));const pick=el('button','选择对应条款');pick.onclick=()=>$(activeSelection.side==='left'?'rightClauseToggle':'leftClauseToggle').click();box.append(pick);return;}if(comparison.loading){box.append(el('p','正在核对文字变化…','empty-line'));return;}if(comparison.error){box.append(el('p','比较未完成，请重新选择条款。','empty-line'));return;}
 if(comparison.bilingual){box.append(el('p','两侧语言不同，请切换为同一语言核对版本变化。','empty-line'));return;}
 for(const status of comparison.technical||[])box.append(el('p',status,'empty-line'));
 if(comparison.englishIds){
  const hints=comparison.paragraphHints;
  const note=hints&&(hints.left.length||hints.right.length)?' · 灰线仅定位段落':'';
  box.append(el('p',comparison.count?'按英文核验 · 蓝色新增，红色删除'+note:'按英文原文比较','summary-meta'));
 }
 if(!comparison.count){if(!comparison.technical?.length)box.append(el('p','按当前比较规则，未检测到内容差异。','empty-line'));return;}
 const [left,right]=(comparison.englishIds||[store.left,store.right]).map(id=>store.doc(id));currentEvidence=evidenceCaches.get(workerKey);if(!currentEvidence){currentEvidence=PactResearch.summaries(comparison,left,right,{pages:window.SourcePages||{}});evidenceCaches.set(workerKey,currentEvidence);if(evidenceCaches.size>24)evidenceCaches.delete(evidenceCaches.keys().next().value);}
 if(!currentEvidence.length){box.append(el('p','原文位置待核查，暂不生成摘要。','empty-line'));return;}
 if(selectionResolution?.left?.length>1||selectionResolution?.right?.length>1)box.append(el('p','已确认：主 '+selectionResolution.left.length+' 条 ↔ 参 '+selectionResolution.right.length+' 条','summary-meta'));
 const grouped=PactResearch.changeKinds.map(kind=>({...kind,items:currentEvidence.filter(ev=>ev.kind===kind.id),limit:0}));let budget=5;while(budget&&grouped.some(g=>g.limit<g.items.length))for(const group of grouped)if(budget&&group.limit<group.items.length){group.limit++;budget--;}
 function evidenceItem(ev){const item=el('article',null,'evidence-item'),heading=el('h4'),actions=el('div',null,'evidence-actions'),locate=el('button','定位原文'),toggle=el('button','查看原文'),collapse=el('div',null,'collapse'),inner=el('div',null,'collapse-inner'),content=el('div',null,'evidence-text');item.dataset.changeKind=ev.kind;
  const translated=comparison.translated?.[ev.changes[0]];
  const oldNumber=ev.rightLocation.paragraphNumber,newNumber=ev.leftLocation.paragraphNumber;
  const number=ev.kind==='delete'?oldNumber:newNumber;
  const renumbered=ev.kind==='replace'&&oldNumber&&newNumber&&oldNumber!==newNumber;
  if(number)heading.append(el('span',(renumbered?'参第'+oldNumber+'款 → 主第'+newNumber+'款':'第'+number+'款')+' · ','evidence-location'));
  heading.append(document.createTextNode(comparison.englishIds?translated?.description||'中文未找到可核验的对应原句':ev.description));
  if(translated?.partial){
   const context=Object.values(translated.context);
   const note=translated.left.length||translated.right.length?'部分词句待核对':context.some(x=>x.level==='paragraph')?'仅定位到段落':context.length?'仅定位到条款':'';
   if(note)heading.append(el('span','（'+note+'）','evidence-location'));
  }
  if(comparison.englishIds)locate.textContent='定位英文原文';
  locate.onclick=()=>locateEvidence(ev);collapse.id=ev.evidenceId;collapse.inert=true;toggle.setAttribute('aria-controls',collapse.id);toggle.setAttribute('aria-expanded','false');toggle.onclick=()=>{const open=toggle.getAttribute('aria-expanded')!=='true';toggle.setAttribute('aria-expanded',String(open));toggle.textContent=open?'收起原文':'查看原文';collapse.classList.toggle('open',open);collapse.inert=!open;};
  if(translated&&(translated.left.length||translated.right.length)){
   const cn=el('div',null,'operation-list'),line=el('p',null,'operation-line');
   for(const side of ['right','left']){
    const doc=store.doc(store[side]);
    if(side==='left'&&translated.left.length&&translated.right.length)line.append(' → ');
    translated[side].forEach((r,i)=>{if(i)line.append('…');line.append(el(side==='left'?'ins':'del',doc.text.slice(r.start,r.end)));});
   }
   cn.append(line);content.append(cn);
  }
  if(translated&&(translated.left.length||translated.right.length||Object.keys(translated.context).length)){
   const precise=translated.left.length||translated.right.length;
   const hasParagraph=Object.values(translated.context).some(x=>x.level==='paragraph');
   const jump=el('button',precise?'定位中文':hasParagraph?'查看中文段落':'查看中文条款');jump.onclick=()=>{
    panel('summaryPanel',false);
    for(const side of ['left','right']){
     window.CSS?.highlights?.delete(side+'-evidence');
     const spans=translated[side];
     if(spans.length)scrollProseTo(side,{...spans[0],ranges:spans},true);
     else if(translated.context[side]){
      const target=translated.context[side];
      scrollProseTo(side,{...target,ranges:[target]},true);
     }
    }
   };actions.append(jump);
  }
  function appendOriginal(){
  if(comparison.englishIds)content.append(el('small','英文核验依据','summary-meta'));
  const operations=el('div',null,'operation-list');for(const op of ev.operations){const line=el('p',null,'operation-line');if(op.deleted)line.append(el('del',op.deleted));if(op.deleted&&op.inserted)line.append(document.createTextNode(' → '));if(op.inserted)line.append(el('ins',op.inserted));operations.append(line);}content.append(operations);
  for(const side of ['left','right']){const d=side==='left'?left:right,location=ev[side+'Location'],article=PactResearch.structure(d).entries.find(a=>a.articleId===ev[side+'ArticleId']),tag=side==='left'?'主案文':'参考案文',label=((article?.displayTitle||article?.title)?.split(' · ')[0]||'条款待核查')+' · '+(location.paragraphNumber?'第'+location.paragraphNumber+'款':'款号未解析');content.append(el('p',tag+' · '+label+' · '+pageLabel(location.page),'summary-meta'),evidenceQuote(ev[side+'Text'],d,location,d.text));if(location.page&&d.fileType==='PDF'){const a=el('a','打开'+tag+' PDF '+pageLabel(location.page));a.href=d.originalUrl+'#page='+location.page.start;a.target='_blank';a.rel='noopener';content.append(a);}}
  content.append(el('small',ev.verificationStatus==='page-mapped'?'文本及 PDF 页码已映射':'文本位置已核对；缺失页码不作推测'));
  }
  toggle.addEventListener('click',appendOriginal,{once:true});
  inner.append(content);collapse.append(inner);actions.append(toggle,locate);item.append(heading,actions,collapse);return item;
 }
 for(const group of grouped){const section=el('section',null,'summary-group');section.dataset.changeKind=group.id;const heading=el('h3',group.label,'summary-group-title');heading.append(el('span',group.items.length+' 项'));section.append(heading);const entries=el('div');entries.append(...group.items.slice(0,group.limit).map(evidenceItem));section.append(entries);if(group.items.length>group.limit){const more=el('button','显示其余 '+(group.items.length-group.limit)+' 项','summary-more');more.onclick=()=>{entries.append(...group.items.slice(group.limit).map(evidenceItem));more.remove();};section.append(more);}box.append(section);}
 
 if(activeSelection&&!activeSelection.referenceId){const multi=el('button','关联多个条款');multi.onclick=()=>{box.replaceChildren();renderMapping(box);};box.append(multi);}
 if(!comparison.englishIds&&comparison.uncertain?.length){const review=el('button','核查疑似断行连字符（'+comparison.uncertain.length+'）');review.onclick=()=>{panel('summaryPanel',false);const r=comparison.uncertain[0];scrollProseTo(r.side,r);};box.append(review);}
}
function locateEvidence(ev){
 if(comparison.englishIds){
  const [l,r]=comparison.englishIds.map(id=>store.doc(id));
  const selected=activeSelection,prior=selectionResolution;
  const mapped=side=>comparison.basisRanges?.[side]?.map(range=>{
   const doc=side==='left'?l:r;
   const article=PactResearch.structure(doc).entries.find(a=>a.start===range.start&&a.rangeEnd===range.end);
   return article||(range.start===0&&range.end===doc.text.length?{id:'full'}:null);
  }).filter(Boolean)||(prior?.[side]||[]).map(a=>a.id==='full'?a:PactResearch.parallelSection(store.doc(store[side]),side==='left'?l:r,a)).filter(Boolean);
  const main=mapped('left'),reference=mapped('right');
  store.left=l.id;store.right=r.id;activeSelection=null;clearSectionAddress();clearCoordinates();
  if(selected){
   const side=selected.side,anchor=(side==='left'?main:reference)[0];
   if(anchor&&anchor.id!=='full'){activeSelection={side,articleId:anchor.articleId,titleKey:PactResearch.titleKey(anchor.title),title:anchor.title};params.set('section',anchor.id);if(side==='right')params.set('sectionSide','right');
    if((side==='left'?reference:main).length>1){activeSelection.evidencePeerIds=(side==='left'?reference:main).map(a=>a.articleId);}
    if(side==='left'&&reference.length===1){activeSelection.referenceId=reference[0].id==='full'?'全文':reference[0].articleId;params.set('refSection',activeSelection.referenceId);}
   }
  }
  draftHistory();dismissTools();render();updateAddress();save();
  if(comparison.loading){pendingEvidence={key:workerKey,ev};return;}
 }
 panel('summaryPanel',false);const results=[];for(const side of ['left','right']){const loc=ev[side+'Location'],raw=side==='left'?originalLeftText():store.doc(store.right).text;if(raw.slice(loc.start,loc.end)!==ev[side+'Text']){results.push((side==='left'?'主案文':'参考案文')+'位置已改变，需重新核查');continue;}if(!scrollProseTo(side,{...loc,ranges:ev[side+'Ranges']},true))results.push((side==='left'?'主案文':'参考案文')+'原文未能定位');}
 if(results.length)notice(results.join('；'));else{setTimeout(()=>{if(window.CSS?.highlights){CSS.highlights.delete('left-clause');CSS.highlights.delete('right-clause');CSS.highlights.delete('left-evidence');CSS.highlights.delete('right-evidence');}},2400);$('summaryToggle').focus({preventScroll:true});}
}
function enableSummaryDrag(){
 const box=$('summaryPanel'),handle=box.querySelector('.panel-head');
 let drag=null;
 function move(left,top){
  const bounds=box.getBoundingClientRect();
  box.style.left=Math.max(0,Math.min(left,innerWidth-bounds.width))+'px';
  box.style.top=Math.max(0,Math.min(top,innerHeight-bounds.height))+'px';
 }
 handle.title='拖动标题栏移动窗口';
 handle.onpointerdown=e=>{
  if(e.button!==0||e.target.closest('button'))return;
  const rect=box.getBoundingClientRect();
  drag={id:e.pointerId,x:e.clientX-rect.left,y:e.clientY-rect.top};
  box.style.height=rect.height+'px';box.style.bottom='auto';box.style.right='auto';
  move(rect.left,rect.top);handle.setPointerCapture(e.pointerId);e.preventDefault();
 };
 handle.onpointermove=e=>{if(drag?.id===e.pointerId)move(e.clientX-drag.x,e.clientY-drag.y);};
 handle.onlostpointercapture=()=>{drag=null;};
 window.addEventListener('resize',()=>{if(box.style.left){for(const prop of ['top','bottom','left','right','height'])box.style.removeProperty(prop);}});
}
function initializeResearchTools(){
 enableSummaryDrag();
 let warm=DocumentData.library(store).slice();const preindex=()=>{const doc=warm.shift();if(doc?.textReady!==false&&typeof doc?.text==='string')PactResearch.structure(doc);if(warm.length)(window.requestIdleCallback||setTimeout)(preindex);};(window.requestIdleCallback||setTimeout)(preindex);
 try{comparisonWorker=new Worker('analysis-worker.js?v=zh-marks-1');comparisonWorker.onmessage=({data})=>{pendingComparisons.delete(data.key);asyncComparisons.set(data.key,data.error?{count:0,error:data.error,leftAnnotations:[],rightAnnotations:[]}:data.result);if(asyncComparisons.size>24)asyncComparisons.delete(asyncComparisons.keys().next().value);if(workerKey===data.key&&store.view==='compare'&&!composing){renderText();if(pendingEvidence?.key===data.key){const ev=pendingEvidence.ev;pendingEvidence=null;locateEvidence(ev);}}};comparisonWorker.onerror=()=>{comparisonWorker.terminate();comparisonWorker=null;pendingComparisons.clear();notice('后台比较暂不可用，已切换本地计算。');if(store.view==='compare')renderText();};}catch{}
 for(const side of ['left','right'])$(side+'Version').onchange=e=>switchVersion(side,e.target.value);
 $('summaryToggle').onclick=()=>{const open=$('summaryPanel').hidden;dismissTools('summaryPanel');panel('summaryPanel',open);if(open){renderSummary();$('closeSummary').focus();}};
 $('settingsToggle').onclick=()=>{dismissTools();togglePopover('settings','settingsToggle');};
 $('closeSummary').onclick=()=>panel('summaryPanel',false,true);$('closeSearch').onclick=()=>panel('searchPanel',false,true);
 $('search').oncompositionend=()=>{clearTimeout(searchTimer);searchTimer=setTimeout(showTopicResults,180);};$('search').oninput=e=>{panel('searchPanel',false);topicResults=[];resultIndex=-1;$('search').removeAttribute('aria-activedescendant');clearTimeout(searchTimer);if(e.isComposing)return;searchTimer=setTimeout(showTopicResults,180);};$('search').onclick=()=>{if($('search').value.trim())showTopicResults();};$('search').onkeydown=e=>{if(['ArrowDown','ArrowUp'].includes(e.key)){e.preventDefault();if($('searchPanel').hidden)showTopicResults();const options=[...$('topicResults').querySelectorAll('[role=option]')];if(!options.length)return;resultIndex=(resultIndex+(e.key==='ArrowDown'?1:-1)+options.length)%options.length;options.forEach((b,i)=>b.setAttribute('aria-selected',String(i===resultIndex)));$('search').setAttribute('aria-activedescendant',options[resultIndex].id);options[resultIndex].scrollIntoView({block:'nearest'});}else if(e.key==='Enter'){e.preventDefault();if(!topicResults.length)showTopicResults();if(topicResults.length)chooseSearchResult(topicResults[Math.max(0,resultIndex)]); }else if(e.key==='Escape'){panel('searchPanel',false);}};
 document.addEventListener('keydown',e=>{if(e.key==='Escape'){dismissTools();$('search').removeAttribute('aria-activedescendant');}if(store.view==='compare'&&(e.metaKey||e.ctrlKey)&&e.key==='f'){e.preventDefault();$('search').focus();showTopicResults();}});
 window.addEventListener('resize',()=>{if(!$('searchPanel').hidden)panel('searchPanel',true);});
 document.addEventListener('pointerdown',e=>{for(const [id,trigger]of [['summaryPanel','summaryToggle']])if(!$(id).contains(e.target)&&!$(trigger).contains(e.target))panel(id,false);});
}

function setupReadingSlider(id,key,apply){
 const slider=$(id);
 try{
  const saved=localStorage.getItem(key);
  if(saved!==null&&Number.isInteger(+saved)&&+saved>=+slider.min&&+saved<=+slider.max)slider.value=saved;
 }catch{}
 const update=()=>apply(slider,$(id+'Value'));
 update();
 slider.addEventListener('input',update);
 slider.addEventListener('change',()=>{try{localStorage.setItem(key,slider.value);}catch{}});
}
setupReadingSlider('readingSize','inc-lens:reading-size',(slider,output)=>{
 $('workspace').style.setProperty('--reading-size',slider.value+'px');
 output.value=slider.value;
 slider.setAttribute('aria-valuetext',slider.value+' 像素');
});
const spacingLevels=[['compact','紧凑'],['normal','普通'],['loose','宽松']];
setupReadingSlider('readingSpacing','inc-lens:reading-spacing',(slider,output)=>{
 const [level,label]=spacingLevels[slider.valueAsNumber];
 $('workspace').dataset.spacing=level;
 output.value=label;
 slider.setAttribute('aria-valuetext',label);
});
const personalHighlights=setupWorkspaceHighlights({store,paperLayouts,editorMap,getEditorProjection:()=>editorProjection,notice});
initializeResearchTools();
// Resolve a deep link before painting or dispatching an expensive whole-document comparison.
if(store.view==='compare'&&(params.has('article')||params.has('section'))){
 const side=params.get('sectionSide')==='right'?'right':'left',doc=store.doc(store[side]);
 const section=params.get('section'),hit=PactResearch.structure(doc).entries.find(a=>section?a.id===section||a.articleId===section:a.number===params.get('article'));
 if(hit){
  activeSelection={side,articleId:hit.articleId,titleKey:PactResearch.titleKey(hit.title),title:hit.title};
  const ref=params.get('refSection');
  if(side==='left'&&ref&&(ref==='全文'||PactResearch.structure(store.doc(store.right)).entries.some(a=>a.id===ref||a.articleId===ref)))activeSelection.referenceId=ref;
 }
}
draftHistory();render();updateAddress();save();
requestAnimationFrame(()=>{
 if(store.view==='compare'&&activeSelection){
  for(const side of ['left','right']){const item=selectionResolution?.[side]?.[0];if(item)scrollProseTo(side,item);}
  return;
 }
 restoreReadingPositions();const side=params.get('sectionSide')==='right'?'right':'left',article=params.get('article'),section=params.get('section');if(article||section){const hit=PactResearch.structure(store.doc(store[side]),side==='left'?originalLeftText():store.doc(store.right).text).entries.find(a=>section?a.id===section||a.articleId===section:a.number===article);if(hit){if(store.view==='compare'){const ref=params.get('refSection');selectArticle(side,hit.id);if(ref&&side==='left'){const chosen=PactResearch.structure(store.doc(store.right)).entries.find(a=>a.articleId===ref);if(chosen||ref==='全文')selectReference(chosen);}}else{activeSelection={side,articleId:hit.articleId,titleKey:PactResearch.titleKey(hit.title),title:hit.title};selectionResolution=resolveSelection();const item=clauseState[side].items.find(a=>DocumentLanguage.sectionKey(a)===DocumentLanguage.sectionKey(hit))||hit;scrollProseTo(side,item);clauseState[side].current=item.id;renderOutline(side);}}}});
