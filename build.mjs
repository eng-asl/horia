// node build.mjs [outdir]   Turns content/ into a ready website. No packages needed.
import fs from 'fs';import path from 'path';import {gather,generated,browserFiles} from './site/files.mjs';
const out=process.argv[2]||'dist',J={};for(const f of fs.readdirSync('content',{recursive:true}).map(String))if(f.endsWith('.json'))J['content/'+f.replace(/\\/g,'/')]=fs.readFileSync('content/'+f,'utf8');
fs.rmSync(out,{recursive:true,force:true});fs.cpSync('public',out,{recursive:true});fs.mkdirSync(out+'/site',{recursive:true});
for(const f of browserFiles)fs.copyFileSync('site/'+f,`${out}/site/${f}`);
const g=generated(gather(J),process.env.COMMIT||'local');for(const[f,s]of Object.entries(g)){const p=path.join(out,f);fs.mkdirSync(path.dirname(p),{recursive:true});fs.writeFileSync(p,s)}
console.log(Object.keys(g).filter(f=>f.endsWith('.html')).length+' pages in '+out);
