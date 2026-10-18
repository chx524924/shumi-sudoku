/* 量化数织各档位现状：填充密度 / 每行提示数个数 / 块平均长度 / 求解难度等级。
 * 用法：node tools/_measure_nonogram_difficulty.cjs
 */
'use strict';
global.window = global;
require('../js/nonogram.js');
const N = global.Nonogram;

function stat(tier, R, C, samples) {
  const rows = [];
  for (let i = 0; i < samples; i++) {
    const p = N.generate({ R, C });
    if (!p || !p.solution) { rows.push(null); continue; }
    const sol = p.solution;
    let filled = 0;
    for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) if (sol[r][c]) filled++;
    const allClues = [...p.rowClues, ...p.colClues];
    const counts = allClues.map(a => a.length);
    const lens = allClues.flat();
    const avgCount = counts.reduce((a, b) => a + b, 0) / counts.length;
    const avgLen = lens.length ? lens.reduce((a, b) => a + b, 0) / lens.length : 0;
    let cls = '-';
    try {
      const m = N.measureDifficulty(p.rowClues, p.colClues, R, C, Math.max(R * C * 60, 60000), Date.now() + 4000);
      cls = m.timedOut ? 'Expert(超时)' : N.classifyDifficulty(m.nodes, R * C);
    } catch (e) { cls = 'err'; }
    rows.push({ density: filled / (R * C), avgCount, avgLen, cls });
  }
  const ok = rows.filter(Boolean);
  const avg = (k) => ok.reduce((a, r) => a + r[k], 0) / (ok.length || 1);
  console.log(`\n--- ${tier} ${R}x${C} (样本 ${ok.length}) ---`);
  console.log(`  密度        : ${(avg('density') * 100).toFixed(1)}%  (50% 附近歧义最大/最难)`);
  console.log(`  每行线索个数: ${avg('avgCount').toFixed(2)}  (越多=块越碎=越难)`);
  console.log(`  块平均长度  : ${avg('avgLen').toFixed(2)}  (越小=越碎=越难)`);
  const dist = {};
  ok.forEach(r => { dist[r.cls] = (dist[r.cls] || 0) + 1; });
  console.log(`  难度等级分布: ${JSON.stringify(dist)}`);
}

const cases = [
  ['easy', 5, 5, 6],
  ['medium', 10, 10, 5],
  ['hard', 15, 15, 4],
];
for (const [t, R, C, s] of cases) stat(t, R, C, s);
console.log('\n参考：DIFF_LEVELS =', JSON.stringify(N.DIFF_LEVELS));
console.log('说明：数织难度由「每行/列的合法摆放数」决定；摆放数在密度≈50%时最大。');
console.log('块越大 → 重叠核心区越大 → 一遍传播即可确定 → 反而更简单。');
