const {test}=require('node:test');
const assert=require('node:assert/strict');
const R=require('../research.js'),docs=require('../source-documents.js');
const doc=(id,text)=>({id,text,language:'en'});
function compare(base,target,options={}){
 const left=doc('primary',target),right=doc('reference',base);
 const result=R.compare(left,right,options),rows=R.summaries(result,left,right);
 assert.equal(rows.length,result.count);
 assert.equal(new Set(rows.map(e=>e.evidenceId)).size,rows.length);
 for(const row of rows)for(const [side,text] of [['left',target],['right',base]]){
  const key=side==='left'?'inserted':'deleted';
  assert.deepEqual(row[side+'Ranges'].map(r=>text.slice(r.start,r.end)),row.operations.map(op=>op[key]).filter(Boolean));
  for(const r of row[side+'Ranges'])assert.ok(result[side+'Annotations'].some(a=>a.start===r.start&&a.end===r.end&&a.change===row.changes[0]));
 }
 return {result,rows};
}
test('factual templates quote the actual source in the reference-to-primary direction',()=>{
 for(const [base,target,kind,inserted,deleted] of [
  ['shall','should','replace','should','shall'],['shall prohibit','shall not prohibit','add','not',''],
  ['shall establish','shall endeavour to establish','add','endeavour to',''],['By 2030','By 2035','replace','2035','2030'],
  ['Costs apply','Costs apply except for medical uses','add','except for medical uses',''],
  ['标题','标题风险和约束','add','风险和约束',''],['Option 1: Act.\n\nOption 2: No text','Option 1: Act.','delete','','Option 2: No text']
 ]){const {rows}=compare(base,target);assert.equal(rows.length,1);assert.equal(rows[0].kind,kind);assert.deepEqual(rows[0].operations,[{inserted,deleted,changes:[0]}]);assert.ok(!/义务减弱|期限放宽|获得豁免/.test(rows[0].description));}
});
test('paired, nested and cross-paragraph delimiters have exact discontinuous evidence',()=>{
 for(const [base,target,kind,fact,n] of [
 ['X','[X]','add',/方括号/,2],['[X]','X','delete',/保留“X”/,2],['[X]','','delete',/“\[X\]”/,1],
 ['[X]','Y','replace',/“\[X\]” → “Y”/,1],['[X] Y','[X Y]','replace',/范围由“X”改为“X Y”/,2],
 ['[X] Y','X [Y]','replace',/范围由“X”改为“Y”/,2],['[X]','[Y]','replace',/“X” → “Y”/,1],['[X Y]','X [Y]','replace',/范围由“X Y”改为“Y”/,2],['[X [Y]]','X [Y]','delete',/外层.*内层方括号保留/,2],
 ['[[X] Y]','[X Y]','delete',/内层.*外层方括号保留/,2],['[First\n\nsecond]','First\n\nsecond','delete',/方括号/,2],
 ['X [Y]','X [Y changes]','add',/changes/,1]
 ]){const {rows}=compare(base,target);assert.equal(rows.length,1,base);assert.equal(rows[0].kind,kind);assert.match(rows[0].description,fact);assert.equal(rows[0][kind==='add'?'leftRanges':'rightRanges'].length,n);}
 const broken=compare('[X]','[X');assert.equal(broken.rows.length,0);assert.match(broken.result.technical.join(''),/未完成配对/);
});
test('formatting, moved units, incomplete input and genuine source wording stay distinct',()=>{
 assert.equal(compare('Each Party pays 10 %.','Each\u00a0Party\n pays 10%.').rows.length,0);
 assert.ok(compare('now here','nowhere').rows.length);
 const ev=compare('shall act','shall take\u00a0  measures and act').rows[0];assert.equal(ev.operations[0].inserted,'take\u00a0  measures and');
 const moved=compare('1. Collect plastics.\n\n2. Report waste.','1. Report waste.\n\n2. Collect plastics.');assert.equal(moved.rows.length,0);assert.equal(moved.result.positions.length,1);
 const bad=R.compare({...doc('broken','some text'),textReady:false},doc('source','reliable text'));assert.equal(bad.count,0);assert.ok(bad.technical.length);
});
test('the INC-2 lettered principles heading resolves to the INC-5.1 principles article',()=>{
 const left=docs.find(d=>d.id==='src-inc2-options-zh-fd474db2d449'),right=docs.find(d=>d.id==='src-inc4-revised-zero-zh-04b879ba159f');
 const main=R.structure(left).entries.find(x=>x.title==='D. 原则'),match=R.matchArticle(left,right,main);
 assert.equal(match.status,'confirmed');assert.equal(match.items[0].title,'原则');
});
