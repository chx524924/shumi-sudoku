/* 温度计 (Thermometers) 生成校验
 * 1) 结构合法：所有格子被且仅被一支温度计覆盖；路径每步四邻相接（管路连续、不跳格）
 * 2) 线索正确：行/列数字 = 该行/列解中填充格数
 * 3) 解唯一：countSolutions === 1
 * 4) 性能：单次生成耗时
 * 用法：node tools/_test_thermometers.cjs
 */
'use strict';
global.window = global;
require('../js/thermometers.js');
const TH = global.Thermometers;

const cases = [
  { name: '简单', size: 6, maxLen: 3, turnProb: 0.20 },
  { name: '中等', size: 8, maxLen: 4, turnProb: 0.40 },
  { name: '困难', size: 10, maxLen: 5, turnProb: 0.55 },
];

function structurallyValid(p) {
  const { R, C, thermos, solution, rowCounts, colCounts } = p;
  const seen = Array.from({ length: R }, () => new Array(C).fill(0));
  for (const t of thermos) {
    if (!t || !t.length) return '空温度计';
    if (t.length > Math.max(R, C)) return '长度越界';
    for (let i = 0; i < t.length; i++) {
      const [r, c] = t[i];
      if (!inB(r, c, R, C)) return '坐标越界 ' + r + ',' + c;
      if (seen[r][c]++) return '格子被重复覆盖 ' + r + ',' + c;
      if (i > 0) {
        const [pr, pc] = t[i - 1];
        if (Math.abs(pr - r) + Math.abs(pc - c) !== 1) return '管路不连续';
      }
    }
  }
  for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) if (!seen[r][c]) return '有格子未覆盖 ' + r + ',' + c;
  // 水银必须从 bulb 连续填充
  for (const t of thermos) {
    let k = 0;
    while (k < t.length && solution[t[k][0]][t[k][1]]) k++;
    for (let i = k; i < t.length; i++) if (solution[t[i][0]][t[i][1]]) return '水银跳格';
  }
  // 线索
  for (let r = 0; r < R; r++) {
    let n = 0;
    for (let c = 0; c < C; c++) if (solution[r][c]) n++;
    if (n !== rowCounts[r]) return '行线索不符 r=' + r;
  }
  for (let c = 0; c < C; c++) {
    let n = 0;
    for (let r = 0; r < R; r++) if (solution[r][c]) n++;
    if (n !== colCounts[c]) return '列线索不符 c=' + c;
  }
  return null;
}
function inB(r, c, R, C) { return r >= 0 && r < R && c >= 0 && c < C; }

let fail = 0;
for (const c of cases) {
  const times = [];
  let structErr = 0, nonUnique = 0, noSol = 0, logicOk = 0;
  const lens = [];
  const N = 8;
  for (let i = 0; i < N; i++) {
    const t0 = Date.now();
    const p = TH.generate(c.size, { maxLen: c.maxLen, turnProb: c.turnProb });
    times.push(Date.now() - t0);
    if (!p || !p.solution) { noSol++; continue; }
    const e = structurallyValid(p);
    if (e) { structErr++; console.log('    结构错误:', e); }
    const n = TH.countSolutions(p.clues, p.thermos, p.R, p.C);
    if (n !== 1) { nonUnique++; console.log('    解数=' + n); }
    // 纯逻辑可解？
    const d = TH.solve(p.clues, p.thermos, p.R, p.C);
    if (d) {
      let m = true;
      for (let r = 0; r < p.R && m; r++) for (let cc = 0; cc < p.C; cc++) {
        if (!!d[r][cc] !== !!p.solution[r][cc]) { m = false; break; }
      }
      if (m) logicOk++;
    }
    for (const t of p.thermos) lens.push(t.length);
  }
  const avg = Math.round(times.reduce((a, b) => a + b, 0) / times.length);
  const max = Math.max(...times);
  const avgLen = (lens.reduce((a, b) => a + b, 0) / (lens.length || 1)).toFixed(2);
  console.log(`\n--- ${c.name} ${c.size}x${c.size} (样本 ${N}) ---`);
  console.log(`  生成耗时    : 平均 ${avg}ms / 最大 ${max}ms`);
  console.log(`  结构错误    : ${structErr}`);
  console.log(`  解不唯一    : ${nonUnique}`);
  console.log(`  生成失败    : ${noSol}`);
  console.log(`  纯逻辑可解  : ${logicOk}/${N}${logicOk < N ? '（其余为唯一解但需少量试探）' : ''}`);
  console.log(`  温度计均长  : ${avgLen} 格`);
  if (structErr || nonUnique || noSol) fail++;
}
console.log(fail ? '\n❌ 有问题' : '\n✅ 全部通过');
process.exit(fail ? 1 : 0);
