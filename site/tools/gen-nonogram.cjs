/* 数织高质量题库生成器（原型/正式合一）
 * 目标：每组提示数（run）数量分布贴近人类舒适区：3-4 组最多、1 组与 7 组各约 1 条，
 *       提示数字以长块为主（少 1、2），并保证「唯一解 + 纯逻辑可解」。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

/* ---------- 载入站点求解器（浏览器 IIFE，用 vm 提供 window/document 桩） ---------- */
function loadSolver(root) {
  const src = fs.readFileSync(path.join(root, 'site/js/nonogram.js'), 'utf8');
  const sandbox = {
    window: {},
    document: { createElement: () => ({ style: {}, classList: { add() {}, remove() {} }, appendChild() {}, addEventListener() {}, querySelector: () => null, querySelectorAll: () => [] }) },
    console,
    setTimeout,
    Date,
    Math,
    Symbol,
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(src, sandbox, { filename: 'nonogram.js' });
  return sandbox.window.Nonogram;
}

/* ---------- 可复现随机 ---------- */
function makeRng(seed) {
  let s = (seed >>> 0) || 1;
  return function () {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}

/* ---------- 每条线的组数目标分布（按尺寸缩放） ---------- */
// 25x25 的目标（50 条线）：1:1 2:6 3:13 4:14 5:9 6:4 7:2 8:1
const BASE_25 = { 1: 1.5, 2: 6, 3: 15, 4: 16, 5: 6, 6: 3, 7: 1.5, 8: 0.5 };

function targetHist(size, lines) {
  const f = size / 25;
  const h = {};
  let sum = 0;
  for (const k of Object.keys(BASE_25)) {
    const kk = Number(k);
    let n = BASE_25[k] * f;
    // 小棋盘压缩组数上限：5x5 最多 2 组，10x10 最多 4 组，15x15 最多 5 组，20x20 最多 7 组
    const cap = Math.max(1, Math.min(8, Math.round(size / 3.2)));
    if (kk > cap) continue;
    h[kk] = n;
    sum += n;
  }
  // 归一化到 lines 条
  const scale = lines / sum;
  let acc = 0;
  const out = {};
  const keys = Object.keys(h).map(Number).sort((a, b) => a - b);
  keys.forEach((k, i) => {
    let v = i === keys.length - 1 ? lines - acc : Math.round(h[k] * scale);
    out[k] = v;
    acc += v;
  });
  // 保证至少覆盖 1..cap 每档各 1 条
  return out;
}

/* ---------- 单行生成：给定组数 k，产出 0/1 行 ---------- */
function buildLine(len, k, rng, density) {
  k = Math.max(1, k);
  if (k > Math.floor((len + 1) / 2)) k = Math.max(1, Math.floor((len + 1) / 2));
  // 目标黑格数：密度 ± 抖动，且必须容得下 k 组与 k-1 个间隔
  let target = Math.round(len * density * (0.88 + 0.24 * rng()));
  const minNeed = k * 2 + (k - 1);          // 组最小 2 长
  const hardMin = k + (k - 1);              // 极限：组最小 1 长
  if (target < minNeed && k > 1) target = Math.min(len, minNeed + Math.round(rng() * 2));
  target = Math.max(hardMin, Math.min(len - (k - 1), target));

  // 组长度分配：多数 ≥2，允许少量 1（靠随机抽到短组）
  const parts = new Array(k).fill(1);
  let extra = target - k;
  while (extra > 0) {
    const i = (rng() * k) | 0;
    parts[i]++;
    extra--;
  }
  // 间隔 1 或 2
  const gaps = [];
  for (let i = 0; i < k - 1; i++) gaps.push(rng() < 0.72 ? 1 : 2);
  let total = parts.reduce((a, b) => a + b, 0) + gaps.reduce((a, b) => a + b, 0);
  // 超长：从最长组里削
  let guard = 0;
  while (total > len && guard++ < 500) {
    let mi = 0;
    for (let i = 1; i < k; i++) if (parts[i] > parts[mi]) mi = i;
    if (parts[mi] > 1) { parts[mi]--; total--; }
    else {
      const gi = gaps.findIndex(g => g > 1);
      if (gi < 0) break;
      gaps[gi] = 1; total--;
    }
  }
  if (total > len) return null;
  // 余量放两侧
  let free = len - total;
  const left = (rng() * (free + 1)) | 0;
  const line = new Array(len).fill(0);
  let p = left;
  for (let i = 0; i < k; i++) {
    for (let j = 0; j < parts[i]; j++) line[p++] = 1;
    if (i < k - 1) p += gaps[i];
  }
  return line;
}

function runCount(line) {
  let n = 0;
  for (let i = 0; i < line.length; i++) if (line[i] && !line[i - 1]) n++;
  return n;
}

/* ---------- 图案构建：行生成 + 列分布爬山 ---------- */
function buildPattern(R, C, rng, opts) {
  opts = opts || {};
  const density = opts.density || 0.62;
  const hist = targetHist(Math.max(R, C), R + C);
  const keys = Object.keys(hist).map(Number);
  const maxK = Math.max(...keys);
  const pickK = () => {
    const total = keys.reduce((a, k) => a + hist[k], 0);
    let x = rng() * total;
    for (const k of keys) { x -= hist[k]; if (x <= 0) return k; }
    return 4;
  };

  // 初始：逐行随机
  const grid = [];
  for (let r = 0; r < R; r++) {
    let line = null, guard = 0;
    while (!line && guard++ < 30) line = buildLine(C, pickK(), rng, density);
    grid.push(line || new Array(C).fill(0));
  }

  function colRuns() {
    const out = new Array(C).fill(0);
    for (let c = 0; c < C; c++) {
      let n = 0;
      for (let r = 0; r < R; r++) if (grid[r][c] && !(r > 0 && grid[r - 1][c])) n++;
      out[c] = n;
    }
    return out;
  }
  function score() {
    const hr = new Array(maxK + 2).fill(0), hc = new Array(maxK + 2).fill(0);
    for (let r = 0; r < R; r++) hr[Math.min(maxK + 1, runCount(grid[r]))]++;
    const cr = colRuns();
    for (let c = 0; c < C; c++) hc[Math.min(maxK + 1, cr[c])]++;
    let s = 0;
    for (let k = 1; k <= maxK; k++) {
      const wr = hist[k] * (R / (R + C));
      const wc = hist[k] * (C / (R + C));
      s += Math.abs(hr[k] - wr) + Math.abs(hc[k] - wc);
    }
    s += 3 * (hr[maxK + 1] + hc[maxK + 1]); // 超上限重罚
    return s;
  }

  let cur = score();
  const iters = opts.iters || 12000;
  for (let it = 0; it < iters && cur > 0; it++) {
    const r = (rng() * R) | 0;
    const old = grid[r];
    const line = buildLine(C, pickK(), rng, density);
    if (!line) continue;
    grid[r] = line;
    const s2 = score();
    if (s2 <= cur) cur = s2;
    else grid[r] = old;
  }
  return { grid, score: cur, hist };
}

function cluesOf(grid, R, C) {
  const runsOf = arr => {
    const out = []; let n = 0;
    for (const v of arr) { if (v) n++; else { if (n) { out.push(n); n = 0; } } }
    if (n) out.push(n);
    return out.length ? out : [0];
  };
  const rowClues = grid.map(runsOf);
  const colClues = [];
  for (let c = 0; c < C; c++) {
    const col = [];
    for (let r = 0; r < R; r++) col.push(grid[r][c]);
    colClues.push(runsOf(col));
  }
  return { rowClues, colClues };
}

/* ---------- 统计 ---------- */
function stats(rowClues, colClues) {
  const h = {};
  let nums = 0, ones = 0, cells = 0;
  for (const line of [...rowClues, ...colClues]) {
    h[line.length] = (h[line.length] || 0) + 1;
    for (const v of line) { nums++; if (v === 1) ones++; cells += v; }
  }
  return { hist: h, onesPct: nums ? (ones / nums) * 100 : 0, black: cells };
}

module.exports = { loadSolver, makeRng, buildPattern, cluesOf, stats, targetHist, runCount };

/* ---------- CLI：先做可行性统计 ---------- */
if (require.main === module) {
  const root = path.resolve(__dirname, '../..');
  const NG = loadSolver(root);
  const R = Number(process.argv[2] || 25), C = Number(process.argv[3] || R);
  const N = Number(process.argv[4] || 20);
  const rng = makeRng(20261102);
  let uniq = 0, lineOk = 0, tried = 0;
  const t0 = Date.now();
  for (let i = 0; i < N; i++) {
    const { grid } = buildPattern(R, C, rng, {});
    const { rowClues, colClues } = cluesOf(grid, R, C);
    tried++;
    const cnt = NG.countSolutions(rowClues, colClues, R, C, 2, grid, R * C * 60, Date.now() + 20000);
    const solved = NG.lineSolve(rowClues, colClues, R, C, Date.now() + 8000);
    const crossed = NG.crossSolve(rowClues, colClues, R, C);
    if (cnt === 1) uniq++;
    if (solved) lineOk++;
    const st = stats(rowClues, colClues);
    console.log(`#${i} 唯一=${cnt} 单线可解=${!!solved} 交叉可解=${!!crossed} 1占比=${st.onesPct.toFixed(1)}% 黑格=${(st.black / (2 * R * C) * 100).toFixed(0)}% ${Date.now() - t0}ms`,
      JSON.stringify(st.hist));
  }
  console.log(`\n${R}x${C}: ${N} 题，唯一解 ${uniq}，纯逻辑可解 ${lineOk}，耗时 ${((Date.now() - t0) / 1000).toFixed(1)}s`);
}
