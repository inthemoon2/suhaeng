const fs=require('fs'),path=require('path');
const dir='js';const ex={};
for(const f of fs.readdirSync(dir)){const s=fs.readFileSync(path.join(dir,f),'utf8');const set=new Set();
for(const m of s.matchAll(/export\s+(?:async\s+)?(?:function|const|let|class)\s+(\w+)/g))set.add(m[1]);
for(const m of s.matchAll(/export\s*\{([^}]*)\}/g))m[1].split(',').forEach(x=>set.add(x.trim().split(/\s+as\s+/).pop()));ex[f]=set;}
for(const f of fs.readdirSync(dir)){const s=fs.readFileSync(path.join(dir,f),'utf8');
for(const m of s.matchAll(/import\s*\{([^}]*)\}\s*from\s*'\.\/([\w-]+\.js)'/g)){for(const n of m[1].split(',').map(x=>x.trim().split(/\s+as\s+/)[0]).filter(Boolean)){if(!ex[m[2]]||!ex[m[2]].has(n))console.log('MISSING',f,'->',m[2],n);}}
for(const m of s.matchAll(/import\(\s*'\.\/([\w-]+\.js)'\s*\)/g)){if(!ex[m[1]])console.log('NOFILE',f,m[1]);}}
console.log('done');
