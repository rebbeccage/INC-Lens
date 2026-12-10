(function(root){
'use strict';
const C=typeof module!=='undefined'?require('./clauses.js'):root.ClauseNavigation;
const D=typeof module!=='undefined'?require('./model.js').diff:root.Workbench.diff;
function normalizeRange(raw,start,end){
 const chars=[],starts=[];let lastEnd=start;
 const value=raw.slice(start,end),matches=[...value.matchAll(/\S+|\s+/gu)];
 for(let n=0;n<matches.length;n++){const m=matches[n],at=start+m.index;
  if(/^\s/u.test(m[0])){if(!chars.length||n===matches.length-1)continue;const prev=chars.at(-1),next=matches[n+1]?.[0][0],han=/\p{Script=Han}/u,punctuation=/[，。；：！？、（）《》“”‘’]/u;if(han.test(prev)&&(han.test(next)||punctuation.test(next))||punctuation.test(prev)&&han.test(next))continue;chars.push(' ');starts.push(at);lastEnd=at+m[0].length;}
  else for(let i=0;i<m[0].length;i++){chars.push(m[0][i]);starts.push(at+i);lastEnd=at+i+1;}
 }
 return {text:chars.join(''),starts,end:lastEnd};
}
const numbered=s=>/^(?:\[?\d+(?:\]\[\d+)*\]?\s*[.)、．]|\([a-z\d]+\)|\[?[a-z]{1,3}[.)]|[•●]|[-–]\s)/i.test(s);
// Treat an option as a structural prefix even when its opening bracket spans
// several paragraphs. Its remaining words are ordinary body text.
const optionPrefix=/^[\[［【]*\s*(?:(?:OP\s*\d+[a-z]?(?:\s*(?:bis|ter|quater|alt)(?=\b|\d)\.?)*(?:\s*\d+)?\.?|Alt\.?\s*OP\s*\d+|(?:Sub[- ]?)?Option\s*\d+(?:\s*,\s*sub[- ]?option\s*\d+)?)(?=\s|[.\]:*,;—-]|$)|(?:第\s*[\d零一二三四五六七八九十]+\s*款\s*(?:[a-z]\s*项\s*)?(?:备+选)?(?:案文)?方[案向]|(?:次级|子)?案文方[案向]|(?:备选)?方案(?=\s*\d))(?:\s*(?:之[二三四五六七八九十]+|前款|\d+))?(?:[，、]\s*次级案文方案\s*\d+)?(?:和\d+的共同(?:规定|措施))?|(?:上述(?:次级)?案文方案[^。；]{0,45}的共同(?:备选)?条款|provisions common\b|additional options\b))/i;
const option=s=>optionPrefix.test(s);
const metadata=s=>/^(?:UNEP\/PP\/\S+|\d{1,3}|UNITED|NATIONS|UNITED NATIONS|Distr\.:.*|Original:.*|机器翻译版本.*|联合国|\d{1,2}\s+(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{4})\s*$/.test(s);
// Match only the structural label at the start, leaving prose and cross-references alone.
const structuralMarker=/^[\[［]?(?:OP\s*\d+(?:\s*(?:bis|ter|alt)\.?)*(?:\s+\d+)?\.?|(?:sub[- ]?)?option\s*\d+|alt\.?\s*(?:op\s*\d+|title\s*[:：])|(?:附录|附件)\s*[A-GⅠⅡⅢ]|article\s+\d+(?:\s*(?:bis|ter))?|(?:part|appendix|annex)\s+(?:[ivxlcdm]+|\d+|[a-z])\b|第\s*[零〇一二三四五六七八九十百千\d]+\s*(?:条|编|章|节|款|项|部分)(?:\s*(?:备选)?案文方案)?(?:\s*之[二三四五]|\s*\d+)?|(?:次级)?案文方案\s*\d+|(?:备选|替代)标题\s*[:：]|[（(](?:[a-z]+|\d+|[一二三四五六七八九十]+)[）)]|(?:\d+|[a-z]|[ivxlcdm]+|[一二三四五六七八九十]+)[.)、．](?!\d))/i;
function markerLength(block){
 if(block.listMarkerLength)return block.listMarkerLength;
 if(block.kind==='metadata'||block.kind==='footnote')return 0;
 return (block.text.match(optionPrefix)||block.text.match(structuralMarker))?.[0].length||0;
}
// Anchor annotations to unchanged source characters, including in an edited draft.
const annotationCache=new WeakMap();
function importedNotes(text){
 const heading=text.match(/^(?:FOOTNOTES|ENDNOTES|脚注|尾注)\s*$/m);
 if(!heading)return [];
 const entries=[...text.slice(heading.index).matchAll(/^\[(\d+)\][ \t]+/gm)];
 const byNumber=new Map();
 for(const ref of text.slice(0,heading.index).matchAll(/\[(?:Footnote|Endnote|脚注|尾注)\s+(\d+)\]/gi)){
  if(!byNumber.has(ref[1]))byNumber.set(ref[1],[]);
  byNumber.get(ref[1]).push([ref.index,ref.index+ref[0].length]);
 }
 return entries.flatMap((m,i)=>{
  const start=heading.index+m.index,end=heading.index+(entries[i+1]?.index??text.length-heading.index);
  const refs=byNumber.get(m[1]);
  return refs?[{start,end:start+text.slice(start,end).trimEnd().length,number:m[1],refs}]:[];
 });
}
function readingAnnotations(raw,source){
 const notes=source.footnotes||(!source.bundledSource&&source.text?importedNotes(source.text):[]),terms=source.glossaryTerms||[];
 if(!notes.length&&!terms.length&&!source.listMarkers?.length)return {notes:[],terms:[],hidden:[],listMarkers:[]};
 const cached=annotationCache.get(source);
 if(cached?.raw===raw)return cached;
 let segments=null;
 if(raw!==source.text){
  let before=0,after=0;segments=[];
  for(const s of D(source.text,raw).segments){
   if(s.type==='equal')segments.push({start:before,end:before+s.text.length,shift:after-before});
   if(s.type!=='insert')before+=s.text.length;
   if(s.type!=='delete')after+=s.text.length;
  }
 }
 function locate(start,end){
  if(!segments)return {start,end};
  const part=segments.find(s=>s.start<=start&&s.end>=end);
  return part?{start:start+part.shift,end:end+part.shift}:null;
 }
 const result={raw,terms:[],notes:[],hidden:[],listMarkers:(source.listMarkers||[]).map(m=>locate(m.start,m.end)).filter(Boolean)};
 for(const t of terms){const pos=locate(t.start,t.end);if(pos)result.terms.push({...t,...pos});}
 for(const note of notes){
  const definition=Number.isInteger(note.start)?locate(note.start,note.end):null;
  const body=note.body||source.text.slice(note.start,note.end).replace(/^\s*(?:\[\d+\]|\d+)\s*/,'').replace(/\s+/g,' ').trim();
  const refs=note.refs.map(([a,b])=>locate(a,b)).filter(Boolean);
  if(definition)result.hidden.push(definition);
  for(const ref of refs)result.notes.push({...ref,number:note.number,body});
 }
 // A Word end-of-document notes heading is hidden only with its note list.
 const heading=source.text.match(/^ *(?:FOOTNOTES|ENDNOTES|脚注|尾注) *$/m);
 if(heading&&result.hidden.length){
  const pos=locate(heading.index,heading.index+heading[0].length);
  if(pos)result.hidden.push(pos);
 }
 result.hidden.sort((a,b)=>a.start-b.start);
 annotationCache.set(source,result);return result;
}
const projectedOriginals=new WeakMap();
function project(raw,source={}){
 const cached=projectedOriginals.get(source);
 if(cached&&cached.raw===raw)return cached;
 const catalog=typeof module!=='undefined'?require('./source-tables.js'):root.SourceTables;
 const record=catalog?.[source.id],tables=raw===source.text&&record?.textSha256===source.textSha256?record?.tables||[]:[];
 const cellEdges=new Set(tables.flatMap(t=>t.rows.flat().flatMap(c=>c.pieces.flat())));

 const headings=C.build(raw,source),blocks=[],annotations=readingAnnotations(raw,source);
 function add(start,end,kind='paragraph',heading=null){const p=normalizeRange(raw,start,end);if(!p.text)return;blocks.push({rawStart:start,rawEnd:end,kind,heading,...p});}
 function body(start,end){
  let a=null,b=null,kind='paragraph',cursor=start,gap=false,depth=0,previous='';
  const flush=()=>{if(a!==null)add(a,b,kind);a=b=null;kind='paragraph';depth=0;previous='';};
  for(const line of raw.slice(start,end).split('\n')){
   const trimmed=line.trim(),leading=line.length-line.trimStart().length,x=cursor+leading,y=cursor+line.trimEnd().length;
   cursor+=line.length+1;
   if(!trimmed){gap=true;continue;}
   const meta=metadata(trimmed),toc=/\.{4}|\t\d+\s*$/.test(line),newItem=numbered(trimmed)||/^[（(][a-z一二三四五六七八九十\d]+[)）]/i.test(trimmed)||option(trimmed),footnote=/^\[\d+\]\s/.test(trimmed);
   if(meta||toc){flush();add(x,y,meta?'metadata':'contents');continue;}
   // Extraction can insert a blank line inside a bracketed phrase. Keep
   // explicit options, list labels and complete sentences as paragraph breaks.
   const unfinished=previous&&!/[.!?;。！？；][\]］”’]*$/.test(previous);
   const continuation=unfinished&&(depth>0||/^[\[［](?:and\b|or\b|including\b|以及|或者|包括)/i.test(trimmed));
   if(newItem||footnote||(gap&&!continuation))flush();
   gap=false;
   for(const c of trimmed){if(c==='['||c==='［')depth++;else if(c===']'||c==='］')depth=Math.max(0,depth-1);}
   previous=trimmed;
   if(a===null){a=x;kind=option(trimmed)?'option':footnote?'footnote':/^(?:\([a-z\d]+\)|\[?[a-z]{1,3}[.)])/i.test(trimmed)?'subparagraph':numbered(trimmed)?'numbered':'paragraph';}
   b=y;
  }
  flush();
 }
 let cursor=0;
 const breaks=[...Array.from(cellEdges,start=>({start,end:start})),...headings.filter(h=>!h.navigationOnly).map(h=>({start:h.start,end:h.end,heading:h})),
  ...annotations.terms.filter(t=>t.paragraph).map(t=>({start:t.start-(t.lead||0),end:t.start-(t.lead||0)})),
  ...annotations.hidden.map(n=>({...n,note:true}))].sort((a,b)=>a.start-b.start||b.end-a.end);
 for(const point of breaks){
  if(point.start<cursor)continue;
  body(cursor,point.start);
  if(point.note)add(point.start,point.end,'note-definition');
  else if(point.heading)add(point.start,point.end,point.heading.level===1?'part':'heading',point.heading);
  cursor=point.end;
 }
 body(cursor,raw.length);
 const text=[],boundaries=[];let displayLength=0;
 for(const block of blocks){
  const marker=annotations.listMarkers.find(m=>m.start===block.rawStart);
  if(marker)block.listMarkerLength=marker.end-marker.start;
  if(text.length){const from=boundaries.at(-1),to=block.starts[0],mid=from+Math.floor((to-from)/2);boundaries.pop();boundaries.push(from,mid);text.push('\n\n');displayLength+=2;}
  // Highlight an explicitly defined quoted term, never a mere mention in prose.
  if(!block.heading&&block.kind!=='note-definition'){
   const match=block.text.match(/^(?:\[?\s*(?:\([a-z\d]+\)|[a-z\d]+[.、．])\s*)?\[?\s*([“"「][^”"」\n]{1,100}[”"」])\s*(?:means\b|refers to\b|(?:是|系)?指)/iu);
   if(match){const start=block.text.indexOf(match[1]);block.definedTerm={a:start,b:start+match[1].length};}
  }
  block.displayStart=displayLength;
  for(const start of block.starts)boundaries.push(start);boundaries.push(block.end);text.push(block.text);displayLength+=block.text.length;block.displayEnd=displayLength;
 }
 const result={raw,tables,annotations,text:text.join(''),boundaries:boundaries.length?boundaries:[0],blocks};
 if(raw===source.text)projectedOriginals.set(source,result);
 return result;
}
function displayOffset(projection,rawOffset){
 let a=0,b=projection.boundaries.length-1;
 while(a<b){const m=(a+b)>>1;if(projection.boundaries[m]<rawOffset)a=m+1;else b=m;}
 return a;
}
function edit(raw,projection,next){
 if(next===projection.text)return {raw,projection};
 const result=D(projection.text,next),parts=[raw.slice(0,projection.boundaries[0])],boundaries=[];let old=0,size=parts[0].length;
 for(const segment of result.segments){
  if(segment.type==='delete'){old+=segment.text.length;continue;}
  if(segment.type==='insert'){for(let i=0;i<segment.text.length;i++)boundaries.push(size+i);parts.push(segment.text);size+=segment.text.length;continue;}
  const start=projection.boundaries[old],end=projection.boundaries[old+segment.text.length];
  for(let i=0;i<segment.text.length;i++)boundaries.push(size+projection.boundaries[old+i]-start);
  parts.push(raw.slice(start,end));size+=end-start;old+=segment.text.length;
 }
 boundaries.push(size);parts.push(raw.slice(projection.boundaries.at(-1)));
 return {raw:parts.join(''),projection:{text:next,boundaries}};
}
function compare(left,right,leftSource={},rightSource={}){
 const a=project(right,rightSource),b=project(left,leftSource),x=a.blocks.map((p,i)=>p.text+(i<a.blocks.length-1?'\n\n':'')),y=b.blocks.map((p,i)=>p.text+(i<b.blocks.length-1?'\n\n':''));
 const segments=[];let degraded=false;
 const push=(type,text)=>{if(!text)return;if(segments.at(-1)?.type===type)segments.at(-1).text+=text;else segments.push({type,text});};
 const flush=(oldText,newText)=>{const part=D(oldText,newText);degraded||=part.degraded;for(const s of part.segments)push(s.type,s.text);};
 if(x.length*y.length>5000000)flush(a.text,b.text);
 else{
  // Exact paragraph anchors bound word comparison to the text between anchors.
  // Unlike a whole-document fallback, shared articles stay ordinary readable text.
  const dp=Array.from({length:x.length+1},()=>new Uint16Array(y.length+1));
  for(let i=x.length-1;i>=0;i--)for(let j=y.length-1;j>=0;j--)dp[i][j]=x[i]===y[j]?dp[i+1][j+1]+1:Math.max(dp[i+1][j],dp[i][j+1]);
  let i=0,j=0,old=[],next=[];
  const pending=()=>{flush(old.join(''),next.join(''));old=[];next=[];};
  while(i<x.length||j<y.length){if(i<x.length&&j<y.length&&x[i]===y[j]){pending();push('equal',x[i]);i++;j++;}else if(j<y.length&&(i===x.length||dp[i][j+1]>dp[i+1][j]))next.push(y[j++]);else old.push(x[i++]);}pending();
 }
 let oldOffset=0,newOffset=0,group=-1,changed=false;const leftAnnotations=[],rightAnnotations=[];
 for(const s of segments){if(s.type==='equal'){changed=false;oldOffset+=s.text.length;newOffset+=s.text.length;}else{if(!changed)group++;changed=true;s.change=group;if(s.type==='insert'){leftAnnotations.push({start:b.boundaries[newOffset],end:b.boundaries[newOffset+s.text.length],type:s.type,change:group});newOffset+=s.text.length;}else{rightAnnotations.push({start:a.boundaries[oldOffset],end:a.boundaries[oldOffset+s.text.length],type:s.type,change:group});oldOffset+=s.text.length;}}}
 return {segments,count:group+1,degraded,leftAnnotations,rightAnnotations,leftProjection:b,rightProjection:a};
}
function findRanges(text,queries){
 const found=[];
 for(const query of queries){if(!query.trim())continue;const pattern=query.trim().split(/\s+/u).map(word=>Array.from(word,ch=>'\\u{'+ch.codePointAt(0).toString(16)+'}').join('')).join('\\s+');for(const match of text.matchAll(new RegExp(pattern,'giu')))found.push([match.index,match.index+match[0].length]);}
 return found.sort((a,b)=>a[0]-b[0]).filter((r,i,all)=>!i||r[0]>=all[i-1][1]);
}
const api={readingAnnotations,markerLength,project,displayOffset,edit,compare,findRanges};if(typeof module!=='undefined')module.exports=api;root.DocumentLayout=api;
})(typeof window==='undefined'?globalThis:window);
