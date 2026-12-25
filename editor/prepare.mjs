// Copies the fonts and cats the window needs out of the site, so they exist only once in the repo.
import fs from 'fs';
const a=new URL('../public/',import.meta.url),b=new URL('./ui/shared/',import.meta.url);fs.rmSync(b,{recursive:true,force:true});fs.mkdirSync(b,{recursive:true});
fs.cpSync(new URL('fonts',a),new URL('fonts',b),{recursive:true});
for(const f of ['cat_walk_wide','cat_sit_happy','cat_peek_open'])fs.copyFileSync(new URL(`img/${f}.webp`,a),new URL(f+'.webp',b));
