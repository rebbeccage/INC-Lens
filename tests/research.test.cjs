const {test}=require('node:test'),assert=require('node:assert/strict');
const R=require('../research.js'),W=require('../model.js'),docs=require('../source-documents.js'),pages=require('../source-pages.js');
const source=(id,text,extra={})=>({id,name:id,text,language:'en',...extra});
const aid=docs.find(x=>x.bilingualGroup==='aid-to-negotiations-2026'&&x.language==='en'),chair=docs.find(x=>x.bilingualGroup==='inc52-chair'&&x.language==='en');
const article=(d,n)=>R.structure(d).entries.find(x=>x.number===String(n));
const scoped=(l,r,a=article(l,4),b=article(r,4),options={})=>R.compare(l,r,{leftRanges:[{start:a.start,end:a.rangeEnd}],rightRanges:[{start:b.start,end:b.rangeEnd}],...options});
test('topic query returns both languages, dates and honest lexical match types',()=>{const results=R.search(docs,'塑料制品禁限');assert.ok(results.some(x=>x.language==='en'&&x.article.number==='4'));assert.ok(results.some(x=>x.language==='zh-CN'&&x.article.number==='4'));assert.ok(results.every(x=>['direct','synonym','related'].includes(x.type)));assert.equal(results[0].publishedDate,'2026-11-29');assert.equal(R.search(docs,'phase-out').find(x=>x.documentId===aid.id&&x.article.number==='4').type,'direct');assert.ok(R.search([source('x','ARTICLE 4\nPLASTIC PRODUCTS\nParties ban materials.')],'禁塑').some(x=>x.type==='related'));});
test('article numbers and precise phrases search without fabricated dates',()=>{assert.ok(R.search(docs,'第4条').every(x=>(x.article.number||x.article.displayNumber)==='4'));const d=source('x','ARTICLE 7\nWASTE\nParties shall assess all waste.');assert.equal(R.search([d],'shall assess all waste')[0].publishedDate,null);assert.equal(R.search([d],'unknown string').length,0);});
test('ten maintained topics expose relationship and relevance weights',()=>{const topics=require('../topics.js').topics;assert.equal(topics.length,10);assert.ok(topics.every(t=>t.topicId&&t.zh&&t.en&&t.terms.every(x=>x.type&&x.weight>0)));});
test('renumbered title matches; equal numbers alone never confirm a match',()=>{const a=source('a','ARTICLE 4\nPLASTIC PRODUCTS\nControl products.'),b=source('b','ARTICLE 8\nPLASTIC PRODUCTS\nControl products.');assert.equal(R.matchArticle(a,b,article(a,4)).items[0].number,'8');const c=source('c','ARTICLE 4\nFINANCE\nPay resources.');assert.equal(R.matchArticle(a,c,article(a,4)).status,'pending');});
test('explicit one-to-many mappings require confirmation and preserve all selected ranges',()=>{const a=source('a','ARTICLE 4\nPRODUCTS\nOne.'),b=source('b','ARTICLE 7\nFIRST\nOne.\nARTICLE 8\nSECOND\nTwo.');const s=article(a,4),targets=R.structure(b).entries;assert.equal(R.matchArticle(a,b,s).status,'pending');const manual={[R.mapKey(a,b,s.articleId)]:targets.map(x=>x.articleId)};assert.equal(R.matchArticle(a,b,s,manual).items.length,2);});
test('whitespace normalization preserves legal punctuation, modals, negation and numbers',()=>{const a=source('a','ARTICLE 4\nPRODUCTS\nParties shall  reduce\n plastic products.'),b=source('b','ARTICLE 4\nPRODUCTS\nParties shall reduce plastic products.');assert.equal(R.compare(a,b).count,0);assert.ok(R.compare(a,b,{ignoreFormatting:false}).count>0);for(const [old,next]of [['[shall]','shall'],['shall','should'],['2030','2035'],['allow','not allow'],['(a)','a'],['1.','2.'],['except','unless']])assert.ok(R.compare(source('l',next),source('r',old)).count>0,old+' > '+next);});
test('reliable line hyphen joins are reversible and uncertain hyphens remain reviewable',()=>{assert.equal(R.normalize('implemen-\ntation',true,'implementation').text,'implementation');const p=R.normalize('party-\nwide',true,'party-wide');assert.ok(p.text.includes('-'));assert.equal(p.uncertain.length,1);assert.equal(R.normalize('now here',true,'nowhere').text,'now here');});
test('real Article 4 maps by title and has scoped annotations, meaningful manage evidence and actual PDF page 7',()=>{const a=article(aid,4),b=R.matchArticle(aid,chair,a);assert.equal(b.status,'confirmed');const c=scoped(aid,chair);assert.ok(c.count>0&&c.count<100);assert.ok(c.leftAnnotations.every(x=>x.start>=a.start&&x.end<=a.rangeEnd));const s=R.summaries(c,aid,chair,{leftArticle:a,rightArticles:b.items,pages});assert.ok(s.length&&s.some(x=>x.description.includes('manage')));for(const e of s){assert.equal(aid.text.slice(e.leftLocation.start,e.leftLocation.end),e.leftText);assert.equal(chair.text.slice(e.rightLocation.start,e.rightLocation.end),e.rightText);assert.equal(e.rightPage,null);assert.ok(e.leftPage.start>=7&&e.leftPage.start<=8);assert.ok(!e.changeType.includes('义务措辞'));}});
test('evidence uses only deletion, addition and replacement, without invented page or paragraph numbers',()=>{const right=source('r','ARTICLE 4\nPRODUCTS\n1. Parties shall prohibit products.\n\n2. By 2030.\n\n3. [Exceptions apply.]');const left=source('l','ARTICLE 4\nPRODUCTS\n1. Parties should restrict products and materials.\n\n2. By 2035.\n\n3. Exceptions apply.');const c=R.compare(left,right),e=R.summaries(c,left,right);const categories=e.flatMap(x=>x.changeType);for(const t of ['删除','新增','表述替换'])assert.ok(categories.includes(t),t);assert.ok(e.every(x=>x.leftPage===null&&x.rightPage===null));assert.ok(e.some(x=>x.description.includes('should')&&x.description.includes('shall')));});
test('unchanged and one-change texts do not manufacture extra summaries',()=>{const a=source('a','ARTICLE 4\nPRODUCTS\n1. Parties shall act.'),b=source('b',a.text);assert.equal(R.summaries(R.compare(a,b),a,b).length,0);const c=source('c',a.text.replace('shall','should'));assert.equal(R.summaries(R.compare(c,a),c,a).length,1);});
test('draft comparison does not mutate originals or pollute original caches',()=>{const a=source('a','ARTICLE 4\nPRODUCTS\nParties shall act.'),b=source('b',a.text),store=new W.Store([a,b]);store.left='a';store.right='b';const baseline=R.compare(a,b);store.edit(a.text.replace('shall','should'));assert.equal(R.compare(a,b).count,baseline.count);assert.ok(R.compare(a,b,{leftText:store.work().text}).count>0);assert.equal(a.text,store.doc('a').text);assert.equal(store.work().text,W.finalText(store.work().revision));});
test('every published PDF page range is bounded by actual immutable text; DOCX page numbers stay absent',()=>{for(const d of docs){const ranges=pages[d.id];if(d.fileType==='DOCX')assert.equal(ranges,undefined);else{assert.equal(ranges.length,d.pageCount);assert.ok(ranges.every((p,i)=>p.page===i+1&&p.start>=0&&p.end<=d.text.length&&p.end>=p.start));}}});

test('OOXML labels compare as actual numbering and summaries stay on corresponding main paragraphs',()=>{const labels=R.listLabels(chair);let text=chair.text;for(const label of [...labels].reverse())text=text.slice(0,label.start)+label.label+text.slice(label.start);assert.equal(R.compare(source('explicit',text),chair).count,0);const a=article(aid,4),b=article(chair,4),summary=R.summaries(scoped(aid,chair),aid,chair,{leftArticle:a,rightArticles:[b],pages});assert.deepEqual([...new Set(summary.map(e=>e.leftLocation.paragraphNumber))].sort(),['1','2','3','4','5','6','7']);assert.ok(summary.every(e=>e.leftLocation.paragraphNumber===e.rightLocation.paragraphNumber));assert.ok(summary.find(e=>e.leftLocation.paragraphNumber==='2').description.startsWith('删除方括号'));});

test('article selector accepts compact English, Chinese and bare numbers in either language',()=>{const zh=docs.find(x=>x.bilingualGroup==='aid-to-negotiations-2026'&&x.language==='zh-CN');for(const d of [aid,zh])for(const q of ['Article4','第4条','4'])assert.equal(R.filterArticles(R.structure(d).entries,q)[0].number,'4');});

test('natural topic questions expand aliases without upgrading a related term to a legal synonym',()=>{assert.ok(R.search(docs,'塑料产品禁限的表述有什么变化').some(r=>r.article.number==='4'&&r.language==='en'));assert.ok(R.search([source('related','ARTICLE 4\nPLASTIC PRODUCTS\nControl products.')],'哪些规定涉及禁塑').every(r=>r.type==='related'));});

test('every catalog preamble links only to a preamble or an empty counterpart',()=>{
 const headings=d=>R.structure(d).entries.filter(a=>/preamble|序言/i.test(a.title)&&!a.title.includes('序言要素'));
 for(const from of docs)for(const a of headings(from))for(const to of docs){
  const matched=R.matchArticle(from,to,a),expected=headings(to);
  assert.equal(matched.status,expected.length?'confirmed':'missing',from.name+' / '+to.name);
  assert.deepEqual(matched.items.map(x=>x.id),expected.map(x=>x.id));
  if(!expected.length){const stale={[R.mapKey(from,to,a.articleId)]:[R.structure(to).entries[0].articleId]};assert.equal(R.matchArticle(from,to,a,stale).status,'missing');}
 }
});
test('a unique near title links automatically while competing near titles stay pending',()=>{
 const a=source('variants','ARTICLE 4\nPLASTIC PRODUCT DESIGN\nRules.');
 const b=source('singular','ARTICLE 7\nPLASTIC PRODUCTS DESIGN\nDesign.');
 assert.equal(R.matchArticle(a,b,article(a,4)).items[0].number,'7');
 const c=source('ambiguous',b.text+'\nARTICLE 8\nPLASTIC PRODUCT DESIGNS\nOther.');
 assert.equal(R.matchArticle(a,c,article(a,4)).status,'pending');
});

test('numbered English provisions keep their source identity across parts and match by title',()=>{
 const compilation=docs.find(d=>d.language==='en'&&d.bilingualGroup==='inc5-compilation');
 const revised=docs.find(d=>d.language==='en'&&d.bilingualGroup==='inc4-revised-zero');
 const entries=R.structure(compilation).entries;
 const exemptions=entries.find(a=>a.title.includes('Exemptions available'));
 assert.equal(exemptions.displayTitle,'ARTICLE 4 · [Exemptions available to a Party upon request]');
 assert.ok(R.filterArticles(entries,'Article 4').length>1);
 const transition=entries.find(a=>a.title.includes('Just transition'));
 assert.equal(R.matchArticle(compilation,revised,transition).items[0].title,'12. Just transition');
});

test('a distinctive body can link differently titled provisions, but a tie stays pending',()=>{
 const body='Each Party shall maintain a register of fishing gear lost at sea and publish measures for retrieving abandoned nets.';
 const a=source('gear-main','ARTICLE 2\nMARINE LITTER\n'+body);
 const target='ARTICLE 9\nLOST EQUIPMENT\n'+body.replace('publish measures','publish annual measures');
 const b=source('gear-ref',target+'\nARTICLE 2\nREPORTING\nEach Party shall report on public spending.');
 assert.equal(R.matchArticle(a,b,article(a,2)).items[0]?.number,'9');
 const c=source('gear-tie',target+'\nARTICLE 10\nVESSEL WASTE\n'+body);
 assert.equal(R.matchArticle(a,c,article(a,2)).status,'pending');
 const first=docs.find(d=>d.bilingualGroup==='aid-to-negotiations-2026'&&d.language==='zh-CN');
 const second=docs.find(d=>d.bilingualGroup==='aid-to-negotiations-second-2026'&&d.language==='zh-CN');
 const found=R.matchArticle(second,first,article(second,14));
 assert.equal(found.items[0]?.number,'12');
});
