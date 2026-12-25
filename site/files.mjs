// Which files make up the finished website. Shared by build.mjs and the desktop editor, so both publish the same thing.
import {pages,render,themeCss} from './render.mjs';import {mark} from './logo.mjs';
export const browserFiles=['app.js','style.css','tools.mjs','draw.mjs','mathlib.mjs','matlab.mjs'];
export const gather=J=>{const D={site:0,lessons:0,tools:0,matlab:0,review:0,beyond:0,library:0,notes:{}};for(const[f,s]of Object.entries(J)){const k=f.replace(/^content\/|\.json$/g,'');if(k.startsWith('notes/')){const n=JSON.parse(s);D.notes[n.id]=n}else if(k in D)D[k]=JSON.parse(s)}return D};
export function generated(D,commit='local'){const o={},ps=pages(D),home=(D.site.home||'').replace(/\/$/,'');
 for(const l of ['ar','en'])for(const p of ps)o[`${l=='en'?'en/':''}${p.path?p.path+'/':''}index.html`]=render(D,p,l);
 o['404.html']=render(D,{path:'',kind:'nf'},'ar');o['site/theme.css']=themeCss(D.site);o['.nojekyll']='';o['version.json']=JSON.stringify({commit});
 o['icon.svg']=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="-400 -400 800 800">${mark(D.site.theme.plum,'#fff')}</svg>`;
 o['robots.txt']='User-agent: *\nAllow: /\n'+(D.site.public&&home?`Sitemap: ${home}/sitemap.xml\n`:'');
 if(D.site.public&&home)o['sitemap.xml']=`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${['','en/'].flatMap(l=>ps.map(p=>`<url><loc>${home}/${l}${p.path?p.path+'/':''}</loc></url>`)).join('')}</urlset>`;return o}
