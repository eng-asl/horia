// node tests/real.mjs <empty folder>   Reads the real repo with the real program, without a key, so it cannot change anything there.
import fs from 'fs';import path from 'path';import {spawn} from 'child_process';import {createRequire} from 'module';
const pp=createRequire(process.env.PPTR||import.meta.url)('puppeteer-core'),dir=path.resolve(process.argv[2]),W=ms=>new Promise(r=>setTimeout(r,ms));
const P=spawn(path.resolve(import.meta.dirname,'../src-tauri/target/release/nafisa.exe'),{env:{...process.env,HORIA_TEST_DIR:dir,HORIA_TEST_PORT:'9391'}}),t=Date.now();let B,p;
for(let i=0;i<60&&!B;i++)B=await pp.connect({browserURL:'http://127.0.0.1:9391',defaultViewport:null}).catch(()=>W(250));
for(let i=0;i<60&&!p;i++){p=(await B.pages()).find(x=>x.url().includes('tauri.localhost'));if(!p)await W(100)}
let bad=0;
try{
 await p.waitForSelector('#go-edit',{timeout:40000});console.log('ready after',((Date.now()-t)/1000).toFixed(1),'s:',(await p.$eval('.stat',e=>e.textContent)).slice(0,60));
 console.log('files:',fs.readdirSync(dir+'/work',{recursive:true}).length);
 console.log('live:',await p.evaluate(()=>window.__TAURI__.core.invoke('live')));
 await p.click('#history');await p.waitForSelector('.list li');console.log('history:',(await p.$$('.list li')).length,'versions');
}catch(e){bad=1;console.log('FAIL',e.message)}
B.disconnect();P.kill();process.exit(bad);
