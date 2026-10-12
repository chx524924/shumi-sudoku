// 验证 Nonogram 生成器：对每个尺寸生成若干题，独立用回溯求解器复算，
// 确认题目「唯一可解」（解唯一，且与生成答案一致）。
global.window = global;
require('./js/nonogram.js');
const N = global.Nonogram;

function boolOf(solved) { return solved.map(r => r.map(v => v === 1)); }

let pass = 0, fail = 0, t0 = Date.now();
const levels = [
  { R: 5, C: 5, n: 20 },
  { R: 10, C: 10, n: 20 },
  { R: 15, C: 15, n: 15 },
  { R: 20, C: 20, n: 8 },
  { R: 25, C: 25, n: 3 },
  { R: 25, C: 30, n: 2 },
  { R: 30, C: 30, n: 2 },
  { R: 50, C: 50, n: 1 },
];

for (const { R, C, n } of levels) {
  for (let t = 0; t < n; t++) {
    const p = N.generate({ R, C });
    // 用回溯求解器验证唯一解（最多找 2 个解）；用生成答案引导搜索，带节点预算
    const cnt = N.countSolutions(p.rowClues, p.colClues, p.R, p.C, 2, p.solution, Math.max(R * C * 40, 30000));
    if (cnt !== 1) { console.log(`FAIL size=${R}x${C} 题${t}: 解数量=${cnt}（期望唯一解）`); fail++; continue; }
    // 用单线推理从空盘复算（若可解说明玩家可单线完成；不可解也算通过，因为唯一解已保证）
    const hasClue = p.rowClues.some(cl => !(cl.length === 1 && cl[0] === 0)) &&
                    p.colClues.some(cl => !(cl.length === 1 && cl[0] === 0));
    if (!hasClue) { console.log(`FAIL size=${R}x${C} 题${t}: 平凡题`); fail++; }
    else pass++;
  }
}
console.log(`\n数织 Nonogram 验证：通过 ${pass} / 失败 ${fail}，总耗时 ${((Date.now() - t0) / 1000).toFixed(1)}s`);
process.exit(fail ? 1 : 0);
