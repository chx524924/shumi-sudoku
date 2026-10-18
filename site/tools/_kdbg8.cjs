const path = require('path');
const KG = require(path.join(__dirname, '..', 'js', 'killer-gen.js'));
const RULE = { id: 'killer' };

// 复刻 generate 的流程并加日志（难度参数取自 killer-gen 的 difficulty）
function difficulty(level) {
  if (level === '简单') return { minS: 1, maxS: 3, merges: 0, killSingles: false };
  if (level === '中等') return { minS: 2, maxS: 3, merges: 2, killSingles: false };
  if (level === '困难') return { minS: 2, maxS: 4, merges: 2, killSingles: true };
  if (level === '每日') return { minS: 2, maxS: 5, merges: 2, killSingles: true };
  if (level === '每周') return { minS: 2, maxS: 5, merges: 4, killSingles: true };
  return { minS: 3, maxS: 5, merges: 4, killSingles: true };
}

for (const lvl of ['困难', '每日', '每周', '每月']) {
  const d = difficulty(lvl);
  const t0 = Date.now();
  let success = false, attempts = 0, slowChecks = 0;
  let firstUniqueTime = null;
  for (let t = 0; t < 400 && !success; t++) {
    const sol = KG.genSolution();
    const cageCells = KG.makeCages(d.minS, d.maxS, d.killSingles);
    const cageSums = cageCells.map(cells => ({ cells, sum: cells.reduce((s, i) => s + sol[i], 0) }));
    const cs = Date.now();
    const res = KG.countSolutions(cageSums, 80000);
    const dt = Date.now() - cs;
    attempts++;
    if (dt > 1000) slowChecks++;
    if (res.complete && res.count === 1) { success = true; firstUniqueTime = dt; }
  }
  console.error(`${lvl}: 成功=${success} 尝试次数=${attempts} 首个唯一耗时=${firstUniqueTime}ms 慢检查(>1s)数=${slowChecks} 总耗时=${Date.now() - t0}ms`);
}
