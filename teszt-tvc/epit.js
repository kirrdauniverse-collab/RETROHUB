const fs=require('fs');
const t=require('../fejlesztes/v9/tvcgen.js');
for(const k of Object.keys(t.TEMPLATES)){
  const r=t.TEMPLATES[k].build({title:k.replace('_mc','').toUpperCase(),difficulty:3,speed:6,time:180});
  fs.writeFileSync(__dirname+'/'+k+'.cas',r.cas);
  fs.writeFileSync(__dirname+'/'+k+'.wav',r.wav);
  console.log(k,r.cas.length,r.mcSize,r.wav.length);
}
