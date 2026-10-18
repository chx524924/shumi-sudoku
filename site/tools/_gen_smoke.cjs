/* 全玩法回归 smoke 测试（#69/#70/#71）
 * 覆盖：standard / killer / vx / outside / consecutive / nonconsecutive /
 *       jigsaw / diagonal / pyramid / pyramid-diag / windoku / window-diag
 * 各玩法的全部 levels（含每日/每周/每月 或 每日数独/每周数独/每月数独）。
 * 校验：
 *  1) generate 不抛错、返回结构完整
 *  2) solution 是合法数独（行/列/宫 1-9）
 *  3) 类型专属 extras 与 solution 一致
 *  4) 挖洞型：givens >= minGivens（连续/不连续用 minGivensByLevel）
 *  5) 杀手：killSingles 档单格笼 = 0
 *  6) 挖洞型：countSolutions(puzzle)==1（唯一解）
 */
const path = require('path');
require(path.join(__dirname, '..', 'js', 'variants-data.js'));
require(path.join(__dirname, '..', 'js', 'killer-gen.js'));
require(path.join(__dirname, '..', 'js', 'vx-gen.js'));
require(path.join(__dirname, '..', 'js', 'outside-gen.js'));
require(path.join(__dirname, '..', 'js', 'sudoku-variants.js'));

const VD = globalThis.VariantsData;
const SV = globalThis.SudokuVariants;

function isSudoku(g, rule) {
  if (!g || g.length !== 81) return false;
  const grp = [];
  for (let r = 0; r < 9; r++) grp.push([...Array(9)].map((_, c) => r * 9 + c));
  for (let c = 0; c < 9; c++) grp.push([...Array(9)].map((_, r) => r * 9 + c));
  if (rule && rule.type === 'jigsaw') {
    // 锯齿数独：区域代替标准宫
    for (const g2 of (rule.regions || [])) grp.push(g2.slice());
  } else {
    for (let br = 0; br < 3; br++) for (let bc = 0; bc < 3; bc++) {
      const g2 = [];
      for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) g2.push((br * 3 + r) * 9 + (bc * 3 + c));
      grp.push(g2);
    }
  }
  for (const cells of grp) {
    const s = new Set(cells.map(i => g[i]));
    if (s.size !== 9 || [...s].some(v => v < 1 || v > 9)) return false;
  }
  return true;
}
function adjDiff1(a, b) { return Math.abs(a - b) === 1; }

function outsideHintsFromExtras(outside) {
  const IDX = (r, c) => r * 9 + c;
  const ws = [];
  for (let c = 0; c < 9; c++) { ws.push({ side: 'top', idx: c, cells: [IDX(0, c), IDX(1, c), IDX(2, c)] }); ws.push({ side: 'bottom', idx: c, cells: [IDX(8, c), IDX(7, c), IDX(6, c)] }); }
  for (let r = 0; r < 9; r++) { ws.push({ side: 'left', idx: r, cells: [IDX(r, 0), IDX(r, 1), IDX(r, 2)] }); ws.push({ side: 'right', idx: r, cells: [IDX(r, 8), IDX(r, 7), IDX(r, 6)] }); }
  const hints = [];
  for (const w of ws) { const s = outside[w.side][w.idx]; if (!s) continue; hints.push({ side: w.side, idx: w.idx, cells: w.cells, digits: s.split(',').map(Number) }); }
  return hints;
}

function validate(rule, level, res, out) {
  if (!res || !res.solution) { out.push('结构缺失'); return; }
  const sol = res.solution, puz = res.puzzle || [];
  if (!isSudoku(sol, rule)) { out.push('解非法'); return; }
  const ext = res.extras || {};
  if (rule.type === 'vx') {
    const marks = ext.marks || [];
    for (const m of marks) {
      const s = sol[m.a] + sol[m.b];
      if (m.type === 'V' && s !== 5) out.push('V标记和≠5');
      if (m.type === 'X' && s !== 10) out.push('X标记和≠10');
    }
  } else if (rule.type === 'consecutive') {
    const marks = ext.marks || [];
    for (const m of marks) if (!adjDiff1(sol[m.a], sol[m.b])) out.push('白点对差≠1');
  } else if (rule.type === 'nonconsecutive') {
    for (let r = 0; r < 9; r++) for (let c = 0; c < 9; c++) {
      const i = r * 9 + c;
      if (c + 1 < 9 && adjDiff1(sol[i], sol[i + 1])) out.push('不连续出现相邻差=1');
      if (r + 1 < 9 && adjDiff1(sol[i], sol[i + 9])) out.push('不连续出现相邻差=1');
    }
  } else if (rule.type === 'killer') {
    const cs = ext.cageSums || [];
    let covered = new Set(), singles = 0;
    for (const c of cs) {
      if (c.cells.length === 1) singles++;
      const sum = c.cells.reduce((s, i) => s + sol[i], 0);
      if (sum !== c.sum) out.push('笼和不符');
      c.cells.forEach(i => covered.add(i));
    }
    if (covered.size !== 81) out.push('笼未覆盖全盘');
    if (['困难', '每日', '每周', '每月'].includes(level) && singles > 0) out.push('困难+残留单格笼=' + singles);
  } else if (rule.type === 'outside') {
    // 降级后的外提示数字必须是解在该窗口(最近3格)中数字的集合子集
    const full = VD.makeOutsideFromSolution(sol);
    const sides = ['top', 'bottom', 'left', 'right'];
    for (const side of sides) {
      for (let i = 0; i < 9; i++) {
        const gen = ext.outside[side][i] || '';
        if (!gen) continue;
        const fullSet = (full[side][i] || '').split(',').map(Number);
        const genSet = gen.split(',').map(Number);
        for (const d of genSet) if (!fullSet.includes(d)) { out.push('外提示数字不在解窗口内'); break; }
      }
    }
    if (puz.some(v => v !== 0)) out.push('盘内不应有提示数');
    // 唯一性：用 OutsideGen 求解器
    const OG = globalThis.OutsideGen;
    if (OG) {
      const hints = outsideHintsFromExtras(ext.outside);
      const r = OG.countSolutions(hints, 300000);
      if (!(r.complete && r.count === 1)) out.push('外提示盘非唯一(cnt=' + r.count + ')');
    }
  }
  const digType = ['standard', 'jigsaw', 'diagonal', 'pyramid', 'pyramid-diag', 'windoku', 'window-diag', 'consecutive', 'nonconsecutive'].includes(rule.type);
  if (digType) {
    const givens = puz.filter(v => v > 0).length;
    const mg = (rule.minGivensByLevel && rule.minGivensByLevel[level] != null) ? rule.minGivensByLevel[level] : (rule.minGivens || 11);
    if (givens < mg) out.push(`givens(${givens})<minGivens(${mg})`);
  }
  if (digType && res.ctx) {
    let marks = null;
    if (rule.type === 'consecutive') marks = (ext.marks || []).map(m => ({ a: m.a, b: m.b }));
    const cnt = SV.countSolutions(res.ctx, puz.slice(), 2, marks);
    if (cnt !== 1) out.push('非唯一解(cnt=' + cnt + ')');
  }
}

const TRIALS = 2;
const SKIP = new Set(['honeycomb']);
let total = 0, fail = 0;
for (const rule of VD.RULES) {
  if (SKIP.has(rule.id)) continue;
  for (const level of rule.levels) {
    for (let t = 0; t < TRIALS; t++) {
      total++;
      const tag = `${rule.id}/${level}#${t + 1}`;
      try {
        const s = Date.now();
        const res = SV.generate(rule, level);
        const ms = Date.now() - s;
        const errs = [];
        validate(rule, level, res, errs);
        if (errs.length) { fail++; console.log(`FAIL ${tag} (${ms}ms): ${errs.join('; ')}`); }
        else console.log(`ok   ${tag} (${ms}ms)`);
      } catch (e) {
        fail++; console.log(`ERR  ${tag}: ${e && e.message ? e.message : e}`);
      }
    }
  }
}
console.log(`\n=== 全玩法 smoke 完成：${total - fail}/${total} 通过, ${fail} 失败 ===`);
