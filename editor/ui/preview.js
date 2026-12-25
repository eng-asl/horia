// The live page. Click a word or picture in it to change it.
import {D,R,get,SITE} from './data.js';import {h} from './ui.js';
const CSS=`[data-e]:hover,[data-x]:hover{outline:2px dashed #C04F7C;outline-offset:3px;cursor:text}[data-i]:hover{outline:4px dashed #C04F7C;outline-offset:-4px;cursor:pointer}.on-e{outline:3px solid #C04F7C!important;outline-offset:3px}[contenteditable]{cursor:text;user-select:text;-webkit-user-select:text}.hid{opacity:.3}.ph{opacity:.5}[data-s]>.pale{margin-bottom:0}.hero .ht{pointer-events:auto}[data-s]{position:relative}img[data-i][src=""]{min-width:160px;min-height:120px;background:#E0CFF0}`;
export class Preview{
 constructor(pick){this.pick=pick;this.frame=h('iframe',{title:'الصفحة'});this.n=0;this.page=null;this.lang='ar'}
 html(){return R.render(D,this.page,this.lang,{edit:true,base:SITE}).replace('</head>',`<style>${CSS}</style></head>`)}
 get doc(){return this.frame.contentDocument}
 show(page,lang){this.page=page;this.lang=lang;this.ready=new Promise(r=>this.frame.onload=()=>{this.bind();r()});this.frame.srcdoc=this.html()}
 bind(){const d=this.doc;
  d.addEventListener('click',e=>{const c=e.target.closest('[data-e],[data-x],[data-i]');const a=e.target.closest('a');if(a||c)e.preventDefault();if(c){if(c.isContentEditable)return e.stopPropagation();e.stopPropagation();this.pick(c,a)}else if(!e.target.closest('form,button,.scene,input,textarea,canvas,select')){const s=e.target.closest('[data-b],[data-s]');if(s)this.pick(s)}},true);
  d.addEventListener('keydown',e=>{if(e.ctrlKey&&'zyZY'.includes(e.key)){e.preventDefault();dispatchEvent(new CustomEvent(e.key.toLowerCase()=='z'&&!e.shiftKey?'undo':'redo'))}},true)}
 // Whole page again, keeping the scroll place.
 redraw(){clearTimeout(this.t);this.t=setTimeout(()=>this.now(),180)}
 async now(){clearTimeout(this.t);await this.ready;const d=this.doc,w=this.frame.contentWindow,y=w.scrollY,n=new DOMParser().parseFromString(this.html(),'text/html');n.querySelectorAll('body script[src]').forEach(s=>s.remove());d.body.className=n.body.className;d.body.innerHTML=n.body.innerHTML;d.getElementById('theme').textContent=n.getElementById('theme').textContent;const g=[...n.querySelectorAll('link[href*="googleapis"]')][0]?.href,o=d.querySelector('link[href*="googleapis"]');if(g&&o?.href!=g){o?.remove();d.head.append(h('link',{rel:'stylesheet',href:g}))}d.documentElement.style.scrollBehavior='auto';d.head.querySelectorAll('script').forEach(s=>s.remove());const s=d.createElement('script');s.type='module';s.src=`${SITE}site/app.js?v=${++this.n}`;d.head.append(s);w.scrollTo(0,y)}
 // One text, while typing.
 words(path){const d=this.doc,a=[...d.querySelectorAll(`[data-e="${CSS_(path)}"]`)];for(const x of a)if(!x.isContentEditable)x.innerHTML=(x.hasAttribute('data-md')?R.md:R.rich)(get(path))||'<i class="ph">…</i>';return a.length>0}
 mark(el){this.doc.querySelectorAll('.on-e').forEach(x=>x.classList.remove('on-e'));el?.classList.add('on-e')}
 // Plain text is typed straight on the page.
 inline(el,path,on){const v=String(get(path)??'');if(/[$*`[\]\n#]|^\s*-/.test(v))return false;el.textContent=v;el.contentEditable='plaintext-only';el.focus();const s=this.frame.contentWindow.getSelection();s.selectAllChildren(el);if(v)s.collapseToEnd();const key=e=>{if(e.key=='Enter'||e.key=='Escape'){e.preventDefault();el.blur()}else if(e.key==' '&&el.closest('button,summary')){e.preventDefault();this.doc.execCommand('insertText',false,' ')}};const inp=()=>on(el.textContent.replace(/\u00a0/g,' '));el.addEventListener('keydown',key);el.addEventListener('input',inp);el.addEventListener('blur',()=>{el.removeEventListener('keydown',key);el.removeEventListener('input',inp);el.removeAttribute('contenteditable');this.words(path)},{once:true});return true}}
const CSS_=s=>window.CSS.escape?s.replace(/["\\]/g,'\\$&'):s;
