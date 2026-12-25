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
// Links inside the site that lead nowhere, as [page, link]. o is what generated() returned.
export function broken(o){const bad=[],has=new Set(Object.keys(o));for(const[f,h]of Object.entries(o)){if(!f.endsWith('.html')||f=='404.html')continue;for(const m of h.matchAll(/<a [^>]*href="([^"]*)"/g)){const u=m[1].split(/[?#]/)[0];if(!u||/^[a-z]+:/i.test(u)||/^(\.\.\/)*(files|up|img)\//.test(u))continue;const p=new URL(u,'http://x/'+f).pathname.slice(1);if(!has.has(p+(p==''||p.endsWith('/')?'index.html':'')))bad.push([f,u])}}return bad}
