const test=require('node:test'),assert=require('node:assert/strict');
const R=require('../research'),docs=require('../source-documents');
const chinese=docs.filter(d=>d.language==='zh-CN');
test('every catalog Chinese directory entry links uniquely to its own English edition and back',()=>{
 for(const d of chinese){
  const en=R.englishEdition(docs,d);assert.ok(en);
  for(const item of R.structure(d).entries){
   const linked=R.parallelSection(d,en,item);assert.ok(linked,d.id+' '+item.title);
   assert.equal(R.parallelSection(en,d,linked).id,item.id);
  }
 }
});
test('Chinese whole-document summaries use the English groups for all 45 edition pairs',()=>{
 let pairs=0;
 for(const [i,left] of chinese.entries())for(const right of chinese.slice(i+1)){
  const english={left:R.englishEdition(docs,left),right:R.englishEdition(docs,right)};
  const result=R.compareOriginals(left,right,{},english),base=R.compare(english.left,english.right);
  assert.deepEqual(result.groups,base.groups);assert.deepEqual(result.technical,base.technical);
  assert.equal(result.count,base.count);for(const [side,doc] of [['left',left],['right',right]])for(const mark of result[side+'Annotations']){
   assert.ok(mark.start>=0&&mark.start<mark.end&&mark.end<=doc.text.length);assert.ok(base.groups[mark.change]);
   assert.equal(mark.type,side==='left'?'insert':'delete');
  }pairs++;
 }
 assert.equal(pairs,45);
});
test('plastic products: an unchanged English subparagraph never receives a Chinese change marker',()=>{
 const [left,right]=['aid-to-negotiations-second-2026','aid-to-negotiations-2026'].map(group=>chinese.find(d=>d.bilingualGroup===group));
 const english={left:R.englishEdition(docs,left),right:R.englishEdition(docs,right)};
 const options={};
 for(const [side,doc] of [['left',left],['right',right]]){
  const z=R.structure(doc).entries.find(a=>a.title.includes('塑料制品')),e=R.parallelSection(doc,english[side],z);
  options[side+'Ranges']=[{start:e.start,end:e.rangeEnd}];
 }
 const result=R.compareOriginals(left,right,options,english);
 assert.deepEqual(result.groups,R.compare(english.left,english.right,options).groups);
 assert.ok(result.leftAnnotations.length);assert.ok(result.rightAnnotations.length);
 assert.match(result.translated[0].description,/“\[应\]\[须\]” → “应”/);
 for(const [side,doc] of [['left',left],['right',right]]){
  const start=doc.text.indexOf('难以或无法'),end=doc.text.indexOf('(d)',start);
  assert.ok(!result[side+'Annotations'].some(r=>r.start<end&&r.end>start));
 }
 for(const g of result.groups.filter(g=>/方括号/.test(g.description))){
  const t=result.translated[g.change];assert.ok(t,g.description);
  for(const [side,d] of [['left',left],['right',right]])for(const r of t[side])assert.match(d.text.slice(r.start,r.end),/^[\[\]]$/);
 }
 const clone={...english.left,id:'equivalent-source'};
 const same=R.compareOriginals(left,right,{}, {left:english.left,right:clone});assert.equal(same.count,0);assert.equal(same.leftAnnotations.length,0);
});

test('equal bracket counts with changed scope mark Chinese delimiters while translation style alone stays unmarked',()=>{
 const doc=(id,title,body,language)=>({id,language,text:title+'\n\n1. '+body});
 const make=(id,en,zh)=>[doc(id+'en','ARTICLE 1\nWASTE',en,'en'),doc(id+'zh','第一条 废物',zh,'zh-CN')];
 const [ea,a]=make('a','[Plastic waste] management.','[塑料废物]管理。');
 const [eb,b]=make('b','[Plastic] waste management.','[塑料]废物管理。');
 const c=R.compareOriginals(a,b,{}, {left:ea,right:eb});
 assert.ok(c.groups.some(g=>/方括号范围/.test(g.description)));
 assert.deepEqual(c.leftAnnotations.map(r=>a.text.slice(r.start,r.end)),['[',']']);
 assert.deepEqual(c.rightAnnotations.map(r=>b.text.slice(r.start,r.end)),['[',']']);
 const same=R.compareOriginals(a,{...b,text:b.text.replace('管理','管控')},{},{left:ea,right:{...eb,text:ea.text}});
 assert.equal(same.count,0);assert.equal(same.rightAnnotations.length,0);
});

test('multiple Chinese fullwidth bracket pairs: only the changed scope receives colour',()=>{
 const make=(id,en,zh)=>[{id:id+'en',text:'ARTICLE 1\nWASTE\n\n1. '+en},{id:id+'zh',text:'第一条 废物\n\n1. '+zh}];
 const [ea,a]=make('new','[Collect] [coastal debris] annually.','［收集］［沿海废弃物］每年。');
 const [eb,b]=make('old','[Collect] coastal [debris] annually.','［收集］沿海［废弃物］每年。');
 const v=R.compareOriginals(a,b,{}, {left:ea,right:eb});
 for(const [side,d] of [['left',a],['right',b]]){
  assert.deepEqual(v[side+'Annotations'].map(m=>d.text.slice(m.start,m.end)),['［','］']);
  assert.ok(v[side+'Annotations'].every(m=>m.start>d.text.indexOf('收集］')+2));
 }
});

test('verified bilingual neighbours locate an unfamiliar changed verb and exclude unrelated translation choices',()=>{
 const en=(id,verb)=>({id,text:'ARTICLE 1\nWASTE\n\n1. Each Party shall '+verb+' plastic waste.'});
 const zh=(id,wording)=>({id,text:'第一条 废物\n\n1. '+wording});
 const left=zh('cn-sort','各缔约方应分拣塑料废物。'),right=zh('cn-collect','每一缔约方应收集塑料废物。');
 const result=R.compareOriginals(left,right,{}, {left:en('en-sort','sort'),right:en('en-collect','collect')});
 assert.deepEqual(result.leftAnnotations.map(r=>left.text.slice(r.start,r.end)),['分拣']);
 assert.deepEqual(result.rightAnnotations.map(r=>right.text.slice(r.start,r.end)),['收集']);
});
