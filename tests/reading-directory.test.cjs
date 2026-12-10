const {test}=require('node:test');
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const docs=require('../source-documents.js');
const pages=require('../source-pages.js');
const R=require('../research.js'),C=require('../clauses.js');
const W=require('../model.js'),L=require('../layout.js');
const chair=docs.filter(d=>d.bilingualGroup==='inc52-chair');
const compilation=docs.find(d=>d.bilingualGroup==='inc5-compilation'&&d.language==='zh-CN');

test('both chair texts open at the treaty preamble and retain the original articles and attachments',()=>{
 for(const d of chair){
  const zh=d.language==='zh-CN',opening=zh?'本公约缔约方，':'The Parties to this Convention,';
  const previous=W.undoCorrections(d.text,d.readingCleanup);
  assert.ok(previous.includes(zh?'路易斯·瓦亚斯·瓦尔迪维索':'Luis Vayas Valdivieso'));
  assert.equal(d.text,previous.slice(previous.indexOf(opening)));
  assert.equal(W.migrateDraft({text:d.text,editorialCorrections:d.readingCleanup},previous+'\n我的备注'),d.text+'\n我的备注');
  assert.equal(R.structure(d).entries.filter(a=>a.number).length,31);
  if(zh)assert.deepEqual(R.pageAt(d,0,opening.length,pages),{start:2,end:2});
 }
});
test('all bundled reading editions preserve the extraction and omit their running headers and page labels',()=>{
 for(const d of docs){
  assert.equal(crypto.hash('sha256',W.uncorrected(d)),d.originalExtractedTextSha256||d.textSha256,d.id);
  if(d.documentSymbol)assert.ok(!d.text.split('\n').some(l=>l.trim()===d.documentSymbol),d.id);
  for(const p of pages[d.id]||[]){
   const lines=d.text.slice(p.start,p.end).trim().split('\n').filter(l=>l.trim());
   assert.ok(![...lines.slice(0,2),...lines.slice(-2)].some(l=>l.trim()===String(p.page)),d.id+' page '+p.page);
  }
 }
 assert.doesNotMatch(compilation.text,/原脚注略/);
 assert.match(compilation.text,/320/);
 assert.match(chair.find(d=>d.language==='en').text,/may register for one or more exemptions/);
});
test('option labels stand on their own in both languages, with brackets and source offsets intact',()=>{
 for(const text of ['[案文方案 2','次级案文方案 2','[案文方向 2','[Sub-option 2','[OP4 quater','第 1 款备选案文方案 2']){
  const raw='前款的义务。]\n'+text+'\n1. 后续内容';
  const {blocks}=L.project(raw);assert.equal(blocks[1].kind,'option');assert.equal(blocks[1].text,text);
  assert.equal(L.markerLength(blocks[1]),text.length);assert.equal(raw.slice(blocks[1].rawStart,blocks[1].rawEnd),text);
 }
 const blocks=L.project(compilation.text,compilation).blocks;
 assert.ok(blocks.some(b=>b.text==='[案文方案 2'&&b.kind==='option'));
 assert.ok(!blocks.some(b=>/。\]+\s*\[案文方案 2$/.test(b.text)));
});
test('duplicate article numbers stay under their source parts in the full and filtered directories',()=>{
 const entries=R.structure(compilation).entries,first=R.filterArticles(entries,'第一条');
 assert.deepEqual(first.map(h=>C.partName(h.context)),['第一编','第二编','第三编','第四编','第五编','第六编']);
 for(const [part,subject] of [['第一编','序言'],['第二编','塑料聚合物'],['第六编','解决争端']]){
  const hit=R.filterArticles(entries,part+' 第一条');assert.equal(hit.length,1);
  assert.ok(C.sectionLabel(hit[0],true).startsWith(part+' · 第一条'));assert.ok(hit[0].title.includes(subject));
  assert.equal(compilation.text.slice(hit[0].start,hit[0].end).replace(/\s/g,'').includes(subject),true);
 }
 const scope=R.filterArticles(entries,'第一编 第五条')[0];
 assert.equal(compilation.text.slice(scope.rangeEnd).trimStart().slice(0,3),'第二编');
 const english=docs.find(d=>d.bilingualGroup==='inc5-compilation'&&d.language==='en');
 assert.equal(R.filterArticles(R.structure(english).entries,'Part 2 ARTICLE 1').filter(a=>a.displayNumber==='1').length,1);
});
