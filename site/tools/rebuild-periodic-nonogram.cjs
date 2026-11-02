#!/usr/bin/env node
/*
 * rebuild-periodic-nonogram.cjs — 重建每日/每周/每月数织谜题（保留原有日期键）
 *
 * 旧版周期谜题的提示同样碎（1 占比 53~58%，单行最多 17 组），与自由练习一起重做。
 * 日期键不变（历史重玩与"同一日期所有人同题"的规则不受影响），只换题目内容。
 *
 * 用法：node site/tools/rebuild-periodic-nonogram.cjs [daily|weekly|monthly]
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
global.window = global;
require(path.join(ROOT, 'js', 'nonogram.js'));
const N = global.Nonogram;

const BANK = path.join(ROOT, 'bank', 'nonogram');
const MODES = {
  daily: { R: 25, C: 30 },
  weekly: { R: 30, C: 30 },
  monthly: { R: 50, C: 50 },
};

function statOf(p) {
  const all = [...p.rowClues, ...p.colClues];
  const h = {};
  let nums = 0, ones = 0;
  for (const line of all) {
    h[line.length] = (h[line.length] || 0) + 1;
    for (const v of line) { nums++; if (v === 1) ones++; }
  }
  return { h, onesPct: nums ? ones / nums * 100 : 0, lines: all.length };
}

function rebuild(mode) {
  const { R, C } = MODES[mode];
  const file = path.join(BANK, mode + '.json');
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  const keys = Object.keys(data);
  const out = {};
  let i = 0;
  const t0 = Date.now();
  for (const k of keys) {
    let p = null;
    for (let attempt = 0; attempt < 12 && !p; attempt++) {
      const g = N.generate({ R, C });
      if (!g || !g.rowClues) continue;
      const uniq = N.countSolutions(g.rowClues, g.colClues, R, C, 2, g.solution, R * C * 120, Date.now() + 60000);
      if (uniq !== 1) continue;
      const logicOk = !!(N.lineSolve(g.rowClues, g.colClues, R, C, Date.now() + 30000) ||
                         N.crossSolve(g.rowClues, g.colClues, R, C));
      if (!logicOk) continue;
      p = g;
    }
    if (!p) { console.log('  !! 生成失败，保留原题', k); out[k] = data[k]; continue; }
    out[k] = { R, C, rowClues: p.rowClues, colClues: p.colClues, solution: p.solution, diff: p.diff, nodes: p.nodes || 0, src: 'gen2' };
    i++;
    if (i % 5 === 0) console.log(`  ${mode}: ${i}/${keys.length} (${((Date.now() - t0) / 1000).toFixed(0)}s)`);
  }
  fs.writeFileSync(file, JSON.stringify(out));
  // 汇总
  let ones = 0, nums = 0, lines = 0;
  const h = {};
  for (const k of Object.keys(out)) {
    const s = statOf(out[k]);
    for (const kk in s.h) h[kk] = (h[kk] || 0) + s.h[kk];
    lines += s.lines;
  }
  for (const k of Object.keys(out)) for (const line of [...out[k].rowClues, ...out[k].colClues]) for (const v of line) { nums++; if (v === 1) ones++; }
  console.log(`  ${mode}: ${Object.keys(out).length} 期，1 占比 ${(ones / nums * 100).toFixed(1)}%，耗时 ${((Date.now() - t0) / 1000).toFixed(0)}s`);
  console.log('    组数分布(占比): ' + Object.keys(h).sort((a, b) => a - b).map(k => k + '组' + (h[k] / lines * 100).toFixed(1) + '%').join(' '));
}

const only = process.argv[2];
for (const m of Object.keys(MODES)) {
  if (only && only !== m) continue;
  console.log(`=== ${m} ===`);
  rebuild(m);
}
