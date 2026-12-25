// The site's content in memory, saving to the laptop, and undo.
export const SITE='http://site.localhost/',PUBLIC='https://eng-asl.github.io/horia/';
const T=window.__TAURI__;export const call=(c,a,o)=>T.core.invoke(c,a,o);export const listen=(n,f)=>T.event.listen(n,e=>f(e.payload));
export let D={},mine={files:[]},R={};
let S={},undoS=[],redoS=[],last='',lastT=0,queue=Promise.resolve();const subs=[];export const onChange=f=>subs.push(f);
const ser=v=>JSON.stringify(v,null,1)+'\n';
const snap=()=>{const o={};for(const k in D)if(k!='notes'&&D[k])o[`content/${k}.json`]=ser(D[k]);for(const[id,n]of Object.entries(D.notes))o[`content/notes/${id}.json`]=ser(n);return o};
export async function load(){if(!R.render)R={...await import(SITE+'site/render.mjs'),...await import(SITE+'site/files.mjs'),...await import(SITE+'site/tools.mjs')};const J=await call('read');mine=J['mine/library.json']?JSON.parse(J['mine/library.json']):{files:[]};delete J['mine/library.json'];D=R.gather(J);S=snap()}
export const get=(p,o=D)=>p.split('.').reduce((a,k)=>a==null?a:a[k],o);
export const set=(p,v)=>{const k=p.split('.'),l=k.pop(),o=k.length?get(k.join('.')):D;if(v===undefined)delete o[l];else o[l]=v};
export let failed=null;
const disk=(p,t)=>{queue=queue.then(()=>call('write',{path:p,text:t})).then(()=>{failed=null},e=>{failed=String(e);subs.forEach(f=>f('fail'))});return queue};
export const saved=()=>queue;
// Save what changed. Typing in one field counts as one undo step.
export function commit(label=''){const N=snap(),old={};for(const p of new Set([...Object.keys(S),...Object.keys(N)]))if(S[p]!==N[p]){old[p]=S[p]??null;disk(p,N[p]??null)}S=N;if(!Object.keys(old).length)return;const now=Date.now();if(label&&label==last&&now-lastT<2500&&undoS.length){const t=undoS.at(-1);for(const p in old)if(!(p in t))t[p]=old[p]}else undoS.push(old);if(undoS.length>300)undoS.shift();redoS=[];last=label;lastT=now;subs.forEach(f=>f('edit'))}
const apply=(from,to)=>{const o=from.pop();if(!o)return false;const back={};for(const p in o){back[p]=S[p]??null;if(o[p]==null)delete S[p];else S[p]=o[p];disk(p,o[p])}to.push(back);D=R.gather(S);last='';subs.forEach(f=>f('all'));return true};
export const undo=()=>apply(undoS,redoS),redo=()=>apply(redoS,undoS),can=()=>[undoS.length>0,redoS.length>0];
// Replace all public words with an older version. Her drafts stay.
export function replaceAll(J){const N=R.gather(J);for(const n of Object.values(D.notes))if(n.draft)N.notes[n.id]=n;D=N;commit()}
export const saveMine=()=>call('write',{path:'mine/library.json',text:ser(mine)});
export const uid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,5);
export const two=v=>v&&typeof v=='object'&&!Array.isArray(v)&&('ar'in v||'en'in v);
export const txt=v=>String(two(v)?v.ar||v.en||'':v??'').replace(/[*`#$\\]/g,'').replace(/\s+/g,' ').trim();
const slug=s=>s.replace(/\.[^.]+$/,'').normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,40);
export const upload=(path,bytes)=>call('put',bytes,{headers:{path}});
export async function addPdf(file,where){const name=`${slug(file.name)||'file'}-${uid()}.pdf`;await upload(where+'files/'+name,new Uint8Array(await file.arrayBuffer()));return{file:'files/'+name,size:file.size,title:file.name.replace(/\.pdf$/i,'').replace(/_/g,' ')}}
// Pictures become WebP, at most 1600 px wide, and lose their location data.
export async function addImage(file){const b=await createImageBitmap(file),k=Math.min(1,1600/Math.max(b.width,b.height)),c=document.createElement('canvas');c.width=Math.max(1,b.width*k);c.height=Math.max(1,b.height*k);c.getContext('2d').drawImage(b,0,0,c.width,c.height);const w=await new Promise(r=>c.toBlob(r,'image/webp',.88)),p=`up/${slug(file.name)||'photo'}-${uid()}.webp`;await upload('public/'+p,new Uint8Array(await w.arrayBuffer()));return p}
export const allImages=()=>[...new Set([...JSON.stringify(D).matchAll(/"((?:img|up)\/[^"]+\.webp)"/g)].map(m=>m[1]).concat(['hero','bust','portrait','autumn','baking','cat_peek_happy','cat_peek_open','cat_peek_side','cat_sit_happy','cat_walk_happy','cat_walk_side','cat_walk_wide'].map(x=>`img/${x}.webp`)))];
const E={offline:'النت مش واصل، أو GitHub مش بيرد. شغلك محفوظ على الجهاز، جرّبي تاني كمان شوية.','no-token':'لسه مفيش مفتاح نشر على الجهاز ده.',token:'مفتاح النشر خلصت مدته أو اتلغى. محتاجة مفتاح جديد من أحمد.',scope:'المفتاح ده مالوش صلاحية يكتب في موقعك. لازم يبقى معمول لـ horia ومعاه Contents: Read and write.','token-kind':'ده مش المفتاح الصح. المفتاح بيبدأ بـ github_pat_',limit:'GitHub طلب نستنى شوية. جرّبي كمان ساعة، وشغلك محفوظ.',again:'النشر وقف في آخر خطوة. دوسي انشري تاني.',kind:'الملف ده مش PDF سليم، أو الصورة نوعها مش مدعوم.',big:'الملف أكبر من 95 ميجا، وGitHub مش بيقبله. صغّري الـ PDF الأول.',path:'اسم الملف أو مكانه مش مظبوط.'};
export const say=e=>{e=String(e?.message||e);return E[e]||(e.startsWith('broken')?'فيه ملف محتوى مش سليم: '+e.slice(8):'حصلت مشكلة. التفاصيل: '+e)};
