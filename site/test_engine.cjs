/* 引擎冒烟测试：对所有变形规则 + 天才数独，验证可生成且解为合法满解。 */
const VD = require('./js/variants-data.js') && globalThis.VariantsData;
const SV = require('./js/sudoku-variants.js') && globalThis.SudokuVariants;
const GE = require('./js/genius-engine.js') && globalThis.GeniusEngine;

let ok = 0, fail = 0;
function checkGroups(ctx, solution) {
  let bad = 0;
  for (const g of ctx.groups) {
    const seen = new Set();
    for (const i of g) { const v = solution[i]; if (v < 1 || v > 9 || seen.has(v)) bad++; seen.add(v); }
  }
  return bad;
}

for (const r of VD.RULES) {
  if (r.id === 'standard') continue;
  try {
    const res = SV.generate(r, r.levels[0]);
    if (!res || !res.puzzle || res.puzzle.length !== 81) throw new Error('puzzle 长度异常');
    const ctx = SV.buildCtx(r);
    const bad = checkGroups(ctx, res.solution);
    if (bad > 0) throw new Error('解违反约束 ' + bad + ' 处');
    console.log('OK  ', r.id.padEnd(16), r.levels[0], '| 解合法, 标记/区域:', Object.keys(res.extras || {}).join(',') || '(无)');
    ok++;
  } catch (e) { console.error('FAIL', r.id, e.message); fail++; }
}

try {
  const res = GE.generate('简单');
  if (!res || !res.puzzle || res.puzzle.length !== 441) throw new Error('genius puzzle 长度异常');
  const bad = checkGroups(res.ctx, res.solution);
  if (bad > 0) throw new Error('genius 解违反约束 ' + bad + ' 处');
  console.log('OK  ', 'genius(九联)', '简单', '| 解合法, 重复宫数:', (res.sharedBoxes || []).length);
  ok++;
} catch (e) { console.error('FAIL genius', e.message); fail++; }

console.log('\nRESULT  ok=' + ok + '  fail=' + fail);
process.exit(fail ? 1 : 0);
