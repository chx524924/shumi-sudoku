const fs = require('fs');
function load(f){ new Function(fs.readFileSync('js/'+f,'utf8'))(); }
load('variants-data.js'); load('killer-gen.js');
const VD = globalThis.VariantsData;
for (const lv of ['简单','中等','困难','每日','每周','每月']) {
  const times=[], stats=[];
  for (let t=0;t<6;t++){
    const s=Date.now(); const r=globalThis.KillerGen.generate(VD.byId['killer'],lv); const ms=Date.now()-s;
    times.push(ms);
    const cages=r.extras.cageSums;
    stats.push(cages.length+'笼/1格:'+cages.filter(c=>c.cells.length===1).length+'/max:'+Math.max(...cages.map(c=>c.cells.length)));
  }
  console.log(lv.padEnd(2),'耗时',times.join(','),'ms |',stats.join(' | '));
}
