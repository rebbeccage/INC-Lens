// The picker reads metadata. Draft hydration and migration belong to the editor.
const HomeLibrary=(()=>{
 const key='plastic-workbench-v2';
 function read(){return JSON.parse(localStorage.getItem(key)||localStorage.getItem('plastic-workbench-v1')||'null');}
 function load(){
  let saved;try{saved=read();}catch{}
  const docs=HomeCatalog.map(d=>({...d,catalogEntry:true}));
  for(const d of saved?.docs||[])if(!docs.some(s=>s.id===d.id)&&!d.demo&&!(['a','b'].includes(d.id)&&/（演示）$/.test(d.name))&&typeof d.text==='string'&&!/^本地研究样例\.(txt|md)$/i.test(d.name))docs.push(d);
  return {docs,left:saved?.left||docs[0]?.id,right:saved?.right||docs[1]?.id,doc(id){return this.docs.find(d=>d.id===id);}};
 }
 function associate(id,meetingId){
  try{const saved=read(),doc=saved?.docs.find(d=>d.id===id);if(!doc)return false;doc.meetingId=meetingId;localStorage.setItem(key,JSON.stringify(saved));return true;}catch{return false;}
 }
 return {load,associate};
})();
