// A small GitHub in memory: enough of the git API for the editor, with a key that works, one that cannot write, and a switch for no internet.
import http from 'http';import fs from 'fs';import path from 'path';import crypto from 'crypto';
export const sha=b=>crypto.createHash('sha1').update(`blob ${b.length}\0`).update(b).digest('hex');
export async function mock(root,dist){const blobs={},trees={},commits={},refs={};let n=0,t=Date.UTC(2026,11,25);const id=()=>crypto.createHash('sha1').update('x'+ ++n).digest('hex');
 const add=b=>{const s=sha(b);blobs[s]=b;return s},commit=(branch,tree,message,parent)=>{const T=id(),c=id();trees[T]=tree;commits[c]={tree:T,message,parent,date:new Date(t+=60000).toISOString()};refs[branch]=c;return c};
 const files=(d,pre)=>Object.fromEntries(fs.readdirSync(d,{recursive:true}).map(String).filter(f=>fs.statSync(path.join(d,f)).isFile()).map(f=>[pre+f.replace(/\\/g,'/'),add(fs.readFileSync(path.join(d,f)))]));
 commit('main',{...files(root+'/content','content/'),...files(root+'/site','site/'),...files(root+'/public','public/'),'README.md':add(Buffer.from('x')),'editor/x.rs':add(Buffer.from('y'))},'first');commit('gh-pages',files(dist,''),'Site');
 const M={blobs,trees,commits,refs,commit,add,down:false,fail:null,writes:[],files:b=>trees[commits[refs[b]].tree],text:(b,p)=>blobs[M.files(b)[p]]?.toString()};
 const s=http.createServer((q,r)=>{let B=[];q.on('data',d=>B.push(d)).on('end',()=>{if(M.down)return q.socket.destroy();const j=(c,v)=>{r.writeHead(c,{'content-type':'application/json'});r.end(JSON.stringify(v))};const u=new URL(q.url,'http://x'),b=B.length?JSON.parse(Buffer.concat(B)):null,p=decodeURIComponent(u.pathname);let m;
  if(p=='/home/version.json')return r.end(M.text('gh-pages','version.json'));
  if((m=p.match(/^\/raw\/eng-asl\/horia\/(\w+)\/(.+)$/))){const x=blobs[trees[commits[m[1]]?.tree]?.[m[2]]];r.writeHead(x?200:404);return r.end(x)}
  const a=p.replace('/api/repos/eng-asl/horia',''),key=q.headers.authorization;if(key&&!/github_pat_(good|readonly)/.test(key))return j(401,{message:'Bad credentials'});
  if(q.method!='GET'){if(!key)return j(401,{});if(!key.endsWith('github_pat_good'))return j(403,{message:'Resource not accessible'});M.writes.push(q.method+' '+a);if(M.fail?.(a,b))return j(500,{})}
  if((m=a.match(/^\/git\/ref\/heads\/(.+)$/)))return j(200,{object:{sha:refs[m[1]]}});
  if((m=a.match(/^\/git\/trees\/(\w+)$/))&&q.method=='GET'){const x=trees[commits[m[1]]?.tree||m[1]];return j(200,{truncated:false,tree:Object.entries(x).map(([path,sha])=>({path,sha,type:'blob'}))})}
  if((m=a.match(/^\/git\/commits\/(\w+)$/)))return j(200,{tree:{sha:commits[m[1]].tree}});
  if(a=='/git/blobs')return j(201,{sha:add(Buffer.from(b.content,b.encoding=='base64'?'base64':'utf8'))});
  if(a=='/git/trees'){const x=b.base_tree?{...trees[b.base_tree]}:{};for(const e of b.tree){if(e.sha===null)delete x[e.path];else if(e.content!==undefined)x[e.path]=add(Buffer.from(e.content));else{if(!blobs[e.sha])return j(422,{message:'no blob '+e.path});x[e.path]=e.sha}}const i=id();trees[i]=x;return j(201,{sha:i})}
  if(a=='/git/commits'){const i=id();commits[i]={tree:b.tree,message:b.message,parent:b.parents[0],date:new Date(t+=60000).toISOString()};return j(201,{sha:i})}
  if((m=a.match(/^\/git\/refs\/heads\/(.+)$/))){if(commits[b.sha].parent!=refs[m[1]])return j(422,{message:'not a fast forward'});refs[m[1]]=b.sha;return j(200,{})}
  if(a=='/commits'){const o=[];for(let c=refs.main;c;c=commits[c].parent)o.push({sha:c,commit:{message:commits[c].message,committer:{date:commits[c].date}}});return j(200,o)}
  j(404,{message:'no '+a})})});await new Promise(r=>s.listen(0,'127.0.0.1',r));M.url='http://127.0.0.1:'+s.address().port;M.close=()=>s.close();return M}
