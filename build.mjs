// node build.mjs [outdir]   Turns content/ into a ready website. No packages needed.
import fs from 'fs';import path from 'path';import {pages,render} from './site/render.mjs';import {mark} from './site/logo.mjs';
const out=process.argv[2]||'dist',J=f=>JSON.parse(fs.readFileSync('content/'+f,'utf8'));
export const load=()=>({site:J('site.json'),lessons:J('lessons.json'),tools:J('tools.json'),matlab:J('matlab.json'),review:J('review.json'),beyond:J('beyond.json'),library:J('library.json'),notes:Object.fromEntries(fs.readdirSync('content/notes').filter(f=>f.endsWith('.json')).map(f=>{const n=J('notes/'+f);return[n.id,n]}))});
const D=load();if(process.env.SITE_URL)D.site.home=process.env.SITE_URL;
fs.rmSync(out,{recursive:true,force:true});fs.cpSync('public',out,{recursive:true});fs.mkdirSync(out+'/site',{recursive:true});
for(const f of ['app.js','style.css','tools.mjs','draw.mjs','mathlib.mjs','matlab.mjs'])fs.copyFileSync('site/'+f,`${out}/site/${f}`);
const put=(f,s)=>{f=path.join(out,f);fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,s)};
const ps=pages(D);for(const l of ['ar','en'])for(const p of ps)put(`${l=='en'?'en/':''}${p.path?p.path+'/':''}index.html`,render(D,p,l));
put('404.html',render(D,{path:'',kind:'nf'},'ar'));
put('icon.svg',`<svg xmlns="http://www.w3.org/2000/svg" viewBox="-400 -400 800 800">${mark(D.site.theme.plum,'#fff')}</svg>`);put('.nojekyll','');
const home=(D.site.home||'').replace(/\/$/,'');put('robots.txt',D.site.public?`User-agent: *\nAllow: /\n${home?`Sitemap: ${home}/sitemap.xml\n`:''}`:'User-agent: *\nAllow: /\n');
if(D.site.public&&home)put('sitemap.xml',`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${['','en/'].flatMap(l=>ps.map(p=>`<url><loc>${home}/${l}${p.path?p.path+'/':''}</loc></url>`)).join('')}</urlset>`);
put('version.json',JSON.stringify({commit:process.env.GITHUB_SHA||'local'}));console.log(`${ps.length*2+1} pages in ${out}`);
