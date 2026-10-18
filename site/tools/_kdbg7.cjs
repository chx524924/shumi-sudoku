const path = require('path');
const KG = require(path.join(__dirname, '..', 'js', 'killer-gen.js'));
const RULE = { id: 'killer' };

for (const lvl of ['简单', '中等', '困难', '每日', '每周', '每月']) {
  let uniqueHits = 0, attempts = 0, budgetHits = 0;
  const t0 = Date.now();
  // 统计 30 次 generate 的耗时与唯一率，且看 base 循环是否常跑满
  for (let t = 0; t < 5; t++) {
    const s = Date.now();
    const out = KG.generate(RULE, lvl);
    const dt = Date.now() - s;
    console.error(`${lvl} 第${t}次: ${dt}ms, 笼数=${out.extras.cageSums.length}`);
  }
  console.error('---');
}
