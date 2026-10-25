#!/usr/bin/env node
/*
 * build-bank.cjs — 数谜 ShuMi 题库构建 / 补齐脚本（零依赖，Node）
 *
 * 目标（用户 2026-10-03 修订）：
 *  - 自由练习各尺寸 5x5/10x10/15x15/20x20/25x25：各 500 题（数组，随机抽）。
 *  - 每日谜题：上限 500 题；每周：上限 200；每月：上限 50（对象，按日期键存储）。
 *  - 每日/每周/每月必须唯一解、且不同日期不重复（日期即键，天然不重复）。
 *
 * 自动补齐（默认，或 --auto-topup）：
 *  - 回填最近 30 日每日 / 15 周每周 / 6 月每月，使「历史重玩」立即可用（仅补缺失）。
 *  - 保证「今天每日 / 本周每周 / 本月每月」各存在 1 题（满足每日1/每周1/每月1）。
 *  - 各尺寸 +5 题/次，直到 500。
 *  - 仅 23:00–07:00 夜间窗口内生成（--force 可绕过，用于手动 bootstrap）。
 *  - 受 --cap-minutes 限制（默认 15），到点即停；已写部分不丢，可断点续跑。
 *
 * 仅生成题目，不 git commit/push（避免大体积 diff 误提交，提交由人工控制）。
 */
'use strict';
const fs = require('fs');
const path = require('path');

const GAME = 'nonogram';
const BANK_DIR = path.join(__dirname, '..', 'bank', GAME);

// 让 nonogram.js 的 (function(window){…})(window) 在 Node 下可用
global.window = global;
require(path.join(__dirname, '..', 'js', 'nonogram.js'));
const N = global.Nonogram;

const SIZES = [
  { key: '5x5', R: 5, C: 5, target: 500 },
  { key: '10x10', R: 10, C: 10, target: 500 },
  { key: '15x15', R: 15, C: 15, target: 500 },
  { key: '20x20', R: 20, C: 20, target: 500 },
  { key: '25x25', R: 25, C: 25, target: 500 },
];
const DATE_MODES = {
  daily: { R: 25, C: 30, cap: 500, replay: 30 },
  weekly: { R: 30, C: 30, cap: 200, replay: 15 },
  monthly: { R: 50, C: 50, cap: 50, replay: 6 },
};

function fileOf(key) { return path.join(BANK_DIR, key + '.json'); }
function readJSON(key) {
  try { if (!fs.existsSync(fileOf(key))) return null; return JSON.parse(fs.readFileSync(fileOf(key), 'utf8')); }
  catch (e) { return null; }
}
function writeJSON(key, data) { fs.mkdirSync(BANK_DIR, { recursive: true }); fs.writeFileSync(fileOf(key), JSON.stringify(data)); }

function genPuzzle(R, C) {
  const p = N.generate({ R, C });
  return { R, C, rowClues: p.rowClues, colClues: p.colClues, solution: p.solution, diff: p.diff, nodes: p.nodes, src: 'bank' };
}

// —— 日期键 ——
function dayKey(d) { return d.getUTCFullYear() + '-' + (d.getUTCMonth() + 1) + '-' + d.getUTCDate(); }
function weekKey(d) {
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
function monthKey(d) { return d.getUTCFullYear() + '-' + (d.getUTCMonth() + 1); }
function keyOf(mode, d) { return mode === 'daily' ? dayKey(d) : mode === 'weekly' ? weekKey(d) : monthKey(d); }
function addPeriod(mode, base, k) {
  if (mode === 'daily') return new Date(base.getTime() + k * 86400000);
  if (mode === 'weekly') return new Date(base.getTime() + k * 7 * 86400000);
  return new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + k, base.getUTCDate()));
}

// 日期模式：对象 { dateKey: puzzle }；旧数组格式丢弃，改对象
function loadMap(mode) {
  const data = readJSON(mode);
  if (!data || Array.isArray(data)) return {};
  return data;
}
function pruneMap(map, cap) {
  const keys = Object.keys(map).sort(); // 升序：旧 -> 新
  while (keys.length > cap) { const old = keys.shift(); delete map[old]; }
}
// 确保某日期的题存在；返回 true=本次新生成
function ensureDatePuzzle(mode, date, cap) {
  const map = loadMap(mode);
  const k = keyOf(mode, date);
  if (map[k]) return false;
  const cfg = DATE_MODES[mode];
  const p = genPuzzle(cfg.R, cfg.C);
  p.date = k;
  map[k] = p;
  pruneMap(map, cap);
  writeJSON(mode, map);
  return true;
}
function backfillRecent(mode, n, ahead) {
  const cfg = DATE_MODES[mode];
  let added = 0;
  const now = new Date();
  for (let i = -(ahead || 0); i < n; i++) if (ensureDatePuzzle(mode, addPeriod(mode, now, -i), cfg.cap)) added++;
  return added;
}
function topupSizes(step) {
  let added = 0;
  for (const s of SIZES) {
    const arr = readJSON(s.key);
    const cur = Array.isArray(arr) ? arr : [];
    if (cur.length >= s.target) continue;
    const need = Math.min(step, s.target - cur.length);
    for (let i = 0; i < need; i++) {
      cur.push(genPuzzle(s.R, s.C));
      added++;
      if (added % 25 === 0) writeJSON(s.key, cur);
    }
    writeJSON(s.key, cur);
  }
  return added;
}

// —— 时间窗口 ——
function inWindow() { const h = new Date().getHours(); return h >= 23 || h < 7; }

// —— CLI ——
const args = process.argv.slice(2);
const opt = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : null; };
const has = (n) => args.includes(n);

function doPlan() {
  console.log('=== 题库目标 / 当前 ===');
  for (const s of SIZES) {
    const a = readJSON(s.key); const cur = Array.isArray(a) ? a.length : 0;
    console.log(`尺寸 ${s.key.padEnd(7)} 目标 ${s.target}  当前 ${cur}`);
  }
  for (const m of ['daily', 'weekly', 'monthly']) {
    const d = readJSON(m); const cur = d && !Array.isArray(d) ? Object.keys(d).length : 0;
    console.log(`${m.padEnd(7)} 目标 ${DATE_MODES[m].cap} (重玩窗 ${DATE_MODES[m].replay})  当前 ${cur}`);
  }
}

function main() {
  if (has('--plan')) { doPlan(); return; }

  // 旧式手动补尺寸：--key X --count N [--append]
  const key = opt('--key');
  if (key) {
    const count = parseInt(opt('--count') || '10', 10);
    const arr = readJSON(key);
    const cur = Array.isArray(arr) ? arr : [];
    const cfg = SIZES.find(s => s.key === key);
    const R = cfg ? cfg.R : 10, C = cfg ? cfg.C : 10;
    for (let i = 0; i < count; i++) cur.push(genPuzzle(R, C));
    writeJSON(key, cur);
    console.log(`手动补 ${key}: +${count} -> 共 ${cur.length}`);
    return;
  }

  // 自动补齐（默认）
  if (!has('--force') && !inWindow()) {
    console.log('当前不在 23:00–07:00 夜间窗口，跳过（用 --force 可绕过）。');
    return;
  }
  const capMin = parseInt(opt('--cap-minutes') || '15', 10);
  const t0 = Date.now();
  const stop = () => Date.now() - t0 > capMin * 60000;

  let addedDaily = backfillRecent('daily', DATE_MODES.daily.replay, 14);
  if (stop()) { console.log(`[cap] 每日回填 ${addedDaily} 题后到点`); return; }
  let addedWeekly = backfillRecent('weekly', DATE_MODES.weekly.replay, 4);
  if (stop()) { console.log(`[cap] 每周回填 ${addedWeekly} 题后到点`); return; }
  let addedMonthly = backfillRecent('monthly', DATE_MODES.monthly.replay, 2);
  if (stop()) { console.log(`[cap] 每月回填 ${addedMonthly} 题后到点`); return; }
  let addedSizes = topupSizes(5);

  console.log(`自动补齐完成：每日+${addedDaily} 每周+${addedWeekly} 每月+${addedMonthly} 尺寸+${addedSizes}`);
  console.log(`  （每日/每周/每月仅补缺失项，故每日净增约1、新周+1、新月+1；尺寸每次+5至500）`);
}

main();
