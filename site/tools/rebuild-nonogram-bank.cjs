#!/usr/bin/env node
/*
 * rebuild-nonogram-bank.cjs — 重建数织自由练习题库（高质量版）
 *
 * 用户 2026-11-02 的要求：现有题库「都是 1，没难度还烦」，需要按优秀 25x25 谜题的
 * 「每组提示数」分布重做：3-4 组最多、2 组次之、1/7 组各约 1 条、8 组极少，块长、1 少。
 *
 * 流程：直接调用站点生成器 Nonogram.generate（已内建结构化图案 + 唯一解 + 纯逻辑可解校验），
 *      逐题再复核「唯一解 + 单线可解」，通过后写回 bank/nonogram/<size>.json。
 *
 * 用法：
 *   node site/tools/rebuild-nonogram-bank.cjs               # 默认数量重建全尺寸
 *   node site/tools/rebuild-nonogram-bank.cjs 25x25 60      # 只重建指定尺寸
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
global.window = global;
require(path.join(ROOT, 'js', 'nonogram.js'));
const N = global.Nonogram;

const BANK = path.join(ROOT, 'bank', 'nonogram');
const DEFAULT_COUNTS = { '5x5': 120, '10x10': 200, '15x15': 200, '20x20': 200, '25x25': 180 };

function sizeOf(key) {
  const m = /^(\d+)x(\d+)$/.exec(key);
  if (!m) throw new Error('bad size key: ' + key);
  return { R: Number(m[1]), C: Number(m[2]) };
}

function clueStats(p) {
  const all = [...p.rowClues, ...p.colClues];
  const h = {};
  let nums = 0, ones = 0;
  for (const line of all) {
    h[line.length] = (h[line.length] || 0) + 1;
    for (const v of line) { nums++; if (v === 1) ones++; }
  }
  return { hist: h, onesPct: nums ? ones / nums * 100 : 0, lines: all.length };
}

function keyOf(p) { return p.rowClues.map(l => l.join('.')).join('|') + '#' + p.colClues.map(l => l.join('.')).join('|'); }

function build(key, count) {
  const { R, C } = sizeOf(key);
  const out = [];
  const seen = new Set();
  const t0 = Date.now();
  let attempts = 0;
  while (out.length < count) {
    attempts++;
    const p = N.generate({ R, C });
    if (!p || !p.rowClues) continue;
    const k = keyOf(p);
    if (seen.has(k)) continue;               // 去重
    // 复核：唯一解 + 单线推理可解（不靠猜）
    const uniq = N.countSolutions(p.rowClues, p.colClues, R, C, 2, p.solution, R * C * 100, Date.now() + 20000);
    if (uniq !== 1) continue;
    if (!(N.lineSolve(p.rowClues, p.colClues, R, C, Date.now() + 10000) ||
          N.crossSolve(p.rowClues, p.colClues, R, C))) continue;
    seen.add(k);
    out.push({
      R, C,
      rowClues: p.rowClues,
      colClues: p.colClues,
      solution: p.solution,
      diff: p.diff,
      nodes: p.nodes || 0,
      src: 'gen2',
    });
    if (out.length % 20 === 0) {
      process.stdout.write(`  ${key}: ${out.length}/${count} (尝试 ${attempts}, ${((Date.now() - t0) / 1000).toFixed(0)}s)\n`);
    }
  }
  // 汇总统计
  const tot = { hist: {}, ones: 0, nums: 0, lines: 0 };
  for (const p of out) {
    const s = clueStats(p);
    for (const k2 in s.hist) tot.hist[k2] = (tot.hist[k2] || 0) + s.hist[k2];
    tot.lines += s.lines;
  }
  let ones = 0, nums = 0;
  for (const p of out) for (const line of [...p.rowClues, ...p.colClues]) for (const v of line) { nums++; if (v === 1) ones++; }
  tot.ones = ones; tot.nums = nums;
  return { out, stat: tot, attempts, ms: Date.now() - t0 };
}

function main() {
  const argKey = process.argv[2];
  const argCount = Number(process.argv[3] || 0);
  const jobs = argKey ? { [argKey]: argCount || DEFAULT_COUNTS[argKey] || 100 } : DEFAULT_COUNTS;
  const summary = [];
  for (const key of Object.keys(jobs)) {
    console.log(`\n=== ${key} ×${jobs[key]} ===`);
    const { out, stat, attempts, ms } = build(key, jobs[key]);
    fs.writeFileSync(path.join(BANK, key + '.json'), JSON.stringify(out));
    const pct = (k) => ((stat.hist[k] || 0) / stat.lines * 100).toFixed(1) + '%';
    console.log(`  写入 ${out.length} 题，尝试 ${attempts}，耗时 ${(ms / 1000).toFixed(1)}s`);
    console.log(`  组数分布: 1组${pct(1)} 2组${pct(2)} 3组${pct(3)} 4组${pct(4)} 5组${pct(5)} 6组${pct(6)} 7组${pct(7)} 8组${pct(8)}`);
    console.log(`  提示数字里「1」占比: ${(stat.ones / stat.nums * 100).toFixed(1)}%`);
    summary.push({ key, n: out.length, ones: (stat.ones / stat.nums * 100).toFixed(1) + '%' });
  }
  console.log('\n完成:', JSON.stringify(summary));
}

main();
