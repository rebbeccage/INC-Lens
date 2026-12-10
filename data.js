'use strict';
window.DocumentData=(()=>{
const intro='第一条　目标\n\n本公约的目标是保护人类健康和环境免受塑料污染的危害，包括海洋环境中的塑料污染。';
const end='\n\n第五条　国际合作\n\n缔约方应开展合作，交流信息、科学知识和最佳实践。\n\n第六条　实施与审查\n\n缔约方应定期提交实施进展报告。';
const demos=[{id:'demo-a',name:'方案 A · 全生命周期措施',note:'综合措施研究示例',demo:true,text:intro+'\n\n第二条　原则与方法\n\n各缔约方应当考虑各自的国情和能力，采用覆盖塑料全生命周期的综合方法。\n\n第三条　塑料产品\n\nEach Party shall take measures to eliminate [problematic and avoidable] plastic products by 2040.\n\n各缔约方应采取必要措施，逐步淘汰有问题和可避免的塑料产品的生产和使用。\n\n第四条　生产者责任延伸\n\n各缔约方应建立生产者责任延伸（EPR）制度，加强废物收集、回收和无害环境管理。'+end},{id:'demo-b',name:'方案 B · 基础条款',note:'基础义务研究示例',demo:true,text:intro+'\n\n第二条　原则与方法\n\n各缔约方在履行本公约义务时，应当考虑各自的国情和能力。\n\n第三条　塑料产品\n\nEach Party should take measures to reduce problematic plastic products by 2050.\n\n各缔约方应采取适当措施，减少有问题和可避免的塑料产品的生产和使用。\n\n第四条　生产者责任延伸\n\n各缔约方可考虑建立 extended producer responsibility 制度，加强废物收集和回收。'+end},{id:'demo-c',name:'方案 C · 替代措辞',note:'可选措辞研究示例',demo:true,text:intro+'\n\n第二条　原则与方法\n\n各缔约方应当遵循预防原则，并考虑各自的国情和能力。\n\n第三条　塑料产品\n\nEach Party shall take measures to reduce [avoidable] plastic products by 2045.\n\n各缔约方应制定适合本国情况的行动计划。\n\n第四条　生产者责任延伸\n\n各缔约方应促进生产者责任延伸（EPR），并鼓励产品重复使用。'+end}];
const sources=window.SourceDocuments||[];
const bySourceId=new Map(sources.map(d=>[d.id,d]));
function hydrate(saved){
 if(!saved?.docs)return saved;
 const drafts={...saved.drafts};
 return {...saved,drafts,docs:saved.docs.map(d=>{
  const original=bySourceId.get(d.id);
  // Do not bind a draft to a different attachment that reused an identifier.
  if(d.sourceSha256&&original&&d.sourceSha256!==original.sourceSha256){
   if(typeof d.text==='string')return d;
   throw Error('原件校验值已改变');
  }
  const olderEditorial=original?.editorialRevision>(d.editorialRevision||0);
  const olderReading=original?.readingRevision>(d.readingRevision||0);
  if((olderEditorial||olderReading)&&drafts[d.id]){
   const draft=drafts[d.id];let text=typeof draft==='string'?draft:draft.text;
   if(typeof text==='string'){
    if(olderEditorial){
     const corrections=d.editorialRevision===1&&original.editorialRevision===2
      ?original.editorialCorrections.filter(p=>p.priorStart!==undefined).map(p=>({...p,start:p.priorStart}))
      :original.editorialCorrections;
     const previous=Workbench.undoCorrections(original.text,original.readingCleanup);
     text=Workbench.migrateDraft({text:previous,editorialCorrections:corrections},text);
    }
    if(olderReading||olderEditorial&&original.readingCleanup){
     // Map only the cleanup steps missing from this saved reading edition.
     const revision=olderEditorial?0:(d.readingRevision||0);
     let removed=0;
     const patches=(original.readingCleanup||[]).filter(p=>(p.sinceReadingRevision||1)>revision).map(p=>{
      const start=p.updatedStart+removed;removed+=p.before.length-p.after.length;
      return {...p,start};
     });
     text=Workbench.migrateDraft({text:original.text,editorialCorrections:patches},text);
    }
    drafts[d.id]=typeof draft==='string'?text:{...draft,text};
   }
  }
  return original?{...d,...original}:d;
 })};
}
const storageKey='plastic-workbench-v2';
const draftText=value=>typeof value==='string'?value:value?.text;
function compactDoc(doc){
 const original=bySourceId.get(doc.id);
 if(!original||original.sourceSha256!==doc.sourceSha256)return doc;
 return {id:doc.id,name:doc.name,sourceSha256:doc.sourceSha256,editorialRevision:doc.editorialRevision,readingRevision:doc.readingRevision};
}
function load(){
 let saved,originalRecord,restoreNotice='',readFailed=false;
 try{
  const raw=localStorage.getItem(storageKey)||localStorage.getItem('plastic-workbench-v1');
  if(raw){const parsed=JSON.parse(raw);if(!Array.isArray(parsed?.docs)||!parsed.docs.length)throw Error();
   originalRecord=parsed;saved=hydrate(parsed);if(saved.docs.some(d=>typeof d.id!=='string'||typeof d.text!=='string'||typeof d.name!=='string'))throw Error();}
 }catch{saved=null;readFailed=true;restoreNotice='存储读取失败。已保留原记录，本次编辑请导出 Word 备份。';}
 if(saved?.docs)saved.docs=saved.docs.map(d=>['a','b'].includes(d.id)&&/（演示）$/.test(d.name)?{...d,demo:true,note:'早期演示 · 已保留原件及研究稿'}:d);
 const seeds=sources.length?sources:demos,store=new Workbench.Store(seeds,saved);
 for(const d of seeds)if(!store.doc(d.id))store.docs.push(Object.freeze({...d}));
 store.storageBase={readFailed,docs:new Map((originalRecord?.docs||[]).map(d=>[d.id,JSON.stringify(d)])),drafts:Object.fromEntries(Object.entries(originalRecord?.drafts||{}).map(([id,w])=>[id,draftText(w)]))};
 return {store,restoreNotice};
}
function persist(store){
 try{
  const base=store.storageBase;if(base?.readFailed)return false;
  const raw=localStorage.getItem(storageKey),prior=raw?JSON.parse(raw):null;
  const docs=new Map((prior?.docs||[]).map(d=>[d.id,d])),drafts={...prior?.drafts},updated=[];
  for(const doc of store.docs){
   const compact=compactDoc(doc),encoded=JSON.stringify(compact);
   if(!docs.has(doc.id)||encoded!==base?.docs.get(doc.id))docs.set(doc.id,compact);
   if(encoded!==base?.docs.get(doc.id))updated.push([doc.id,encoded]);
  }
  const changed=[];
  for(const [id,w] of Object.entries(store.drafts)){
   const old=base?.drafts[id]??store.doc(id)?.text;
   if(w.text===old){if(!raw&&w.text!==store.doc(id)?.text)drafts[id]={text:w.text};continue;}
   const other=draftText(prior?.drafts?.[id]);
   if(other!==undefined&&other!==old&&other!==w.text){store.saveIssue='其他标签页已修改同一研究稿。请先导出本页 Word 备份。';return false;}
   drafts[id]={text:w.text};changed.push([id,w.text]);
  }
  localStorage.setItem(storageKey,JSON.stringify({docs:[...docs.values()],drafts,left:store.left,right:store.right,view:store.view,scope:store.scope,showEdits:store.showEdits}));
  if(base){for(const [id,text]of changed)base.drafts[id]=text;for(const [id,value]of updated)base.docs.set(id,value);}
  store.saveIssue='';return true;
 }catch{store.saveIssue='未能写入浏览器存储，请导出 Word 备份。';return false;}
}
function library(store){return store.docs.filter(d=>!d.demo&&!/^本地研究样例\.(txt|md)$/i.test(d.name)).sort((a,b)=>Number(!a.bundledSource)-Number(!b.bundledSource));}
return {load,persist,demos,sources,library};
})();
