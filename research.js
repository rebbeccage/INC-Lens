(function(root){
'use strict';
const C=typeof module!=='undefined'?require('./clauses.js'):root.ClauseNavigation;
const L=typeof module!=='undefined'?require('./layout.js'):root.DocumentLayout;
const W=typeof module!=='undefined'?require('./model.js'):root.Workbench;
const numbering=typeof module!=='undefined'?require('./source-numbering.js'):root.SourceNumbering||{};
const sourcePages=typeof module!=='undefined'?require('./source-pages.js'):root.SourcePages||{};
const vocabulary=typeof module!=='undefined'?require('./topics.js'):root.PactTopics,topics=vocabulary.topics;
const indexCache=new Map(),compareCache=new Map(),blockCache=new Map(),labelCache=new Map();
const hash=s=>{let h=2166136261;for(let i=0;i<s.length;i++)h=Math.imul(h^s.charCodeAt(i),16777619);return (h>>>0).toString(36)+':'+s.length;};
const flat=s=>s.normalize('NFKC').replace(/\s+/g,' ').trim().toLowerCase();
const titleKey=s=>flat(C.numericTitle(s)).replace(/^\[?(?:article\s+\d+|第\d+条|[a-z][.)](?=\s)|\d+[.、．])\s*[·.:：\]]*\s*/i,'').replace(/\[(?:footnote|脚注)\s*\d+\]/gi,'').replace(/[^\p{L}\p{N}]/gu,'');
function topicForTitle(title){const key=titleKey(title);return topics.find(t=>[t.zh,t.en,...t.terms.filter(x=>x.type==='synonym').map(x=>x.text)].some(s=>titleKey(s)===key));}
function structure(doc,text=doc.text){
 const key=doc.id+':'+hash(text);if(indexCache.has(key))return indexCache.get(key);
 const outline=C.build(text,doc),main=outline.filter(h=>doc.outlineNavigation==='sections'||/^\[?(?:ARTICLE\s+\d+|第\d+条)/i.test(C.numericTitle(h.title))||h.level===2&&!/^\[?(?:ARTICLE\s+\d+|第\d+条)/i.test(C.numericTitle(h.context||'')));
 const parts=outline.filter(h=>h.level===1);
 // A standalone part can have its own text without any numbered articles.
 for(const [i,part] of parts.entries()){
  if((C.partName(part.title)||doc.bilingualGroup==='inc3-zero-draft'&&/^(?:Appendix|Annex |附录|附件)/i.test(part.title))&&!main.some(h=>h.start>=part.start&&h.start<(parts[i+1]?.start??text.length)))main.push(part);
 }
 main.sort((a,b)=>a.start-b.start);
 const entries=main.map((h,i)=>({...h,articleId:doc.id+':'+h.id,rangeEnd:Math.min(main[i+1]?.start??text.length,parts.find(p=>p.start>h.start)?.start??text.length),number:(C.numericTitle(h.title).match(/^\[?(?:ARTICLE\s+(\d+)|第(\d+)条)/i)||[]).slice(1).find(Boolean)||null,topicId:[h.title,...h.aliases||[]].map(topicForTitle).find(Boolean)?.topicId||null}));
 // Retain unstructured imports as a searchable, explicitly unnumbered section.
 if(!entries.length)entries.push({articleId:doc.id+':text',id:'text',title:'全文',start:0,end:0,rangeEnd:text.length,level:2,number:null});
 const hidden=L.readingAnnotations(text,doc).hidden;
 // Preserve offsets for snippets and source navigation while excluding note bodies.
 let visible='',cursor=0;
 for(const {start,end} of hidden){visible+=text.slice(cursor,start)+' '.repeat(end-start);cursor=end;}
 visible+=text.slice(cursor);
 const rows=[];let pos=0;
 function gap(start,end){if(!visible.slice(start,end).trim())return;rows.push({id:'gap-'+start,articleId:doc.id+':gap-'+start,title:'全文',start,end:start,rangeEnd:end,outsideOutline:true});}
 for(const a of entries){gap(pos,a.start);rows.push(a);pos=a.rangeEnd;}gap(pos,text.length);
 const result={document:doc,text,visible,entries,searchRows:rows.map(a=>({article:a,normalized:searchProjection(visible.slice(a.start,a.rangeEnd)).text}))};
 indexCache.set(key,result);if(indexCache.size>40)indexCache.delete(indexCache.keys().next().value);return result;
}
function articleLabel(value){
 const m=flat(C.numericTitle(String(value||''))).match(/^\[?(?:article\s*|第\s*)?(\d+)(?:\s*条)?(?:\s*(bis|ter)|之([二三23]))?(?=$|[\s·:：.\]])/i);
 return m?m[1]+(m[2]||({二:'bis',三:'ter',2:'bis',3:'ter'}[m[3]])||''):null;
}
function filterArticles(items,query){
 const q=C.numericTitle(query.normalize('NFKC').replace(/article\s*(\d+)/gi,'ARTICLE $1'));
 const scoped=q.match(/^(第\d+(?:编|部分)|Part \d+)\s*[·:]?\s*(?:ARTICLE\s*|第\s*)?(\d+)(?:条)?$/i);
 const number=q.match(/^(?:ARTICLE\s*|第\s*)?\d+(?:条)?(?:\s*(?:bis|ter)|之[二三23])?$/i);
 if(scoped||number){
  const n=articleLabel(scoped?scoped[2]:number[0]);
  return items.filter(a=>(a.number||a.displayNumber)&&articleLabel(a.displayNumber||a.displayTitle||a.title)===n&&(!scoped||C.partName(a.context)===C.partName(scoped[1])));
 }
 return C.filter(items,q);
}
function expand(query){
 const q=flat(query),contains=text=>{const n=flat(text);return n===q||/\p{Script=Han}/u.test(q)&&q.length>3&&n.length>=(/[\p{Script=Han}]/u.test(n)?2:5)&&q.includes(n);},found=topics.filter(t=>t.terms.some(x=>contains(x.text)));
 return {query:q,topics:found,terms:[{text:query,type:'direct',weight:100},...found.flatMap(t=>{const onlyRelated=!t.terms.some(x=>x.type==='synonym'&&contains(x.text));return t.terms.map(term=>({...term,type:onlyRelated?'related':term.type}));}),...(vocabulary.aliases||[]).filter(terms=>terms.some(contains)).flatMap(terms=>terms.map(text=>({text,type:'synonym',weight:1})))]};
}
function searchProjection(raw){
 const parts=[],starts=[],ends=[];let spaceStart=-1,i=0;
 for(const c of raw){
  if(/\s/u.test(c)){if(spaceStart<0)spaceStart=i;i+=c.length;continue;}
  if(spaceStart>=0&&parts.length){
   const prev=parts.at(-1),han=/\p{Script=Han}/u;
   if(!(han.test(prev)&&han.test(c))){parts.push(' ');starts.push(spaceStart);ends.push(i);}
  }
  spaceStart=-1;const value=c.normalize('NFKC').toLowerCase();parts.push(value);
  for(let n=0;n<value.length;n++){starts.push(i);ends.push(i+c.length);}i+=c.length;
 }return {text:parts.join(''),starts,ends};
}
function search(documents,query,{drafts={},documentId,language,fileType,scope,articleId}={}){
 if(!query.trim())return [];
 const expanded=expand(query),locator=flat(C.numericTitle(query.trim()));
 const number=locator.match(/^((?:article\s*\d+\s*(?:bis|ter)?|第\s*\d+\s*条(?:之[二三23])?))\s*(?:(?:\((\d+)\))|(?:第(\d+)款))?$/i);
 const annex=flat(query.trim()).match(/^(annex|appendix|附件|附录)\s*([ivxlcdm]+|[a-z]|\d+|[一二三四五六七八九十]+)$/i);
 const terms=new Map();
 for(const term of expanded.terms){const key=searchProjection(term.text).text;if(key&&(!terms.has(key)||terms.get(key).weight<term.weight))terms.set(key,term);}
 const results=[],latin=/[a-z0-9]/i;
 for(const doc of documents){
  if(documentId&&doc.id!==documentId||language&&doc.language!==language||fileType&&doc.fileType!==fileType||doc.textReady===false||doc.parseStatus==='failed'||typeof doc.text!=='string')continue;
  const variants=[{scope:'original',text:doc.text}];
  if(typeof drafts[doc.id]==='string'&&drafts[doc.id]!==doc.text)variants.push({scope:'draft',text:drafts[doc.id]});
  for(const v of variants){
   if(scope&&v.scope!==scope)continue;
   const idx=structure(doc,v.text);
   for(const row of idx.searchRows){
    const article=row.article;if(articleId&&article.articleId!==articleId)continue;
    const source=idx.visible.slice(article.start,article.rangeEnd);
    let p;const hits=new Map();
    function hit(start,end,term,score){
     const old=hits.get(start);if(old&&(old.score>score||old.score===score&&old.end>=end))return;
     const snippetStart=Math.max(article.start,start-32),snippetEnd=Math.min(article.rangeEnd,end+45);
     hits.set(start,{documentId:doc.id,articleId:article.articleId,article,scope:v.scope,type:term.type,term:term.text,score,start,end,
      snippetStart,snippetEnd,snippet:v.text.slice(snippetStart,snippetEnd),match:v.text.slice(start,end),publishedDate:doc.publishedDate||null,publishedTime:doc.publishedTime||null,language:doc.language});
    }
    if(number){
     if(!(article.number||article.displayNumber)||articleLabel(article.displayNumber||article.displayTitle||article.title)!==articleLabel(number[1]))continue;
     const paragraph=number[2]||number[3];
     if(!paragraph)hit(article.start,article.end,{type:'direct',text:article.title},200);
     else{
      const numbered=new Map(listLabels(doc,v.text).map(item=>[item.start,item.label]));
      for(const block of L.project(v.text,doc).blocks){
       if(block.rawStart<article.end||block.rawStart>=article.rangeEnd)continue;
       const label=numbered.get(block.rawStart)||block.text;
       if(String(label).match(/^\s*\[?\s*(\d+)\s*[.、．)]/)?.[1]===paragraph)hit(block.rawStart,block.rawEnd,{type:'direct',text:query},200);
      }
     }
    }else if(annex){
     const heading=new RegExp('^\\s*\\[?'+annex[1]+'\\s*'+annex[2]+'(?:\\]|[.:：])?\\s*$','i');
     const headingPrefix=new RegExp('^\\[?'+annex[1]+'\\s*'+annex[2]+'(?=$|[\\s.·:：\\]])','i');
     if(headingPrefix.test(flat(article.title)))hit(article.start,article.end,{type:'direct',text:article.title},200);
     for(const line of source.matchAll(/[^\r\n]+/g)){
      if(heading.test(flat(line[0]))){const start=article.start+line.index;hit(start,start+line[0].length,{type:'direct',text:query},200);}
     }
    }else{
     for(const [key,term] of terms){
      let at=row.normalized.indexOf(key);
      while(at!==-1){
       const stop=at+key.length;
       if(!(latin.test(key[0])&&at&&latin.test(row.normalized[at-1]))&&!(latin.test(key.at(-1))&&stop<row.normalized.length&&latin.test(row.normalized[stop]))){
        p??=searchProjection(source);
        const start=article.start+p.starts[at],end=article.start+p.ends[stop-1];
        hit(start,end,term,({direct:100,synonym:50,related:10}[term.type])+(start<article.end?4:0));
       }
       at=row.normalized.indexOf(key,stop);
      }
     }
    }
    for(const result of hits.values())results.push(result);
   }
  }
 }
 return results.sort((a,b)=>b.score-a.score||String(b.publishedDate||'').localeCompare(a.publishedDate||'')||a.start-b.start);
}
const mapKey=(a,b,id)=>a.id+'@'+(a.textSha256||hash(a.text))+'>'+b.id+'@'+(b.textSha256||hash(b.text))+':'+id;
function isPreamble(title){
 const key=titleKey(title.replace(/^[A-Z][.)]\s+/i,'')).replace(/placeholder|占位符|占位文本/g,'');
 return ['preamble','preambulartext','序言','前言','序文'].includes(key);
}
function nearTitleKey(title){
 return titleKey(title).replace(/原则(?:和|与|及)方(?:法|式)|原则和办法/g,'原则方法').replace(/^(?:目的|目标)$/,'宗旨');
}
function englishWords(title){
  return new Set((title.toLowerCase().match(/[a-z]+/g)||[]).filter(w=>!['article','part','the','of','and','or','at','in','on','to','for','including','placeholder','bis','ter'].includes(w)).map(w=>w.length>4?w.replace(/ies$/,'y').replace(/(?<!s)s$/,''):w));
}
function englishSimilarity(a,b){
 const left=englishWords(a),right=englishWords(b);
 const common=[...left].filter(w=>right.has(w)).length;
 if(common<2)return 0;
 return 2*common/(left.size+right.size);
}
function titleSimilarity(a,b){
 if(!a||!b)return 0;
 if(a===b)return 1;
 const size=Math.max(a.length,b.length);
 if(size<4||Math.abs(a.length-b.length)>size*.25)return 0;
 let row=Array.from({length:b.length+1},(_,i)=>i);
 for(let i=1;i<=a.length;i++){
  const next=[i];
  for(let j=1;j<=b.length;j++)next.push(Math.min(row[j]+1,next[j-1]+1,row[j-1]+Number(a[i-1]!==b[j-1])));
  row=next;
 }
 return 1-row[b.length]/size;
}
const commonWords=new Set('each party parties shall should may must the and for any this that with from their which such under convention article paragraph including other'.split(' '));
function bodyTerms(index,article){
 const text=index.visible.slice(article.end,article.rangeEnd).toLowerCase(),terms=new Set();
 for(const [word] of text.matchAll(/[a-z]{3,}|\p{Script=Han}+/gu)){
  if(/^[a-z]/.test(word)){if(!commonWords.has(word))terms.add(word.replace(/ies$/,'y').replace(/(?<!s)s$/,''));}
  else for(let i=1;i<word.length;i++)terms.add(word.slice(i-1,i+1));
 }
 return terms;
}
function matchArticle(source,target,article,manual={},options={}){
 if(!target.text?.trim()||target.textReady===false||target.coverageComplete===false||/failed|partial|incomplete/i.test(target.parseStatus||''))return {status:'pending',items:[],reason:'参考案文未完成解析'};
 const entries=structure(target,options.targetText??target.text).entries,saved=manual[mapKey(source,target,article.articleId)];
 if(isPreamble(article.title)){
  const matches=entries.filter(x=>isPreamble(x.title));
  if(!matches.length&&!target.bundledSource)return {status:'pending',items:[],reason:'独立序言标题待核查'};
  if(!matches.length)return {status:'missing',items:[],sectionName:'序言',reason:'该版本无独立序言'};
  if(matches.length===1)return {status:'confirmed',items:matches,reason:'序言标题对应'};
 }
 if(Array.isArray(saved)){if(!saved.length)return {status:'missing',items:[],reason:'用户确认无对应条款'};const items=entries.filter(x=>saved.includes(x.articleId));if(items.length===saved.length&&items.every(x=>isPreamble(x.title)===isPreamble(article.title)))return {status:'confirmed',items,reason:'用户确认的对应关系'};}
 if(article.parallelKey&&source.bilingualGroup&&source.bilingualGroup===target.bilingualGroup&&source.language!==target.language){
  const paired=entries.filter(h=>h.parallelKey===article.parallelKey);
  if(paired.length===1)return {status:'confirmed',items:paired,reason:'同一文件的双语对应段落'};
 }
 let candidates=entries.filter(x=>titleKey(x.title)===titleKey(article.title)&&titleKey(article.title));
 if(candidates.length===1)return {status:'confirmed',items:candidates,reason:'条款标题一致；非单凭编号匹配'};
 const sourceTitles=new Set([article.title,...article.aliases||[]].map(titleKey).filter(Boolean));
 candidates=entries.filter(x=>[x.title,...x.aliases||[]].some(t=>sourceTitles.has(titleKey(t))));
 if(candidates.length===1)return {status:'confirmed',items:candidates,reason:'条款标题或备选标题一致'};
 if(candidates.length>1)return {status:'pending',items:[],candidates:candidates.map(item=>({item,score:1})),reason:'多个标题相同，待确认'};
 const isScope=a=>/^(?:placeholder)?scope$|^(?:适用)?范围(?:占位符|占位说明)?$/.test(titleKey(a.title));
 if(isScope(article)){
  const scopes=entries.filter(isScope);
  if(scopes.length===1)return {status:'confirmed',items:scopes,reason:'适用范围标题对应'};
 }
 if(isScope(article)&&['inc52-chair','aid-to-negotiations-2026'].includes(target.bilingualGroup)&&(options.targetText??target.text)===target.text&&!entries.some(isScope))return {status:'missing',items:[],reason:'该版本无 Scope 条款'};
 // Reviewed topic links: the 2025 Chair and 2026 Aid share this article's title and subject.
 const reviewed=new Set(['inc52-chair','aid-to-negotiations-2026']);
 if(reviewed.has(source.bilingualGroup)&&reviewed.has(target.bilingualGroup)&&article.topicId){candidates=entries.filter(x=>x.topicId===article.topicId);if(candidates.length===1)return {status:'confirmed',items:candidates,reason:'已核对的主席案文／辅助文件主题对应'};}
 const names=[article.title,...article.aliases||[]];
 const ranked=entries.map(item=>({item,score:Math.max(...[item.title,...item.aliases||[]].flatMap(title=>names.map(name=>Math.max(titleSimilarity(nearTitleKey(name),nearTitleKey(title)),englishSimilarity(name,title)))))})).sort((a,b)=>b.score-a.score);
 if(ranked[0]?.score>=.75&&ranked[0].score-(ranked[1]?.score||0)>=.08)return {status:'confirmed',items:[ranked[0].item],reason:'唯一近似标题'};
 // Compare the operative text separately from headings and provision numbers.
 const from=structure(source,options.sourceText??source.text),to=structure(target,options.targetText??target.text);
 const a=bodyTerms(from,article),sets=entries.map(x=>bodyTerms(to,x)),frequency=new Map();
 for(const set of sets)for(const word of set)frequency.set(word,(frequency.get(word)||0)+1);
 const weight=w=>1+Math.log((entries.length+1)/((frequency.get(w)||0)+1));
 const scored=entries.map((item,i)=>{
  const b=sets[i];let common=0,left=0,right=0,shared=0;
  for(const w of a){const v=weight(w);left+=v;if(b.has(w)){common+=v;shared++;}}
  for(const w of b)right+=weight(w);
  return {item,score:common/Math.sqrt(left*right||1),shared};
 }).sort((a,b)=>b.score-a.score);
 const [best,runner]=scored;
 if(!isPreamble(best?.item.title||'')&&best?.shared>=6&&best.score>=.48&&best.score-(runner?.score||0)>=.12)
  return {status:'confirmed',items:[best.item],reason:'正文内容唯一对应'};
 return {status:'pending',items:[],candidates:scored.slice(0,4),reason:'对应条款待确认'};
}
function normalize(raw,ignore=true,peer=''){
 const starts=[],ends=[],out=[],uncertain=[];let i=0;
 while(i<raw.length){let m;
  if(ignore&&(m=raw.slice(i).match(/^(exis\s+ting|i\s+dentified|paragraph\s+s)\b/))&&peer.includes(m[0].replace(/\s/g,''))){for(let j=0;j<m[0].length;j++)if(!/\s/.test(m[0][j])){out.push(m[0][j]);starts.push(i+j);ends.push(i+j+1);}i+=m[0].length;continue;}
  if(ignore&&(!i||!/[A-Za-z]/.test(raw[i-1]))&&(m=raw.slice(i).match(/^([A-Za-z]{2,})-\r?\n[ \t]*([a-z]{2,})/))){const joined=m[1]+m[2],safe=new RegExp('\\b'+joined+'\\b','i').test(peer)&&!new RegExp('\\b'+m[1]+'-'+m[2]+'\\b','i').test(peer);if(safe){for(let j=0;j<m[1].length;j++){out.push(raw[i+j]);starts.push(i+j);ends.push(i+j+1);}const second=m[0].length-m[2].length;for(let j=0;j<m[2].length;j++){out.push(raw[i+second+j]);starts.push(i+second+j);ends.push(i+second+j+1);}i+=m[0].length;continue;}uncertain.push({start:i,end:i+m[0].length});}
  if(ignore&&/\s/u.test(raw[i])){let end=i+1;while(end<raw.length&&/\s/u.test(raw[end]))end++;const prev=out.at(-1),next=raw[end],han=/\p{Script=Han}/u,mark=/[\[\]()，。；：！？、,.;:]/u;if(prev&&next&&!(han.test(prev)&&han.test(next))&&!(next==='%'&&/\d/.test(prev))&&!mark.test(prev)&&!mark.test(next)){out.push(' ');starts.push(i);ends.push(end);}i=end;continue;}
  out.push(raw[i]);starts.push(i);ends.push(i+1);i++;
 }return {text:out.join(''),starts,ends,uncertain};
}
function listLabels(source,text=source.text){
 if(numbering.__hashes?.[source.id]&&numbering.__hashes[source.id]!==source.textSha256)return [];
 if(text===source.text)return numbering[source.id]||[];const key=source.id+':'+hash(text);if(labelCache.has(key))return labelCache.get(key);const labels=numbering[source.id]||[],out=[];if(labels.length){let old=0,next=0;for(const s of W.diff(source.text,text).segments){if(s.type==='equal'){for(const label of labels)if(label.start>=old&&label.start<old+s.text.length)out.push({...label,start:next+label.start-old});old+=s.text.length;next+=s.text.length;}else if(s.type==='delete')old+=s.text.length;else next+=s.text.length;}}labelCache.set(key,out);if(labelCache.size>15)labelCache.delete(labelCache.keys().next().value);return out;
}
// Only the comparison projection omits structural labels. Originals, display,
// evidence coordinates and the user's own edit history retain every character.
function structuralLabels(text,source){
 const annotations=L.readingAnnotations(text,source);
 const removed=[...annotations.hidden,...annotations.notes].map(({start,end})=>({start,end})),ordinal='[0-9０-９一二三四五六七八九十百零〇壹贰叁肆伍陆柒捌玖拾佰IVXLCDMⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ]+',heading=new RegExp('^(?:ARTICLE\\s*'+ordinal+'(?:[a-z]|\\s+(?:bis|ter))?\\b|第\\s*'+ordinal+'\\s*条(?:之\\s*'+ordinal+')?)','i');
 for(const block of L.project(text,source).blocks){
  const raw=text.slice(block.rawStart,block.rawEnd),bracket=raw[0]==='['?1:0,h=raw.slice(bracket).match(heading);
  if(h){const tail=raw.slice(bracket+h[0].length),firstLine=tail.split('\n')[0].trim(),styled=text===source.text&&source.outline?.some(x=>x.start===block.rawStart),sentence=/\b(?:shall|should|must|may|applies|apply|refers|requires|provides|sets|is|are)\b|所指|所列|所述|规定|根据|适用于|项下|提及|要求|涉及|第\s*\d+条/i.test(firstLine)||/[。；;.!?]$/.test(firstLine);
   if(styled||!firstLine||block.heading&&!sentence){removed.push({start:block.rawStart+bracket,end:block.rawStart+bracket+h[0].length,kind:'heading-label'});continue;}
  }
  // A decimal quantity or a four-digit year is never treated as a list label.
  // Square brackets are deliberately outside this pattern: they remain material.
  const p=raw.match(/^(?:\d{1,3}(?:\.\d{1,3})*[.)、．](?!\d)|\((?:\d{1,3}|[a-z]|[ivxlcdm]{1,5})\)|[a-z][.)])[ \t]*(?=\S)/);
  const sectionLabel=raw.match(/^[A-Z][.)][ \t]+/);
  if(sectionLabel&&block.heading)removed.push({start:block.rawStart,end:block.rawStart+sectionLabel[0].length,kind:'heading-label'});
  if(p&&raw.slice(p[0].length).trim())removed.push({start:block.rawStart,end:block.rawStart+p[0].length,kind:'paragraph-label'});
 }
 // Only page labels verified against the physical PDF page can be omitted.
 if(text===source.text&&sourcePages.__hashes?.[source.id]===source.textSha256){for(const page of sourcePages[source.id]||[]){const lines=[...text.slice(page.start,page.end).matchAll(/[^\n]+/g)].filter(m=>m[0].trim());for(const line of [lines[0],lines.at(-1)])if(line&&/^\s*\d{1,3}\s*$/.test(line[0])&&Number(line[0])===page.page)removed.push({start:page.start+line.index,end:page.start+line.index+line[0].length,kind:'page-label'});}}
 removed.sort((a,b)=>a.start-b.start||b.end-a.end);const merged=[];for(const r of removed){const last=merged.at(-1);if(last&&r.start<=last.end)last.end=Math.max(last.end,r.end);else merged.push({...r});}return merged;
}
function remainingRanges(ranges,omitted){const result=[];for(const range of ranges){let start=range.start;for(const r of omitted){if(r.end<=start||r.start>=range.end)continue;if(r.start>start)result.push({start,end:Math.min(r.start,range.end)});start=Math.max(start,r.end);}if(start<range.end)result.push({start,end:range.end});}return result;}
function projectRanges(text,ranges,ignore,peer,source,ignoreNumbering,extraOmissions=[]){
 const omitted=[...(ignoreNumbering?structuralLabels(text,source):[]),...extraOmissions].sort((a,b)=>a.start-b.start),out={text:'',starts:[],ends:[],uncertain:[],visibleRanges:remainingRanges(ranges,omitted)};
 for(const r of ranges){let value='',positions=[];for(const span of remainingRanges([r],omitted)){value+=text.slice(span.start,span.end);for(let i=span.start;i<span.end;i++)positions.push(i);}
  const p=normalize(value,ignore,peer);p.starts=p.starts.map(n=>positions[n]??r.end);p.ends=p.ends.map(n=>positions[n-1]===undefined?r.end:positions[n-1]+1);p.uncertain=p.uncertain.map(x=>({start:positions[x.start],end:(positions[x.end-1]??r.end-1)+1}));
  if(!ignoreNumbering){for(const label of [...listLabels(source,text)].reverse()){if(label.start<r.start||label.start>=r.end)continue;let at=p.starts.findIndex(n=>n>=label.start);if(at<0)continue;const prefix=normalize(label.label,ignore).text;if(ignore&&/[\[\]()，。；：！？、,.;:]/.test(prefix[0])&&p.text[at-1]===' '){p.text=p.text.slice(0,at-1)+p.text.slice(at);p.starts.splice(at-1,1);p.ends.splice(at-1,1);at--;}p.text=p.text.slice(0,at)+prefix+p.text.slice(at);p.starts.splice(at,0,...Array(prefix.length).fill(label.start));p.ends.splice(at,0,...Array(prefix.length).fill(label.start));}}
  if(out.text){out.text+='\n';out.starts.push(r.start);out.ends.push(r.start);}out.text+=p.text;for(const n of p.starts)out.starts.push(n);for(const n of p.ends)out.ends.push(n);out.uncertain.push(...p.uncertain);
 }return out;
}
const changeKinds=[{id:'delete',label:'删除'},{id:'add',label:'新增'},{id:'replace',label:'表述替换'}];
const kindLabel=Object.fromEntries(changeKinds.map(k=>[k.id,k.label]));
const payload=s=>s.replace(/\[(?:Footnote|Endnote|脚注|尾注)\s*\d+\]/gi,'').trim();
function classifyChange(inserted,deleted){return payload(inserted)?(payload(deleted)?'replace':'add'):(payload(deleted)?'delete':null);}
function brief(s,limit=19){const chars=Array.from(s);return '“'+chars.slice(0,limit).join('')+(chars.length>limit?'…':'')+'”';}
function lowerBound(array,value){let lo=0,hi=array.length;while(lo<hi){const mid=(lo+hi)>>>1;if(array[mid]<value)lo=mid+1;else hi=mid;}return lo;}
// Pair markers in the original before selecting a clause. Reading annotations
// distinguish literal treaty brackets from the reader's footnote notation.
function bracketIndex(doc,text){
 const key=doc.id+'|'+hash(text);if(bracketCache.has(key))return bracketCache.get(key);
 const reading=L.readingAnnotations(text,doc),hidden=[...reading.hidden,...reading.notes].sort((a,b)=>a.start-b.start);
 const stack=[],pairs=[],invalid=[],markers=[];let h=0;
 for(const m of text.matchAll(/[\[\]［］]/g)){const i=m.index;while(h<hidden.length&&hidden[h].end<=i)h++;
  if(h<hidden.length&&hidden[h].start<=i)continue;
  markers.push({start:i,end:i+1});
  if(m[0]==='['||m[0]==='［'){stack.push({open:i,depth:stack.length,children:0});continue;}
  const p=stack.pop();if(!p){invalid.push(i);continue;}
  p.close=i;pairs.push(p);if(stack.length)stack.at(-1).children++;
 }
 invalid.push(...stack.map(p=>p.open));
 const result={pairs,invalid,markers};bracketCache.set(key,result);if(bracketCache.size>32)bracketCache.delete(bracketCache.keys().next().value);return result;
}
const bracketCache=new Map();
function exactPieces(proj,from,to,text){
 const spans=[];
 for(let i=from;i<to;i++){const start=proj.starts[i],end=proj.ends[i];if(start===end)continue;
  const last=spans.at(-1);if(last&&last.end===start)last.end=end;
  else if(last&&last.end<start&&/^\s*$/.test(text.slice(last.end,start)))last.end=end;
  else spans.push({start,end});
 }
 if(proj.trimSpaces)for(const r of spans){while(r.start<r.end&&/\s/.test(text[r.start]))r.start++;while(r.end>r.start&&/\s/.test(text[r.end-1]))r.end--;}
 return spans.filter(r=>r.end>r.start);
}
const unitCache=new Map();
function bodyUnits(doc,text,ranges){
 // Physical lines can wrap. Use blank lines or an explicit paragraph/option
 // boundary to identify units that can independently change position.
 const cacheKey=doc.id+hash(text)+JSON.stringify(ranges);if(unitCache.has(cacheKey))return unitCache.get(cacheKey);
 const rows=[];
 for(const range of ranges){const slice=text.slice(range.start,range.end);
  const boundary=/\n[ \t]*\n+|\n(?=[ \t]*(?:\d+[.)、](?!\d)|\([a-z]\)|Option\s+\d|Alt\b|案文方案\s*\d))/gi;
  let pos=0;function add(end){const raw=slice.slice(pos,end),label=raw.match(/^\s*(?:\d{1,3}[.)、](?!\d)|\([a-z]\))\s*/);
   const key=normalize(label&&raw.slice(label[0].length).trim()?raw.slice(label[0].length):raw).text;if(key)rows.push({key,label:label?.[0].trim(),start:range.start+pos,end:range.start+end});}
  for(const m of slice.matchAll(boundary)){add(m.index);pos=m.index+m[0].length;}add(slice.length);
 }unitCache.set(cacheKey,rows);if(unitCache.size>72)unitCache.delete(unitCache.keys().next().value);return rows;
}
function reorderedUnits(base,target){
 const index=rows=>{const map=new Map();rows.forEach((r,i)=>map.set(r.key,map.has(r.key)?-1:i));return map;};
 const a=index(base),b=index(target),pairs=[];
 for(const [key,i]of a){const j=b.get(key);if(i>=0&&j>=0)pairs.push({i,j});}
 const tails=[],parents=[];for(const [k,p]of pairs.entries()){let lo=0,hi=tails.length;while(lo<hi){const mid=(lo+hi)>>>1;if(pairs[tails[mid]].j<p.j)lo=mid+1;else hi=mid;}parents[k]=lo?tails[lo-1]:-1;tails[lo]=k;}
 const kept=new Set();for(let k=tails.at(-1);k>=0;k=parents[k])kept.add(k);
 const mapped=new Set(pairs.map(p=>p.i));
 function crossed(p){
  // Other edited units can move past a unique unchanged paragraph. Verify a
  // shared word sequence in an unmatched unit on opposite sides before pruning.
  if(p.i===p.j||Math.abs(p.i-p.j)>8)return false;
  const first=p.i>p.j?p.j:p.i,last=Math.max(p.i,p.j);
  for(let i=first;i<=last;i++){if(mapped.has(i)||!base[i])continue;
   for(let j=first;j<=last;j++){if(!target[j]||(i-p.i)*(j-p.j)>=0)continue;
    const words=base[i].key.match(/[a-zA-Z]+(?:\s+[a-zA-Z]+)+|\p{Script=Han}{3,}/gu)||[];
    if(words.some(run=>{const tokens=run.toLowerCase().split(/\s+/);return tokens.length<2?target[j].key.includes(run):tokens.slice(1).some((word,k)=>target[j].key.toLowerCase().includes(tokens[k]+' '+word));}))return true;
   }
  }return false;
 }
 return pairs.flatMap((p,k)=>kept.has(k)&&!crossed(p)?[]:[{right:base[p.i],left:target[p.j]}]);
}
function compare(left,right,options={}){
 const {leftText=left.text??'',rightText=right.text??'',leftRanges=[{start:0,end:leftText.length}],rightRanges=[{start:0,end:rightText.length}],ignoreFormatting=true,ignoreNumbering=true}=options;
 const key=[Boolean(options.leftRanges&&options.rightRanges),left.id,right.id,left.bilingualGroup,right.bilingualGroup,left.source?.type,right.source?.type,left.parseStatus,right.parseStatus,left.textReady,right.textReady,left.coverageComplete,right.coverageComplete,hash(leftText),hash(rightText),JSON.stringify(leftRanges),JSON.stringify(rightRanges),ignoreFormatting,ignoreNumbering].join('|');if(compareCache.has(key))return compareCache.get(key);
 const out={count:0,degraded:false,leftAnnotations:[],rightAnnotations:[],groups:[],uncertain:[],technical:[],positions:[]};
 function finish(){out.count=out.groups.length;compareCache.set(key,out);if(compareCache.size>24)compareCache.delete(compareCache.keys().next().value);return out;}
 const states=new Set();const warn=message=>states.add(message);
 if([left,right].some(d=>typeof d.text!=='string'||d.textReady===false||d.coverageComplete===false||/failed|partial|incomplete/i.test(d.parseStatus||''))){out.technical.push('正文解析未完成，未生成已确认统计。');return finish();}
 if(leftText===rightText&&JSON.stringify(leftRanges)===JSON.stringify(rightRanges)){
  if(bracketIndex(left,leftText).invalid.some(i=>leftRanges.some(r=>i>=r.start&&i<r.end)))out.technical.push('该处方括号尚未完成配对，未纳入已确认统计。');
  return finish();
 }
 const limited=d=>d.source?.type==='local'||['inc1-glossary','inc1-elements','unea-5-14','inc2-options'].includes(d.bilingualGroup);
 const full=(rs,text)=>rs.length===1&&rs[0].start===0&&rs[0].end===text.length;
 if(left.id!==right.id&&(left.bilingualGroup!==right.bilingualGroup||!left.bilingualGroup)&&(limited(left)||limited(right))&&!(options.leftRanges&&options.rightRanges)&&(full(leftRanges,leftText)||full(rightRanges,rightText))){out.technical.push('文件用途或覆盖范围未经确认，请选择两侧对应条款后比较。');return finish();}
 const rowsL=bodyUnits(left,leftText,leftRanges),rowsR=bodyUnits(right,rightText,rightRanges);
 out.positions=reorderedUnits(rowsR,rowsL);
 // Check the full original for a unique verbatim paragraph outside the scope.
 // It is a location record, and must not become an in-scope addition/deletion.
 function movedOutside(sourceRows,peerRows,peerText,peerDoc,ranges,side){
  if(ranges.length===1&&ranges[0].start===0&&ranges[0].end===peerText.length)return;
  const indexed=new Map(),here=new Set(peerRows.map(r=>r.key)),seen=new Set(),duplicates=new Set();
  for(const r of bodyUnits(peerDoc,peerText,[{start:0,end:peerText.length}]))indexed.set(r.key,indexed.has(r.key)?null:r);
  for(const r of sourceRows){if(seen.has(r.key))duplicates.add(r.key);seen.add(r.key);}
  for(const row of sourceRows){if(duplicates.has(row.key)||here.has(row.key)||!/[\p{L}\p{N}]/u.test(row.key))continue;
   const other=indexed.get(row.key);if(!other||ranges.some(r=>r.start<other.end&&other.start<r.end))continue;
   out.positions.push(side==='left'?{left:row,right:other}:{right:row,left:other});
  }
 }
 movedOutside(rowsL,rowsR,rightText,right,rightRanges,'left');
 movedOutside(rowsR,rowsL,leftText,left,leftRanges,'right');
 function side(doc,text,ranges,peer,name){
  const tree=bracketIndex(doc,text),moved=out.positions.map(p=>p[name]);
  const active=remainingRanges(ranges,moved.sort((a,b)=>a.start-b.start));
  const p=projectRanges(text,active,ignoreFormatting,peer,doc,ignoreNumbering,tree.markers);
  p.name=name;p.raw=text;p.trimSpaces=ignoreFormatting;p.ranges=active;p.tree=tree;
  p.pairs=[];p.bad=[];
  const selected=i=>active.some(r=>i>=r.start&&i<r.end);
  for(const invalid of tree.invalid)if(selected(invalid))p.bad.push(invalid);
  for(const pair of tree.pairs){const first=active.find(r=>pair.open>=r.start&&pair.open<r.end);
   if(!first||pair.close>=first.end){
    if(first||selected(pair.close)||active.some(r=>pair.open<r.start&&pair.close>=r.end))warn('方括号跨越所选范围，未计入该处标记变化。');
    continue;
   }
   let from=lowerBound(p.starts,pair.open+1),to=lowerBound(p.starts,pair.close);
   while(from<to&&/\s/.test(p.text[from]))from++;while(to>from&&/\s/.test(p.text[to-1]))to--;
   p.pairs.push({...pair,from,to,markers:[{start:pair.open,end:pair.open+1},{start:pair.close,end:pair.close+1}]});
  }
  if(p.bad.length)warn('该处方括号尚未完成配对，未纳入已确认统计。');
  for(const r of p.uncertain)out.uncertain.push({...r,side:name});
  return p;
 }
 const a=side(right,rightText,rightRanges,leftText,'right'),b=side(left,leftText,leftRanges,rightText,'left');
 const diff=W.diff(a.text,b.text);
 if(diff.degraded){out.degraded=true;out.technical=[...states,'所选范围内有片段无法可靠对齐，请缩小到对应条款。'];return finish();}
 if(out.uncertain.length)warn('未能核实的跨行断词未纳入统计。');
 const map=new Int32Array(a.text.length).fill(-1),reverseMap=new Int32Array(b.text.length).fill(-1),events=[];
 const at=(p,i)=>p.starts[i]??p.ends.at(-1)??p.ranges[0]?.start??0;
 let x=0,y=0;
 for(const seg of diff.segments){const len=seg.text.length;if(seg.type==='equal'){for(let i=0;i<len;i++){map[x+i]=y+i;reverseMap[y+i]=x+i;}x+=len;y+=len;continue;}
  let ev=events[seg.change];if(!ev){ev={leftRanges:[],rightRanges:[],leftAnchor:at(b,y),rightAnchor:at(a,x),lx:y,rx:x,le:y,re:x};events.push(ev);}
  if(seg.type==='insert'){ev.leftRanges=exactPieces(b,y,y+len,leftText);y+=len;ev.le=y;}
  else{ev.rightRanges=exactPieces(a,x,x+len,rightText);x+=len;ev.re=x;}
 }
 function span(p,node){return p.raw.slice(node.open+1,node.close);}
 function inside(p,node,ev){const from=p===a?ev.rx:ev.lx,to=p===a?ev.re:ev.le;return from<to&&node.from>=from&&node.to<=to&&node.to>node.from;}
 function appendPair(old,next){
  // An unclosed counterpart cannot prove a wrapper was added or removed.
  if(a.bad.length||b.bad.length)return;
  const pair=old||next,proj=old?a:b,kind=old?(next?'replace':'delete'):'add';
  const same=old&&next,shape=pair.depth?'内层':pair.children?'外层':'';
  const description=same?'表述替换：方括号范围由'+brief(span(a,old),12)+'改为'+brief(span(b,next),12):
   kindLabel[kind]+shape+'方括号，'+(pair.children?'内层方括号保留':pair.depth?'外层方括号保留':(kind==='delete'?'保留':'包围')+brief(span(proj,pair),22));
  const peerIndex=proj===a?map[pair.from]:reverseMap[pair.from];
  const peer=peerIndex>=0?at(proj===a?b:a,peerIndex):null;
  events.push({leftRanges:next?.markers||[],rightRanges:old?.markers||[],leftAnchor:next?.open??peer??at(b,0),rightAnchor:old?.open??peer??at(a,0),description});
 }
 // A bracket entirely contained in a removed/replaced fragment belongs to that
 // fragment. A retained word inside it instead serves as a correspondence anchor.
 function absorb(p,nodes){
  return nodes.filter(node=>{const ev=events.find(e=>inside(p,node,e));if(!ev)return true;
   const peer=p===a?b:a;
   const peerNodes=peer.pairs.filter(other=>inside(peer,other,ev));
   // If both full expressions keep a wrapper at this depth, only their
   // contents changed. Include delimiters in the record only on the side
   // where the corresponding wrapper is actually absent.
   const retained=peerNodes.length===1&&peerNodes[0].depth===node.depth&&
    node.from===(p===a?ev.rx:ev.lx)&&node.to===(p===a?ev.re:ev.le)&&
    peerNodes[0].from===(peer===a?ev.rx:ev.lx)&&peerNodes[0].to===(peer===a?ev.re:ev.le);
   if(!retained)ev[p.name+'Ranges'].push(...node.markers);return false;});
 }
 const old=absorb(a,a.pairs),next=absorb(b,b.pairs);
 const paired=new Set(),used=new Set();
 function bounds(o){let first=-1,last=-1;for(let i=o.from;i<o.to;i++)if(map[i]>=0&&!/\s/.test(a.text[i])){if(first<0)first=map[i];last=map[i];}
  return {first,last};}
 const mapped=old.map(bounds);
 // Edits inside retained delimiters are text edits, including changes at an
 // edge. A surviving character moving across a delimiter is a scope change.
 function sameEnvelope(o,n,m){
  if(m.first<0||m.first<n.from||m.last>=n.to)return false;
  for(let j=n.from;j<n.to;j++){const i=reverseMap[j];if(i>=0&&!/\s/.test(b.text[j])&&(i<o.from||i>=o.to))return false;}
  return true;
 }
 for(const [i,o]of old.entries()){
  const {first,last}=mapped[i],j=next.findIndex((n,j)=>!used.has(j)&&sameEnvelope(o,n,{first,last}));
  if(j>=0){paired.add(i);used.add(j);}
 }
 const overlaps=(m,n)=>m.first>=0&&m.first<n.to&&m.last>=n.from;
 const remaining=old.map((o,i)=>({o,i})).filter(({i})=>!paired.has(i));
 const available=next.map((n,j)=>({n,j})).filter(({j})=>!used.has(j));
 if(remaining.length===1&&available.length===1&&a.text===b.text){
  const o=remaining[0].o,{n,j}=available[0];
  const row=unitAt(rowsR,o.open),other=unitAt(rowsL,n.open);
  // Unique relocated coverage in the same otherwise unchanged expression.
  if(row&&other&&unitAt(rowsR,at(a,n.from))===row&&unitAt(rowsL,at(b,o.from))===other){appendPair(o,n);used.add(j);remaining.length=0;}
 }
 for(const {o,i}of remaining){const choices=next.map((n,j)=>({n,j})).filter(({n,j})=>!used.has(j)&&overlaps(mapped[i],n));
  if(choices.length===1&&remaining.filter(({i:k})=>overlaps(mapped[k],choices[0].n)).length===1){used.add(choices[0].j);appendPair(o,choices[0].n);}
  else if(choices.length){warn('部分方括号的覆盖范围无法唯一对应，未纳入统计。');choices.forEach(({j})=>used.add(j));}
  else appendPair(o,null);
 }
 next.forEach((n,j)=>{if(!used.has(j))appendPair(null,n);});
 function merge(list){const spans=[];for(const r of list.slice().sort((a,b)=>a.start-b.start)){const last=spans.at(-1);if(last&&r.start<=last.end)last.end=Math.max(last.end,r.end);else spans.push({...r});}return spans;}
 function record(ev){
  for(const p of [a,b]){const side=p.name,ranges=merge(ev[side+'Ranges']);ev[side+'Ranges']=ranges;
   if(ranges.some(r=>p.uncertain.some(u=>u.start<r.end&&r.start<u.end)||p.bad.some(i=>i>=r.start&&i<r.end)))return;
   ev[side+'Start']=ranges[0]?.start??ev[side+'Anchor'];ev[side+'End']=ranges.at(-1)?.end??ev[side+'Anchor'];
  }
  const pieces=(p)=>ev[p.name+'Ranges'].map(r=>p.raw.slice(r.start,r.end));
  const added=pieces(b),deleted=pieces(a);ev.inserted=added.join('');ev.deleted=deleted.join('');
  ev.kind=classifyChange(ev.inserted,ev.deleted);
  if(!ev.kind&&!ignoreFormatting)ev.kind=added.length?(deleted.length?'replace':'add'):(deleted.length?'delete':null);
  if(!ev.kind)return;
  const quote=parts=>parts.slice(0,2).map(s=>brief(s,ev.kind==='replace'?15:24)).join('、')+(parts.length>2?'…':'');
  ev.description||=kindLabel[ev.kind]+(ev.kind==='replace'?quote(deleted)+' → '+quote(added):quote(added.length?added:deleted));
  ev.change=out.groups.length;out.groups.push(ev);
  for(const p of [a,b])for(const r of ev[p.name+'Ranges'])out[p.name+'Annotations'].push({...r,type:p===b?'insert':'delete',change:ev.change});
 }
 const option=/^(?:Option|Alternative|Alt\.?|案文方案|备选方案)\s*([A-Z0-9一二三四五六七八九十]+)/i;
 const similarityCache=new Map();
 function sameExpression(lu,ru){
  if(!lu||!ru)return false;
  const key=lu.start+':'+ru.start;if(similarityCache.has(key))return similarityCache.get(key);
  const terms=s=>new Set((s.toLowerCase().match(/[a-z0-9]+|\p{Script=Han}{2}/gu)||[]));
  const l=terms(lu.key),r=terms(ru.key),shared=[...l].filter(x=>r.has(x)).length;
  // A single selected expression (e.g. shall → should) is itself an anchor.
  const short=rowsL.length===1&&rowsR.length===1&&lu.key.length<=35&&ru.key.length<=35;
  const ok=short||shared/Math.max(1,Math.min(l.size,r.size))>=.3;
  similarityCache.set(key,ok);return ok;
 }
 function unitAt(rows,offset){let lo=0,hi=rows.length;while(lo<hi){const mid=(lo+hi)>>>1;if(rows[mid].end<=offset)lo=mid+1;else hi=mid;}return rows[lo];}
 for(const ev of events){
  const l=ev.leftRanges[0],r=ev.rightRanges[0];
  if(!ev.description&&l&&r){
   const lu=unitAt(rowsL,l.start),ru=unitAt(rowsR,r.start),ol=lu?.key.match(option)?.[1],or=ru?.key.match(option)?.[1];
   const across=lu&&ev.leftRanges.at(-1).end>lu.end||ru&&ev.rightRanges.at(-1).end>ru.end;
   const renumberOption=ol&&or&&ol!==or&&lu.key.replace(option,'')===ru.key.replace(option,'');
   if(!across&&ol===or&&!sameExpression(lu,ru)){
    if(lu?.label&&ru?.label&&lu.label!==ru.label){record({...ev,leftRanges:[]});record({...ev,rightRanges:[]});continue;}
    warn('部分表述缺少可靠的对应位置，未纳入统计。');continue;
   }
   if(across||(ol!==or&&!renumberOption)){record({...ev,leftRanges:[]});record({...ev,rightRanges:[]});continue;}
  }
  record(ev);
 }
 out.technical=[...states];return finish();
}
function paragraph(text,at,source,key){let blocks=blockCache.get(key);
 if(!blocks){
  const projected=L.project(text,source).blocks,sections=structure(source,text).entries;
  blocks=projected.map(block=>{const article=sections.find(a=>block.rawStart>=a.start&&block.rawStart<a.rangeEnd);if(!article)return block;
   const explicit=[...text.slice(article.end,article.rangeEnd).matchAll(/^[ \t]*(\d{1,3})[.．](?!\d)[ \t]*/gm)].map(m=>({start:article.end+m.index+m[0].length-m[0].trimStart().length,number:m[1]}));
   const automatic=listLabels(source,text).filter(x=>x.format==='decimal'&&x.start>=article.end&&x.start<article.rangeEnd).map(x=>({start:x.start,number:x.label.match(/\d+/)?.[0]}));
   const items=[...explicit,...automatic].sort((a,b)=>a.start-b.start),current=items.filter(x=>x.start<=block.rawStart).at(-1);if(!current)return block;const next=items.find(x=>x.start>current.start),end=next?.start||article.rangeEnd;
   return {rawStart:current.start,rawEnd:end,text:text.slice(current.start,end),paragraphNumber:current.number};
  });
  blockCache.set(key,blocks);if(blockCache.size>12)blockCache.delete(blockCache.keys().next().value);
 }
 return blocks.find(x=>at>=x.rawStart&&at<x.rawEnd)||blocks.find(x=>x.rawStart>=at)||blocks.at(-1)||{rawStart:0,rawEnd:0,text:''};
}
function pageAt(doc,start,end,pages){if(pages?.__hashes?.[doc.id]&&pages.__hashes[doc.id]!==doc.textSha256)return null;const ranges=pages?.[doc.id];if(!ranges)return null;const first=ranges.find(p=>start>=p.start&&start<p.end),last=ranges.find(p=>Math.max(start,end-1)>=p.start&&Math.max(start,end-1)<p.end);return first&&last?{start:first.page,end:last.page}:null;}
function summaries(result,left,right,{leftText=left.text,rightText=right.text,leftArticle=null,leftArticles=[],rightArticles=[],pages={}}={}){
 const pair=hash(left.id+'|'+right.id+'|'+hash(leftText)+'|'+hash(rightText));
 const blockKeys={left:left.id+':'+hash(leftText),right:right.id+':'+hash(rightText)};
 const sections={left:leftArticles.length?leftArticles:structure(left,leftText).entries,right:rightArticles.length?rightArticles:structure(right,rightText).entries};
 return result.groups.map(g=>{
  const ev={evidenceId:'ev-'+pair.replace(':','-')+'-'+g.leftStart+'-'+g.rightStart+'-'+g.kind+'-'+g.change,
   kind:g.kind,description:g.description,changeType:[kindLabel[g.kind]],changes:[g.change],operations:[]};
  for(const [side,doc,text] of [['left',left,leftText],['right',right,rightText]]){
   const ranges=g[side+'Ranges'],start=g[side+'Start'],end=g[side+'End'],block=paragraph(text,start,doc,blockKeys[side]);
   const loc={start:Math.min(start,block.rawStart),end:Math.max(end,block.rawEnd),paragraphNumber:block.paragraphNumber||null,paragraphId:'text:'+block.rawStart,page:doc.text===text?pageAt(doc,start,end,pages):null};
   ev[side+'DocumentId']=doc.id;ev[side+'Ranges']=ranges;ev[side+'ArticleId']=sections[side].find(a=>start>=a.start&&start<a.rangeEnd)?.articleId||(side==='left'?leftArticle?.articleId:null);
   ev[side+'Location']=loc;ev[side+'Text']=text.slice(loc.start,loc.end);ev[side+'Page']=loc.page;ev[side+'ParagraphId']=loc.paragraphId;
  }
  for(let i=0;i<Math.max(ev.leftRanges.length,ev.rightRanges.length);i++){const l=ev.leftRanges[i],r=ev.rightRanges[i];ev.operations.push({inserted:l?leftText.slice(l.start,l.end):'',deleted:r?rightText.slice(r.start,r.end):'',changes:[g.change]});}
  ev.verificationStatus=ev.leftPage&&ev.rightPage?'page-mapped':'text-verified-pages-incomplete';return ev;
 });
}
// Translation and original must belong to the very same edition before comparing versions.
function bilingualKey(section) {
 const title=C.numericTitle(section.title),context=C.numericTitle(section.context||'');
 const part=context.match(/^(?:Part\s+(\d+)\b|第(\d+)(?:部分|编))/i);
 if(/^(?:第\d+条|ARTICLE \d+)\s*·\s*(?:正本|真实文本|作准文本|AUTHENTIC TEXTS)$/i.test(title))return 'final:authentic-texts';
 if(/^(?:第\d+条|ARTICLE \d+)\s*·\s*(?:保存人|存放国|DEPOSITARY)$/i.test(title))return 'final:depositary';
 if(section.parallelKey)return 'pair:'+section.parallelKey;
 if(/^(?:placeholder:\s*scope|占位符[：:]\s*适用范围)$/i.test(title))return 'placeholder:scope';
 const number=section.displayNumber||articleLabel(title);
 if(number&&(section.displayNumber||section.number))return 'article:'+(part?.[1]||part?.[2]||'')+':'+String(number).toLowerCase().replace(/\s/g,'').replace(/之[2二]/,'bis').replace(/之[3三]/,'ter');
 if(/^(?:placeholder:\s*annex|占位符[：:]\s*附件)$/i.test(title))return 'placeholder:annex';
 const standalone=title.match(/^(?:Part\s+(\d+)|第(\d+)(?:编|部分))$/i);
 if(standalone)return 'part:'+(standalone[1]||standalone[2]);
 if(/possible annexes|proposed annex|indicative list/i.test(context+' '+title)||/可能附件|拟议附件/.test(title)){
  const prefix=title.match(/^([1-4])[.．]/);if(prefix)return 'proposed-annex:'+prefix[1];
 }
 return null;
}
function parallelSection(from,to,entry){
 if(!entry||!from.bilingualGroup||from.bilingualGroup!==to.bilingualGroup)return null;
 if(from.id===to.id)return entry;
 const key=bilingualKey(entry);if(!key)return null;
 const matches=d=>structure(d).entries.filter(s=>bilingualKey(s)===key);
 const dest=matches(to);
 return dest.length===1&&matches(from).length===1?dest[0]:null;
}
function englishEdition(docs,doc){
 const matches=docs.filter(d=>d.language==='en'&&d.bundledSource&&doc.bilingualGroup&&d.bilingualGroup===doc.bilingualGroup);
 return matches.length===1&&typeof matches[0].text==='string'?matches[0]:null;
}
// A structural link locates a Chinese paragraph. It does not establish which Chinese words changed.
const bilingualUnits=new WeakMap(),sourceBracketCache=new WeakMap();
function sourceBrackets(doc){
 if(!sourceBracketCache.has(doc))sourceBracketCache.set(doc,bracketIndex(doc,doc.text).pairs);
 return sourceBracketCache.get(doc);
}
function parallelUnits(doc){
 if(bilingualUnits.has(doc))return bilingualUnits.get(doc);
 const entries=structure(doc).entries,blocks=L.project(doc.text,doc).blocks,labels=new Map(listLabels(doc).map(x=>[x.start,x.label]));
 const units=[],byKey=new Map();let i=0,parent=null,section=null,option='';
 for(const block of blocks){
  while(i+1<entries.length&&entries[i+1].start<=block.rawStart)i++;
  const a=entries[i];if(!a||block.rawStart<a.start||block.rawStart>=a.rangeEnd)continue;
  if(section!==a){parent=null;section=a;option='';}
  const id=bilingualKey(a);if(!id)continue;
  const marker=labels.get(block.rawStart)||block.text;
  const numbered=marker.match(/^\s*\[?\s*(\d+)[.．、](?!\d)/),letter=marker.match(/^\s*\[?\s*(?:\(([a-z])\)|([a-z])[.)])/i);
  let key;
  if(block.kind==='option'){
   parent=null;
   const n=block.text.match(/^\s*\[?\s*(?:Option|案文方案|备选案文方案|备选方案|方案)\s*([0-9]+)(?![0-9])/i);
   option=n?'option'+n[1]+'/':'';
   if(!n)continue;
   key='label';
  }else if(block.rawStart===a.start)key='heading';
  else if(numbered){parent=numbered[1];key='p'+parent;}
  else if(letter&&parent)key='p'+parent+':'+(letter[1]||letter[2]).toLowerCase();
  else if(block.kind==='paragraph'&&!parent)key='body';
  else continue;
  const unit={start:block.rawStart,end:block.rawEnd,key:id+'/'+option+key};
  units.push(unit);byKey.set(unit.key,byKey.has(unit.key)?null:unit);
 }
 const result={units,ends:units.map(u=>u.end),byKey};bilingualUnits.set(doc,result);return result;
}
// Phrases are anchors within a verified bilingual paragraph, not substitutions in the text.
const translations=new Map(Object.entries({
 'shall':['须','应当','应'], 'should':['应','宜','应当'], 'may':['可以','可'], 'must':['必须','须'],
 '[should][shall]':['[应][须]','[应当][须]','[宜][应]'], 'shall not':['不得','不应'], 'not':['不','不得'],
 'manage':['管理'], 'reduce':['减少','降低'], 'scientific':['科学'], 'human health or':['人类健康或'], 'human health and':['人类健康和'], 'the environment':['环境'],
 'unacceptable':['不可接受的','不可接受'],'n unacceptable':['不可接受的','不可接受'],
 'the conference of the parties':['缔约方大会'], 'a subsidiary body':['一个附属机构','附属机构'],
 'technical':['技术'], 'and information':['与信息','和信息','及信息'],
 'primary forms':['初级形态','初级形式'], 'monomers':['单体'],
 'levels of':['水平'], 'levels':['水平'], 'monomers and':['单体和'], 'national security':['国家安全'],
 'standalone article':['独立条款','独立的条款'], 'operative':['执行'], 'negative':['排除性'], 'list':['清单'],
 'combination':['组合'], 'hydrocarbons':['碳氢化合物'], 'applies':['适用'], 'the convention does not apply':['本公约不适用'],
 'any actions':['任何行动'], 'measures':['措施'], 'party':['缔约方'], 'preclude':['妨碍'], 'taking':['采取'],
 'plastic polymers':['塑料聚合物'], 'derivatives':['衍生物'], 'production':['生产'], 'scope':['适用范围','范围'],
 'life cycle of plastics':['塑料全生命周期','塑料的整个生命周期','塑料整个生命周期'],
 'under':['规定的','项下'], 'under this article':['本条规定的','本条项下'],
 'as appropriate':['酌情','视情况'], 'financial resources':['财政资源','资金资源'], 'technology transfer':['技术转让'],
 'plastic products':['塑料制品','塑料产品'], 'plastic waste':['塑料废弃物','塑料废物'], 'plastic pollution':['塑料污染'],
 'human health':['人类健康'], 'global':['全球'], 'reporting':['报告'], 'report':['报告'], 'assessment':['评估'],
 'technical assistance':['技术援助'], 'capacity-building':['能力建设'], 'shall report':['应报告','应当报告'],
 'to address the most problematic plastic products':['应对问题最突出的塑料制品'],
 '[a subsidiary body':['[一个附属机构','[附属机构'], '[to be established by the conference of the parties at its first meeting, in accordance with article 19]]':['[由缔约方大会在其第一次会议上根据第19条设立]]'],
 'in the implementation of the measures to be taken to implement this article':['在实施为实施本条'],
 'to be taken to implement':['为实施'], 'placeholder':['占位符','占位文本']
}));
const unitTextCache=new WeakMap();
function unitText(doc,unit){
 let data=unitTextCache.get(unit);if(data)return data;
 const raw=doc.text.slice(unit.start,unit.end),norm=compactZh(raw),coords=[];
 for(let i=0;i<raw.length;i++)if(!/\s/u.test(raw[i]))coords.push(unit.start+i);
 data={raw,norm,coords};unitTextCache.set(unit,data);return data;
}
const compactZh=s=>s.replace(/\s/gu,'').replace(/［/g,'[').replace(/］/g,']');
const sourcePhrase=s=>s.toLowerCase().replace(/\s+/g,' ').replace(/^\s*[,;:.]\s*|\s*[,;:.]\s*$/g,'').trim();
function equivalentPhrases(en){
 const key=sourcePhrase(en);
 return translations.get(key)||(/^(?:\d+(?:\.\d+)?%?|[A-Z][A-Z0-9-]+)$/.test(en.trim())?[en.trim()]:[]);
}
function unitAtPosition(index,at){
 let lo=0,hi=index.units.length;
 while(lo<hi){const mid=(lo+hi)>>>1;if(index.units[mid].end<=at)lo=mid+1;else hi=mid;}
 const unit=index.units[lo];
 return unit&&unit.start<=at&&index.byKey.get(unit.key)===unit?unit:null;
}
function unitContent(doc,unit){
 const raw=doc.text.slice(unit.start,unit.end);
 const prefix=raw.match(/^\s*(?:\d+[.．、](?!\d)|\([a-z]\)|[a-z][.)])?\s*/i)[0].length;
 return {start:unit.start+prefix,end:unit.start+raw.trimEnd().length};
}
// An unfamiliar replacement can still be located when the unchanged English
// phrases on both sides also fence one unique expression in both translations.
function enclosedReplacement(source,unit,span,translation,zh,peerSource,peerEn,peerSpan,peerTranslation,peer){
 if(!peer||!peerEn||!peerSpan||peerSpan.start<peerEn.start||peerSpan.end>peerEn.end)return null;
 const tokens=s=>s.toLowerCase().match(/[a-z]+(?:-[a-z]+)*|\d+/g)||[];
 function anchors(before){
  const words=(doc,u,r)=>tokens(before?doc.text.slice(u.start,r.start).slice(-110):doc.text.slice(r.end,u.end).slice(0,110));
  const a=words(source,unit,span),b=words(peerSource,peerEn,peerSpan);
  for(let n=Math.min(a.length,b.length,5);n>0;n--){
   const phrase=list=>(before?list.slice(-n):list.slice(0,n)).join(' ');
   if(phrase(a)!==phrase(b))continue;
   const matches=equivalentPhrases(phrase(a));if(matches.length)return matches;
  }
  return [];
 }
 const prefix=anchors(true),suffix=anchors(false);
 if(!prefix.length||!suffix.length)return null;
 function between(text){
  const hits=new Map();
  for(const left of prefix)for(const right of suffix){
   const i=text.indexOf(left),j=text.indexOf(right);
   if(i<0||j<=i+left.length||text.indexOf(left,i+1)>=0||text.indexOf(right,j+1)>=0)continue;
   const start=i+left.length,fragment=text.slice(start,j);
   if(fragment.length<=20&&!/[。！？；：，、,.!?;:［］\[\]]/.test(fragment))hits.set(fragment,[start,j]);
  }
  return hits.size===1?[...hits.values()][0]:null;
 }
 const a=unitText(translation,zh).norm,b=unitText(peerTranslation,peer).norm;
 const x=between(a),y=between(b);if(!x||!y||a.slice(...x)===b.slice(...y))return null;
 return x;
}
function translatedMarks(group,side,source,translation,peerSource,peerTranslation){
 const origin=parallelUnits(source),dest=parallelUnits(translation),out=[],ranges=group[side+'Ranges'];
 const peerSide=side==='left'?'right':'left',peerOffset=group[peerSide+'Start'];
 const peerEn=unitAtPosition(parallelUnits(peerSource),peerOffset);
 const peer=peerEn&&parallelUnits(peerTranslation).byKey.get(peerEn.key);
 const peerText=peer?unitText(peerTranslation,peer).norm:'';
 const visited=new Set();
 let resolved=0;
 for(const span of ranges){
  const unit=unitAtPosition(origin,span.start),zh=unit&&dest.byKey.get(unit.key);
  // A single English edit can contain several complete numbered provisions.
  // Translate only whole, uniquely paired units. Exclude labels and do not
  // extend a mark to surrounding Chinese paragraphs at partial endpoints.
  if(!zh||span.end>unit.end){
   let covered=0;
   for(let i=lowerBound(origin.ends,span.start+1);i<origin.units.length;i++){
    const en=origin.units[i];if(en.start>=span.end)break;
    const body=unitContent(source,en);
    if(span.start>body.start||span.end<body.end||body.end<=body.start)continue;
    if(!/\/p\d+(?::[a-z])?$/.test(en.key)||origin.byKey.get(en.key)!==en)continue;
    const target=dest.byKey.get(en.key);if(!target)continue;
    const range=unitContent(translation,target);if(range.end<=range.start)continue;
    const peerKey=peerEn&&peerEn.key.split('/')[0]+en.key.slice(en.key.indexOf('/'));
    const other=peerKey&&parallelUnits(peerTranslation).byKey.get(peerKey);
    if(other&&unitText(peerTranslation,other).norm===unitText(translation,target).norm)continue;
    out.push(range);covered+=body.end-body.start;
   }
   if(covered===span.end-span.start)resolved++;
   continue;
  }
  const raw=source.text.slice(span.start,span.end);
  const {raw:chinese,norm,coords}=unitText(translation,zh);
  if(peer&&norm===peerText)continue;
  function mark(a,b){out.push({start:coords[a],end:coords[b-1]+1});resolved++;}
  function unique(terms){
   const hits=new Map();
   for(const term of terms){
    const p=norm.indexOf(term);if(p<0||norm.indexOf(term,p+1)>=0)continue;
    if(/^[a-z0-9]/i.test(term)&&/[a-z0-9]/i.test(norm[p-1]||''))continue;
    if(/[a-z0-9]$/i.test(term)&&/[a-z0-9]/i.test(norm[p+term.length]||''))continue;
    if(term==='应'&&(/[反响供感适呼对]/.test(norm[p-1]||'')||/[付答对急用变]/.test(norm[p+1]||'')))continue;
    hits.set(p+':'+term.length,[p,p+term.length]);
   }
   const list=[...hits.values()].filter(([a,b],i,all)=>!all.some(([c,d],j)=>j!==i&&c<=a&&d>=b));
   return list.length===1?list[0]:null;
  }
  // Pair delimiters by the expression they surround. An ordinal alone is insufficient.
  if(/^[\[\]［］]$/.test(raw)){
   const pair=sourceBrackets(source).find(p=>p.open===span.start||p.close===span.start);
   if(!pair)continue;
   const terms=equivalentPhrases(source.text.slice(pair.open+1,pair.close));
   const cnPairs=sourceBrackets(translation).filter(p=>p.open>=zh.start&&p.close<zh.end);
   let candidates=cnPairs.filter(p=>terms.includes(compactZh(translation.text.slice(p.open+1,p.close))));
   // When the brackets enclose the entire numbered provision in both languages,
   // its verified paragraph number and endpoints identify the pair.
   const body=s=>s.replace(/^\s*(?:\d+[.．]|\([a-z]\))?\s*/i,'').trim();
   if(!candidates.length&&body(source.text.slice(unit.start,unit.end))===source.text.slice(pair.open,pair.close+1))
    candidates=cnPairs.filter(p=>body(chinese)===translation.text.slice(p.open,p.close+1));
   // A single pair enclosing the only expression of its kind in both versions
   // can also be identified by its unchanged Chinese context on the peer side.
   if(!candidates.length&&cnPairs.length===1&&peer&&peerEn){
    const ep=sourceBrackets(source).filter(p=>p.open>=unit.start&&p.close<unit.end);
    const cp=cnPairs[0],prev=compactZh(translation.text.slice(cp.open+1,cp.close));
    const sameReading=norm.replace(/[\[\]]/g,'')===peerText.replace(/[\[\]]/g,'');
    const peerPairs=sourceBrackets(peerSource).filter(p=>p.open>=peerEn.start&&p.close<peerEn.end);
    const peerChinesePairs=sourceBrackets(peerTranslation).filter(p=>p.open>=peer.start&&p.close<peer.end);
    if(ep.length===1&&sameReading&&peerPairs.length===peerChinesePairs.length&&peerText.replace(/[\[\]]/g,'').includes(prev))candidates=[cp];
   }
   // More than one pair can occur in a paragraph. If the prose in each
   // language is identical across editions, eliminate unchanged envelopes.
   if(!candidates.length&&peer&&peerEn){
    const plain=s=>s.replace(/[\[\]［］\s]/g,'').toLowerCase();
    const enBody=unitContent(source,unit),peerBody=unitContent(peerSource,peerEn);
    const current=source.text.slice(enBody.start,enBody.end),other=peerSource.text.slice(peerBody.start,peerBody.end);
    if(plain(current)===plain(other)&&plain(norm)===plain(peerText)){
     function changedPairs(doc,u,against,v){
      const signature=(d,b,p)=>[plain(d.text.slice(b.start,p.open)).length,plain(d.text.slice(b.start,p.close)).length,p.depth].join(':');
      const all=(d,b)=>sourceBrackets(d).filter(p=>p.open>=b.start&&p.close<b.end);
      const unchanged=new Set(all(against,v).map(p=>signature(against,v,p)));
      return all(doc,u).filter(p=>!unchanged.has(signature(doc,u,p)));
     }
     const changed=changedPairs(source,unit,peerSource,peerEn);
     const chinese=changedPairs(translation,zh,peerTranslation,peer);
     if(changed.length===1&&changed[0]===pair&&chinese.length===1)candidates=chinese;
    }
   }
   if(candidates.length!==1)continue;
   const cp=candidates[0],inner=compactZh(translation.text.slice(cp.open+1,cp.close));
   if(peerText.includes('['+inner+']'))continue;
   const offset=/^[\[［]$/.test(raw)?cp.open:cp.close;out.push({start:offset,end:offset+1});resolved++;continue;
  }
  if(raw.trim()===','){
   const before=source.text.slice(unit.start,span.start).match(/([a-z]+)[\s\[\]]*$/i);
   const after=source.text.slice(span.end,unit.end).match(/^[\s\[\]]*([a-z]+)/i);
   const terms=[];
   for(const a of equivalentPhrases(before?.[1]||''))for(const b of equivalentPhrases(after?.[1]||'')){
    for(const separator of ['、','，',','])for(const gap of ['','[',']'])terms.push(a+gap+separator+b);
   }
   const hit=unique(terms);
   if(hit&&peer&&!terms.some(t=>peerText.includes(t))){
    const pos=hit[0]+norm.slice(...hit).search(/[、，,]/);mark(pos,pos+1);
   }
   continue;
  }
  const wrapped=raw.startsWith('[')&&raw.endsWith(']');
  let terms=equivalentPhrases(raw);
  if(!terms.length&&wrapped)terms=equivalentPhrases(raw.slice(1,-1)).map(t=>'['+t+']');
  if(sourcePhrase(raw)==='as relevant'){
   terms=['视相关情况','在相关情况下'];
   // Chinese can place this qualifier before the list it modifies.
   if(/scientific,? technical and socio-economic assessment and information,\s*$/i.test(source.text.slice(unit.start,span.start))&&norm.includes('相关科学、技术和社会经济评估与信息'))terms.push('相关');
  }
  if(sourcePhrase(raw)==='and'&&/scientific/i.test(source.text.slice(span.end,span.end+16))&&/以及(?:相关)?科学/.test(norm)&&peer&&!/以及(?:相关)?科学/.test(peerText))terms=['以及'];
  const match=unique(terms);
  if(match){
   const literal=norm.slice(...match);
   // Reordered translations often repeat an unchanged word. For replacements,
   // a peer-side wrapper or a distinct mapped expression is checked below.
   if(peerText.includes(literal)&&group.kind!=='replace')continue;
   if(group.kind==='replace'&&peerText.includes(literal)&&!peerText.includes('['+literal+']')&&
    !equivalentPhrases(group[side==='left'?'deleted':'inserted']).some(t=>t!==literal&&peerText.includes(t)))continue;
   mark(...match);continue;
  }
  if(group.kind==='replace'&&ranges.length===1&&group[peerSide+'Ranges'].length===1&&/^[a-z]+(?:[ -][a-z]+){0,4}$/i.test(raw.trim())){
   const located=enclosedReplacement(source,unit,span,translation,zh,peerSource,peerEn,group[peerSide+'Ranges'][0],peerTranslation,peer);
   if(located){mark(...located);continue;}
  }
  const opposite=peerEn&&parallelUnits(peerSource).byKey.get(peerEn.key.split('/')[0]+unit.key.slice(unit.key.indexOf('/')));
  if(group.kind!=='replace'&&peerEn&&!opposite&&!visited.has(unit.key)&&/\/p\d+$/.test(unit.key)){
   const body=source.text.slice(unit.start,unit.end).replace(/^\s*\d+[.．]\s*/,'').trim();
   // Require the entire actual English sentence to be present in the deletion/addition evidence.
   const compact=t=>t.toLowerCase().replace(/\s+/g,'');
   const bodyKey=compact(body),parts=ranges.map(r=>compact(source.text.slice(r.start,r.end)));
   const removedSentence=parts.some((part,i)=>part.length>bodyKey.length/2&&bodyKey.startsWith(part)&&parts.some((tail,j)=>j!==i&&part+tail===bodyKey));
   if(removedSentence&&bodyKey.startsWith(compact(raw))){
    const a=norm.match(/^\d+[.．]/)?.[0].length||0;if(a<norm.length){mark(a,norm.length);visited.add(unit.key);continue;}
   }
  }
  const stripped=source.text.slice(unit.start,unit.end).replace(/^\s*(?:\d+[.．]|\([a-z]\))?\s*/i,'').trim();
  if(raw.trim()===stripped&&(!peer||!peerText.includes(norm.replace(/^\d+[.．]/,'')))){
   const start=norm.match(/^(?:\d+[.．]|\([a-z]\))/i)?.[0].length||0;
   if(start<norm.length)mark(start,norm.length);
  }
 }
 return {ranges:out,complete:resolved===ranges.length};
}

function compareOriginals(left,right,options={},english=null){
 if(!english)return compare(left,right,options);
 const result=compare(english.left,english.right,options);
 const projected={...result,englishIds:[english.left.id,english.right.id],basisRanges:{left:options.leftRanges,right:options.rightRanges},
  leftAnnotations:[],rightAnnotations:[],translated:[]};
 for(const group of result.groups){
  const a=translatedMarks(group,'left',english.left,left,english.right,right);
  const b=translatedMarks(group,'right',english.right,right,english.left,left);
  const snippet=(doc,ranges)=>ranges.map(r=>doc.text.slice(r.start,r.end)).join('…');
  const added=compactZh(snippet(left,a.ranges)),deleted=compactZh(snippet(right,b.ranges));
  if(added&&added===deleted&&!/方括号/.test(group.description))continue;
  if(!added&&!deleted)continue;
  const bracket=/^[\[\]［］…]+$/.test(added+deleted);
  function bracketText(doc,ranges){
   if(!ranges.length)return '';
   const first=ranges[0],last=ranges.at(-1);
   const pair=sourceBrackets(doc).find(p=>p.open===first.start&&p.close===last.start);
   return pair?brief(doc.text.slice(pair.open+1,pair.close).replace(/\s+/g,' '),28):'';
  }
  const oldScope=bracket?bracketText(right,b.ranges):'',newScope=bracket?bracketText(left,a.ranges):'';
  const description=bracket?(group.kind==='replace'?'调整方括号范围'+oldScope+' → '+newScope:
   group.kind==='delete'?'删除'+oldScope+'的方括号':'给'+newScope+'加方括号'):
   group.kind==='replace'&&added&&deleted?'表述替换'+brief(deleted,32)+' → '+brief(added,32):
   group.kind==='replace'?'表述替换（'+(added?'主案文':'参考案文')+'：'+brief(added||deleted,32)+'）':kindLabel[group.kind]+brief(added||deleted,40);
  projected.translated[group.change]={left:a.ranges,right:b.ranges,description,partial:!a.complete||!b.complete};
  for(const [side,marks,type] of [['left',a,'insert'],['right',b,'delete']])
   for(const range of marks.ranges)projected[side+'Annotations'].push({...range,type,change:group.change});
 }
 return projected;
}
const api={parallelSection,englishEdition,compareOriginals,changeKinds,classifyChange,structuralLabels,filterArticles,listLabels,hash,structure,search,expand,matchArticle,mapKey,normalize,compare,summaries,pageAt,titleKey,topicForTitle};if(typeof module!=='undefined')module.exports=api;root.PactResearch=api;
})(typeof window==='undefined'?globalThis:window);
