/* VX 各档生成速度探针（改难度后跑）：每档 10 次，看提示数区间与耗时 */
const VX=require('../js/vx-gen.js');
const levels=['简单','中等','困难','每日','每周','每月'];
const marks={ '简单':33,'中等':30,'困难':27,'每日':25,'每周':23,'每月':21 };
for(const lv of levels){
  const times=[]; let gmin=99,gmax=0,bad=0;
  for(let k=0;k<10;k++){
    const t0=Date.now();
    const r=VX.generate({id:'vx'},lv);
    const ms=Date.now()-t0;
    times.push(ms);
    const g=r.puzzle.filter(x=>x).length;
    gmin=Math.min(gmin,g);gmax=Math.max(gmax,g);
    if(!r||!r.puzzle)bad++;
  }
  times.sort((a,b)=>a-b);
  const avg=times.reduce((a,b)=>a+b,0)/times.length;
  console.log(`${lv} (标记${marks[lv]}): 提示数[${gmin}-${gmax}] 耗时ms 最小=${times[0]} 中位=${times[5]} 平均=${avg.toFixed(0)} 最大=${times[9]} 失败=${bad}`);
}
