#!/usr/bin/env node
/* gen-level-manifest.cjs — 生成各游戏的「完整难度清单」 site/data/levels.json
 *
 * 背景：解谜琅琊榜（js/leaderboard.js）此前手写了一份难度列表，且把每日/每周/每月
 * 过滤掉了，还和游戏实际入库的难度名对不上（如数和实践入库「30x30 简单」，
 * 榜单却拿「简单」去过滤 → 永远查不到成绩）。本脚本从各游戏的真实来源导出难度名：
 *   ① puzzle.html 类游戏（数和/数织/温度计/划斜线/点灯/数回/搭桥）
 *      → 加载引擎，读 PuzzleGames[id].difficulties[].name
 *   ② 变形数独（杀手/锯齿/对角线/窗口/金字塔/VX/连续/不连续/外围/风车…）
 *      → 加载 js/variants-data.js，读 RULES[].levels（含每日/每周/每月数独）
 *   ③ 标准数独 / 九联数独 / 蜂窝
 *      → 解析各自 HTML 里 data-level 属性（难度 pill + 每日/每周/每月挑战按钮）
 *
 * 用法：node tools/gen-level-manifest.cjs
 */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');

const PUZZLE_GAMES = ['kakuro', 'nonogram', 'thermometers', 'slant', 'lightup', 'slitherlink', 'bridges'];
const HTML_GAMES = [
  { id: 'sudoku', page: 'sudoku.html' },
  { id: 'genius', page: 'genius.html' },
  { id: 'honeycomb', page: 'honeycomb.html' },
];

const out = {};

// ---------- ① puzzle.html 类：加载引擎读注册表 ----------
function loadEngine(id) {
  try {
    global.window = global;                 // 引擎是 (function(global){…})(window) 形态
    delete require.cache[require.resolve(path.join(ROOT, 'js', id + '.js'))];
    require(path.join(ROOT, 'js', id + '.js'));
    const reg = global.PuzzleGames && global.PuzzleGames[id];
    if (!reg || !Array.isArray(reg.difficulties)) return null;
    return reg.difficulties.map(d => d.name).filter(Boolean);
  } catch (e) {
    console.warn('  ! 引擎加载失败 ' + id + ': ' + e.message);
    return null;
  }
}

for (const id of PUZZLE_GAMES) {
  const ls = loadEngine(id);
  if (ls && ls.length) { out[id] = ls; console.log('  ✓ ' + id.padEnd(13) + ls.length + ' 档: ' + ls.join(' / ')); }
  else console.warn('  ! ' + id + ' 未取到难度');
}

// ---------- ② 变形数独 ----------
try {
  global.window = global;
  delete require.cache[require.resolve(path.join(ROOT, 'js', 'variants-data.js'))];
  require(path.join(ROOT, 'js', 'variants-data.js'));
  const rules = (global.VariantsData && global.VariantsData.RULES) || [];
  rules.forEach(r => {
    const ls = (r.levels || []).filter(Boolean);
    if (ls.length) out[r.id] = ls;
  });
  console.log('  ✓ 变形数独 ' + rules.length + ' 个（难度含每日/每周/每月数独）');
} catch (e) {
  console.warn('  ! variants-data 加载失败: ' + e.message);
}

// ---------- ③ HTML 页（标准/九联/蜂窝）----------
for (const g of HTML_GAMES) {
  try {
    const html = fs.readFileSync(path.join(ROOT, g.page), 'utf8');
    // 先取难度 pill，再取每日/每周/每月挑战按钮，按出现顺序去重
    const pills = [...html.matchAll(/class="lobby-pill[^"]*"\s+data-level="([^"]+)"/g)].map(m => m[1]);
    const chals = [...html.matchAll(/class="lobby-chal"\s+data-level="([^"]+)"/g)].map(m => m[1]);
    const all = [...new Set([...pills, ...chals])];
    if (all.length) { out[g.id] = all; console.log('  ✓ ' + g.id.padEnd(13) + all.length + ' 档: ' + all.join(' / ')); }
  } catch (e) {
    console.warn('  ! ' + g.page + ' 解析失败: ' + e.message);
  }
}

// ---------- 落盘 ----------
const dir = path.join(ROOT, 'data');
if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
const file = path.join(dir, 'levels.json');
fs.writeFileSync(file, JSON.stringify({ updated: new Date().toISOString().slice(0, 10), games: out }, null, 2));
console.log('\n已写入 ' + path.relative(ROOT, file) + ' —— 共 ' + Object.keys(out).length + ' 个游戏');
