(function(root){
'use strict';
let active=null,anchor=null;
const bubble=document.createElement('div');bubble.id='hintBubble';bubble.className='hint-bubble';bubble.role='tooltip';bubble.hidden=true;document.body.append(bubble);
function position(panel,button){
 const r=button.getBoundingClientRect(),gap=10,pad=14;
 panel.style.left='0px';panel.style.top='0px';
 const box=panel.getBoundingClientRect(),left=Math.max(pad,Math.min(innerWidth-box.width-pad,r.left+r.width/2-box.width/2));
 const top=r.bottom+gap+box.height<=innerHeight-pad?r.bottom+gap:Math.max(pad,r.top-box.height-gap);
 panel.style.left=left+'px';panel.style.top=top+'px';
}
function close(focus=false){if(!active)return;const button=anchor;active instanceof HTMLDialogElement?active.close():active.hidden=true;button?.setAttribute('aria-expanded','false');button?.removeAttribute('aria-describedby');active=anchor=null;if(focus)button?.focus({preventScroll:true});}
function open(panel,button){if(active===panel&&anchor===button){close();return;}close();anchor=button;active=panel;panel instanceof HTMLDialogElement?panel.show():panel.hidden=false;button.setAttribute('aria-expanded','true');if(panel===bubble)button.setAttribute('aria-describedby',bubble.id);position(panel,button);}
document.addEventListener('click',e=>{const button=e.target.closest('[data-hint]');if(button){bubble.textContent=button.dataset.hint;open(bubble,button);return;}if(active&&!active.contains(e.target)&&!anchor?.contains(e.target))close();});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&active){e.preventDefault();close(true);}});
window.addEventListener('resize',()=>{if(active)position(active,anchor);});
const helpButton=document.getElementById('homeHelp');
if(helpButton){
 const instructions=helpButton.dataset.help==='workspace'?`
 <ol>
  <li><strong>对照模式</strong><p>并排阅读两份原件，以参考案文为基准，查看主案文的删除、新增和表述替换。</p></li>
  <li><strong>查看区别</strong><p>先在两栏顶部的文件名下拉框中选择主案文和参考案文，再在主案文标题下的条款目录中选定条款。参考栏会自动匹配，也可在其目录中改选。选好后，点“有什么区别”查看结果，点“定位原文”核对文字。</p></li>
  <li><strong>修订模式</strong><p>对照参考原文，编辑主案文的研究稿。新增文字显示蓝色下划线，删除文字显示红色删除线。点“清理预览”查看接受全部修订后的正文，点“导出 Word”选择修订版或清理版。</p></li>
  <li><strong>阅读排版</strong><p>拖动底部滑块，可同时调整两栏字号和行距。行距分为紧凑、普通、宽松三档。</p></li>
  <li><strong>标黄</strong><p>在任一栏选中文字，点“标黄”。再次选中已标黄的文字可取消。也可按 Alt + Shift + H。</p></li>
  <li><strong>右上角“…”</strong><p>修订时可切换“显示修订”。双栏阅读时可开启“同步滚动”或点“等分两栏”恢复等宽。也可在此切换深色或浅色外观。</p></li>
 </ol>`:` <ol><li><strong>选择案文</strong><p>按会议筛选或滚动浏览文件，可点选，也可拖入“主”或“参”栏。</p></li>
 <li><strong>查看区别</strong><p>选择“开始对照”，按条款定位，打开“有什么区别”查看从参考案文到主案文的变化。</p></li>
 <li><strong>修订主案文</strong><p>进入“修订模式”编辑研究稿，可导出带修订痕迹的 Word 或清理版。稿件保存在当前浏览器。</p></li></ol>`;
 const template=document.createElement('template');
 template.innerHTML=`<dialog id="helpDialog" aria-labelledby="helpTitle">
 <div class="dialog-head"><h2 id="helpTitle">使用帮助</h2><form method="dialog"><button aria-label="关闭使用帮助" autofocus>×</button></form></div>
${instructions}
</dialog>`;
 const dialog=template.content.firstElementChild;
 document.body.append(dialog);
 helpButton.onclick=()=>{
  close();
  dialog.showModal();
  helpButton.setAttribute('aria-expanded','true');
 };
 dialog.addEventListener('close',()=>{
  helpButton.setAttribute('aria-expanded','false');
  helpButton.focus({preventScroll:true});
 });
}
const scanButton=document.getElementById('mobileScan');
if(scanButton){
 const panel=document.createElement('section');
 panel.id='scanPanel';panel.hidden=true;panel.setAttribute('role','dialog');panel.setAttribute('aria-labelledby','scanTitle');
 panel.innerHTML='<header><strong id="scanTitle">手机端</strong><button type="button" aria-label="关闭二维码">×</button></header><img alt="INC Lens 手机端二维码" width="500" height="500">';
 document.body.append(panel);
 const dismiss=panel.querySelector('button');
 scanButton.onclick=()=>{
  const image=panel.querySelector('img');
  if(!image.hasAttribute('src'))image.src='assets/mobile-qr.jpg';
  panel.hidden=false;scanButton.setAttribute('aria-expanded','true');position(panel,scanButton);dismiss.focus({preventScroll:true});
 };
 dismiss.onclick=()=>{panel.hidden=true;scanButton.setAttribute('aria-expanded','false');scanButton.focus({preventScroll:true});};
 window.addEventListener('resize',()=>{if(!panel.hidden)position(panel,scanButton);});
}
root.QuietUI={open,close};
})(window);
