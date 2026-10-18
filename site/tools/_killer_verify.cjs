const path = require('path');
const KG = require(path.join(__dirname, '..', 'js', 'killer-gen.js'));
const RULE = { id: 'killer' };
const LEVELS = ['简单', '中等', '困难', '每日', '每周', '每月'];

function singleCageCount(cages) { return cages.filter(c => c.cells.length === 1).length; }
function maxCage(cages) { return Math.max(...cages.map(c => c.cells.length)); }
function avg(arr) { return arr.reduce((a, b) => a + b, 0) / arr.length; }

const TRIALS = 12;
for (const lvl of LEVELS) {
  let genTimes = [], singles = [], maxes = [], uniqueHigh = 0;
  for (let t = 0; t < TRIALS; t++) {
    const s = Date.now();
    const out = KG.generate(RULE, lvl);
    genTimes.push(Date.now() - s);
    const cages = out.extras.cageSums;
    singles.push(singleCageCount(cages));
    maxes.push(maxCage(cages));
    // 高预算双重校验唯一性（solveAlt 返回 {found,complete}：!found && complete = 唯一）
    const res = KG.solveAlt(cages, out.solution, 300000);
    const isUnique = !res.found && res.complete;
    if (isUnique) uniqueHigh++;
  }
  console.log(
    `${lvl.padEnd(3)} | 生成均=${(Math.max(...genTimes))}ms(最慢) ${Math.round(avg(genTimes))}ms(均) | ` +
    `高预算唯一=${uniqueHigh}/${TRIALS} | 单格笼均=${avg(singles).toFixed(2)} | 最大笼均=${avg(maxes).toFixed(1)}`
  );
}
