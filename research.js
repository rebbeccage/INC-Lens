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
function normalize(raw,ignore=true,peer='',positions=null){
 const starts=[],ends=[],out=[],uncertain=[];let i=0;
 while(i<raw.length){let m;
  if(ignore&&raw[i]==='\u200b'){i++;continue;}
  if(ignore&&(!i||!/[A-Za-z]/.test(raw[i-1])||positions&&positions[i]>positions[i-1]+1)&&(m=raw.slice(i).match(/^(exis\s+ting|i\s+dentified|paragraph\s+s|af\s+ter|i\s+nto|nineti\s+eth|und\s+er|compe\s+tence|Conv\s+ention|Co\s+nvention|w\s+aste|t\s+his|a\s+nd|g\s+uidelines|multilat\s+eral|nation\s+al|A\s+rticle|Confe\s+rence|Confere\s+nce)\b/))&&peer.includes(m[0].replace(/\s/g,''))){for(let j=0;j<m[0].length;j++)if(!/\s/.test(m[0][j])){out.push(m[0][j]);starts.push(i+j);ends.push(i+j+1);}i+=m[0].length;continue;}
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
  const p=raw.slice(bracket).match(/^(?:\d{1,3}(?:\.\d{1,3})*[.)、．](?!\d)|\((?:\d{1,3}|[a-z]|[ivxlcdm]{1,5})\)|(?:[a-z]|([a-z])\1)[.)])[ \t]*(?=[^\s\]])/);
  const sectionLabel=raw.match(/^[A-Z][.)][ \t]+/);
  if(sectionLabel&&block.heading)removed.push({start:block.rawStart,end:block.rawStart+sectionLabel[0].length,kind:'heading-label'});
  if(p&&raw.slice(bracket+p[0].length).trim())removed.push({start:block.rawStart+bracket,end:block.rawStart+bracket+p[0].length,kind:'paragraph-label'});
 }
 // Only page labels verified against the physical PDF page can be omitted.
 if(text===source.text&&sourcePages.__hashes?.[source.id]===source.textSha256){for(const page of sourcePages[source.id]||[]){const lines=[...text.slice(page.start,page.end).matchAll(/[^\n]+/g)].filter(m=>m[0].trim());for(const line of [lines[0],lines.at(-1)])if(line&&/^\s*\d{1,3}\s*$/.test(line[0])&&Number(line[0])===page.page)removed.push({start:page.start+line.index,end:page.start+line.index+line[0].length,kind:'page-label'});}}
 removed.sort((a,b)=>a.start-b.start||b.end-a.end);const merged=[];for(const r of removed){const last=merged.at(-1);if(last&&r.start<=last.end)last.end=Math.max(last.end,r.end);else merged.push({...r});}return merged;
}
function remainingRanges(ranges,omitted){const result=[];for(const range of ranges){let start=range.start;for(const r of omitted){if(r.end<=start||r.start>=range.end)continue;if(r.start>start)result.push({start,end:Math.min(r.start,range.end)});start=Math.max(start,r.end);}if(start<range.end)result.push({start,end:range.end});}return result;}
function projectRanges(text,ranges,ignore,peer,source,ignoreNumbering,extraOmissions=[]){
 const omitted=[...(ignoreNumbering?structuralLabels(text,source):[]),...extraOmissions].sort((a,b)=>a.start-b.start),out={text:'',starts:[],ends:[],uncertain:[],visibleRanges:remainingRanges(ranges,omitted)};
 for(const r of ranges){let value='',positions=[];for(const span of remainingRanges([r],omitted)){value+=text.slice(span.start,span.end);for(let i=span.start;i<span.end;i++)positions.push(i);}
  const p=normalize(value,ignore,peer,positions);p.starts=p.starts.map(n=>positions[n]??r.end);p.ends=p.ends.map(n=>positions[n-1]===undefined?r.end:positions[n-1]+1);p.uncertain=p.uncertain.map(x=>({start:positions[x.start],end:(positions[x.end-1]??r.end-1)+1}));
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
 // A space is not a correspondence between two unrelated English words.
 // Keep word boundaries as tokens and raw coordinates for the visible text.
 const lexical=ignoreFormatting&&left.language==='en'&&right.language==='en';
 function side(doc,text,ranges,peer,name){
  const tree=bracketIndex(doc,text),moved=out.positions.map(p=>p[name]);
  const active=remainingRanges(ranges,moved.sort((a,b)=>a.start-b.start));
  const p=projectRanges(text,active,ignoreFormatting,peer,doc,ignoreNumbering,tree.markers);
  p.name=name;p.raw=text;p.trimSpaces=ignoreFormatting;p.ranges=active;p.tree=tree;
  if(lexical){
   p.tokens=p.text.match(/[A-Za-z]+|[0-9]+|\S/gu)||[];
   let n=0;
   for(let i=0;i<p.text.length;i++)if(!/\s/u.test(p.text[i])){
    p.starts[n]=p.starts[i];p.ends[n++]=p.ends[i];
   }
   p.starts.length=p.ends.length=n;
   p.text=p.tokens.join('');
  }
  p.pairs=[];p.bad=[];
  const selected=i=>active.some(r=>i>=r.start&&i<r.end);
  for(const invalid of tree.invalid)if(selected(invalid))p.bad.push(invalid);
  for(const pair of tree.pairs){const first=active.find(r=>pair.open>=r.start&&pair.open<r.end);
   if(!first||pair.close>=first.end){
    if(ranges.some(r=>(pair.open>=r.start&&pair.open<r.end)!==(pair.close>=r.start&&pair.close<r.end)))warn('方括号跨越所选范围，未计入该处标记变化。');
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
 const diff=lexical?W.diffTokens(a.tokens,b.tokens):W.diff(a.text,b.text);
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
   // Removing bracket markers from the projection may fuse adjacent words.
   // Ignore equivalent, identically bracketed raw spans split only by spaces.
   if(lexical){
    const spelling=(text,spans)=>text.slice(spans[0].start,spans.at(-1).end).replace(/\s+/g,' ').replace(/\s*([\[\]［］])\s*/g,'$1');
    const old=spelling(rightText,ev.rightRanges);
    if(/[\[\]］［]/.test(old)&&spelling(leftText,ev.leftRanges)===old)continue;
   }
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
   kind:g.kind,description:result.translated?.[g.change]?.description||g.description,changeType:[kindLabel[g.kind]],changes:[g.change],operations:[]};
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
// The cover notes in these two editions divide a single preamble into
// unrelated PDF blocks. Use the bilingual opening formulas, without
// changing the displayed text or joining the printed footnotes to it.
function recitalBlocks(doc,blocks){
 if(!['inc4-revised-zero','inc5-compilation'].includes(doc.bilingualGroup))return blocks;
 const entry=structure(doc).entries.find(e=>isPreamble(e.title));if(!entry)return blocks;
 const head=/^[ \t]*\[*(The Parties|Noting|Recognizing|Reaffirming|Also noting|Recalling|Stressing|Underlining|Welcoming|Taking into|Considering|Have agreed|Emphasizing|Acknowledging|Affirming|In pursuant|In pursuance|Resolved|本文书|关切地注意|认识到|又认识到|重申|又重申|又注意到|回顾|强调|着重指出|欢迎|考虑到|承认|申明|根据本文|决心|注意到|兹商定)/gm;
 const body=doc.text.slice(entry.end,entry.rangeEnd);
 const starts=[...body.matchAll(head)].map(m=>entry.end+m.index+m[0].length-m[0].trimStart().length);
 if(starts.length<2||!/^(\[?The Parties|\[?本文书)/.test(doc.text.slice(starts[0]))||
    !/^(Have agreed|兹商定)/.test(doc.text.slice(starts.at(-1))))return blocks;
 const lines=starts.map((rawStart,i)=>{
  const text=doc.text.slice(rawStart,starts[i+1]??entry.rangeEnd).trimEnd();
  return {kind:'paragraph',text,rawStart,rawEnd:rawStart+text.length};
 });
 return [...blocks.filter(b=>b.rawStart<starts[0]),...lines,...blocks.filter(b=>b.rawStart>=entry.rangeEnd)];
}
// One PDF display block can contain a run of separately numbered DOCX alternatives.
function bilingualBlocks(doc){
 const blocks=recitalBlocks(doc,L.project(doc.text,doc).blocks);
 if(doc.language!=='zh-CN')return blocks;
 return blocks.flatMap(block=>{
  const s=doc.text.slice(block.rawStart,block.rawEnd);
  const offsets=[0,...Array.from(s.matchAll(/\n[ \t]*(?=\[?[a-z]{1,2}[ \t]+之[一二三四五六七八九十]+[ \t])/g),m=>m.index+m[0].length)];
  if(offsets.length===1)return block;
  return offsets.map((start,i)=>{
   const text=s.slice(start,offsets[i+1]).trimEnd();
   return {...block,text,rawStart:block.rawStart+start,rawEnd:block.rawStart+start+text.length};
  }).filter(b=>b.rawEnd>b.rawStart);
 });
}
function parallelUnits(doc){
 if(bilingualUnits.has(doc))return bilingualUnits.get(doc);
 const entries=structure(doc).entries,blocks=bilingualBlocks(doc),labels=new Map(listLabels(doc).map(x=>[x.start,x.label]));
 const units=[],byKey=new Map(),sections=new Map();let i=0,parent='',section=null,option='',division='',subIndex=0;
 for(const block of blocks){
  if(['metadata','contents','note-definition','part'].includes(block.kind))continue;
  while(i+1<entries.length&&entries[i+1].start<=block.rawStart)i++;
  const a=entries[i];
  if(a&&block.rawStart<a.start&&/^\[?\s*(?:The Parties to this Convention|本公约各?缔约方)[,，]/i.test(block.text)){
   const u={start:block.rawStart,end:block.rawEnd,section:'opening',key:'opening/body',role:'body',option:''};
   sections.set('opening',[u]);units.push(u);byKey.set(u.key,u);continue;
  }
  if(!a||block.rawStart<a.start||block.rawStart>=a.rangeEnd)continue;
  if(section!==a){parent='';section=a;option=division='';subIndex=0;}
  const id=bilingualKey(a)||(a.id==='text'?'unstructured':null);if(!id)continue;
  const marker=labels.get(block.rawStart)||block.text;
  const numbered=marker.match(/^\s*\[?\s*(\d+)[.．、](?!\d)/),letter=marker.match(/^\s*\[?\s*(?:\(([a-z]|[ivxlcdm]{2,5})\)|([a-z]{1,2})[.)])/i);
  // Compiled alternatives use "a bis", "dd bis" and "ee bis" where
  // the corresponding Chinese versions say "a 之二", "dd 之二", etc.
  const addition=marker.match(/^\s*\[?\s*([a-z]{1,2})\s+(?:之([一二三四五六七八九十]+)|(bis|ter|quater|quinquies|sexies|septies|octies))\s+/i);
  let key;
  if(block.rawStart===a.start&&a.end>a.start){key='heading';if(numbered&&block.kind==='numbered')parent=numbered[1];}
  else if(doc.bilingualGroup==='inc4-revised-zero'&&id.startsWith('article:2:')&&block.heading?.level===3){
   division='sub'+(++subIndex)+'/';option=parent='';key='heading';
  }else if(block.kind==='option'){
   parent='';
   const n=block.text.match(/^\s*\[?\s*(?:Option|案文方案|备选案文方案|备选方案|方案)\s*([0-9]+)(?![0-9])/i);
   option=n?'option'+n[1]+'/':'';
   key=n?'label':'alternative';
  }else if(numbered){parent=numbered[1];key='p'+parent;}
  else if(addition){
   const index=addition[2]?C.numberValue(addition[2]):['','','bis','ter','quater','quinquies','sexies','septies','octies'].indexOf(addition[3].toLowerCase());
   key='p'+parent+':'+addition[1].toLowerCase()+'+'+index;
  }else if(letter)key='p'+parent+':'+(letter[1]||letter[2]).toLowerCase();
  else key=parent?'p'+parent+'/continuation':'body';
  // Page boundaries can split a numbered paragraph inside a sentence.
  const prev=units.at(-1);
  if(key.endsWith('/continuation')&&prev?.section===id&&(prev.role==='p'+parent||prev.role.startsWith('p'+parent+':'))&&
    !/[。；：！？.;:!?\]］]$/.test(doc.text.slice(prev.start,prev.end).trimEnd())&&
    /^[\s\d]*$/.test(doc.text.slice(prev.end,block.rawStart))){
   prev.end=block.rawEnd;continue;
  }
  const unit={start:block.rawStart,end:block.rawEnd,key:id+'/'+division+option+key,section:id,role:key,option:division+option};
  if(!sections.has(id))sections.set(id,[]);
  sections.get(id).push(unit);
  units.push(unit);byKey.set(unit.key,byKey.has(unit.key)?null:unit);
 }
 const result={units,ends:units.map(u=>u.end),byKey,sections};bilingualUnits.set(doc,result);return result;
}
// Numbering is not always present in both file formats. Match unnumbered
// runs only between ordered, unique anchors of the SAME bilingual section.
const bilingualLinks=new WeakMap();
const recitalOpenings={
 The:'本文书',Noting:'注意到',Recognizing:'认识到',Reaffirming:'重申',Also:'又注意到',Recalling:'回顾',
 Stressing:'强调',Underlining:'着重指出',Welcoming:'欢迎',Taking:'考虑到',Considering:'考虑到',
 Have:'兹商定',Emphasizing:'强调',Acknowledging:'承认',Affirming:'申明',In:'根据本文',Resolved:'决心'
};
function editionLinks(source,translation){
 if(!bilingualLinks.has(source))bilingualLinks.set(source,new WeakMap());
 const cache=bilingualLinks.get(source);
 if(cache.has(translation))return cache.get(translation);
 const en=parallelUnits(source),zh=parallelUnits(translation),links=new Map();
 for(const [id,rows] of en.sections){
  const target=zh.sections.get(id);if(!target)continue;
  const indices=new Map(target.map((u,i)=>[u,i]));
  const anchors=[[-1,-1]];
  for(const [i,u] of rows.entries()){
   const other=zh.byKey.get(u.key);
   if(!other||en.byKey.get(u.key)!==u)continue;
   const j=indices.get(other),next=target[j+1];
   // A PDF page break can separate the text following the last sub-item.
   const continuation=next?.role===u.role.split(':')[0]+'/continuation'&&
    !en.byKey.has(next.key)&&!rows.some(r=>r.key===next.key)&&/:[a-z]+$/.test(u.role)&&
    /^[\s\d]*$/.test(translation.text.slice(other.end,next.start));
   links.set(u,continuation?{...other,end:next.end}:other);anchors.push([i,j]);
  }
  anchors.push([rows.length,target.length]);
  if(anchors.some(([,j],i)=>i&&j<=anchors[i-1][1]))continue;
  for(let n=1;n<anchors.length;n++){
   const [i,j]=anchors[n-1],[end,stop]=anchors[n];
   if(end-i!==stop-j||end-i<=1)continue;
   const pairs=rows.slice(i+1,end).map((u,k)=>[u,target[j+1+k]]);
   const labelled=u=>/^p\d+(?::[a-z]+)?$/.test(u.role);
   if(pairs.some(([a,b])=>(a.option&&b.option&&a.option!==b.option)||
      (labelled(a)&&labelled(b)&&a.role!==b.role)||((a.role==='label')!==(b.role==='label'))))continue;
   for(const [a,b] of pairs){
    if(id==='article:1:1'&&a.role==='body'&&['inc4-revised-zero','inc5-compilation'].includes(source.bilingualGroup)){
     const word=source.text.slice(a.start,a.start+28).match(/^\[*(\w+)/)?.[1];
     const opening=recitalOpenings[word];
     if(!opening||!translation.text.slice(b.start,b.start+12).includes(opening))continue;
    }
    links.set(a,b);
   }
  }
 }
 cache.set(translation,links);return links;
}
// Phrases are anchors within a verified bilingual paragraph, not substitutions in the text.
const translations=new Map(Object.entries({
 'shall':['须','应当','应'], 'should':['应','宜','应当'], 'may':['可以','可'], 'must':['必须','须'],
 '[should][shall]':['[应][须]','[应当][须]','[宜][应]','[应][应当]'], 'shall not':['不得','不应'], 'not':['不','不得'],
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
 'as appropriate':['酌情','视情况','视情况而定'], 'financial resources':['财政资源','资金资源'], 'technology transfer':['技术转让'],
 'plastic products':['塑料制品','塑料产品'], 'plastic waste':['塑料废弃物','塑料废物'], 'plastic pollution':['塑料污染'],
 'human health':['人类健康'], 'global':['全球'], 'reporting':['报告'], 'report':['报告'], 'assessment':['评估'],
 'technical assistance':['技术援助'], 'capacity-building':['能力建设'], 'shall report':['应报告','应当报告'],
 'to address the most problematic plastic products':['应对问题最突出的塑料制品','应对最棘手的塑料产品'],
 '[a subsidiary body':['[一个附属机构','[附属机构'], '[to be established by the conference of the parties at its first meeting, in accordance with article 19]]':['[由缔约方大会在其第一次会议上根据第19条设立]]'],
 'in the implementation of the measures to be taken to implement this article':['在实施为实施本条'],
 'to be taken to implement':['为实施'], 'placeholder':['占位符','占位文本'],
 'only':['仅','仅仅','只'], 'and monitor':['并监测','和监测'], 'from all sources':['从所有来源','来自所有来源'],
 'collect':['收集'], 'collection':['收集'], 'reports':['报告'], 'inventories':['清单'], 'waste':['废物','废弃物'],
 'plastics':['塑料'], 'plastic':['塑料'], 'reduce plastic waste':['减少塑料废弃物','减少塑料废物'],
 'raise':['提高'], 'raising':['提高'], 'promote':['促进','推动','推广'], 'promoting':['促进','推动','推广'],
 'change':['改变','变化'], 'changes':['改变','变化'], 'public awareness':['公众意识','公众认识'],
 'prevent and minimize plastic waste, including by raising':['预防和减少塑料废弃物，包括提高','防止并尽量减少塑料废物，包括提高'],
 'prevention':['预防','防止'], 'the polluter pays principle':['污染者付费原则','“谁污染谁付费”原则'],
 'polluter pays principle, the':['污染者付费原则','“谁污染谁付费”原则'],
 'landlocked developing countries':['内陆发展中国家'], 'inter alia':['除其他外','等'],
 'the party in question':['相关缔约方','有关缔约方'], 'parties':['各缔约方','缔约方'],
 'this article':['本条'], 'in implementing':['在实施','在执行'], 'in accordance with':['按照','依照','根据'],
 'take measures to':['采取措施','采取措施以'],'take measures':['采取措施'],
 'product circularity':['产品循环利用','产品循环性'],'serving the same purpose':['具有同等目的的','具有相同目的的'],
 'that contribute to product circularity':['有助于产品循环利用的','有助于产品循环性的'],
 'transboundary movement of plastic waste':['塑料废物越境转移','塑料废物的越境转移','塑料废弃物越境转移'],
 'and any guidance developed in accordance to paragraph 5 of this article':['以及根据本条第5款制定的任何指导意见'],
 'the basel convention':['《巴塞尔公约》'], 'taking into account':['考虑到','兼顾','考虑','同时考虑到'],
 'to support':['为支持','以支持','支持'],'shall develop guidance on':['应制定关于','应就'],
 'shall establish programmes of work':['应制定工作方案','应制定工作计划'], 'develop':['制定','拟订','拟定'],
 'guidance':['指导意见','指导方针'], 'including to improve implementation':['包括为改进','包括改进实施'],
 'and capabilities':['和能力','及能力'], 'and local communities':['和地方社区','和当地社区'],
 'or':['或','或者'], 'and':['并','和','及','以及'], 'as well as':['以及','及'],
 'subject to and in accordance with':['在遵守并按照','在遵守和依照'],
 '[shall][should]':['[应][宜]','[须][应]','[应][应当]','[应][应该]','[应当][应]'],
 '[or][and]':['[或][和]','[或][且]'], 'agreed ad referendum':['暂定商定（有待最终确认）','经公投同意','经协商一致通过'],
 'taking into account relevant guidelines':['考虑相关准则','考虑到相关准则'],
 'including measures on plastic pollution':['则应采取针对塑料污染的措施','包括关于塑料污染的措施'],
 'circumstances where':['的情况下','情形下'],'parties that are also a party to':['同为','同时也是'],
 'or other value retention processes':['或其他价值保留过程','或其他价值保留工艺'],
 'as appropriate, providing for consistency with relevant':['并酌情确保与之保持一致','酌情确保与之保持一致'],
 'including through':['包括通过'],'including but not limited to':['包括但不限于','包括但不限于以下'],
 'and disposal':['和处置','及处置'],'additional':['额外的','额外'],'and remediation':['和修复','及修复'],
 'in pursuit of':['追求','以实现'],'while considering quality and performance':['同时考虑质量和性能'],
 'related practices or systems':['相关做法或系统'],'in an environmentally sound manner':['以无害环境的方式','以无害环境方式'],
 'improve':['改进','改善','提高'],'product design relevant':['产品设计相关','产品设计有关'],
 'at its first meeting':['在其第一次会议上','在第一次会议上'],'guidelines':['准则','指导方针'],
 'development':['发展','开发','制定'],
 'scientific and technical':['科学和技术','科学及技术'],'its activities':['其活动','它的活动'],
 'health':['健康','卫生'],'research':['研究'],'education':['教育'],'information':['信息'],
 'committee':['委员会'],'online platform':['在线平台','网上平台'],'substance':['实质性','实质问题'],
 'private sector':['私营部门'],'facilitate access to information':['便利获取信息','促进获取信息'],
 'respective':['各自','各自的'],'also':['还','也'],'thereafter':['此后','其后'],
 'first':['第一','首次'],'hereby':['兹'],'distinct':['各自','不同'],'developing country':['发展中国家'],
 'for each entity':['为各实体','为每个实体'],'safety':['安全性','安全'],'including risks to human health':['包括对人类健康的风险'],
 'and its effects':['及其影响','和其影响'],'and facilitate access to information':['并便利获取信息、','并促进获取信息'],
 'on voluntary and mutually agreed terms':['在自愿和相互商定的条件下','按照自愿和共同商定的条件','在自愿和相互同意的基础上'],
 'on concessional and preferential terms':['在优惠和优先条件下','在优惠和优先的条件下','在优惠和特惠条件下','按照优惠和优待条件'],
 'to':['向'],'and parties with economies in transition':['以及经济转型期缔约方','和经济转型期缔约方'],
 'developing country parties and parties with economies in transition':['发展中国家缔约方和经济转型期缔约方'],
 'generating complementary and additional':['形成补充性和额外性的资金流'],'shall seek to':['应设法','应力求','应努力'],
 'parties shall encourage regular':['缔约方应鼓励','各缔约方应鼓励'],'developed country parties':['发达国家缔约方'],
 'aligning':['调整资金流向','调整'],'the party':['该缔约方','有关缔约方'],
 'be expert-based and':['由专家组成，并','以专家为基础并'],'and expert-based':['和基于专家','并以专家为基础'],
 'endeavour to implement':['努力实施','努力执行'],'implementing':['实施','执行'],
 'to implement this convention':['为执行本公约','为实施本公约'],'policies and':['政策和','政策与'],
 'transmitted':['提交','转交'],'submitted':['提交','递交'],'communicated':['通报','传达'],
 'enhance the level of ambition of':['提高','增强'],'further strengthen':['进一步加强','进一步强化'],
 'make recommendations':['提出建议','作出建议'],'adopt guidance':['通过指导意见','通过指南'],
 'technical and scientific':['技术和科学','技术及科学'],'vote':['表决','投票'],
 'global environment facility trust fund':['全球环境基金信托基金'],
 'prevent':['防止','预防'],'protect':['保护'],'plastic waste management':['塑料废物管理','塑料废弃物管理'],
 'national circumstances and capabilities':['本国国情和能力','国家情况和能力'],
 'in particular least developed countries and small island developing states':['特别是最不发达国家和小岛屿发展中国家'],
 'one or more of':['一项或多项','下列一项或多项'], 'an unacceptable':['不可接受的'],
 'where possible, phase-out or':['在可行情况下逐步淘汰或','在可能的情况下逐步淘汰或'],
 'reduce or, where possible, phase-out or not allow the production and consumption of':['减少或在可行情况下逐步淘汰或禁止其生产和消费','、减少其生产和消费，或在可能的情况下逐步淘汰或不允许其生产和消费'],
 'contain a chemical or chemicals of concern to human health or the environment':['含有对人类健康或环境构成关切的化学物质；','含有一种或多种对人类健康或环境而言令人关切的化学品；'],
 'in annex x':['附件X所列','附件X'], 'referred to in paragraph 1 of this article':['本条第1款所指','本条第1款提及的'],
 'relation to implementation of':['就本条的实施'],'may adopt':['可通过'],'in pursuit of circularity':['旨在实现循环经济','追求循环性'],
 'including but not limited to resource efficiency and circular economy approaches':['其中不仅限于资源效率和循环经济方法','包括但不限于资源效率和循环经济方法'],
 'inter alia, environmental, economic and social aspects':['环境、经济和社会因素'],
 'best available science, and the':['现有最佳科学','现有的最佳科学'], 'development and':['开发和','制定和','的开发和','开发与'],
 'product design relevant to':['产品设计相关','产品设计有关'],'leakages':['泄漏','泄露'],
 'prevent waste generation and enhance disposal':['防止废物产生，并加强','防止废物产生','加强'],
 'minimize releases and leakages from':['尽量减少','最大限度地减少'],
 'taking into account, inter alia, the protection of confidential information':['同时尤其考虑保护保密信息'],
 'establish a process and schedule of work for the development of':['制定一个工作程序和时间表，以酌情制定'],
 'or guidelines, as appropriate':['或准则','或指南'], 'at regular intervals':['定期'],
 'the conference of the parties shall adopt':['缔约方大会应通过','缔约方会议应通过'],
 'review':['审查','审议'],'may consider updating':['可酌情考虑更新','可考虑更新'],
 'and update it':['并酌情定期更新','并更新'],'and the environment':['和环境','及环境'],
 'the environment and':['环境和','环境与'],'among other things':['除其他外','其中包括'],
 'non-adversarial':['非对抗性','非对抗'], 'to be':['将','即将'],
 'polluter pays principle':['污染者付费原则','“谁污染谁付费”原则'],
 'implement the provisions of this convention':['履行本公约规定的','执行本公约的规定'],
 'pursuing':['追求'],'take into account':['考虑','考虑到'],'based on':['基于','以'],
 'its national security':['其国家安全','本国国家安全','国家安全'],'in which':['其中','在其中'],
 'and the polluter should':['污染者应','污染者应当'], 'of substance':['实质性','实质问题'],
 'other':['其他'],'and networks':['和网络','及网络'],'all':['所有','全部'],
 'to promote':['以促进','促进','推动'],'on voluntary':['自愿','在自愿'],
 'of the parties':['缔约方'],'of this article':['本条的','本条'],
 'in particular':['特别是','尤其是'],'in accordance with article':['依照第','根据第'],
 'mobilize':['调动','动员'],'contribute':['提供捐助','提供捐款','捐助'],
 'is encouraged to':['鼓励','受鼓励'],'undertakes to':['承诺'],'provide':['提供'],
 'within their respective capabilities':['在各自能力范围内，','在各自能力范围内'],
 'funding through relevant policies':['通过相关政策'],'development strategies and national budgets':['发展战略和国家预算'],
 'multilateral organizations, institutions and funds':['多边组织、机构和基金'],
 'to increase support for the implementation of this convention':['为加强对《公约》执行的支持','以增加对本公约实施的支持'],
 'thereafter, periodically':['此后定期','其后定期'],'and encourage':['并鼓励'],
 'including by drawing upon existing processes, initiatives and networks':['包括借鉴现有进程、倡议和网络'],
 'examine':['审查','审议'], 'implementation and compliance issues':['执行和遵守问题','实施和遵约问题'],
 'recognizing':['认识到','承认'],'stressing':['强调'],'acknowledging':['确认','承认'],
 'should take the lead in contributing':['应带头提供捐款','宜率先提供捐助'],
 'are invited to':['被邀请','请'],'on associated':['相关','有关'],
 'individual':['个别'],'and systemic':['和系统性'],'develop guidance':['制定指导意见','拟订指导意见'],
 'the committee referred to in paragraph 1 of this article':['本条第1款所述委员会'],
 'may consider issues on the basis of':['可在以下基础上审议相关问题'],
 'examine [both]individual [and systemic] implementation and compliance issues':['应审查[个别[和系统性]]的执行和遵守问题'],
 'is able to receive resources from a wide variety of sources':['能够从各种来源获得资源'],
 'a wide variety of':['广泛来源','多种多样的','各种'],
 'multilateral organizations, agencies and funds, and':['多边组织、机构和基金以及'],
 'above-mentioned entities':['上述实体'],'entities comprising the mechanism':['构成该机制的实体'],
 'entity':['实体','实体（单数）'],'entities':['实体','实体（复数）'],
 'referred to in paragraph 4 of this article':['本条第4款所述'],'operating':['运行'],
 'and, as appropriate, providing for consistency with relevant':['并酌情确保与之保持一致'],
 'developing country parties experiencing fiscal constraints':['面临财政困难的发展中国家缔约方'],
 'in particular least developed countries':['特别是最不发达国家'],'access':['获取','获得'],
 'development strategies and national budgets, and':['发展战略和国家预算'],
 'including the information':['包括信息','包括以下信息'],'and as appropriate, other provisions':['并酌情考虑其他条款','以及酌情履行本公约其他规定'],
 'institutional':['体制','机构'],'its adverse effects to':['其不利影响','其对'],
 'and socio-economic':['和社会经济','及社会经济'],'beginning':['开始','初期'],
 'functions':['职能','功能'],'conference':['大会','会议'],'of the parties at its first meeting':['缔约方大会第一次会议'],
 'the potential adverse effects of plastic pollution':['塑料污染的潜在不利影响'],
 'the potential adverse effects of':['塑料污染的潜在不利影响','潜在不利影响'],
 'to address plastic pollution':['，以应对塑料污染','以应对塑料污染','为应对塑料污染'],
 'as well as the knowledge of indigenous peoples':['以及土著人民的知识','以及土著人民的传统知识'],
 'ninetieth':['九十'],'right to development':['发展权'],'sovereign equality':['各国主权平等','主权平等'],
 'the promotion, respect and protection of human rights':['促进、尊重和保护人权'],
 'relevant information contained in':['中载有的相关信息','所载相关信息'],
 'information and recommendations provided by':['提供的信息和建议','提供的资料和建议'],
 'including the information referred to in article 16':['，包括第16条所指的信息','包括第16条所述信息'],
 'including by drawing upon existing processes, initiatives and networks':['，包括利用现有的进程、倡议和网络'],
 'including deciding on its seat':['包括决定其所在地'],'procedural matters':['程序性事项'],
 'all decisions of substance':['所有实质性决定'],
 'such national actions and':['此类国家行动和','这些国家行动和'],
 'obligations and commitments':['义务和承诺','义务及承诺'],'effectiveness':['成效','有效性'],
 'included in its national plan':['其国家计划所列','其国家计划所载'],
 'implementation of other provisions under this convention':['本公约其他规定实施情况','本公约其他规定的实施'],
 'in implementing paragraph 1 of this article':['在实施本条第1款时','在执行本条第1款时'],
 'objective of this convention':['本公约目标','本公约的目标','本公约宗旨'],
 'data and information as appropriate and as available relevant to':['数据和信息'],
 'such measures in meeting':['此类措施在实现'],'encountered in the implementation':['遇到的'],
 'the potential adverse effects':['潜在不利影响'],
 'each party should':['各缔约方宜','各缔约方应当','各缔约方应'],'public information':['公众信息','公共信息'],
 'as called for in articles 6, 7, 8 and 9 of this convention':['本公约第6条、第7条、第8条和第9条所要求的'],
 'mechanism':['机制'],'provide information':['提供信息'],'national reports':['国家报告'],
 'scientific and technical capacities':['科学和技术能力','科学技术能力'],
 'a public-private coordination network to interface':['一个公私协调网络','公私协调网络'],
 'the partnerships referred to in paragraph 8':['第8段所述的伙伴关系','第8款所述的伙伴关系'],
 'the development':['开发','发展'],'mutually agreed terms':['相互商定的条件','相互同意的条件'],
 'and intragenerational equity':['和代内公平','和代内公正'],'intergenerational equity':['代际公平'],
 'for the life cycle of the product':['产品生命周期的','在产品整个生命周期内'],
 'persons in vulnerable situations':['处境脆弱者','处境脆弱的人','易受伤害者'],
 'rio principle':['里约原则'],'rio':['里约'],'respective capabilities':['各自能力','各自的能力'],
 'justice':['正义','公正'],'technical barrier':['技术壁垒','技术障碍'],'circularity':['循环性','循环利用'],
 'sustainable development':['可持续发展'],'and scientific information':['和科学信息','及科学信息'],
 'and practices':['和做法','和实践'],'the protection of':['保护'],'scientific information':['科学信息'],
 'do not preclude':['并不妨碍','不妨碍','不排除'],'party from taking any actions':['缔约方采取任何行动','缔约方采取'],
 'a combination':['组合'],'negative list of elements':['排除性清单'],'these approaches':['上述办法','上述方法'],
 'a standalone article accompanied by':['设立独立的条款，并附有','设立独立条款，并附有'],
 'its':['其','本国'],'for that party':['对该缔约方','为该缔约方'],
 'overall effectiveness of the implementation of this convention':['本公约执行的总体成效','实施本公约的总体成效'],
 'is based on the national needs, circumstances':['以该缔约方的国家需求、国情'],
 'capabilities of the party and':['和能力为基础，并'],'take into consideration':['考虑','考虑到'],
 'preferential terms':['优惠条件','优惠条款'],'diffusion of':['传播','扩散'],'technology':['技术'],
 'taking measures':['采取措施'],'the decision':['决定','该决定'],'vote on substantive matters':['就实质性事项进行表决','就实质性问题进行表决'],
 'to promote awareness':['提高认识'],'and effectiveness':['和有效性','和成效','及其有效性'],'develop guidance on':['制定关于'],
 'in achieving its objectives':['在实现其目标方面','在实现其目标时'],
 'inter alia, environmental, economic and social aspects, the best available science, and':['环境、经济和社会因素、现有最佳科学、'],
 'acknowledging the important role played by plastics in human society, including in economy and trade':['确认塑料在人类社会中，包括在经济和贸易方面发挥的重要作用'],
 'acknowledging the important role played by plastics in human society, and stressing':['承认塑料在人类社会中发挥的重要作用，并强调'],
 'extended producer responsibility':['生产者责任延伸','生产者延伸责任','生产者责任延伸制'],
 'plastics waste':['塑料废物','塑料废弃物'],'full life cycle':['全生命周期','整个生命周期'],
 'governing body':['理事机构','管理机构','理事机构*'],'governing body*':['理事机构*','管理机构*'],
 'groups':['群体','组别','小组'],'circumstances':['国情','情况'],'countries':['国家'],
 'and secondary plastic polymers':['和次生塑料聚合物','和二次塑料聚合物','和再生塑料聚合物'],
 'hazardous':['有害','危险'],'risk':['风险'],'pollution':['污染'],'products':['制品','产品'],
 'requirements':['要求','规定'],'action':['行动'],'instrument':['文书'],'principles':['原则'],
 'and approaches':['和办法','和方法'],'the following':['下列','以下'],'principle':['原则'],
 'the polluter pays principle, and the':['污染者付费原则和','污染者付费原则、'],
 'common but differentiated responsibilities':['共同但有区别的责任'],'precautionary approach':['预防性办法','预防性方法'],
 'approach':['办法','方法'],'approaches':['办法','方法'],'just transition':['公正过渡'],
 'and nanoplastics':['和纳米塑料','及纳米塑料'],'encourage':['鼓励'],'encouraged':['鼓励'],
 'developing countries':['发展中国家'],'developing country parties':['发展中国家缔约方'],
 'including':['包括','其中包括'],'including in the marine environment':['包括海洋环境中','包括海洋环境中的污染','包括海洋环境'],
 'in line with international law':['根据国际法','依照国际法','按照国际法'],'and human health':['和人类健康','及人类健康'],
 'relevant':['相关','有关'],'as necessary':['必要时','视需要'],
 'should, as appropriate':['应当酌情','应酌情','宜酌情'],
 'should not':['不应','不宜'],'shall endeavour to':['应努力','应尽力'],'endeavour to':['努力','尽力'],
 'implement':['实施','执行','履行'],'or bodies':['或多个','或多个机构'],'is hereby established':['兹设立','特此设立'],
 'assessments':['评估'],'and socio-economic assessment':['和社会经济评估','及社会经济评估'],
 'international rules and standards':['国际规则和标准'],
 'national circumstances':['国情','国家国情'],'national needs':['国家需求','本国需要'],
 'is based on the national needs, circumstances and capabilities of the party and':['以该缔约方的国家需求、国情和能力为基础，并'],
 'small island developing states':['小岛屿发展中国家'],'small island developing states and':['小岛屿发展中国家和','小岛屿发展中国家及'],
 'public participation':['公众参与'],'education and awareness':['教育和提高认识'],'awareness':['认识','意识'],
 'local communities':['地方社区','当地社区'],'gender':['性别'],'itself':['本身'],
 'and shall seek to leverage such resources for the activities it supports':['，并应力求利用此类资源为其支持的活动筹措资金'],
 'and shall seek to leverage such resources for the activities that it supports':['，并应力求利用此类资源为其支持的活动筹措资金']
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
 return unit&&unit.start<=at?unit:null;
}
function unitContent(doc,unit){
 const raw=doc.text.slice(unit.start,unit.end);
 const prefix=raw.match(/^\s*(?:\d+[.．、](?!\d)|\((?:[a-z]|[ivxlcdm]{2,5})\)|[a-z][.)])?\s*/i)[0].length;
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
// Compare the retained Chinese edges only after the English evidence has
// identified a single edit in the corresponding paragraph. A canonical
// spelling is used only for comparison; all returned offsets are original.
const wordForms=/废弃物|塑料产品|每一缔约方|各缔约方|本国国情|公众意识|原则与方法|原则和方法|宗旨|目的/g;
const spellings={'废弃物':'废物','塑料产品':'塑料制品','每一缔约方':'缔约方','各缔约方':'缔约方','本国国情':'国情','公众意识':'公众认识','原则与方法':'原则和办法','原则和方法':'原则和办法','宗旨':'目标','目的':'目标'};
function folded(s){return s.replace(wordForms,m=>spellings[m]);}
function literalRange(doc,u,from,to){
 const {coords}=unitText(doc,u);
 return from<to&&coords[to-1]!=null?{start:coords[from],end:coords[to-1]+1}:null;
}
function zhBody(doc,u){
 const {norm,coords}=unitText(doc,u),prefix=lowerBound(coords,unitContent(doc,u).start);
 return {text:norm.slice(prefix),prefix};
}
function changedEdge(source,u,span,translation,zh,otherSource,v,otherTranslation,other,otherSpan){
 if(!other||!v||span.start<u.start||span.end>u.end||u.role==='heading'||v.role==='heading')return null;
 const a=unitContent(source,u),b=unitContent(otherSource,v);
 const normal=s=>s.toLowerCase().replace(/[\s\[\]［］]/g,'');
 const absent=otherSpan==null;
 const first=normal(source.text.slice(a.start,span.start)),last=normal(source.text.slice(span.end,a.end));
 const peer=normal(otherSource.text.slice(b.start,b.end));
 if(absent){
  if(first+last!==peer)return null;
 }else if(otherSpan.start<b.start||otherSpan.end>b.end||
     first!==normal(otherSource.text.slice(b.start,otherSpan.start))||
     last!==normal(otherSource.text.slice(otherSpan.end,b.end)))return null;
 const {text:x,prefix}=zhBody(translation,zh),y=zhBody(otherTranslation,other).text;
 if(!x||!y||folded(x)===folded(y))return null;
 const make=(i,j)=>literalRange(translation,zh,prefix+i,prefix+j);
 // A clause may wrap over several physical PDF lines or use a different
 // spelling for a retained noun. Match both edges, including punctuation.
 const s=source.text.slice(span.start,span.end).trim();
 if(absent&&x.length>y.length){
  let i=0,j=0;
  while(i<y.length&&x[i]===y[i])i++;
  while(j<y.length&&x[x.length-1-j]===y[y.length-1-j])j++;
  if(i+j>=y.length){
   const start=Math.min(i,y.length-j);
   const count=x.length-y.length;
   if(i+j===y.length||/^[,;:]/.test(s)&&/[，；：、]/.test(x[start]))return make(start,start+count);
  }
  const hits=[],sentinel=/[，；、：。！？,;:]/;
  for(let start=0;start<x.length;start++){
   if(start&&!sentinel.test(x[start])&&!sentinel.test(x[start-1]))continue;
   const left=folded(x.slice(0,start)),rest=folded(y);
   if(!rest.startsWith(left))continue;
   const end=x.length-(rest.length-left.length);
   if(start>=end||!sentinel.test(x[start])&&!sentinel.test(x[end-1]))continue;
   if(folded(x.slice(0,start)+x.slice(end))===rest)hits.push([start,end]);
  }
  if(hits.length===1)return make(...hits[0]);
 }else if(!absent){
  let i=0,j=0;
  while(i<x.length&&i<y.length&&x[i]===y[i])i++;
  while(j<x.length-i&&j<y.length-i&&x.at(-1-j)===y.at(-1-j))j++;
  if(i+j>=3&&i+j<Math.min(x.length,y.length)&&!/[，。；\[\]]/.test(x.slice(i,x.length-j))&&
    !/[，。；\[\]]/.test(y.slice(i,y.length-j))&&i+j>=Math.min(x.length,y.length)*.45)return make(i,x.length-j);
 }
 return null;
}
function wrappedTranslation(source,u,span,translation,zh){
 const raw=source.text.slice(span.start,span.end),open=raw[0],close=raw.at(-1);
 if(!/^[\[［]/.test(open)||!/[］\]]/.test(close))return null;
 const pair=sourceBrackets(source).find(p=>p.open===span.start&&p.close===span.end-1);
 if(!pair)return null;
 const cp=parallelBracket(source,u,pair,translation,zh);
 return cp?{start:cp.open,end:cp.close+1}:null;
}
function parallelBracket(source,u,pair,translation,zh){
 const inside=(doc,unit)=>sourceBrackets(doc).filter(p=>p.open>=unit.start&&p.close<unit.end).sort((a,b)=>a.open-b.open);
 const en=inside(source,u),cn=inside(translation,zh);
 if(!en.includes(pair)||!cn.length)return null;
 // A full sentence embedded alongside short bracketed alternatives.
 const large=cn.filter(p=>p.close-p.open>18);
 if(pair.close-pair.open>65&&large.length===1&&en.filter(p=>p.close-p.open>65).length===1)return large[0];
 if(cn.length!==en.length)return null;
 if(cn.length===1)return cn[0];
 const shape=(pairs,p)=>[p.depth-pairs[0].depth,p.children].join('/');
 if(en.some((p,i)=>shape(en,p)!==shape(cn,cn[i])))return null;
 const matches=en.map(p=>equivalentPhrases(source.text.slice(p.open+1,p.close)));
 const seeds=matches.map((terms,i)=>terms.length&&terms.includes(compactZh(translation.text.slice(cn[i].open+1,cn[i].close))));
 if(matches.some((terms,i)=>terms.length&&!seeds[i]&&cn.some(p=>terms.includes(compactZh(translation.text.slice(p.open+1,p.close))))))return null;
 const pos=en.indexOf(pair);
 if(matches[pos].length&&seeds[pos]&&matches[pos].some(t=>cn.filter(p=>compactZh(translation.text.slice(p.open+1,p.close))===t).length>1)){
  const same=en.filter(p=>sourcePhrase(source.text.slice(p.open+1,p.close))===sourcePhrase(source.text.slice(pair.open+1,pair.close)));
  if(same.length<=1)return null;
 }
 const anchors=seeds.filter(Boolean).length;
 if(seeds[pos]||en.filter(p=>shape(en,p)===shape(en,pair)).length===1||anchors===en.length-1)return cn[pos];
 // A well-formed nested group has its own structural correspondence.
 const uniqueParent=en.filter(p=>p.open<pair.open&&p.close>pair.close&&p.depth===pair.depth-1);
 if(uniqueParent.length===1&&en.filter(p=>shape(en,p)===shape(en,uniqueParent[0])).length===1&&anchors>=1)return cn[pos];
 return null;
}
// English changes may start after a repeated introductory word or be split at
// every pair of brackets. Reassemble a full affected paragraph or sentence,
// never its structural numbering, before trying shorter phrase anchors.
function coveredTranslation(doc,unit,zhDoc,zh,spans){
 if(['heading','label','alternative'].includes(unit.role))return null;
 const body=unitContent(doc,unit),content=unitContent(zhDoc,zh);
 const s=doc.text.slice(body.start,body.end),t=zhDoc.text.slice(content.start,content.end);
 if(!s||!t)return null;
 const hits=spans.filter(r=>r.start<body.end&&r.end>body.start);
 if(!hits.length)return null;
 const missing=remainingRanges([body],hits).map(r=>doc.text.slice(r.start,r.end)).join(' ').trim();
 const words=s.match(/[a-z]+/gi)||[];
 if(!missing||/^[\s.;:,]*$/.test(missing)||
   words.length>=10&&/^(?:In|The committee|Each Party|Parties)[\s.:;,]*$/i.test(missing)&&hits[0].start>body.start){
  return content;
 }
 const sentences=(text,start,re)=>[...text.matchAll(re)].map(m=>({start:start+m.index,end:start+m.index+m[0].length}));
 const en=sentences(s,body.start,/[^.!?]+[.!?]+|[^.!?]+$/g);
 const cn=sentences(t,content.start,/[^。！？]+[。！？]+|[^。！？]+$/g);
 if(en.length!==cn.length||en.length<2)return null;
 const found=en.map((part,i)=>{
  const gap=remainingRanges([part],hits).map(r=>doc.text.slice(r.start,r.end)).join('');
  if(/[\p{L}\p{N}\[\]]/u.test(gap))return null;
  const target=cn[i],raw=zhDoc.text.slice(target.start,target.end);
  if(!/\p{Script=Han}/u.test(raw))return null;
  return {start:target.start+raw.length-raw.trimStart().length,end:target.end};
 }).filter(Boolean);
 return found.length===1?found[0]:null;
}
// Punctuation and the original file's hard wraps can split one reading into
// several raw spans. Join only neighbouring pieces of the same English edit.
function joinedSpans(text,ranges){
 const out=[];
 for(const r of ranges){
  const last=out.at(-1);
  if(last&&/^[ \t\r\n]*$/.test(text.slice(last.end,r.start))&&!/\n\s*\n/.test(text.slice(last.end,r.start))&&
     !(text[last.end-1]===']'&&text[r.start]==='['))last.end=r.end;
  else out.push({...r});
 }
 return out;
}
// Align by terminology inside an already linked paragraph. These cues are
// local to the changed source text and cannot mark a different article.
function contextualTerms(en,phrase,before,after){
 const key=sourcePhrase(phrase);
 if(key==='emphasizing that nothing in this convention is intended to affect the rights and obligations of any party deriving from any existing international agreement, understanding that the above recital is not intended to create a hierarchy between this convention and other international instruments')return ['强调本公约的任何内容均无意影响任何缔约方根据现有国际协定所享有的权利和承担的义务，理解上述序言部分无意在本公约与其他国际文书之间建立等级关系'];
 if(key==='objective of this'&&/^\s*convention/i.test(after))return ['目标','宗旨'];
 if(key==='respective'&&/^\s*national circumstances/i.test(after))return ['各自的国家','各自的','各自'];
 if(key==='its'&&/^\s*national circumstances/i.test(after))return ['本国国情'];
 if(key==='and capabilities'&&/national circumstances\s*$/i.test(before))return ['本国国情和能力','国家国情和能力','国情和能力'];
 if(key==='implement'&&/^\s*a national plan/i.test(after))return ['实施该计划'];
 if(key==='[shall][should]develop'||key==='[shall][should] develop')return ['[应][宜]制定','[应当][应]制定'];
 if(key==='[shall][should][undertakes to]')return ['[应当][应][承诺]'];
 if(key==='[entity][entities] referred to in paragraph 4 of this article')return ['本条第4款所述[实体（单数）][实体（复数）]'];
 if(key==='operating [entity][entities] referred to in paragraph 4 of this article')return ['本条第4款所述运行[实体（单数）][实体（复数）]'];
 if(key==='[entity][entities]referred to in paragraph 4 of this article')return ['本条第4款所述[实体（单数）][实体（复数）]'];
 if(key==='operating[entity][entities]referred to in paragraph 4 of this article')return ['本条第4款所述运行[实体（单数）][实体（复数）]'];
 if(key==='the party'&&/^\s*intends to take/i.test(after))return ['该缔约方拟采取'];
 if(key==='shall'&&/^\s*(?:\[?\d+[.、．])?\s*each party\s*$/i.test(before))return ['各缔约方应当','各缔约方应','每一缔约方应','每一缔约方须'];
 if(key==='to transboundary movement of plastic waste'&&/does not apply\s*$/i.test(before))
  return ['不适用于塑料废物越境转移','不适用于塑料废弃物越境转移'];
 if(key.startsWith('shall ensure that transboundary movement of plastic waste is allowed only for the purpose of environmentally sound management'))
  return ['应确保依照《巴塞尔公约》规定的义务，仅为无害环境管理的目的允许塑料废物越境转移。'];
 if(key.startsWith('adopted under the basel convention on the control of transboundary movements'))
  return ['《控制危险废物越境转移及其处置巴塞尔公约》下通过的'];
 if(key.startsWith('and also taking into account')&&key.includes('international rules and standards'))
  return ['同时酌情考虑有关','无害环境管理的其他相关准则、国际规则和标准'];
 if(key==='this article'&&/improve implementation of\s*$/i.test(before))return ['本条的实施而采取的措施'];
 if(key==='taking into account'&&/guidance on the implementation of this Article,\s*$/i.test(before))
  return ['指导意见，考虑'];
 if(key==='develop'&&/programmes of work and\s*$/i.test(before))return ['拟订'];
 if(key==='parties'&&/transboundary movement of plastic waste,\s*$/i.test(before))return ['情形下，各缔约方'];
 if(key==='and'&&/scientific/i.test(after)&&/以及(?:相关)?科学/.test(en))return ['以及'];
 if(key==='and'&&/;\s*$/.test(before)&&/；以及$/.test(en))return ['以及'];
 if(key==='and'&&/landlocked developing countries/i.test(after))return ['和内陆发展中国家'];
 return [];
}
// Look for a uniquely changed Chinese clause/sentence between retained
// boundaries. Numbered items must already have been linked via the edition.
// This stage never compares Chinese passages with no English edit.
function alignedFragment(source,unit,span,translation,zh,peerTranslation,peer){
 const raw=source.text.slice(span.start,span.end),phrase=sourcePhrase(raw);
 const {text, prefix}=zhBody(translation,zh);
 const other=peer?folded(zhBody(peerTranslation,peer).text):'';
 const range=(start,end)=>literalRange(translation,zh,prefix+start,prefix+end);
 const enBody=unitContent(source,unit);
 if(span.start<enBody.start||span.end>enBody.end||unit.role==='heading')return null;
 if(/^\d{1,3}$/.test(phrase)){
  const label=source.text.slice(Math.max(unit.start,span.start-24),span.start).match(/\b(article|paragraph)\s*$/i);
  if(label){
   const cn=label[1].toLowerCase()==='article'?'条':'款';
   const matches=[...text.matchAll(/第([一二三四五六七八九十百〇零0-9]+)([条款])/g)]
    .filter(m=>m[2]===cn&&C.numberValue(m[1])===Number(phrase));
   if(matches.length===1&&!other.includes(matches[0][0]))return range(matches[0].index+1,matches[0].index+1+matches[0][1].length);
   return null;
  }
 }
 if(/^(?:article|paragraph)\s+\d+/i.test(phrase)||/^in annex /i.test(phrase)){
  const id=phrase.match(/^(?:article|paragraph|in annex)\s+(\d+|[a-z])$/i)?.[1];
  if(id){
   const target=phrase.startsWith('in annex')?'附件'+id.toUpperCase():'第'+id+(phrase.startsWith('article')?'条':'款');
   const pos=text.indexOf(target);if(pos>=0&&text.lastIndexOf(target)===pos&&!other.includes(target))return range(pos,pos+target.length);
  }
 }
 if(!peer||!other||phrase.length<6||text.length>1800)return null;
 // Align complete bounded clauses only when both languages use the same
 // separators, and when the translation is actually absent on the other side.
 for(const [en,cn] of [[/[.!?]/g,/[。！？]/g],[/[;:]/g,/[；：]/g],[/[,;:]/g,/[，；：]/g]]){
  const full=source.text.slice(enBody.start,enBody.end);
  const cuts=(s,re)=>[0,...Array.from(s.matchAll(re),m=>m.index+1),s.length].filter((v,i,a)=>!i||v>a[i-1]);
  const x=cuts(full,en),y=cuts(text,cn);if(x.length<3||x.length!==y.length)continue;
  const first=x.findIndex((p,i)=>i<x.length-1&&span.start>=enBody.start+p&&span.start<enBody.start+x[i+1]);
  const last=x.findIndex(p=>enBody.start+p>=span.end);
  if(first<0||last<=first)continue;
  const left=full.slice(x[first],span.start-enBody.start),right=full.slice(span.end-enBody.start,x[last]);
  if(/[\p{L}\p{N}]/u.test(left+right))continue;
  const str=text.slice(y[first],y[last]),key=folded(str).replace(/[，；：。！？]+$/,'');
  if(key.length<2||other.includes(key)||text.indexOf(str)!==text.lastIndexOf(str))continue;
  const before=folded(text.slice(0,y[first])).slice(-6),after=folded(text.slice(y[last])).slice(0,6);
  if(!(before.length>=3&&other.includes(before)||after.length>=3&&other.includes(after)))continue;
  return range(y[first],y[last]-(right.trim()&&/[，；：。！？]$/.test(str)?1:0));
 }
 return null;
}
function bracketSpan(source,unit,span,translation,zh,links){
 const pair=sourceBrackets(source).find(p=>p.open===span.start||p.close===span.start);
 if(!pair)return null;
 const start=unitAtPosition(parallelUnits(source),pair.open),end=unitAtPosition(parallelUnits(source),pair.close);
 const first=links.get(start),last=links.get(end);
 if(!start||start.section!==end?.section||!first||!last)return null;
 const wrap=(doc,u,p)=>doc.text.slice(unitContent(doc,u).start,p).trim();
 const from=wrap(source,start,pair.open),to=source.text.slice(pair.close+1,end.end).trim();
 const candidates=sourceBrackets(translation).filter(p=>p.open>=first.start&&p.open<first.end&&p.close>=last.start&&p.close<last.end);
 if(start!==end&&candidates.length===1)return candidates[0];
 if(start!==end)return null;
 const en=source.text.slice(pair.open+1,pair.close).trim();
 if(!en)return null;
 // Nested alternatives sometimes repeat identical nouns. Require matching
 // nesting or unique boundaries, rather than assigning by ordinal alone.
 if(!from||!to){
  const edge=candidates.filter(p=>(from||!wrap(translation,zh,p.open))&&(to||!translation.text.slice(p.close+1,zh.end).trim()));
  if(edge.length===1&&pair.close-pair.open>32&&edge[0].close-edge[0].open>7)return edge[0];
 }
 const enAncestors=sourceBrackets(source).filter(p=>p.open>=start.start&&p.open<pair.open&&p.close>=pair.close&&p.close<start.end);
 const parent=enAncestors.at(0);
 if(parent){
  const siblings=sourceBrackets(source).filter(p=>p.open>parent.open&&p.close<parent.close&&p.depth===pair.depth);
  const parentPairs=candidates.filter(p=>p.children===siblings.length);
  if(parentPairs.length===1){
   const p=parentPairs[0],kids=candidates.filter(n=>n.open>p.open&&n.close<p.close&&n.depth===p.depth+1);
   const child=kids[siblings.indexOf(pair)];
   if(child&&equivalentPhrases(en).includes(compactZh(translation.text.slice(child.open+1,child.close))))return child;
  }
 }
 return null;
}
// Break a long edit into independently verifiable bilingual expressions.
// Only complete terms or balanced alternatives are used. If a term occurs
// in the retained peer as well, it is not evidence of an addition/deletion.
const termIndex=new Map();
for(const [term,words] of translations){
 const terms=term.match(/[a-z0-9]+(?:-[a-z]+)*/g);
 if(!terms||/[\[\]]/.test(term)||terms.length===1&&terms[0].length<5)continue;
 if(!termIndex.has(terms[0]))termIndex.set(terms[0],[]);
 termIndex.get(terms[0]).push({terms,words});
}
for(const list of termIndex.values())list.sort((a,b)=>b.terms.length-a.terms.length);
function phraseMatches(raw){
 const tokens=[...raw.toLowerCase().matchAll(/[a-z0-9]+(?:-[a-z]+)*/g)],out=[];
 for(let i=0;i<tokens.length;i++){
  const options=termIndex.get(tokens[i][0]);
  if(!options)continue;
  const hit=options.find(({terms})=>terms.every((word,j)=>tokens[i+j]?.[0]===word&&
   (!j||!/[.;:\[\]]/.test(raw.slice(tokens[i+j-1].index+tokens[i+j-1][0].length,tokens[i+j].index)))));
  if(!hit)continue;
  const end=tokens[i+hit.terms.length-1];
  out.push({start:tokens[i].index,end:end.index+end[0].length,words:hit.words,terms:hit.terms});
  i+=hit.terms.length-1;
 }
 return out;
}
function phraseEvidence(raw,source,unit,translation,zh,peerText){
 const {norm}=unitText(translation,zh),sourceText=source.text.slice(unit.start,unit.end).toLowerCase().replace(/\s+/g,' ');
 const matches=phraseMatches(raw),result=[];
 for(const {terms,words} of matches){
  // Do not pick an arbitrary occurrence in a list of similar alternatives.
  const phrase=terms.join(' ');
  if(phrase.length<5||sourceText.indexOf(phrase)<0||sourceText.indexOf(phrase)!==sourceText.lastIndexOf(phrase))continue;
  const termsHere=words.filter(w=>w.length>=2&&norm.includes(w)&&!w.includes('['));
  const best=termsHere.filter(w=>!termsHere.some(k=>k!==w&&k.includes(w)));
  if(best.length!==1)continue;
  const word=best[0],at=norm.indexOf(word);
  if(at!==norm.lastIndexOf(word)||words.some(t=>t.length>1&&peerText.includes(t)))continue;
  if(word.length<3&&terms.length===1&&!/^\s*\[.*\]\s*$/.test(raw))continue;
  result.push(literalRange(translation,zh,at,at+word.length));
 }
 return result.filter(Boolean);
}
function bracketRun(source,unit,r,translation,zh){
 const candidates=sourceBrackets(source).filter(p=>p.open>=r.start&&p.close<r.end).sort((a,b)=>a.open-b.open);
 const parts=[];
 let cursor=r.start;
 for(const p of candidates){
  if(p.open<cursor)continue;
  if(source.text.slice(cursor,p.open).trim())return null;
  const target=parallelBracket(source,unit,p,translation,zh);
  if(!target)return null;
  parts.push({start:target.open,end:target.close+1});
  cursor=p.close+1;
 }
 if(!parts.length||source.text.slice(cursor,r.end).trim())return null;
 return parts;
}
const omittedTranslation=new WeakMap();
function excludedInTranslation(doc){
 if(!omittedTranslation.has(doc))omittedTranslation.set(doc,structuralLabels(doc.text,doc));
 return omittedTranslation.get(doc);
}
function translatedMarks(group,side,source,translation,peerSource,peerTranslation,moved){
 const origin=parallelUnits(source),links=editionLinks(source,translation),out=[],ranges=group[side+'Ranges'];
 const peerSide=side==='left'?'right':'left',peerOffset=group[peerSide+'Start'];
 const peerEn=unitAtPosition(parallelUnits(peerSource),peerOffset);
 const peer=peerEn&&editionLinks(peerSource,peerTranslation).get(peerEn);
 const peerText=peer?unitText(peerTranslation,peer).norm:'';
 const visited=new Set(),combined=joinedSpans(source.text,ranges);
 let resolved=0;
 for(const span of combined){
  const unit=unitAtPosition(origin,span.start),zh=unit&&links.get(unit);
  // A single English edit can contain several complete numbered provisions.
  // Translate only whole, uniquely paired units. Exclude labels and do not
  // extend a mark to surrounding Chinese paragraphs at partial endpoints.
  if(!zh||span.end>unit.end){
   let covered=0;
   for(let i=lowerBound(origin.ends,span.start+1);i<origin.units.length;i++){
    const en=origin.units[i];if(en.start>=span.end)break;
    const body=unitContent(source,en);
    if(span.start>body.start||span.end<body.end||body.end<=body.start)continue;
    if(en.role==='heading'||en.role==='label')continue;
    const target=links.get(en);if(!target)continue;
    const range=unitContent(translation,target);if(range.end<=range.start)continue;
    const peerKey=peerEn&&peerEn.key.split('/')[0]+en.key.slice(en.key.indexOf('/'));
    const other=peerKey&&parallelUnits(peerTranslation).byKey.get(peerKey);
    if(other&&unitText(peerTranslation,other).norm===unitText(translation,target).norm)continue;
    out.push(range);covered+=body.end-body.start;
   }
   if(covered===span.end-span.start)resolved++;
   continue;
  }
  if(visited.has(unit)){resolved++;continue;}
  if(!/方括号/.test(group.description)&&source.text[span.start]==='['){
   const pair=sourceBrackets(source).find(p=>p.open===span.start&&p.close<unit.end);
   if(pair&&combined.some(x=>x.start===pair.close&&x.end===pair.close+1)&&
     /^\[(?:Footnote|Endnote)\s+\d+\]$/i.test(source.text.slice(span.end,pair.close))){
    const linked=parallelBracket(source,unit,pair,translation,zh);
    if(linked){out.push({start:linked.open,end:linked.close+1});visited.add(unit);resolved++;continue;}
   }
  }
  const raw=source.text.slice(span.start,span.end);
  const {raw:chinese,norm,coords}=unitText(translation,zh);
  if(peer&&norm===peerText)continue;
  if(group.kind!=='replace'&&sourcePhrase(raw)==='product circularity'&&
    /[,，、]产品循环利用[,，、]/.test(norm)&&peerText.includes('有助于产品循环利用的')){
   const p=norm.indexOf('产品循环利用');out.push(literalRange(translation,zh,p,p+6));resolved++;continue;
  }
  if(!/方括号/.test(group.description)){
   const entire=coveredTranslation(source,unit,translation,zh,combined);
   if(entire&&span.start>=unit.start&&span.end<=unit.end){
    const other=peer&&zhBody(peerTranslation,peer).text;
    const text=compactZh(translation.text.slice(entire.start,entire.end));
    if(!other||!folded(other).includes(folded(text))){
     out.push(entire);resolved++;
     if(entire.end===unitContent(translation,zh).end&&entire.start===unitContent(translation,zh).start)visited.add(unit);
     continue;
    }
   }
  }
  function mark(a,b){out.push({start:coords[a],end:coords[b-1]+1});resolved++;}
  function unique(terms){
   const hits=new Map();
   for(const term of terms){
    const p=norm.indexOf(term);if(p<0||norm.indexOf(term,p+1)>=0||coords[p]<unitContent(translation,zh).start)continue;
    if(/^[a-z0-9]/i.test(term)&&/[a-z0-9]/i.test(norm[p-1]||''))continue;
    if(/[a-z0-9]$/i.test(term)&&/[a-z0-9]/i.test(norm[p+term.length]||''))continue;
    if(term==='和'&&norm[p+1]==='平'||term==='及'&&norm[p-1]==='涉'||term==='可'&&/[能持续获及行]/.test(norm[p+1]||''))continue;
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
   if(candidates.length!==1){
    const linked=bracketSpan(source,unit,span,translation,zh,links)||parallelBracket(source,unit,pair,translation,zh);
    if(linked)candidates=[linked];
   }
   if(candidates.length!==1)continue;
   const cp=candidates[0],inner=compactZh(translation.text.slice(cp.open+1,cp.close));
   if(peerText.includes('['+inner+']')&&!moved&&group.kind!=='replace')continue;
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
  const fragment=alignedFragment(source,unit,span,translation,zh,peerTranslation,peer);
  if(fragment){out.push(fragment);resolved++;continue;}
  if(wrapped){
   const block=wrappedTranslation(source,unit,span,translation,zh);
   if(block&&!peerText.includes(compactZh(translation.text.slice(block.start,block.end)))){out.push(block);resolved++;continue;}
  }
  if(group.kind!=='replace'&&ranges.length===1){
   const delta=changedEdge(source,unit,span,translation,zh,peerSource,peerEn,peerTranslation,peer);
   if(delta){out.push(delta);resolved++;continue;}
  }
  let terms=equivalentPhrases(raw);
  if(!terms.length&&wrapped)terms=equivalentPhrases(raw.slice(1,-1)).map(t=>'['+t+']');
  if(sourcePhrase(raw)==='as relevant'){
   terms=['视相关情况','在相关情况下'];
   // Chinese can place this qualifier before the list it modifies.
   if(/scientific,? technical and socio-economic assessment and information,\s*$/i.test(source.text.slice(unit.start,span.start))&&norm.includes('相关科学、技术和社会经济评估与信息'))terms.push('相关');
  }
  if(sourcePhrase(raw)==='and'&&/scientific/i.test(source.text.slice(span.end,span.end+16))&&/以及(?:相关)?科学/.test(norm)&&peer&&!/以及(?:相关)?科学/.test(peerText))terms=['以及'];
  const before=source.text.slice(unit.start,span.start).replace(/\s+/g,' '),after=source.text.slice(span.end,span.end+55);
  const cue=contextualTerms(norm,raw,before,after);
  if(cue.length>1&&sourcePhrase(raw).startsWith('and also taking into account')){
   const pieces=cue.map(t=>unique([t]));
   if(pieces.every(Boolean)){for(const piece of pieces)mark(...piece);resolved-=pieces.length-1;continue;}
  }
  const local=cue.length?unique(cue):null;
  if(local){
   let [from,to]=local;
   const skip=norm.slice(from,to).match(/^(?:不适用于|指导意见，|情形下，|各缔约方|每一缔约方)/)?.[0].length||0;
   from+=skip;
   if(norm.slice(from,to)==='和内陆发展中国家')to=from+1;
   if(sourcePhrase(raw)==='its'&&norm.slice(from,to)==='本国国情')to=from+2;
   if(sourcePhrase(raw)==='and capabilities'&&norm.slice(from,to).endsWith('国情和能力'))from=to-3;
   if(norm.slice(from,to)==='实施该计划')to=from+2;
   if(norm.slice(from,to)==='该缔约方拟采取')to=from+4;
   mark(from,to);continue;
  }
  if(sourcePhrase(raw).startsWith('for that party and subsequent plans')&&sourcePhrase(raw).endsWith('periodically thereafter')){
   const second=norm.match(/；其后各项计划[^。]*应在此后定期通报/),first=unique(['对该缔约方']);
   if(second&&first){mark(...first);mark(second.index,second.index+second[0].length);resolved--;continue;}
  }
  if(sourcePhrase(raw)==='or'&&/;\s*$/.test(before)&&/；或$/.test(norm)){mark(norm.length-1,norm.length);continue;}
  const match=unique(terms);
  if(match){
   const literal=norm.slice(...match);
   // Reordered translations often repeat an unchanged word. For replacements,
   // a peer-side wrapper or a distinct mapped expression is checked below.
   if(peerText.includes(literal)&&group.kind!=='replace'&&!moved)continue;
   if(group.kind==='replace'&&peerText.includes(literal)&&!peerText.includes('['+literal+']')&&
    !equivalentPhrases(group[side==='left'?'deleted':'inserted']).some(t=>t!==literal&&peerText.includes(t)))continue;
   mark(...match);continue;
  }
  if(group.kind==='replace'&&ranges.length===1&&group[peerSide+'Ranges'].length===1&&/^[a-z]+(?:[ -][a-z]+){0,4}$/i.test(raw.trim())){
   const located=enclosedReplacement(source,unit,span,translation,zh,peerSource,peerEn,group[peerSide+'Ranges'][0],peerTranslation,peer);
   if(located){mark(...located);continue;}
  }
  if(group.kind==='replace'&&ranges.length===1&&group[peerSide+'Ranges'].length===1){
   const delta=changedEdge(source,unit,span,translation,zh,peerSource,peerEn,peerTranslation,peer,group[peerSide+'Ranges'][0]);
   if(delta){out.push(delta);resolved++;continue;}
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
  if(wrapped){
   const hits=bracketRun(source,unit,span,translation,zh);
   if(hits&&hits.every(h=>!peerText.includes(compactZh(translation.text.slice(h.start,h.end))))){
    out.push(...hits);resolved++;continue;
   }
  }
  if(peer&&raw.length>=10&&unit.role!=='label'&&unit.role!=='heading'&&raw.trim()!==stripped){
   out.push(...phraseEvidence(raw,source,unit,translation,zh,peerText));
  }
  if(raw.trim()===stripped&&(!peer||!peerText.includes(norm.replace(/^\d+[.．]/,'')))){
   const start=norm.match(/^(?:\d+[.．]|\([a-z]\))/i)?.[0].length||0;
   if(start<norm.length)mark(start,norm.length);
  }
 }
 // One clause can be returned through multiple overlapping source spans.
 const unique=[];
 // Footnotes, page furniture and list numbers are never Chinese evidence.
 const content=out.length?remainingRanges(out,excludedInTranslation(translation)):[];
 for(const r of content.sort((a,b)=>a.start-b.start||b.end-a.end)){
  if(!translation.text.slice(r.start,r.end).trim())continue;
  const prev=unique.at(-1);
  if(prev&&prev.end>=r.start&&(!/方括号/.test(group.description)||prev.end>r.start))prev.end=Math.max(prev.end,r.end);
  else unique.push({...r});
 }
 return {ranges:unique,complete:resolved===combined.length};
}

// Keep context separate from confirmed red/blue spans. A grammatical
// distinction or a missing translation does not justify crossing out prose.
function chineseContext(source,translation,span){
 if(!span)return null;
 const unit=unitAtPosition(parallelUnits(source),span.start),target=editionLinks(source,translation).get(unit);
 if(target){
  const body=unitContent(translation,target);
  if(body.end>body.start)return {...body,level:unit.role==='heading'?'section':'paragraph'};
 }
 const section=structure(source).entries.find(e=>e.start<=span.start&&e.rangeEnd>span.start);
 const title=section&&parallelSection(source,translation,section);
 return title&&title.end>title.start?{start:title.start,end:title.end,level:'section'}:null;
}
function sourceDetail(s){
 const key=sourcePhrase(s),punctuation={',':'逗号','.':'句号',';':'分号',':':'冒号'};
 if(punctuation[s.trim()])return punctuation[s.trim()];
 const labels={'the':'定冠词','a':'不定冠词','an':'不定冠词','and':'并列连词','or':'选择连词',
  'of':'所属关系介词','its':'所属代词','it':'指代词','by':'介词','to':'介词','and the':'连词和定冠词'};
 if(labels[key])return labels[key];
 if(/^explanatory note to the aid to negotiations/i.test(key))return '主席关于谈判辅助文件的说明';
 const reference=key.match(/^(article|paragraph|annex)\s+(\d+|[a-z])$/);
 if(reference)return reference[1]==='annex'?'附件'+reference[2].toUpperCase():'第'+reference[2]+(reference[1]==='paragraph'?'款':'条');
 const words=equivalentPhrases(key.replace(/^\[|\]$/g,''));
 if(words.length&&/[\u3400-\u9fff]/.test(words[0]))return words[0];
 if(/^\d+(?:\.\d+)?%?$/.test(key))return key;
 return '';
}
function grammarChange(group){
 if(group.kind!=='replace'||!/[a-z]/i.test(group.inserted+group.deleted))return '';
 const before=sourcePhrase(group.deleted),after=sourcePhrase(group.inserted);
 if(!before||!after)return '';
 if(before===after&&group.deleted.trim()!==group.inserted.trim())return '英文大小写或标点调整';
 if(before.replace(/\s+/g,'')===after.replace(/\s+/g,'')&&before!==after)return '英文分词调整';
 const name=sourceDetail(group.inserted)||sourceDetail(group.deleted);
 if(/^[a-z]{3,}$/.test(before)&&/^[a-z]{3,}$/.test(after)&&(before+'s'===after||after+'s'===before))
  return '英文'+(before.length<after.length?'单数改为复数':'复数改为单数')+(name?'（对应'+brief(name)+'）':'');
 const stem=s=>s.replace(/(?:ing|ed|e)$/,'');
 if(/^[a-z]{3,}$/.test(stem(before))&&stem(before)===stem(after)&&before!==after&&/(?:ing|ed)\b/.test(before+' '+after))return '英文动词形式调整'+(name?'（对应'+brief(name)+'）':'');
 return '';
}
function chineseSummary(group,marks,left,right,english){
 const docs={left,right},context={};
 function snippet(side){
  return marks[side].map(r=>compactZh(docs[side].text.slice(r.start,r.end))).join('…');
 }
 const inserted=snippet('left'),deleted=snippet('right');
 const grammar=grammarChange(group);
 if((inserted&&inserted===deleted&&!/方括号/.test(group.description))||grammar){
  marks.left=[];marks.right=[];
 }
 const validPair=(doc,spans)=>spans.length===2&&sourceBrackets(doc).find(p=>p.open===spans[0].start&&p.close===spans[1].start);
 const bracket=/方括号/.test(group.description)&&/^[\[\]［］…]*$/.test(inserted+deleted);
 if(bracket)for(const side of ['left','right'])if(!validPair(docs[side],marks[side]))marks[side]=[];
 const value=side=>{
  const doc=docs[side],spans=marks[side];
  if(!spans.length)return '';
  if(!bracket)return snippet(side);
  return compactZh(doc.text.slice(spans[0].end,spans[1].start));
 };
 const a=value('left'),b=value('right'),label=kindLabel[group.kind];
 const missing=['left','right'].filter(side=>group[side+'Ranges'].length&&!marks[side].length);
 for(const side of missing){
  const pos=chineseContext(english[side],docs[side],group[side+'Ranges'][0]);
  if(pos)context[side]=pos;
 }
 const clean=s=>s.replace(/^[，、；：]\s*(?=.)/,'').replace(/\[(?:脚注|尾注)\d+\]/g,'');
 const end=s=>brief(clean(s),group.kind==='replace'?30:64);
 let description='';
 if(grammar)description=label+' · '+grammar;
 else if(bracket){
  if(group.kind==='replace'&&a&&b)description='调整方括号范围'+end(b)+' → '+end(a);
  else if(group.kind!=='replace'&&(a||b))description=(group.kind==='add'?'新增':'删除')+end(a||b)+'的方括号';
  else {
   const clues=['right','left'].map(side=>{
    const pair=group[side+'Ranges'];if(pair.length!==2)return '';
    const inside=english[side].text.slice(pair[0].end,pair[1].start);
    const original=sourceDetail(inside);
    if(original)return original;
    const pos=context[side];if(!pos)return '';
    const cue=compactZh(docs[side].text.slice(pos.start,pos.end)).replace(/^[\[［]+/,'');
    return /\p{Script=Han}/u.test(cue)?clean(cue):'';
   }).filter(Boolean);
   const cue=a||b||clues[0];
   description=label+(group.kind==='replace'?'方括号范围':'方括号')+(cue?' · 涉及'+brief(cue,24):'');
  }
 }else if(group.kind==='replace'&&a&&b)description=label+end(b)+' → '+end(a);
 else if(group.kind!=='replace'&&(a||b))description=label+end(a||b);
 else if(a||b)description=label+' · '+(a?'主案文改为':'参考案文原为')+end(a||b);
 else if(inserted&&inserted===deleted)description=label+' · 两份译文均为'+end(inserted);
 else {
  const old=sourceDetail(group.deleted),next=sourceDetail(group.inserted);
  if(group.kind!=='replace'&&(old||next))description=label+' · 英文原文中的'+(old||next);
  else if(old&&next&&old!==next)description=label+' · '+old+' → '+next;
  else if(old&&old===next)description=label+' · '+brief(old)+'的英文措辞调整';
  else{
   const text=side=>{
    const pos=context[side];if(!pos)return '';
    const raw=compactZh(docs[side].text.slice(pos.start,pos.end));
    return /[\u3400-\u9fff]/.test(raw)?brief(clean(raw),20):'';
   };
   const subject=side=>{
    const raw=group[side==='left'?'inserted':'deleted'];
    const words=phraseMatches(raw).filter(t=>t.words[0]?.length>=2&&/\p{Script=Han}/u.test(t.words[0]));
    const terms=[...new Set(words.map(t=>t.words[0]))].slice(0,3);
    return terms.join('、');
   };
   const details=[subject('right'),subject('left')].filter(Boolean);
   const cue=text('right')||text('left');
   const location=(context.right||context.left)?.level==='section'?'条款':'段落';
   description=label+' · '+(details.length?'原文涉及'+[...new Set(details)].join('、'):cue?'涉及'+cue+'所在'+location:'中文未找到可核验的对应原句');
  }
 }
 const partial=!grammar&&!(inserted&&inserted===deleted&&!bracket)&&(marks.partial||missing.length>0);
 return {...marks,description,context,partial,grammar:!!grammar};
}
function compareOriginals(left,right,options={},english=null){
 if(!english)return compare(left,right,options);
 const result=compare(english.left,english.right,options);
 const projected={...result,englishIds:[english.left.id,english.right.id],basisRanges:{left:options.leftRanges,right:options.rightRanges},
  leftAnnotations:[],rightAnnotations:[],translated:[],paragraphHints:{left:[],right:[]}};
 // When the English source moves an expression within the same clause,
 // both locations can legitimately contain the same translated expression.
 const moved=new Set(),twins=new Map();
 for(const g of result.groups){
  if(g.kind==='replace')continue;
  const key=sourcePhrase(g.inserted||g.deleted).replace(/^the |, the$/g,'');
  if(key.length<5)continue;
  const u=unitAtPosition(parallelUnits(english.left),g.leftStart),v=unitAtPosition(parallelUnits(english.right),g.rightStart);
  if(!u||!v)continue;
  const id=u.start+'/'+v.start+'/'+key,prior=twins.get(id);
  if(prior&&prior.kind!==g.kind){moved.add(prior);moved.add(g);}
  twins.set(id,g);
 }
 for(const group of result.groups){
  const a=translatedMarks(group,'left',english.left,left,english.right,right,moved.has(group));
  const b=translatedMarks(group,'right',english.right,right,english.left,left,moved.has(group));
  const t=chineseSummary(group,{left:a.ranges,right:b.ranges,partial:!a.complete||!b.complete},left,right,english);
  projected.translated[group.change]=t;
  if(t.partial)for(const [side,context] of Object.entries(t.context)){
   if(context.level==='paragraph')projected.paragraphHints[side].push({start:context.start,end:context.end,change:group.change});
  }
  for(const [side,type] of [['left','insert'],['right','delete']])
   for(const range of t[side])projected[side+'Annotations'].push({...range,type,change:group.change});
 }
 return projected;
}
const api={parallelSection,englishEdition,compareOriginals,changeKinds,classifyChange,structuralLabels,filterArticles,listLabels,hash,structure,search,expand,matchArticle,mapKey,normalize,compare,summaries,pageAt,titleKey,topicForTitle};if(typeof module!=='undefined')module.exports=api;root.PactResearch=api;
})(typeof window==='undefined'?globalThis:window);
