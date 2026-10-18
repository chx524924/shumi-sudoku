/* 聚焦探测：固定 15x15，扫描密度，找「分支节点(nodes)」峰值 = 最难密度。
 * 用法：node tools/_probe_nonogram_density.cjs
 */
'use strict';
global.window = global;
require('../js/nonogram.js');
const N = global.Nonogram;

function probe(R, C, fill, samples) {
  let nodesSum = 0, n = 0, cntSum = 0, lenSum = 0, lenN = 0, densSum = 0;
  const dist = {};
  const t0 = Date.now();
  for (let i = 0; i < samples; i++) {
    let p;
    try { p = N.generate({ R, C, fill }); } catch (e) { continue; }
    if (!p || !p.solution) continue;
    const all = [...p.rowClues, ...p.colClues];
    cntSum += all.reduce((a, x) => a + x.length, 0) / all.length;
    const flat = all.flat();
    if (flat.length) { lenSum += flat.reduce((a, b) => a + b, 0) / flat.length; lenN++; }
    let filled = 0;
    for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) if (p.solution[r][c]) filled++;
    densSum += filled / (R * C);
    let cls = '?';
    try {
      const m = N.measureDifficulty(p.rowClues, p.colClues, R, C, Math.max(R * C * 60, 60000), Date.now() + 5000);
      cls = m.timedOut ? 'Expert*' : N.classifyDifficulty(m.nodes, R * C);
      nodesSum += m.nodes;
    } catch (e) { cls = 'err'; }
    dist[cls] = (dist[cls] || 0) + 1;
    n++;
  }
  const ms = ((Date.now() - t0) / (n || 1)).toFixed(0);
  const dens = (densSum / (n || 1) * 100).toFixed(1);
  const cnt = (cntSum / (n || 1)).toFixed(2);
  const len = lenN ? (lenSum / lenN).toFixed(2) : '-';
  const nodes = (nodesSum / (n || 1)).toFixed(1);
  console.log(`  fill=${fill.toFixed(2)}  密度=${dens}%  每行提示数=${cnt}  块均长=${len}  分支节点=${nodes}  单题耗时≈${ms}ms  ${JSON.stringify(dist)}`);
}

const sizes = [[15, 15]];
for (const [R, C] of sizes) {
  console.log(`\n===== ${R}x${C} =====`);
  [0.38, 0.42, 0.46, 0.50].forEach(f => probe(R, C, f, 8));
}
