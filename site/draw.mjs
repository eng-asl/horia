// Drawing helpers shared by the build, the browser and the editor preview. Colours are CSS variables so the theme can change them.
export const C={ink:'var(--ink)',plum:'var(--plum)',pink:'var(--pink)',rose:'var(--rose)',lilac:'var(--lilac)',paper:'var(--paper)',box:'#DDB380',boxd:'#C49259'};
let base='',big=1;export const setBase=b=>{base=b};export const setText=b=>{big=b};
export const fx=(n,d=2)=>{if(!isFinite(n))return '∞';const s=(+n.toFixed(d)).toString();return s.replace('-','−')};
export const esc=s=>String(s??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
export const g=(x,y,s,i,r=0)=>`<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${r.toFixed(1)}) scale(${s})">${i}</g>`;
export const st=(d,w=5,c=C.ink)=>`<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
export const L=(a,b,c,d,col=C.ink,w=2,da='')=>`<path d="M${a.toFixed(1)},${b.toFixed(1)} L${c.toFixed(1)},${d.toFixed(1)}" stroke="${col}" stroke-width="${w}" fill="none" stroke-linecap="round"${da?` stroke-dasharray="${da}"`:''}/>`;
export const T=(x,y,t,o={})=>`<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" text-anchor="${o.a||'middle'}" font-size="${(o.s||18)*big}" fill="${o.c||C.ink}" class="${o.k||'tm'}"${o.w?` font-weight="${o.w}"`:''}${o.i?' font-style="italic"':''}>${esc(t)}</text>`;
export const N=(x,y,t,o={})=>T(x,y,t,{k:'tn',w:700,...o});
export const W=(x,y,t,o={})=>T(x,y,t,{k:'tw',...o});
export const svg=(w,h,i,label='')=>`<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(label)}">${i}</svg>`;
const CAT={walk:[-113.75,-174,221,177.5],sit:[-64.5,-202.25,175.75,210.25],peek:[-64.5,-105.75,129,117.75]};
export const cat=(pose='walk_side',s=1)=>{const[x,y,w,h]=CAT[pose.split('_')[0]];return `<image href="${base}img/cat_${pose}.webp" x="${x*s}" y="${y*s}" width="${w*s}" height="${h*s}"/>`};
export const ball=(r=26,c=C.pink)=>`<circle cy="${-r}" r="${r}" fill="${c}" stroke="${C.ink}" stroke-width="4"/><path d="M${-r*.5},${-r*1.35} a${r*.62},${r*.62} 0 0 1 ${r*.45},${-r*.3}" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round"/>`;
export const dot=(x,y,r=11,c=C.pink)=>`<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r}" fill="${c}" stroke="${C.ink}" stroke-width="4"/>`;
export const box=(w=130,h=80,pose='',lab='')=>{const o=`stroke="${C.ink}" stroke-width="${w<30?1.5:4}" stroke-linejoin="round"`,i=Math.min(6,w/6),t=w<30?Math.min(6,w/4):14;return `<path d="M${-w/2+i},${-h-t} H${w/2-i} L${w/2},${-h} H${-w/2}Z" fill="${C.boxd}" ${o}/><rect x="${-w/2}" y="${-h}" width="${w}" height="${h}" fill="${C.box}" ${o}/>${pose?g(0,-h,Math.min(w/138,1),cat('peek_'+pose)):''}${lab!==''?N(0,-h/2+9,lab,{s:Math.min(26,w/3.4)}):''}`};
export function plot(w,h,[a,b],[c,d]){const X=x=>(x-a)/(b-a)*w,Y=y=>h-(y-c)/(d-c)*h;
 const path=(f,p=a,q=b,n=320)=>{let s='',pen=0,last=0;for(let i=0;i<=n;i++){const x=p+(q-p)*i/n,y=f(x);if(!isFinite(y)||y>d+4*(d-c)||y<c-4*(d-c)){pen=0;continue}if(pen&&Math.abs(y-last)>3*(d-c))pen=0;s+=(pen?'L':'M')+X(x).toFixed(1)+','+Y(y).toFixed(1);pen=1;last=y}return s||'M0,0'};
 const step=(r,n)=>{const q=r/n,p=10**Math.floor(Math.log10(q)),m=q/p;return p*(m<1.5?1:m<3.5?2:m<7.5?5:10)};
 return{X,Y,w,h,path,
  grid:(sx=step(b-a,9),sy=step(d-c,6))=>{let s='';for(let x=Math.ceil(a/sx)*sx;x<=b+1e-9;x+=sx)s+=L(X(x),0,X(x),h,C.lilac,1.5);for(let y=Math.ceil(c/sy)*sy;y<=d+1e-9;y+=sy)s+=L(0,Y(y),w,Y(y),C.lilac,1.5);return s},
  ticks:(pi,sx=step(b-a,w<500?5:9),sy=step(d-c,5))=>{let s='';const y0=Math.min(Math.max(Y(0),4),h-30),x0=Math.min(Math.max(X(0),4),w-44);if(pi){const q=(b-a)>8*Math.PI?2:(b-a)>3.2*Math.PI?1:.5;for(let k=Math.ceil(a/Math.PI/q);k*q*Math.PI<=b;k++){if(!k)continue;const v=k*q,n=v%1?`${v*2==1?'':v*2==-1?'−':fx(v*2)}π/2`:`${v==1?'':v==-1?'−':fx(v)}π`;s+=L(X(v*Math.PI),y0-5,X(v*Math.PI),y0+5,C.ink,2)+T(X(v*Math.PI),y0+25,n,{s:18,i:1})}}else for(let x=Math.ceil(a/sx)*sx;x<=b;x+=sx)if(Math.abs(x)>1e-9&&X(x)>14&&X(x)<w-14)s+=T(X(x),y0+24,fx(x),{s:16});for(let y=Math.ceil(c/sy)*sy;y<=d;y+=sy)if(Math.abs(y)>1e-9&&Y(y)>14&&Y(y)<h-8)s+=T(x0+8,Y(y)+5,fx(y),{s:16,a:'start'});return s},
  axes:()=>(c<=0&&d>=0?L(0,Y(0),w,Y(0),C.ink,2.5):'')+(a<=0&&b>=0?L(X(0),0,X(0),h,C.ink,2.5):''),
  curve:(f,col=C.plum,wd=5,p,q)=>st(path(f,p,q),wd,col)}}
export const range=(f,a,b,min=1)=>{const v=[];for(let i=0;i<=240;i++){const y=f(a+(b-a)*i/240);if(isFinite(y))v.push(y)}if(!v.length)return[-1,1];v.sort((p,q)=>p-q);const k=Math.floor(v.length*.03);let lo=v[k],hi=v[v.length-1-k];if(hi-lo<v.at(-1)-v[0]&&(v.at(-1)-v[0])<6*(hi-lo)){lo=v[0];hi=v.at(-1)}if(hi-lo<min){const m=(hi+lo)/2;lo=m-min/2;hi=m+min/2}const p=(hi-lo)*.14;return[lo-p,hi+p]};
