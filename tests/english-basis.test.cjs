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
  assert.equal(result.count,base.count);
  assert.equal(result.translated.length,base.groups.length);
  for(const [i,t] of result.translated.entries()){
   assert.match(t.description,/\p{Script=Han}/u);
   assert.doesNotMatch(t.description,/译文位置待核对|[a-z]{3,}\s+[a-z]{3,}/i);
   for(const side of ['left','right']){
    if(t[side].length)assert.ok(base.groups[i][side+'Ranges'].length);
    const data=t.context[side],doc=side==='left'?left:right;
    if(data)assert.ok(data.start>=0&&data.end<=doc.text.length&&data.start<data.end);
   }
  }
  for(const [side,doc] of [['left',left],['right',right]])for(const mark of result[side+'Annotations']){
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

function betweenAids(main,reference){
 const [left,right]=['aid-to-negotiations-second-2026','aid-to-negotiations-2026'].map(group=>chinese.find(d=>d.bilingualGroup===group));
 const english={left:R.englishEdition(docs,left),right:R.englishEdition(docs,right)},options={};
 for(const [side,doc,number] of [['left',left,main],['right',right,reference]]){
  const section=R.parallelSection(doc,english[side],R.structure(doc).entries.find(a=>a.number===String(number)));
  options[side+'Ranges']=[{start:section.start,end:section.rangeEnd}];
 }
 return {left,right,options,english,result:R.compareOriginals(left,right,options,english)};
}
const marked=(doc,ranges)=>ranges.map(r=>doc.text.slice(r.start,r.end).replace(/\s/g,''));
test('waste management 9 versus 7: a wrapped Basel clause is a deletion in Chinese, in scope and in the full text, reversible',()=>{
 const {left,right,options,english,result}=betweenAids(9,7);
 const clause='同时考虑到根据《控制危险废物越境转移及其处置巴塞尔公约》制定的关于塑料废弃物无害环境管理的相关准则';
 for(const comparison of [result,R.compareOriginals(left,right,{},english)]){
  const group=comparison.groups.find(g=>g.deleted.includes('taking into account relevant guidelines on the environmentally sound'));
  assert.ok(group);assert.equal(group.kind,'delete');
  const change=comparison.translated[group.change];assert.ok(change,'the deletion must have Chinese evidence');
  assert.equal(change.partial,false);assert.deepEqual(change.left,[]);
  assert.deepEqual(marked(right,change.right),['，'+clause]);
  assert.match(change.description,/删除.*同时考虑到根据.*巴塞尔公约/);
  assert.ok(comparison.rightAnnotations.some(a=>a.change===group.change&&a.type==='delete'&&marked(right,[a])[0]==='，'+clause));
 }
 const reverse=R.compareOriginals(right,left,{leftRanges:options.rightRanges,rightRanges:options.leftRanges},{left:english.right,right:english.left});
 assert.ok(reverse.leftAnnotations.some(a=>a.type==='insert'&&marked(right,[a])[0]==='，'+clause));
 const summaries=R.summaries(result,english.left,english.right);
 assert.equal(summaries.length,result.count);
 assert.deepEqual(summaries.map(s=>s.description),result.translated.map(t=>t.description));
 assert.ok(summaries.every(s=>!/[a-z]{3,}|所在段落|未找到|待核对/i.test(s.description)));
 assert.ok(result.translated.every(t=>!t.partial&&(t.left.length||t.right.length||t.grammar)));
 assert.ok(summaries.some(s=>s.description==='新增“仅”的方括号'));
 assert.ok(summaries.some(s=>s.description.includes('巴塞尔公约')&&s.operations.some(op=>op.deleted.includes('taking into account'))));
 const zh=marked(left,result.leftAnnotations);
 assert.ok(zh.includes('收集'));assert.ok(zh.includes('[')&&zh.includes(']'));
 for(const [side,d] of [['left',left],['right',right]]){
  const start=d.text.indexOf('在国家层面设定目标'),end=d.text.indexOf('(e)',start);
  assert.ok(start>0&&end>start);assert.ok(!result[side+'Annotations'].some(r=>r.start<end&&r.end>start));
 }
});
test('a long qualification, a changed noun, and a bracket can be located without translating the English literally',()=>{
 const pair=(id,en,zh)=>[{id:id+'-en',language:'en',text:'ARTICLE 1\nREPORTS\n\n1. '+en},{id:id+'-zh',language:'zh-CN',text:'第一条 报告\n\n1. '+zh}];
 const [a,l]=pair('l','Parties publish reports.','缔约方公布报告。');
 const [b,r]=pair('r','Parties publish reports, including records for each reporting period.','缔约方公布报告，包括每个报告期的\n相关记录。');
 const c=R.compareOriginals(l,r,{}, {left:a,right:b});
 assert.deepEqual(marked(r,c.rightAnnotations),['，包括每个报告期的相关记录']);
 assert.deepEqual(c.leftAnnotations,[]);
 const [f,z]=pair('z','Parties publish inventories.','缔约方公布清单。');
 const x=R.compareOriginals(z,l,{}, {left:f,right:a});
 assert.deepEqual(marked(l,x.rightAnnotations),['报告']);assert.deepEqual(marked(z,x.leftAnnotations),['清单']);
 const [k,h]=pair('h','Parties publish [reports].','各缔约方应公布[报告]。');
 const br=R.compareOriginals(h,l,{}, {left:k,right:a});assert.deepEqual(marked(h,br.leftAnnotations),['[',']']);
});


test('the revised zero draft keeps the lettered subdivisions of waste management in the same scope in both languages',()=>{
 const doc=chinese.find(x=>x.bilingualGroup==='inc4-revised-zero'),en=R.englishEdition(docs,doc);
 const a=R.structure(en).entries.find(a=>a.title==='9. Waste management');
 const b=R.parallelSection(en,doc,a);
 assert.match(en.text.slice(a.start,a.rangeEnd),/b\.\s*\[Fishing gear\]/);
 assert.match(doc.text.slice(b.start,b.rangeEnd),/渔具/);
 assert.ok(!en.text.slice(a.start,a.rangeEnd).includes('10. Trade'));
});
test('no English fallback or false strike on an untranslatable change, and no mark on translation style',()=>{
 const pair=(id,en,zh)=>[{id:id+'-en',text:'ARTICLE 1\nREPORTS\n\n1. '+en,language:'en'},{id:id+'-zh',text:'第一条 报告\n\n1. '+zh,language:'zh-CN'}];
 const [a,l]=pair('n','Each Party shall publish its reports periodically.','各缔约方应定期公布报告。');
 const [b,r]=pair('o','Each Party shall publish its reports on a periodic basis.','各缔约方应定期公布报告。');
 const v=R.compareOriginals(l,r,{},{left:a,right:b});
 assert.ok(v.count>0);assert.deepEqual(v.leftAnnotations,[]);assert.deepEqual(v.rightAnnotations,[]);
 assert.ok(v.translated.every(t=>/[\u4e00-\u9fff]/.test(t.description)&&!/[a-z]{3,}/i.test(t.description)));
 assert.ok(v.paragraphHints.right.length&&v.paragraphHints.left.length);
 const alternate={...r,text:r.text.replace('各缔约方','各个缔约方')};
 assert.equal(R.compareOriginals(l,alternate,{},{left:a,right:{...b,text:a.text}}).count,0);
});
test('Chinese marks for nested options and alternative terms have matching English evidence',()=>{
 const left=chinese.find(x=>x.bilingualGroup==='inc4-revised-zero'),right=chinese.find(x=>x.bilingualGroup==='inc5-compilation');
 const english={left:R.englishEdition(docs,left),right:R.englishEdition(docs,right)};
 const a=R.structure(english.left).entries.find(a=>a.title==='4. Principles');
 const b=R.matchArticle(english.left,english.right,a).items[0];
 const scope=s=>[{start:s.start,end:s.rangeEnd}];
 const result=R.compareOriginals(left,right,{leftRanges:scope(a),rightRanges:scope(b)},english);
 const terms=marked(right,result.rightAnnotations);
 for(const value of ['[和办法]','[应当酌情]','[和代内公平]','[里约原则]','[各国主权平等]'])assert.ok(terms.includes(value),value);
 assert.ok(terms.some(t=>t.includes('促进、尊重和保护人权')));
 assert.ok(terms.some(t=>t.includes('同等对待塑料产品和其他材料制成的产品')));
 assert.ok(!result.groups.some(g=>g.deleted==='4.'||g.inserted==='4.'));
 assert.ok(result.groups.every(g=>!g.inserted.includes('aa.')&&!g.deleted.includes('aa.')));
});
test('a grammar-only source change remains in the Chinese list without creating a false edit in the translation',()=>{
 const {left,right,result}=betweenAids(9,7);
 const n=result.groups.find(g=>g.deleted==='promoting'&&g.inserted==='promote').change;
 assert.match(result.translated[n].description,/动词形式/);
 assert.ok(!result.leftAnnotations.some(a=>a.change===n)&&!result.rightAnnotations.some(a=>a.change===n));
 assert.match(left.text,/促进改变行为/);assert.match(right.text,/促进行为改变/);
});

test('bracket spacing and a zero-width space do not create edits, changes of scope do',()=>{
 const doc=(id,text)=>({id,language:'en',text:'ARTICLE 2\nMEASURES\n\n1. Each Party '+text+' act.'});
 assert.equal(R.compare(doc('new','[shall][may]'),doc('old','[shall] [may]\u200b')).count,0);
 const scope=R.compare(doc('new','[shall act]'),doc('old','[shall] act'));
 assert.ok(scope.groups.some(g=>g.kind==='replace'&&/方括号范围/.test(g.description)));
});
test('reporting and information exchange changes also use the Chinese words, including a removed qualification',()=>{
 const reporting=betweenAids(16,14);
 assert.ok(marked(reporting.right,reporting.result.rightAnnotations).includes('以及酌情履行本公约其他规定'));
 assert.ok(marked(reporting.left,reporting.result.leftAnnotations).includes('本公约第6条、第7条、第8条和第9条所要求的'));
 const info=betweenAids(18,16);
 assert.ok(info.result.translated.some(t=>t.description.includes('包括利用现有的进程、倡议和网络')));
});
test('individual Chinese preamble recitals keep deleted wording and retained text distinct',()=>{
 const left=chinese.find(d=>d.bilingualGroup==='inc4-revised-zero'),right=chinese.find(d=>d.bilingualGroup==='inc5-compilation');
 const english={left:R.englishEdition(docs,left),right:R.englishEdition(docs,right)};
 const preamble=doc=>{const a=R.structure(doc).entries.find(e=>e.title.includes('Preamble'));return [{start:a.start,end:a.rangeEnd}];};
 const result=R.compareOriginals(left,right,{leftRanges:preamble(english.left),rightRanges:preamble(english.right)},english);
 const terms=marked(right,result.rightAnnotations);
 assert.ok(terms.includes('[并对人类健康[动植物健康]构成风险]'));
 assert.ok(terms.includes('[关切地注意到由于非法越境转移而在发展中国家积累的遗留塑料废物所带来的全球性挑战，]'));
 // A later, independently bracketed alternative repeats the opening words.
 // Check the retained first occurrence by its source offsets, not by substring.
 const words='关切地注意到塑料污染数量巨大且迅速增加',start=right.text.indexOf(words,R.structure(right).entries.find(e=>e.title.includes('序言')).end);
 assert.ok(start>=0);
 assert.ok(!result.rightAnnotations.some(r=>r.start<start+words.length&&r.end>start));
 assert.ok(terms.some(t=>t.startsWith('['+words)&&t.includes('并对人类健康构成风险')));
});
