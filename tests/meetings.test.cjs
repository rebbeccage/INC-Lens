const {test}=require('node:test');const assert=require('node:assert/strict');const M=require('../meetings.js');const {Store}=require('../model.js');
const docs=[{id:'demo-a',name:'方案A',text:'shall 2040'},{id:'demo-b',name:'方案B',text:'should 2050'},{id:'demo-c',name:'方案C',text:'[alternative]'}].map(M.enrich);
test('eight chronological conferences, actual INC-5.2 end and organizational-only INC-5.3',()=>{assert.deepEqual(M.meetings.map(x=>x.shortName),['INC-1','INC-2','INC-3','INC-4','INC-5.1','INC-5.2','INC-5.3','INC-5.4']);assert.equal(M.get('inc-5-2').endDate,'2025-08-15');assert.ok(M.get('inc-5-2').dateNote.includes('5—14'));assert.ok(M.get('inc-5-3').dateNote.includes('未进行实质谈判'));for(let i=1;i<M.meetings.length;i++)assert.ok(M.meetings[i].startDate>M.meetings[i-1].endDate);});
test('cross-conference choices and complete drafts persist independently of filtering and browsing',()=>{const store=new Store(docs);store.edit('修改后的完整研究稿');const draft=store.snapshot(),s=new M.HomeState(store.docs);s.setFilter('inc-4');s.choose('demo-a');assert.equal(s.target,'right');s.setFilter('inc-5-2');s.browse('demo-c');assert.equal(s.choice.right,null);s.choose('demo-b');s.setFilter('inc-1');assert.equal(s.visible.length,0);assert.deepEqual(s.choice,{left:'demo-a',right:'demo-b'});assert.equal(store.snapshot(),draft);const restored=new M.HomeState(store.docs,s.snapshot());assert.deepEqual(restored.choice,s.choice);assert.equal(restored.visible.length,0);});
test('a meeting contains multiple files; related conference filtering does not clone files or rewrite ownership',()=>{const s=new M.HomeState(docs);s.setFilter('inc-4');assert.equal(s.visible.length,2);const shared=s.visible.find(d=>d.id==='demo-c');s.setFilter('inc-5-2');assert.strictEqual(s.visible.find(d=>d.id==='demo-c'),shared);assert.equal(shared.meetingId,'inc-4');assert.equal(s.docs.length,3);s.locate('demo-a');assert.equal(s.filter,'inc-4');assert.equal(s.focusedId,'demo-a');});
test('official links without parsed text are not ready comparison files',()=>{const d=M.enrich({id:'pdf-link',name:'链接',meetingId:'inc-5-3',officialUrl:'https://www.unep.org',textReady:false});assert.equal(M.ready(d),false);const s=new M.HomeState([...docs,d]);s.setFilter('inc-5-3');assert.equal(s.visible.length,0);assert.equal(s.choose('pdf-link'),false);assert.equal(s.choice.left,null);});
test('local file conference and publication dates are not guessed from its title',()=>{const d=M.enrich({id:'local-1',name:'2025-08-01日内瓦.txt',text:'文本'});assert.equal(d.meetingId,null);assert.equal(d.publishedDate,null);assert.deepEqual(d.relatedMeetingIds,[]);const s=new M.HomeState([d]);s.setFilter(null);s.choose(d.id,'right');s.locate(d.id);assert.equal(s.filter,null);assert.equal(s.focusedId,d.id);assert.equal(s.choice.right,d.id);});

test('INC-5.3 location uses the user-requested homepage wording',()=>{assert.equal(M.get('inc-5-3').country,'肯尼亚');assert.equal(M.get('inc-5-3').city,'内罗布');});

test('INC-5.4 follows INC-5.3 with the specified dates, two ordered originals and aligned numbering',()=>{
 const docs=require('../source-documents.js'),C=require('../clauses.js'),R=require('../research.js'),L=require('../languages.js');
 const home=new M.HomeState(docs),meeting=M.get('inc-5-4');
 assert.deepEqual(M.meetings.slice(-2).map(m=>m.id),['inc-5-3','inc-5-4']);
 assert.deepEqual([meeting.startDate,meeting.endDate,meeting.country,meeting.city],['2027-03-13','2027-03-24','肯尼亚','内罗毕']);
 home.setFilter('inc-5-3');assert.ok(home.visible.every(d=>d.shortTitle==='谈判辅助文件第一版'));
 const first=home.visible[0];
 home.setFilter('inc-5-4');const [en,zh]=home.visible;
 assert.deepEqual(home.visible.map(d=>d.language),['en','zh-CN']);
 assert.ok(home.visible.every(d=>d.shortTitle==='谈判辅助文件第二版'&&d.fileType==='DOCX'));
 assert.equal(L.counterpart(docs,en.id,'zh-CN').id,zh.id);
 const numbers=d=>d.text.split('\n\n').map(p=>p.match(/^(\d+\.|\([a-z]+\))\s+/)?.[1]||'');
 const labels=numbers(en);assert.equal(labels.filter(Boolean).length,171);assert.deepEqual(labels,numbers(zh));assert.ok(labels.includes('(iv)'));
 for(const d of [en,zh]){
  const headings=R.structure(d).entries.filter(h=>h.number);
  assert.deepEqual(headings.map(h=>Number(h.number)),Array.from({length:33},(_,i)=>i+1));
  for(const h of headings){assert.equal(L.sectionKey(h),'article:'+h.number);assert.ok(d.text.slice(h.start,h.end).length>4);}
  assert.ok(C.filter(headings,d===en?'plastic products':'塑料制品').length);
 }
 const products=R.filterArticles(R.structure(en).entries,'6')[0];
 assert.equal(R.matchArticle(en,first,products).items[0].number,'4');
});

test('home captions distinguish document publication from translation availability and meeting dates',()=>{
 const docs=require('../source-documents.js');
 for(const d of docs)assert.ok(M.publicationLabel(d).includes('年'), d.name);
 const find=(group,lang)=>docs.find(d=>d.bilingualGroup===group&&d.language===lang);
 assert.equal(M.publicationLabel(find('aid-to-negotiations-second-2026','en')),'2026年11月29日发布');
 assert.equal(M.publicationLabel(find('inc52-chair','zh-CN')),'2025年8月15日发布');
 assert.equal(M.publicationLabel(find('inc5-compilation','zh-CN')),'至迟于2024年10月23日公开');
 assert.equal(M.publicationLabel({publishedDate:'2026-01-01'}),'');
});

test('INC-1 displays three pairs in order and filters languages without changing selections',()=>{
 const docs=require('../source-documents.js'),R=require('../research.js');
 const state=new M.HomeState([...docs].reverse(),{filter:'inc-1'});
 const groups=['unea-5-14','inc1-elements','inc1-glossary'];
 assert.deepEqual(state.visible.map(d=>[d.bilingualGroup,d.language]),groups.flatMap(g=>[[g,'en'],[g,'zh-CN']]));
 for(const group of groups){
  const [en,zh]=state.visible.filter(d=>d.bilingualGroup===group);
  const a=R.structure(en).entries,b=R.structure(zh).entries;
  assert.deepEqual(a.map(h=>h.parallelKey),b.map(h=>h.parallelKey));
  for(const h of a)assert.equal(R.matchArticle(en,zh,h).items[0]?.parallelKey,h.parallelKey);
 }
 state.choose(state.visible[0].id);state.choose(state.visible[3].id,'right');
 const chosen={...state.choice};state.setLanguage('zh-CN');
 assert.deepEqual(state.visible.map(d=>d.bilingualGroup),groups);assert.equal(state.focused.language,'zh-CN');
 state.setFilter('inc-3');assert.deepEqual(state.visible.map(d=>d.language),['zh-CN']);state.setLanguage('en');assert.ok(state.visible.every(d=>d.language==='en'));
 assert.deepEqual(new M.HomeState(docs,state.snapshot()).choice,chosen);
});

test('INC-2 offers its Chinese original and maps all body headings to the English edition',()=>{
 const docs=require('../source-documents.js'),R=require('../research.js'),L=require('../languages.js');
 const state=new M.HomeState(docs,{filter:'inc-2'}),[en,zh]=state.visible;
 assert.deepEqual(state.visible.map(d=>d.language),['en','zh-CN']);
 state.setLanguage('zh-CN');assert.equal(state.focused.id,zh.id);
 assert.equal(zh.documentSymbol,'UNEP/PP/INC.2/4');assert.equal(zh.pageCount,39);
 assert.equal(L.counterpart(docs,zh.id,'en').id,en.id);
 const sections=R.structure(zh).entries,english=R.structure(en).entries;
 assert.equal(sections.length,49);assert.deepEqual(sections.map(h=>h.parallelKey),english.map(h=>h.parallelKey));
 for(const [i,h] of sections.entries())assert.equal(R.matchArticle(zh,en,h).items[0]?.id,english[i].id);
 assert.equal(zh.footnotes.length,69);assert.ok(sections.some(h=>h.title.includes('禁止、逐步淘汰')));
});

test('INC-3 pairs zero drafts and preserves all six parts, repeated clause numbers, subheadings, options and cited notes',()=>{
 const D=require('../source-documents.js'),C=require('../clauses.js'),R=require('../research.js'),L=require('../layout.js');
 const state=new M.HomeState(D,{filter:'inc-3'}),[en,zh]=state.visible;
 assert.deepEqual(state.visible.map(d=>d.language),['en','zh-CN']);
 assert.equal(zh.documentSymbol,'UNEP/PP/INC.3/4');
 const outlines=[en,zh].map(d=>C.build(d.text,d));
 assert.deepEqual(outlines[0].map(h=>[h.level,h.parallelKey]),outlines[1].map(h=>[h.level,h.parallelKey]));
 assert.equal(outlines[1].length,57);
 const workspace=[en,zh].map(d=>R.structure(d).entries);
 assert.deepEqual(workspace[0].map(h=>h.parallelKey),workspace[1].map(h=>h.parallelKey));
 for(const h of workspace[1])assert.equal(R.matchArticle(zh,en,h).items[0]?.parallelKey,h.parallelKey);
 const target=R.filterArticles(workspace[1],'第二部分 第三条');
 assert.equal(target.length,1);assert.match(target[0].title,/有问题和可避免的塑料产品/);
 const display=L.project(zh.text,zh);
 assert.ok(display.blocks.some(b=>b.kind==='option'&&b.text==='备选方案2'&&L.markerLength(b)===b.text.length));
 const decimal=display.blocks.find(b=>b.text.startsWith('1.1 '));assert.equal(L.markerLength(decimal),3);
 assert.equal(display.annotations.notes.length,102);
 assert.equal(display.annotations.notes.find(n=>n.number==='1').body.includes('UNEP/PP/INC.1/5'),true);
});
