#!/usr/bin/env node
/* build-puzzle-bank.cjs — 数谜逻辑谜题（数回/搭桥/温度计/划斜线/点灯）静态题库构建
 * 产出 bank/<game>/<fileKey>.json：
 *   - 自由练习档（如 5x5-normal）→ 数组（随机抽）
 *   - daily/weekly/monthly → 对象按日期键（同数独/变形数独做法：同日期全员同题）
 * 用法：
 *   GAME=slitherlink node tools/build-puzzle-bank.cjs          # 构建某游戏
 *   GAME=slitherlink DRY=1 node tools/build-puzzle-bank.cjs    # 小样本冒烟
 * 断点续跑：已有文件只补缺失日期 / 数组不足追加。
 */
'use strict';
const fs = require('fs');
const path = require('path');

const GAME = process.env.GAME || 'slitherlink';
const DRY = process.env.DRY === '1';
const ROOT = path.join(__dirname, '..');
const BANK_DIR = path.join(ROOT, 'bank', GAME);

// —— 加载引擎 ——
global.window = global;   // 引擎是 (function(global){…})(window) 形态，Node 下需先备好 window
require(path.join(ROOT, 'js', GAME + '.js'));
const ENG = globalThis[GAME === 'slitherlink' ? 'Slitherlink' : GAME === 'bridges' ? 'Bridges' : GAME === 'thermometers' ? 'Thermometers' : GAME === 'slant' ? 'Slant' : GAME === 'kakuro' ? 'Kakuro' : 'LightUp'];
if (!ENG || typeof ENG.generate !== 'function') { console.error('引擎加载失败: ' + GAME); process.exit(1); }

// —— 与 bank.js 一致的 fileKey / 日期键 ——
function fileKey(level) {
  const m = /^(daily|weekly|monthly)$/.exec(level); if (m) return m[1];
  if (level === '简单') return 'easy';
  if (level === '困难') return 'hard';
  const m2 = /^(\d+x\d+)\s*(简单|普通|中等|困难|Dense)$/.exec(level);
  if (m2) return m2[1] + '-' + (m2[2] === '简单' ? 'easy' : (m2[2] === '普通' || m2[2] === '中等') ? 'normal' : m2[2] === '困难' ? 'hard' : 'dense');
  return level;
}
function bj(d){return new Date(d.getTime()+8*3600000);} function dayKey(d0) { const d=bj(d0); return d.getUTCFullYear() + '-' + (d.getUTCMonth() + 1) + '-' + d.getUTCDate(); }
function weekKey(d0) { const d=bj(d0);
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const dn = (t.getUTCDay() + 6) % 7;
  t.setUTCDate(t.getUTCDate() - dn + 3);
  const isoYear = t.getUTCFullYear();
  const jan4 = new Date(Date.UTC(isoYear, 0, 4));
  const jdn = (jan4.getUTCDay() + 6) % 7;
  jan4.setUTCDate(jan4.getUTCDate() - jdn + 3);
  const wk = 1 + Math.round((t - jan4) / 604800000);
  return isoYear + '-W' + wk;
}
function monthKey(d0) { const d=bj(d0); return d.getUTCFullYear() + '-' + (d.getUTCMonth() + 1); }
function addPeriod(mode, base, k) {
  if (mode === 'daily') return new Date(base.getTime() + k * 86400000);
  if (mode === 'weekly') return new Date(base.getTime() + k * 7 * 86400000);
  return new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + k, base.getUTCDate()));
}

// —— 各游戏难度档配置（与 js/<game>.js 的 difficulties 保持一致）——
// practice: 自由练习档数组题量; gen: 传给引擎 generate 的参数
const CONFIGS = {
  slitherlink: {
    practice: [
      { level: '5x5 普通', gen: { dMin: .25, dMax: .45 } },
      { level: '5x5 困难', gen: { dMin: .40, dMax: .60 } },
      { level: '7x7 普通', gen: { dMin: .25, dMax: .45 } },
      { level: '7x7 困难', gen: { dMin: .40, dMax: .60 } },
      { level: '10x10 普通', gen: { dMin: .25, dMax: .45 } },
      { level: '10x10 困难', gen: { dMin: .40, dMax: .60 } },
      { level: '15x15 普通', gen: { dMin: .25, dMax: .45 } },
      { level: '15x15 困难', gen: { dMin: .40, dMax: .60 } },
      { level: '20x20 普通', gen: { dMin: .25, dMax: .45 } },
      { level: '20x20 困难', gen: { dMin: .40, dMax: .60 } },
      { level: '25x30 普通', gen: { dMin: .25, dMax: .45, cols: 30 } },
      { level: '25x30 困难', gen: { dMin: .40, dMax: .60, cols: 30 } },
    ],
    periodic: {
      daily: { gen: { size: 10, dMin: .30, dMax: .55 }, replay: 30 },
      weekly: { gen: { size: 15, dMin: .30, dMax: .55 }, replay: 15 },
      monthly: { gen: { size: 20, cols: 30, dMin: .30, dMax: .55 }, replay: 6 },
    },
    practiceN: DRY ? 2 : 40,
    verify: (p) => { const d=ENG.solve(p.clues,p.R,p.C); return !!d && ENG.countSolutions(p.clues, p.R, p.C) === 1; },
  },
  thermometers: {
    practice: [
      { level: '4x4',       gen: { maxLen: 3, turnProb: 0 } },
      { level: '4x4 弯曲',   gen: { maxLen: 3, turnProb: .45 } },
      { level: '6x6',       gen: { maxLen: 6, turnProb: 0 } },
      { level: '6x6 弯曲',   gen: { maxLen: 4, turnProb: .45 } },
      { level: '10x10',     gen: { maxLen: 10, turnProb: 0 } },
      { level: '10x10 弯曲', gen: { maxLen: 5, turnProb: .5 } },
      { level: '15x15',     gen: { maxLen: 15, turnProb: 0, maxMs: 60000 } },
      { level: '15x15 弯曲', gen: { maxLen: 12, turnProb: .15, maxMs: 60000 } },
    ],
    periodic: {
      // 与参考站 cn.puzzle-thermometers.com 对齐：每日 20x20 / 每周 25x25 / 每月 30x30
      // 参考站每档有「直管 / 弯曲」两种，弯曲档用蛇形长管构造（bentMode）
      daily: { gen: { size: 20, lineMode: true }, replay: 30 },
      weekly: { gen: { size: 25, lineMode: true }, replay: 15 },
      monthly: { gen: { size: 30, lineMode: true }, replay: 6 },
      'daily-bent': { gen: { size: 20, bentMode: true }, replay: 30 },
      'weekly-bent': { gen: { size: 25, bentMode: true }, replay: 15 },
      'monthly-bent': { gen: { size: 30, bentMode: true }, replay: 6 },
    },
    practiceN: DRY ? 2 : 40,
    // 只收「纯逻辑可推完整盘」的题（deduce 与原解一致 ⇒ 天然唯一）。签名 (clues, thermos, R, C)
    // 另加硬闸门：行/列提示数不得为 0 或满（开局一眼看穿的送分行列一律不收）
    verify: (p) => {
      if (ENG.hasExtremeClues(p.rowCounts, p.colCounts, p.R, p.C)) return false;
      const d = ENG.solve(p.clues, p.thermos, p.R, p.C);
      if (!d) return false;
      for (let r = 0; r < p.R; r++) for (let c = 0; c < p.C; c++) {
        if (!!d[r][c] !== !!p.solution[r][c]) return false;
      }
      return true;
    },
  },
  slant: {
    practice: [
      { level: '5x5 简单', gen: { tier: 'easy' } },
      { level: '5x5 普通', gen: { tier: 'normal' } },
      { level: '7x7 简单', gen: { tier: 'easy' } },
      { level: '7x7 普通', gen: { tier: 'normal' } },
      { level: '10x10 简单', gen: { tier: 'easy' } },
      { level: '10x10 普通', gen: { tier: 'normal' } },
      { level: '15x15 简单', gen: { tier: 'easy' } },
      { level: '15x15 普通', gen: { tier: 'normal' } },
      { level: '20x20 简单', gen: { tier: 'easy' } },
      { level: '20x20 普通', gen: { tier: 'normal' } },
    ],
    periodic: {
      daily: { gen: { size: 10, tier: 'normal' }, replay: 30 },
      weekly: { gen: { size: 15, tier: 'normal' }, replay: 15 },
      monthly: { gen: { size: 20, tier: 'normal' }, replay: 6 },
    },
    practiceN: DRY ? 2 : 40,
    // 只收纯逻辑可解题：deduce 完整推出且与原解一致（⇒ 天然唯一）
    verify: (p) => {
      const d = ENG.solve(p.clues, p.R, p.C, true);
      if (!d) return false;
      for (let r = 0; r < p.R; r++) for (let c = 0; c < p.C; c++) {
        if (d[r][c] !== p.solution[r][c]) return false;
      }
      return true;
    },
  },
  lightup: {
    practice: [
      { level: '7x7 简单', gen: { blackProb: .42, requireLogic: true } },
      { level: '7x7 普通', gen: { blackProb: .34, requireLogic: true } },
      { level: '7x7 困难', gen: { blackProb: .26, requireLogic: true } },
      { level: '10x10 简单', gen: { blackProb: .42, requireLogic: true } },
      { level: '10x10 普通', gen: { blackProb: .34, requireLogic: true } },
      { level: '10x10 困难', gen: { blackProb: .26, requireLogic: true } },
      { level: '14x14 简单', gen: { blackProb: .42, requireLogic: true } },
      { level: '14x14 普通', gen: { blackProb: .36, requireLogic: true } },
      { level: '14x14 困难', gen: { blackProb: .30, requireLogic: true } },
      { level: '25x25 简单', gen: { blackProb: .45, requireLogic: true } },
      { level: '25x25 普通', gen: { blackProb: .42, requireLogic: true } },
      { level: '25x25 困难', gen: { blackProb: .38, requireLogic: true } },
    ],
    periodic: {
      // 与参考站 cn.puzzle-light-up.com 对齐：每日 30x30 / 每周 30x40 / 每月 40x50
      daily: { gen: { size: 30, rows: 30, cols: 30, blackProb: .36, requireLogic: true, maxMs: 60000 }, replay: 30 },
      weekly: { gen: { size: 30, rows: 40, cols: 30, blackProb: .38, requireLogic: true, maxMs: 90000 }, replay: 15 },
      monthly: { gen: { size: 40, rows: 50, cols: 40, blackProb: .42, requireLogic: true, maxMs: 150000 }, replay: 6 },
    },
    practiceN: DRY ? 2 : 40,
    // 只收纯逻辑可解题：applyDeduce 从空盘推出全部白格（⇒ 天然唯一）
    verify: (p) => {
      const st = Array.from({ length: p.R }, () => new Array(p.C).fill(0));
      for (let r = 0; r < p.R; r++) for (let c = 0; c < p.C; c++) if (p.black[r][c]) st[r][c] = -1;
      if (ENG.applyDeduce(p.R, p.C, p.black, p.num, p.segs, st) !== 'ok') return false;
      for (let r = 0; r < p.R; r++) for (let c = 0; c < p.C; c++) {
        if (!p.black[r][c] && st[r][c] === 0) return false;
      }
      return true;
    },
  },
  bridges: {
    practice: [
      { level: '7x7 简单', gen: { d: 'easy' } },
      { level: '7x7 普通', gen: { d: 'normal' } },
      { level: '7x7 困难', gen: { d: 'hard' } },
      { level: '7x7 Dense', gen: { d: 'dense' } },
      { level: '10x10 简单', gen: { d: 'easy' } },
      { level: '10x10 普通', gen: { d: 'normal' } },
      { level: '10x10 困难', gen: { d: 'hard' } },
      { level: '10x10 Dense', gen: { d: 'dense' } },
      { level: '15x15 简单', gen: { d: 'easy' } },
      { level: '15x15 普通', gen: { d: 'normal' } },
      { level: '15x15 困难', gen: { d: 'hard' } },
      { level: '15x15 Dense', gen: { d: 'dense' } },
      { level: '25x25 简单', gen: { d: 'easy' } },
      { level: '25x25 普通', gen: { d: 'normal' } },
      { level: '25x25 困难', gen: { d: 'hard' } },
      { level: '25x25 Dense', gen: { d: 'dense' } },
    ],
    periodic: {
      daily: { gen: { size: 10, d: 'normal' }, replay: 30 },
      weekly: { gen: { size: 15, d: 'hard' }, replay: 15 },
      monthly: { gen: { size: 25, d: 'dense' }, replay: 6 },
    },
    practiceN: DRY ? 2 : 40,
    // countSolutions 签名：(islands, R, C)
    verify: (p) => ENG.countSolutions(p.islands, p.R, p.C) === 1 && ENG.deductionSolves(p.islands, p.edges || p.solution),
  },
  kakuro: {
    practice: [
      // 与 js/kakuro.js 的 difficulties 一一对应：难度靠 mode（目标数字均值）+ ratio（黑格密度）+ shapeK（段长惩罚）区分。
      // 硬要求由 verify 把关：无单格笼子 + 纯传播唯一解（generate 内部已保证，这里二次校验）。
      { level: '6x6 简单',   gen: { size: 6,  ratio: 0.34, shapeK: 2.2, mode: 3.0, maxMs: 8000 } },
      { level: '6x6 中等',   gen: { size: 6,  ratio: 0.31, shapeK: 1.8, mode: 4.2, maxMs: 8000 } },
      { level: '6x6 困难',   gen: { size: 6,  ratio: 0.28, shapeK: 1.2, mode: 4.6, maxMs: 8000 } },
      { level: '10x10 简单', gen: { size: 10, ratio: 0.37, shapeK: 2.2, mode: 3.0, maxMs: 15000 } },
      { level: '10x10 中等', gen: { size: 10, ratio: 0.35, shapeK: 1.8, mode: 4.2, maxMs: 15000 } },
      { level: '10x10 困难', gen: { size: 10, ratio: 0.32, shapeK: 1.2, mode: 4.6, maxMs: 15000 } },
      { level: '16x16 简单', gen: { size: 16, ratio: 0.37, shapeK: 2.2, mode: 3.0, maxMs: 30000 } },
      { level: '16x16 中等', gen: { size: 16, ratio: 0.35, shapeK: 1.8, mode: 4.2, maxMs: 30000 } },
      { level: '16x16 困难', gen: { size: 16, ratio: 0.32, shapeK: 1.2, mode: 4.6, maxMs: 30000 } },
      { level: '20x20 简单', gen: { size: 20, ratio: 0.37, shapeK: 2.2, mode: 3.0, maxMs: 60000 } },
      { level: '20x20 中等', gen: { size: 20, ratio: 0.35, shapeK: 1.8, mode: 4.2, maxMs: 60000 } },
      { level: '20x20 困难', gen: { size: 20, ratio: 0.32, shapeK: 1.2, mode: 4.6, maxMs: 60000 } },
      { level: '30x30 简单', gen: { size: 30, ratio: 0.37, shapeK: 2.2, mode: 3.0, maxMs: 150000 } },
      { level: '30x30 中等', gen: { size: 30, ratio: 0.35, shapeK: 1.8, mode: 4.2, maxMs: 150000 } },
      { level: '30x30 困难', gen: { size: 30, ratio: 0.32, shapeK: 1.2, mode: 4.6, maxMs: 150000 } },
    ],
    periodic: {
      // 尺寸对齐参考站可玩区：40x40 / 50x50 / 60x60（页面参数 42/52/62 含黑边），难度取该尺寸的困难档。
      // 归档窗口（与产品要求一致）：每日可选前 1 个月、每周前 10 周、每月前 6 个月。
      // 大棋盘出题慢（单题可能数分钟），建议后台/过夜跑构建。
      daily:   { gen: { size: 40, ratio: 0.35, shapeK: 1.8, mode: 4.2, maxMs: 600000 }, replay: 30 },
      weekly:  { gen: { size: 50, ratio: 0.35, shapeK: 1.8, mode: 4.2, maxMs: 900000 }, replay: 10 },
      monthly: { gen: { size: 60, ratio: 0.35, shapeK: 1.8, mode: 4.2, maxMs: 1200000 }, replay: 6 },
    },
    practiceN: DRY ? 2 : 10,
    // 白格连通性：所有白格必须同属一个正交连通分量，出现「分区（孤岛）」即判废。
    //   —— 这是 2026-10-29 补上的闸门。此前 verify 只查了「无单格笼子 + 唯一解」，
    //      漏掉了连通性，导致练习题库 98/138 题带孤岛（20x20/30x30 全军覆没）。
    //      引擎 genLayout 内部也把连通性当硬约束，这里是二次校验，两道保险。
    verify: (p) => {
      const R = p.R, C = p.C, g = p.grid;
      // ① 无单格笼子（横段/竖段长度都 ≥ 2）
      for (let r = 1; r < R; r++) { let c = 1; while (c < C) { if (g[r][c].b) { c++; continue; } const s = c; while (c < C && !g[r][c].b) c++; if (c - s < 2) return false; } }
      for (let c = 1; c < C; c++) { let r = 1; while (r < R) { if (g[r][c].b) { r++; continue; } const s = r; while (r < R && !g[r][c].b) r++; if (r - s < 2) return false; } }
      // ② 白格必须全连通（无分区/孤岛）
      const seen = [];
      for (let r = 0; r < R; r++) seen.push(new Array(C).fill(false));
      const isW = (r, c) => r >= 0 && r < R && c >= 0 && c < C && !g[r][c].b;
      let blocks = 0, seedR = -1, seedC = -1;
      for (let r = 0; r < R && seedR < 0; r++) for (let c = 0; c < C; c++) if (isW(r, c)) { seedR = r; seedC = c; break; }
      if (seedR < 0) return false;                       // 一个白格都没有，废题
      const st = [[seedR, seedC]]; seen[seedR][seedC] = true;
      while (st.length) {
        const [a, b] = st.pop();
        for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const na = a + dr, nb = b + dc;
          if (isW(na, nb) && !seen[na][nb]) { seen[na][nb] = true; st.push([na, nb]); }
        }
      }
      let white = 0;
      for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) if (isW(r, c)) white++;
      for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) if (isW(r, c) && !seen[r][c]) return false;
      // ③ 唯一解（引擎已保证，这里二次校验）
      return ENG.countSolutions(g, R, C, 2) === 1;
    },
  },
};

const cfg = CONFIGS[GAME];
if (!cfg) { console.error('未配置游戏: ' + GAME); process.exit(1); }

function readJSON(f) { try { return JSON.parse(fs.readFileSync(path.join(BANK_DIR, f), 'utf8')); } catch (e) { return null; } }
function writeJSON(f, data) { fs.mkdirSync(BANK_DIR, { recursive: true }); fs.writeFileSync(path.join(BANK_DIR, f), JSON.stringify(data)); }

function genVerified(genOpt, tries) {
  for (let i = 0; i < (tries || 30); i++) {
    const p = ENG.generate(genOpt.size, genOpt);
    if (p && cfg.verify(p)) return p;
  }
  return null;
}

// 从「20x20 普通」「25x30 困难」档位名解析 size/cols（gen 配置里不必重复写）
function sizeOf(level, gen) {
  const g = Object.assign({}, gen);
  if (g.size == null) {
    const m = /^(\d+)x(\d+)/.exec(level);
    if (m) { g.size = +m[1]; if (+m[2] !== +m[1] && g.cols == null) g.cols = +m[2]; }
  }
  return g;
}

let total = 0, fail = 0;
const t0 = Date.now();

// —— 1) 自由练习档：数组，不足则补 ——
for (const item of (process.env.PERIODIC_ONLY==='1'?[]:cfg.practice)) {
  const f = fileKey(item.level) + '.json';
  const arr = readJSON(f) || [];
  const before = arr.length;
  const wantN = item.n || cfg.practiceN;
  while (arr.length < wantN) {
    const p = genVerified(sizeOf(item.level, item.gen));
    if (!p) { fail++; break; }
    arr.push(p); total++;
  }
  if (arr.length !== before) writeJSON(f, arr);
  console.log(`  [练习] ${item.level}: ${before} → ${arr.length} 题`);
}

// —— 2) 每日/每周/每月：日期键对象，回填最近 N 期 + 预生成未来几期 ——
// 前瞻缓冲：保证「明天/下周/下月」打开网站时题目已存在（题库是静态文件，需提前铺）
const AHEAD = { daily: 45, weekly: 16, monthly: 8 };
for (const [mode, pc] of Object.entries(cfg.periodic)) {
  const base = mode.split('-')[0];           // daily-bent → daily
  const f = mode + '.json';
  const obj = readJSON(f) || {};
  const before = Object.keys(obj).length;
  const now = new Date();
  for (let k = -AHEAD[base]; k <= pc.replay; k++) {
    const d = addPeriod(base, now, -k);
    const key = base === 'daily' ? dayKey(d) : base === 'weekly' ? weekKey(d) : monthKey(d);
    if (obj[key]) continue;
    const p = genVerified(Object.assign({}, pc.gen, { size: pc.gen.size, cols: pc.gen.cols }));
    if (!p) { fail++; continue; }
    obj[key] = p; total++;
  }
  if (Object.keys(obj).length !== before) writeJSON(f, obj);
  console.log(`  [${mode}] ${before} → ${Object.keys(obj).length} 期`);
}

console.log(`\n${GAME} 题库构建完成: 新增 ${total} 题, 失败 ${fail}, 耗时 ${((Date.now() - t0) / 1000).toFixed(1)}s`);
if (fail > 0) process.exit(2);
