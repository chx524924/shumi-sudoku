const path = require('path');
const KG = require(path.join(__dirname, '..', 'js', 'killer-gen.js'));
const RULE = { id: 'killer' };
const LEVELS = ['每日', '每周', '每月'];
const TRIALS = 6;
for (const lvl of LEVELS) {
  let gt = [], uni = 0;
  for (let t = 0; t < TRIALS; t++) {
    const s = Date.now(); const out = KG.generate(RULE, lvl); gt.push(Date.now() - s);
    if (!KG.solveAlt(out.extras.cageSums, out.solution, 200000)) uni++;
  }
  console.log(`${lvl} | 生成均=${Math.round(gt.reduce((a,b)=>a+b,0)/gt.length)}ms 最慢=${Math.max(...gt)}ms | 高预算唯一=${uni}/${TRIALS}`);
}
