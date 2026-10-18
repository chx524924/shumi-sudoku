/* 三项改动最终回归：金字塔 / 对角线 X 配色 / 蜂巢 61 格 */
const path = require('path');
const fs = require('fs');
const DIR = path.join(__dirname, '..');

function loadGlobal(f) {
  const code = fs.readFileSync(path.join(DIR, f), 'utf8');
  // 不提供 window，让脚本挂到 globalThis
  const fn = new Function('document', code);
  fn({ getElementById: () => null, querySelectorAll: () => [], addEventListener: () => {} });
}

loadGlobal('js/variants-data.js');
const VD = globalThis.VariantsData || globalThis.VD;
if (!VD) { console.error('VariantsData 未导出'); process.exit(1); }
loadGlobal('js/sudoku-variants.js');
const Engine = globalThis.SudokuVariants;
if (!Engine) { console.error('SudokuVariants 未导出'); process.exit(1); }

const LEVELS = ['入门', '简单', '中等', '困难'];

console.log('=== 1/2 金字塔 & 对角线 ===');
for (const id of ['pyramid', 'pyramid-diag', 'diagonal', 'windoku']) {
  const rule = VD.RULES.find(r => r.id === id);
  if (!rule) { console.log(`${id}: 未找到规则`); continue; }
  const regs = rule.regions || [];
  console.log(`[${id}] ${rule.name}  区域数=${regs.length} 每区格数=${regs.length ? regs[0].length : '-'} 总覆盖=${new Set(regs.flat()).size}`);
  for (const lv of LEVELS) {
    const t0 = Date.now();
    let r;
    try { r = Engine.generate(rule, lv); } catch (e) { console.log(`   ${lv} 异常 ${e.message}`); continue; }
    const givens = r.puzzle.filter(v => v > 0).length;
    // 校验解在区域内 1-9
    let ok = true;
    for (const reg of regs) {
      const s = new Set(reg.map(i => r.solution[i]));
      if (s.size !== reg.length) ok = false;
    }
    const cnt = Engine.countSolutions(r.ctx, r.puzzle.slice(), 2);
    console.log(`   ${lv.padEnd(3)} 提示=${String(givens).padStart(2)} 唯一解=${cnt === 1 ? '是' : '否(' + cnt + ')'} 区域1-9=${ok ? '是' : '否'} ${Date.now() - t0}ms`);
  }
}

console.log('\n=== 3 蜂巢 61 格 ===');
loadGlobal('js/honeycomb.js');
const HE = globalThis.HoneyEngine;
if (!HE) { console.error('HoneyEngine 未导出'); process.exit(1); }
const HB = ['入门', '简单', '中等', '困难', '每日数独', '每周数独', '每月数独'];
for (const lv of HB) {
  const t0 = Date.now();
  const r = HE.generate(lv);
  const givens = r.puzzle.filter(v => v > 0).length;
  const cnt = HE.countSolutions(r.puzzle.slice(), 2000000);
  const legal = HE.checkSolved(r.solution);
  let conflict = 0;
  for (let i = 0; i < r.puzzle.length; i++) if (r.puzzle[i] && r.puzzle[i] !== r.solution[i]) conflict++;
  console.log(`   ${lv.padEnd(5)} 提示=${String(givens).padStart(2)} 唯一解=${cnt === 1 ? '是' : '否(' + cnt + ')'} 解合法=${legal ? '是' : '否'} 冲突=${conflict} ${Date.now() - t0}ms`);
}
