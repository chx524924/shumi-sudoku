#!/usr/bin/env node
/*
 * gen-nonogram-c.cjs — 按「C 档难度」生成数织样题（只写 site/tmp/，绝不覆盖正式题库）
 *
 * 为什么不用线上 Nonogram.generate()：它偏好长块、且小尺寸几乎只返回「单线一遍可解」的题，
 * 换 fill 参数也去不掉白拿线（实测 5x5 六次全有 4~7 条白拿线）。所以这里：
 *   1) 自造短块图案（密度 ~50%，打散长块）→ 行列提示天然多解摆放；
 *   2) 用线上 N.findSecond 做唯一解精炼（找第二解→翻转差异格，优先不引入白拿线的格子）；
 *   3) 用 nonogram-c-metrics 逐轮传播度量，按 C 档闸门验收。
 * 全程不修改 site/js/nonogram.js，也不写 site/bank/** 正式题库。
 *
 * 用法：node site/tools/gen-nonogram-c.cjs [输出路径] [每档题数]
 */
'use strict';
const fs = require('fs');
const path = require('path');
const M = require('./nonogram-c-metrics.cjs');
const ROOT = path.join(__dirname, '..');
global.window = global;
require(path.join(ROOT, 'js', 'nonogram.js'));
const N = global.Nonogram;

const TIERS = [
  { key: '5x5',     R: 5,  C: 5,  budgetMs: 30000,  relaxed: true  },
  { key: '10x10',   R: 10, C: 10, budgetMs: 90000,  relaxed: false },
  { key: '15x15',   R: 15, C: 15, budgetMs: 240000, relaxed: false },
  { key: '20x20',   R: 20, C: 20, budgetMs: 150000, relaxed: false },
  { key: '25x25',   R: 25, C: 25, budgetMs: 180000, relaxed: false },
  { key: 'daily',   R: 25, C: 30, budgetMs: 180000, relaxed: false },
  { key: 'weekly',  R: 30, C: 30, budgetMs: 210000, relaxed: false },
  { key: 'monthly', R: 50, C: 50, budgetMs: 300000, relaxed: false },
];

function lineClue(line) {
  const out = [];
  let n = 0;
  for (const v of line) { if (v) n++; else if (n) { out.push(n); n = 0; } }
  if (n) out.push(n);
  return out.length ? out : [0];
}
function rand(n) { return (Math.random() * n) | 0; }

/** 随机短块图案：密度 ~50%，把过长的连续黑块随机打断一格 */
function randomGrid(R, C, density) {
  const g = [];
  for (let r = 0; r < R; r++) {
    const row = [];
    for (let c = 0; c < C; c++) row.push(Math.random() < density ? 1 : 0);
    g.push(row);
  }
  const breakRuns = (line, maxRun) => {
    let run = 0;
    for (let i = 0; i < line.length; i++) {
      if (line[i]) {
        run++;
        if (run > maxRun) { line[i - 1 - rand(Math.min(run - 1, 3))] = 0; run = 0; }
      } else run = 0;
    }
  };
  const maxRun = Math.max(2, Math.round(Math.max(R, C) * 0.16));
  for (let r = 0; r < R; r++) breakRuns(g[r], maxRun);
  for (let c = 0; c < C; c++) {
    const col = [];
    for (let r = 0; r < R; r++) col.push(g[r][c]);
    breakRuns(col, maxRun);
    for (let r = 0; r < R; r++) g[r][c] = col[r];
  }
  return g;
}

function freeLineCount(rowClues, colClues, R, C) {
  const ns = rowClues.map(c => M.placements(c, C)).concat(colClues.map(c => M.placements(c, R)));
  return ns.filter(n => n <= 1).length;
}

/** 唯一解精炼：找第二解 → 翻转一个差异格；优先选翻转后该行/列仍非白拿的格子 */
function refineUnique(grid, R, C, deadline) {
  const sol = grid.map(r => r.slice());
  const budget = Math.max(R * C * 40, 30000);
  const sz = Math.max(R, C);
  const callCap = sz >= 40 ? 9000 : sz >= 28 ? 5000 : sz >= 20 ? 2500 : 1200;
  for (let it = 0; it < 50 && Date.now() < deadline; it++) {
    const { rowClues, colClues } = M.clueOf(sol, R, C);
    const alt = N.findSecond(rowClues, colClues, R, C, sol, budget, Date.now() + callCap);
    if (!alt) return { sol, rowClues, colClues };
    const diffs = [];
    for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) if (sol[r][c] !== alt[r][c]) diffs.push([r, c]);
    if (!diffs.length) return null;
    const good = [];
    for (const [r, c] of diffs.slice(0, 60)) {
      const row = sol[r].slice(); row[c] = row[c] ? 0 : 1;
      const col = sol.map(x => x[c]); col[r] = col[r] ? 0 : 1;
      if (M.placements(lineClue(row), C) > 1 && M.placements(lineClue(col), R) > 1) good.push([r, c]);
    }
    const [pr, pc] = (good.length ? good : diffs)[rand((good.length ? good : diffs).length)];
    sol[pr][pc] = sol[pr][pc] ? 0 : 1;
  }
  return null;
}

function scoreOf(m, pass) {
  return (pass ? 10000 : 0) + (m.converged ? 500 : 0) - m.freeLines * 30 -
    m.firstPassPct * 300 + m.rounds * 12;
}

/** 候选图案来源：
 *  小棋盘 → 自造短块 + 唯一解精炼（线上 generate 在小尺寸只出「长块白拿」题，实测 6/6 不合格）；
 *  大棋盘 → 线上 generate 已内建优化过的唯一解流水线，速度快得多，再用 C 档闸门外置筛选。 */
function candidate(tier, deadline) {
  const { R, C } = tier;
  if (R * C >= 225) {
    const p = N.generate({ R, C, fill: 0.46 + Math.random() * 0.12, budgetMs: 25000 });
    if (!p || !p.rowClues) return null;
    return { sol: p.solution.map(row => row.map(v => v ? 1 : 0)), rowClues: p.rowClues, colClues: p.colClues };
  }
  const grid = randomGrid(R, C, 0.44 + Math.random() * 0.14);
  return refineUnique(grid, R, C, deadline);
}

function buildOne(tier, deadline) {
  const { R, C, relaxed } = tier;
  let best = null, bestScore = -Infinity, attempts = 0;
  const perAttempt = Math.max(1500, Math.min(12000, R * C * 5));
  const vbudget = Math.max(R * C * 40, 30000);
  const vCap = Math.max(3000, Math.min(20000, R * C * 10));
  while (Date.now() < deadline && attempts < 900) {
    attempts++;
    const r = candidate(tier, Date.now() + perAttempt);
    if (!r) continue;
    if (freeLineCount(r.rowClues, r.colClues, R, C) > 0) continue;
    // findSecond 超时也会返回 null，必须独立复核唯一解，绝不能把多解题当成品。
    const uniq = N.countSolutions(r.rowClues, r.colClues, R, C, 2, r.sol, vbudget, Date.now() + vCap);
    if (uniq !== 1) continue;
    const m = M.measure(r.rowClues, r.colClues, R, C);
    const pass = M.gradeC(m, relaxed);
    const score = scoreOf(m, pass);
    const cand = {
      R, C, rowClues: r.rowClues, colClues: r.colClues,
      solution: r.sol.map(row => row.map(v => !!v)),
      diff: 'C', nodes: 0, src: 'genC',
      metrics: {
        freeLines: m.freeLines, lines: m.lines, firstPassPct: +m.firstPassPct.toFixed(3),
        rounds: m.rounds, gains: m.gains, solvedPct: +m.solvedPct.toFixed(3),
        converged: m.converged, minPlacements: m.minPlacements,
        avgPlacements: +m.avgPlacements.toFixed(1), pass, relaxed: !!relaxed,
      },
    };
    if (score > bestScore) { bestScore = score; best = cand; }
    if (pass) return { puzzle: cand, attempts, exact: true };
  }
  return best ? { puzzle: best, attempts, exact: false } : { puzzle: null, attempts, exact: false };
}

function main() {
  const outPath = process.argv[2] || path.join(ROOT, 'tmp', 'nonogram-c-samples.json');
  const perTier = Math.max(1, Number(process.argv[3] || 5));
  const only = process.argv[4] ? process.argv[4].split(',') : null;
  const out = { generatedAt: Date.now(), perTier, tiers: {} };
  for (const tier of TIERS) {
    if (only && only.indexOf(tier.key) < 0) continue;
    const t0 = Date.now();
    const list = [];
    const end = Date.now() + tier.budgetMs;
    for (let i = 0; i < perTier && Date.now() < end; i++) {
      const res = buildOne(tier, Math.min(end, Date.now() + Math.ceil(tier.budgetMs / perTier)));
      if (res.puzzle) { list.push({ ...res.puzzle, attempts: res.attempts, exact: res.exact }); }
      process.stdout.write(`  ${tier.key} ${list.length}/${perTier} ` +
        `(第${i + 1}题: ${res.puzzle ? (res.exact ? 'C档达标' : '近似C档') : '未产出'}, 尝试 ${res.attempts})\n`);
      // 单题预算内没出结果不代表整档没戏，继续用剩余时间重试，不要一题失败就放弃整档。
      if (!res.puzzle && Date.now() >= end) break;
    }
    const passed = list.filter(p => p.metrics.pass).length;
    out.tiers[tier.key] = { R: tier.R, C: tier.C, list, passed, sec: +((Date.now() - t0) / 1000).toFixed(1) };
    console.log(`=== ${tier.key} (${tier.R}x${tier.C}) 产出 ${list.length} 题，C档达标 ${passed} 题，耗时 ${out.tiers[tier.key].sec}s`);
  }
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(out));
  console.log('写入:', outPath);
}
main();
