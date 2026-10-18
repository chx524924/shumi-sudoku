// 用生成器真实返回值标定数织各档难度（不再用行级代理指标）
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const code = fs.readFileSync(path.join(__dirname, '..', 'js', 'nonogram.js'), 'utf8');
const sandbox = { window: {}, console, Math, Date, Symbol, Array, Object, JSON };
sandbox.window = sandbox;
vm.createContext(sandbox);
vm.runInContext(code, sandbox);
const NG = sandbox.Nonogram;

const cases = [
  { name: '5x5',   R: 5,  C: 5  },
  { name: '10x10', R: 10, C: 10 },
  { name: '15x15', R: 15, C: 15 },
  { name: '20x20', R: 20, C: 20 },
  { name: '25x25', R: 25, C: 25 },
  { name: 'daily', R: 25, C: 30 },
  { name: 'weekly',R: 30, C: 30 },
  { name: 'monthly',R: 50,C: 50 },
];

const N = 6;
for (const c of cases) {
  const diffs = {}, tiers = {};
  let nodesSum = 0, fail = 0, t0 = Date.now();
  for (let i = 0; i < N; i++) {
    const p = NG.generate({ R: c.R, C: c.C });
    if (!p || !p.solution) { fail++; continue; }
    // 校验：唯一解
    const n = NG.countSolutions(p.rowClues, p.colClues, p.R, p.C, 2);
    diffs[p.diff] = (diffs[p.diff] || 0) + 1;
    tiers[p.tier] = (tiers[p.tier] || 0) + 1;
    nodesSum += (p.nodes || 0);
    if (n !== 1) console.log(`    ⚠ ${c.name} 解数=${n}`);
  }
  const ms = Date.now() - t0;
  console.log(`\n--- ${c.name} (${c.R}x${c.C}) 样本${N} 耗时${ms}ms ---`);
  console.log(`  tier 分布 :`, tiers);
  console.log(`  diff 分布 :`, diffs);
  console.log(`  nodes 均值:`, Math.round(nodesSum / Math.max(1, N - fail)));
  if (fail) console.log(`  生成失败  : ${fail}`);
}
console.log('\nDIFF_LEVELS =', NG.DIFF_LEVELS.join(','));
