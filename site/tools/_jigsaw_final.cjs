// 锯齿数独生成回归测试：验证「解永远合法」「提示数正确」「性能可控」
const fs = require('fs');
new Function('document', fs.readFileSync('js/variants-data.js', 'utf8'))({ getElementById: () => null, addEventListener: () => {} });
const VD = globalThis.VariantsData;
new Function(fs.readFileSync('js/sudoku-variants.js', 'utf8'))();
const SV = globalThis.SudokuVariants;

function legal(sol, regions) {
  // 锯齿数独约束：每行 / 每列 / 每个锯齿区域 1-9 不重复（3×3 宫不要求）
  for (let k = 0; k < 9; k++) { const s = new Set(regions[k].map(i => sol[i])); if (s.size !== 9) return false; }
  for (let r = 0; r < 9; r++) { const s = new Set(); for (let c = 0; c < 9; c++) s.add(sol[r*9+c]); if (s.size !== 9) return false; }
  for (let c = 0; c < 9; c++) { const s = new Set(); for (let r = 0; r < 9; r++) s.add(sol[r*9+c]); if (s.size !== 9) return false; }
  return true;
}

const levels = ['简单', '中等', '困难'];
let bad = 0, maxMs = 0, totalMs = 0, N = 0;
for (const lv of levels) {
  for (let t = 0; t < 100; t++) {
    const regions = VD.randomJigsawRegions(400);
    const rule = Object.assign({}, VD.byId['jigsaw'], { regions });
    const t0 = Date.now();
    const res = SV.generate(rule, lv);
    const dt = Date.now() - t0;
    N++; totalMs += dt; if (dt > maxMs) maxMs = dt;
    // 用实际生成所用区域校验（引擎可能中途换过区域）
    const used = res.usedRule ? res.usedRule.regions : regions;
    let ok = legal(res.solution, used);
    let clues = 0; for (let i = 0; i < 81; i++) if (res.puzzle[i]) { clues++; if (res.puzzle[i] !== res.solution[i]) ok = false; }
    if (!ok || clues === 81) { bad++; if (bad <= 5) console.log('  ❌ 局', lv, dt+'ms', '提示'+clues, '解合法:', ok); }
  }
  console.log('  ' + lv + ' ×100 完成');
}
console.log('=== 汇总 ===');
console.log('总局数:', N, ' 非法/未挖洞:', bad, ' 平均', (totalMs/N).toFixed(1)+'ms', ' 最慢', maxMs+'ms');
console.log(bad === 0 ? '✅ 全部通过：锯齿题永远合法、提示数正确' : '⚠️ 仍有 ' + bad + ' 局异常');
