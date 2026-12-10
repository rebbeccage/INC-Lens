const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const R=require('../research.js'),W=require('../model.js'),L=require('../layout.js'),D=require('../source-documents.js');
const source=(id,text,extra={})=>({id,name:id,text,language:'en',fileType:'TXT',...extra});
function data(sources=[]){const db=new Map(),storage={getItem:k=>db.get(k)??null,setItem:(k,v)=>db.set(k,v)};
 const scope={window:{SourceDocuments:sources},Workbench:W,localStorage:storage,crypto:globalThis.crypto,TextDecoder};vm.runInNewContext(fs.readFileSync(require.resolve('../data.js'),'utf8'),scope);return {api:scope.window.DocumentData,db};}
test('existing local files and edits remain available after removing the homepage upload action',()=>{
 const {api,db}=data();
 const original=source('local-old','[not] <b>literal</b>');
 db.set('plastic-workbench-v2',JSON.stringify({docs:[original],drafts:{'local-old':{text:'private draft'}},left:original.id}));
 const store=api.load().store;
 assert.ok(api.library(store).some(d=>d.id===original.id));assert.equal(store.doc(original.id).text,original.text);
 assert.equal(store.work().text,'private draft');assert.ok(api.persist(store));assert.equal(api.load().store.work().text,'private draft');
});
test('stale tabs preserve other drafts, reject simultaneous changes and retain unreadable storage',()=>{
 const {api,db}=data(),a=api.load().store,b=api.load().store;a.edit('tab A');assert.ok(api.persist(a));b.work();assert.ok(api.persist(b));assert.equal(api.load().store.work().text,'tab A');
 b.edit('tab B');assert.equal(api.persist(b),false);assert.equal(api.load().store.work().text,'tab A');assert.equal(b.work().text,'tab B');
 db.set('plastic-workbench-v2','{broken');const failed=api.load();assert.ok(failed.restoreNotice);assert.equal(api.persist(failed.store),false);assert.equal(db.get('plastic-workbench-v2'),'{broken');
});
test('search scope, repeated occurrences, phrase boundaries, original offsets and article suffixes',()=>{
 const a=source('A','Opening only.\n\nARTICLE 4\nWASTE\nA notable issue. Parties shall  not\nprohibit it.\n\nThey shall not prohibit it.\n\nARTICLE 4 bis\nCOSTS\nSee Article 4.\n\nARTICLE 14\nFUNDS\nSeparate provisions.');
 const b=source('B','ARTICLE 1\nWASTE\nThey shall not prohibit it.',{language:'fr',fileType:'MD'});
 const hits=R.search([a,b],'shall not prohibit',{language:'en',fileType:'TXT',documentId:'A'});assert.equal(hits.length,2);for(const h of hits){assert.equal(h.match,a.text.slice(h.start,h.end));assert.equal(h.snippet,a.text.slice(h.snippetStart,h.snippetEnd));assert.equal(h.article.number,'4');}
 assert.equal(R.search([a],'not').length,2);assert.equal(R.search([a],'shall prohibit').length,0);assert.equal(R.search([a],'opening only')[0].start,0);
 assert.deepEqual(R.search([a],'Article 4').map(r=>r.article.title),['ARTICLE 4 · WASTE']);assert.match(R.search([a],'Article 4 bis')[0].article.title,/bis/);
 const drafts={A:'Draft-only Zebra'};assert.equal(R.search([a],'Zebra',{drafts,scope:'original'}).length,0);assert.equal(R.search([a],'Zebra',{drafts,scope:'draft'})[0].scope,'draft');
 assert.equal(R.search([source('failed','false match',{textReady:false})],'match').length,0);
});
test('EPR synonym and related sets are distinguished; ordinary recycling is excluded',()=>{
 const docs=['Extended producer responsibility','Product stewardship','Recycling','EPR'].map((s,i)=>source(String(i),s));
 const rows=R.search(docs,'生产者责任延伸制');assert.deepEqual(new Set(rows.map(r=>r.documentId)),new Set(['0','1','3']));assert.equal(rows.find(r=>r.documentId==='1').type,'related');
});
test('independent clauses, coverage limits and a bracket pair spanning physical pages',()=>{
 const a=source('a','ARTICLE 1\nAIMS\n1. Ban plastic.'),b=source('b','ARTICLE 1\nAIMS\n2. Permit paper.');
 const c=R.compare(b,a);assert.deepEqual(new Set(c.groups.map(g=>g.kind)),new Set(['add','delete']));
 assert.equal(R.compare({...b,bilingualGroup:'inc1-glossary'},a).count,0);
 const base=source('old','[Text on page one\n\ncontinues on page two]'),next=source('new',base.text.slice(1,-1));
 const diff=R.compare(next,base);const row=R.summaries(diff,next,base,{pages:{old:[{start:0,end:18,page:1},{start:18,end:base.text.length,page:2}]}})[0];
 assert.equal(diff.count,1);assert.deepEqual(row.rightPage,{start:1,end:2});assert.equal(row.rightRanges.length,2);
});
test('original table structure, note anchors and long text remain readable',()=>{
 const d=D.find(d=>d.bilingualGroup==='inc5-compilation'&&d.language==='en'),p=L.project(d.text,d);
 assert.equal(p.tables.length,7);const cells=p.tables.flatMap(t=>t.rows.flat());assert.ok(cells.some(c=>c.rowSpan>1));assert.ok(cells.some(c=>c.colSpan>1));
 assert.deepEqual(p.tables[0].rows[0].map(c=>c.pieces.map(([s,e])=>d.text.slice(s,e).trim()).join(' ')),['Chemical group/ use criteria','Hazard criteria','Entries','Chemical name and CAS- number','Possible restriction']);
 for(const t of p.tables){const spans=t.rows.flat().flatMap(c=>c.pieces);for(const block of p.blocks.filter(b=>b.rawStart<t.end&&b.rawEnd>t.start))assert.equal(spans.filter(([s,e])=>s<=block.rawStart&&block.rawEnd<=e).length,1);}
 for(const d of D){assert.ok(!d.text.includes('\uFFFD'));for(const n of L.readingAnnotations(d.text,d).notes)assert.ok(n.start>=0&&n.end>=n.start&&n.end<=d.text.length&&n.body.trim());}
 assert.doesNotThrow(()=>L.project('x'.repeat(150000),{}));
});

test('an unchanged paragraph moving past a modified paragraph leaves only the actual wording change',()=>{
 const base=source('B','ARTICLE 1\nAIMS\n\n1. Parties collect waste.\n\n2. Parties report pollution.');
 const target=source('A','ARTICLE 1\nAIMS\n\n1. Parties report pollution.\n\n2. Parties collect plastics.');
 const result=R.compare(target,base);assert.equal(result.positions.length,1);assert.deepEqual(result.groups.map(g=>[g.kind,g.deleted,g.inserted]),[['replace','waste','plastics']]);
});

test('a legacy saved draft is migrated and compacted together with its source revision',()=>{
 const current=source('saved','Alpha text',{sourceSha256:'stable',readingRevision:1,readingCleanup:[{start:0,updatedStart:0,before:'A1pha',after:'Alpha'}]});
 const {api,db}=data([current]);db.set('plastic-workbench-v2',JSON.stringify({docs:[{...current,text:'A1pha text',readingRevision:0}],drafts:{saved:{text:'A1pha text plus'}}}));
 const old=api.load().store;assert.equal(old.work().text,'Alpha text plus');assert.ok(api.persist(old));assert.equal(api.load().store.work().text,'Alpha text plus');
 const record=JSON.parse(db.get('plastic-workbench-v2'));assert.equal(record.docs[0].readingRevision,1);assert.equal(record.docs[0].text,undefined);
});

test('clause locators distinguish bis/ter, subparagraphs and annex headings from cross-references',()=>{
 const d=source('loc','ARTICLE 4 bis\nCOSTS\n1. First.\n2. Second. See Annex II.\n\nARTICLE 4 ter\nAIMS\n2. Other.\n\nAnnex II\nSupplement.');
 assert.match(R.search([d],'Article 4 bis(2)')[0].match,/^2. Second/);assert.equal(R.search([d],'Article 4(2)').length,0);
 assert.deepEqual(R.search([d],'Annex II').map(h=>h.match),['Annex II']);assert.equal(R.filterArticles(R.structure(d).entries,'Article 4').length,0);
 assert.match(R.filterArticles(R.structure(d).entries,'Article 4 ter')[0].title,/ter/);
});

test('both INC-2 options remove only printed contents, preserving navigation, evidence and saved edits',()=>{
 const pages=require('../source-pages.js');
 for(const d of D.filter(d=>d.bilingualGroup==='inc2-options')){
  const [patch]=d.readingCleanup.filter(p=>p.sinceReadingRevision===2);
  const prev=W.undoCorrections(d.text,[patch]),heading=d.outline[0];
  assert.match(patch.before,/^(Contents|目录)/);assert.match(patch.before,/\.{3,}/);
  assert.doesNotMatch(d.text,/^(Contents|目录)\s*$/m);
  assert.doesNotMatch(d.text,/\.{8,}\s*(?:3|4|36|38)\s*$/m);
  assert.equal(d.text.slice(heading.start,heading.end).trim(),heading.title);
  assert.deepEqual(R.pageAt(d,heading.start,heading.end,pages),{start:3,end:3});
  const {api,db}=data([d]);db.set('plastic-workbench-v2',JSON.stringify({docs:[{id:d.id,name:d.name,sourceSha256:d.sourceSha256,readingRevision:1}],left:d.id,drafts:{[d.id]:{text:'研究笔记\n'+prev+'\n结束'}}}));
  const store=api.load().store;assert.equal(store.work().text,'研究笔记\n'+d.text+'\n结束');assert.ok(api.persist(store));assert.equal(api.load().store.work().text,store.work().text);
 }
});
