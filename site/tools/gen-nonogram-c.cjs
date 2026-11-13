#!/usr/bin/env node
/*
 * gen-nonogram-c.cjs — 生成「按档位指定首轮确定格比例」的数织 C 档样题
 *
 * 只写 site/tmp/，绝不覆盖正式题库；不改线上 js/nonogram.js。
 *
 * 为什么不能用线上 N.generate() 直接出题（均为本机实测，非估算）：
 *   5x5/10x10 首轮确定格 77~100% 且有 4~7 条白拿线；
 *   15x15 以上即便把 fill 压到 0.22，首轮仍 10~27%（唯一解精炼会把图案拉回高密度），
 *   都够不到用户指定的低区间。纯随机图案又几乎不「纯逻辑可解」（monthly 0/24 收敛）。
 *
 * 方案：先从「已可解且唯一」的图案出发，再局部翻转爬山精确调到目标比例。
 *   1) 小棋盘：自造散点/成块图案，筛「天然纯逻辑收敛 + 零白拿线」的作种子；
 *   2) 大棋盘：N.generate 产出的可解唯一题作种子（按 fill 取最接近目标的一档）；
 *   3) 爬山保持 零白拿线 / 轮数下限 / 纯逻辑可解，把首轮比例压进目标区间；
 *      10x10 额外压低线索中「1」的占比（用户反馈原样题充斥 1）；
 *   4) 命中后用 N.countSolutions 独立复核唯一解，防止传播内核误判。
 *
 * 用法：node site/tools/gen-nonogram-c.cjs [输出路径] [每档题数] [档位逗号分隔]
 */
'use strict';
const fs = require('fs');
const path = require('path');
const M = require('./nonogram-c-metrics.cjs');
const Presets = require('./nonogram-difficulty-presets.cjs');
const ROOT = path.join(__dirname, '..');
global.window = global;
require(path.join(ROOT, 'js', 'nonogram.js'));
const N = global.Nonogram;

/* 难度参数抽到 nonogram-difficulty-presets.cjs：默认 c-target（用户 2026-11-13 验收通过的正式档），
   可用 NONOGRAM_PRESET=<name> 切换，方便以后做简单版而不必改本文件。 */
const PRESET_NAME = process.env.NONOGRAM_PRESET || Presets.DEFAULT;
const TIERS = Presets.get(PRESET_NAME);

/* 中小棋盘可用低密度压首轮；50x50 低密度会让 N.generate 的唯一解精炼几乎跑不出结果，
   实测 315s 未产出，因此超大棋盘改用高密度快速拿种子，再靠爬山降密度。 */
const FILLS_SMALL = [0.22, 0.26, 0.30, 0.34, 0.38, 0.42];
const FILLS_HUGE = [0.46, 0.52, 0.56];
function fillsFor(tier) { return tier.R * tier.C >= 2000 ? FILLS_HUGE : FILLS_SMALL; }
const rand = n => (Math.random() * n) | 0;

/* ---------- 图案 ---------- */
function randomGrid(R, C, density) {
  return Array.from({ length: R }, () =>
    Array.from({ length: C }, () => Math.random() < density ? 1 : 0));
}
/** 成块图案：随机撒 2~maxLen 长的水平/竖直小条，行列都出现连续块，减少孤立 1 */
function clusteredGrid(R, C, density, maxLen) {
  const g = Array.from({ length: R }, () => new Array(C).fill(0));
  const target = Math.round(R * C * density);
  let filled = 0, guard = 0;
  while (filled < target && guard++ < R * C * 12) {
    const horizontal = Math.random() < 0.5;
    const len = 2 + rand(Math.max(1, maxLen - 1));
    const r = rand(R), c = rand(C);
    for (let i = 0; i < len && filled < target; i++) {
      const rr = horizontal ? r : r + i, cc = horizontal ? c + i : c;
      if (rr < R && cc < C && !g[rr][cc]) { g[rr][cc] = 1; filled++; }
    }
  }
  while (filled > target) {
    const r = rand(R), c = rand(C);
    if (g[r][c]) { g[r][c] = 0; filled--; }
  }
  return g;
}
function evaluate(g, R, C) {
  const { rowClues, colClues } = M.clueOf(g, R, C);
  const m = M.measure(rowClues, colClues, R, C);
  const shape = M.clueShape(rowClues, colClues);
  return { rowClues, colClues, m, one: shape.onePct, avgRun: shape.avgRun };
}

/* ---------- 打分 / 闸门 ---------- */
function costOf(e, tier) {
  const mid = (tier.target[0] + tier.target[1]) / 2;
  const span = Math.max(0.01, (tier.target[1] - tier.target[0]) / 2);
  let x = Math.abs(e.m.firstPassPct - mid) / span;   // 主项：离目标区间中心多远
  x += e.m.freeLines * 0.35;                          // 白拿线必须清掉
  x += Math.max(0, tier.minR - e.m.rounds) * 0.5;     // 轮数下限
  if (tier.maxOne != null) {
    x += Math.max(0, e.one - tier.maxOne) * 10 + e.one * 0.3;  // 10x10：持续压低孤立 1
  } else {
    x += e.one * 0.15;   // 其他档软偏好：同等条件下挑孤立 1 更少的图案（不做硬闸门）
  }
  return x;
}
function hit(e, tier) {
  return M.gradeTarget(e.m, tier.target, tier.minR, tier.maxOne, e.one);
}
function verifyUnique(e, g, tier) {
  const { R, C } = tier;
  const vbudget = Math.max(R * C * 40, 30000);
  const cap = Math.max(3000, Math.min(20000, R * C * 10));
  return N.countSolutions(e.rowClues, e.colClues, R, C, 2, g, vbudget, Date.now() + cap) === 1;
}

/* ---------- 种子 ---------- */
function findSeedPattern(tier, deadline) {
  const { R, C } = tier;
  let best = null, bestCost = Infinity, tries = 0;
  while (Date.now() < deadline && tries < 2000) {
    tries++;
    const density = 0.34 + Math.random() * 0.18;
    const g = Math.random() < 0.5
      ? randomGrid(R, C, density)
      : clusteredGrid(R, C, density, 3 + rand(2));
    const e = evaluate(g, R, C);
    if (!e.m.converged || e.m.freeLines > 0 || e.m.rounds < tier.minR) continue;
    const c = costOf(e, tier);
    if (c < bestCost) { bestCost = c; best = { g, e }; }
    if (c < 0.4) break;
  }
  return best;
}
/** 上一轮 C 档样题（site/tmp/c-<tier>.json）都是已复核唯一解、纯逻辑可解的题，
 *  拿来当爬山种子比重新 generate 更快、起点更接近目标。全量产物写 ct- 前缀，不会覆盖它们。 */
function previousSeeds(tier) {
  const f = path.join(ROOT, 'tmp', 'c-' + tier.key + '.json');
  if (!fs.existsSync(f)) return [];
  const out = [];
  try {
    const d = JSON.parse(fs.readFileSync(f, 'utf8'));
    const list = (d.tiers && d.tiers[tier.key] && d.tiers[tier.key].list) || [];
    for (const p of list) {
      if (!p.solution) continue;
      const g = p.solution.map(row => row.map(v => v ? 1 : 0));
      const e = evaluate(g, tier.R, tier.C);
      if (e.m.converged && e.m.rounds >= tier.minR) out.push({ g, e });
    }
  } catch (err) { /* 旧文件缺失/损坏就忽略 */ }
  return out;
}
function findSeedGenerate(tier, deadline, variant) {
  const { R, C } = tier;
  const fills = fillsFor(tier);
  // 旧样题已验证唯一解 + 纯逻辑可解，是又快又稳的起点；按题号轮转让 5 题图案各不相同。
  const prev = previousSeeds(tier).sort((a, b) => costOf(a.e, tier) - costOf(b.e, tier));
  if (prev.length) return prev[(variant || 0) % prev.length];
  // 没有旧样题时才回退到 N.generate（超大棋盘低密度会卡，用高密度快速拿种子）
  let best = null, bestCost = Infinity, tries = 0;
  while (Date.now() < deadline && tries < 10) {
    const fill = fills[tries % fills.length];
    tries++;
    let p;
    try { p = N.generate({ R, C, fill, budgetMs: 12000 }); } catch (err) { continue; }
    if (!p || !p.rowClues || !p.solution) continue;
    const g = p.solution.map(row => row.map(v => v ? 1 : 0));
    const e = evaluate(g, R, C);
    if (!e.m.converged || e.m.rounds < tier.minR) continue;
    const c = costOf(e, tier);
    if (c < bestCost) { bestCost = c; best = { g, e }; }
  }
  return best;
}

/* ---------- 爬山 ---------- */
function neighbor(g, R, C, e, tier) {
  const n = g.map(row => row.slice());
  const k = Math.random() < 0.8 ? 1 : 2;
  // 首轮偏高时偏向把黑格翻白（降密度 → 线索更松 → 公共格更少），反之偏向补黑格。
  const mid = (tier.target[0] + tier.target[1]) / 2;
  const wantFewer = e.m.firstPassPct > mid;
  for (let i = 0; i < k; i++) {
    let r = rand(R), c = rand(C);
    if (Math.random() < 0.6) {
      for (let t = 0; t < 8; t++) {
        const rr = rand(R), cc = rand(C);
        if ((wantFewer && n[rr][cc] === 1) || (!wantFewer && n[rr][cc] === 0)) { r = rr; c = cc; break; }
      }
    }
    n[r][c] = n[r][c] ? 0 : 1;
  }
  return n;
}
function hill(tier, seed, deadline) {
  const { R, C } = tier;
  let cur = seed, curCost = costOf(seed.e, tier);
  let best = seed, bestCost = curCost;
  let steps = 0;
  while (Date.now() < deadline && steps < 8000) {
    steps++;
    if (hit(cur.e, tier) && verifyUnique(cur.e, cur.g, tier)) {
      return { res: cur, exact: true, steps };
    }
    const g2 = neighbor(cur.g, R, C, cur.e, tier);
    const e2 = evaluate(g2, R, C);
    if (!e2.m.converged || e2.m.rounds < tier.minR) continue;
    const c2 = costOf(e2, tier);
    if (c2 <= curCost || Math.random() < 0.06) { cur = { g: g2, e: e2 }; curCost = c2; }
    if (c2 < bestCost) { bestCost = c2; best = { g: g2, e: e2 }; }
  }
  return { res: best, exact: false, steps };
}

function pack(tier, res, exact) {
  const { g, e } = res, m = e.m;
  return {
    R: tier.R, C: tier.C, rowClues: e.rowClues, colClues: e.colClues,
    solution: g.map(row => row.map(v => !!v)),
    diff: 'C', nodes: 0, src: 'genC-target',
    metrics: {
      freeLines: m.freeLines, lines: m.lines,
      firstPassPct: +m.firstPassPct.toFixed(4), rounds: m.rounds,
      gains: m.gains, solvedPct: +m.solvedPct.toFixed(3),
      converged: m.converged, minPlacements: m.minPlacements,
      avgPlacements: +m.avgPlacements.toFixed(1),
      onePct: +e.one.toFixed(3), avgRun: +e.avgRun.toFixed(2),
      target: tier.target, firstHit: hit(e, tier), pass: exact, relaxed: false,
    },
  };
}
function buildOne(tier, deadline, variant) {
  const now = Date.now();
  const seedEnd = Math.min(deadline, now + Math.max(3000, Math.ceil((deadline - now) * 0.35)));
  const seed = tier.mode === 'pattern'
    ? findSeedPattern(tier, seedEnd)
    : findSeedGenerate(tier, seedEnd, variant);
  if (!seed) return { puzzle: null, attempts: 0, exact: false };
  const h = hill(tier, seed, deadline);
  return { puzzle: pack(tier, h.res, h.exact), attempts: h.steps, exact: h.exact };
}

function main() {
  const outPath = process.argv[2] || path.join(ROOT, 'tmp', 'nonogram-c-samples.json');
  const perTier = Math.max(1, Number(process.argv[3] || 5));
  const only = process.argv[4] ? process.argv[4].split(',') : null;
  /* 正式题库全量出题（EXACT_ONLY=1）：
       PER_ITEM_MS 每题预算，总预算 = 题数 × 每题预算（默认走旧的「单档总预算」）；
       只收命中目标区间的题，按答案去重，避免正式题库混入「近似」题或重复图案。 */
  const perItemMs = Math.max(0, Number(process.env.PER_ITEM_MS || 0));
  const exactOnly = process.env.EXACT_ONLY === '1';
  const quiet = process.env.QUIET === '1';
  const out = { generatedAt: Date.now(), perTier, preset: PRESET_NAME,
    mode: exactOnly ? 'formal' : 'target-first-pass', tiers: {} };
  for (const tier of TIERS) {
    if (only && only.indexOf(tier.key) < 0) continue;
    const t0 = Date.now();
    const list = [], seen = new Set();
    const totalMs = perItemMs ? perItemMs * perTier : tier.budgetMs;
    const perItem = perItemMs || Math.ceil(tier.budgetMs / perTier);
    const end = Date.now() + totalMs;
    const maxTries = perTier * 4;
    for (let t = 0; list.length < perTier && t < maxTries && Date.now() < end; t++) {
      const slot = Math.min(end, Date.now() + perItem);
      // 并行出单题时 SEED_VARIANT 指定不同旧样题起点；单进程多题时按题号继续轮转
      const variant = process.env.SEED_VARIANT != null ? Number(process.env.SEED_VARIANT) + t : t;
      const res = buildOne(tier, slot, variant);
      if (!res.puzzle) continue;
      if (exactOnly && !res.exact) continue;
      const sig = res.puzzle.solution.map(row => row.map(v => v ? '1' : '0').join('')).join('/');
      if (seen.has(sig)) continue;
      seen.add(sig);
      list.push({ ...res.puzzle, attempts: res.attempts, exact: res.exact });
      if (!quiet && (perTier <= 5 || list.length % 25 === 0)) {
        process.stdout.write(`  ${tier.key} ${list.length}/${perTier} ` +
          `(命中=${res.exact}, 爬山 ${res.attempts} 步, 首轮 ${(res.puzzle.metrics.firstPassPct * 100).toFixed(1)}%)\n`);
      }
    }
    const passed = list.filter(p => p.exact).length;
    out.tiers[tier.key] = { R: tier.R, C: tier.C, target: tier.target,
      list, passed, sec: +((Date.now() - t0) / 1000).toFixed(1) };
    console.log(`=== ${tier.key} (${tier.R}x${tier.C}) 目标 ${(tier.target[0] * 100).toFixed(1)}-${(tier.target[1] * 100).toFixed(1)}% ` +
      `产出 ${list.length}/${perTier} 题，命中 ${passed} 题，耗时 ${out.tiers[tier.key].sec}s`);
  }
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(out));
  console.log('写入:', outPath);
}
if (require.main === module) main();
module.exports = { TIERS, PRESET_NAME, evaluate, costOf, hit, hill, findSeedPattern, findSeedGenerate, previousSeeds, pack };
