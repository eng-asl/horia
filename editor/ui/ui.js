// Small window helpers shared by every screen.
export const $=(s,r=document)=>r.querySelector(s);
export function h(tag,at={},...kids){const[t,...c]=tag.split('.'),e=document.createElement(t||'div');if(c.length)e.className=c.join(' ');for(const[k,v]of Object.entries(at||{}))if(v!=null&&v!==false){if(k.startsWith('on'))e.addEventListener(k.slice(2),v);else if(k=='html')e.innerHTML=v;else if(k in e&&k!='list'&&k!='style')e[k]=v;else e.setAttribute(k,v===true?'':v)}e.append(...kids.flat().filter(x=>x!=null&&x!==false));return e}
export const btn=(t,on,c='',at={})=>h('button'+(c?'.'+c:'.b'),{type:'button',onclick:on,...at},t);
let tt;export const toast=m=>{const t=$('#toast');t.textContent=m;t.classList.add('on');clearTimeout(tt);tt=setTimeout(()=>t.classList.remove('on'),3800)};
export const box=(...kids)=>{const d=$('#box');d.className='';d.replaceChildren(...kids.flat().filter(Boolean));d.oncancel=null;if(!d.open)d.showModal();return d};
export const close=()=>$('#box').close();
export const ask=(title,text,yes,bad)=>new Promise(r=>{const d=box(h('h2',{},title),h('p',{},text),h('div.row',{},btn(yes,()=>{close();r(true)},bad?'b.bad':'b'),btn('لأ، ارجعي',()=>{close();r(false)},'b.o')));d.oncancel=()=>r(false)});
export const file=(accept,multiple=false)=>new Promise(r=>{const i=h('input',{type:'file',accept,multiple});i.id='file';i.hidden=true;$('#file')?.remove();document.body.append(i);i.onchange=()=>{r([...i.files]);i.remove()};i.oncancel=()=>{r([]);i.remove()};i.click()});
export const seg=(opts,cur,on)=>{const e=h('div.sg');const draw=c=>e.replaceChildren(...opts.map(([v,t])=>btn(t,()=>{draw(v);on(v)},v===c?'on':'x')));draw(cur);return e};
