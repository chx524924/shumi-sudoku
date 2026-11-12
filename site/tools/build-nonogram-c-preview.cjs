#!/usr/bin/env node
/*
 * build-nonogram-c-preview.cjs — 把 C 档样题打包成可离线试玩的单文件页面
 *
 * 只读 site/tmp/ct-<tier>.json（本轮按目标比例生成的产物，缺失时回退 c-<tier>.json）与 site/bank/nonogram/*.json（现有题，仅取第 1 题做对照），
 * 绝不写正式题库。输出 site/nonogram-c-preview.html，双击即可玩，不依赖服务器。
 *
 * 用法：node site/tools/build-nonogram-c-preview.cjs
 */
'use strict';
const fs = require('fs');
const path = require('path');
const M = require('./nonogram-c-metrics.cjs');
const ROOT = path.join(__dirname, '..');
const TMP = path.join(ROOT, 'tmp');
const BANK = path.join(ROOT, 'bank', 'nonogram');
const TIERS = ['5x5', '10x10', '15x15', '20x20', '25x25', 'daily', 'weekly', 'monthly'];

function compact(p) {
  return {
    R: p.R, C: p.C,
    rowClues: p.rowClues, colClues: p.colClues,
    sol: p.solution.map(row => row.map(v => v ? '1' : '0').join('')),
  };
}
function metricsOf(p) {
  const m = M.measure(p.rowClues, p.colClues, p.R, p.C);
  const shape = M.clueShape(p.rowClues, p.colClues);
  return {
    freeLines: m.freeLines, lines: m.lines,
    firstPassPct: +m.firstPassPct.toFixed(3), rounds: m.rounds,
    gains: m.gains, solvedPct: +m.solvedPct.toFixed(3),
    converged: m.converged, pass: M.gradeC(m, p.R <= 5),
    onePct: +shape.onePct.toFixed(3), avgRun: +shape.avgRun.toFixed(2),
  };
}
/* 与 gen-nonogram-c.cjs 保持一致的档位目标；产物里带 target 时以产物为准 */
const DEFAULT_TARGET = {
  '5x5': [0.23, 0.25], '10x10': [0.20, 0.25], '15x15': [0.14, 0.16],
  '20x20': [0.08, 0.09], '25x25': [0.06, 0.07], daily: [0.045, 0.055],
  weekly: [0.03, 0.04], monthly: [0.015, 0.025],
};
function readBaseline(key) {
  const file = path.join(BANK, key + '.json');
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  const p = Array.isArray(raw) ? raw[0] : Object.values(raw)[0];
  if (!p) return null;
  const c = compact(p);
  c.metrics = metricsOf(p);
  return c;
}

function main() {
  const tiers = {};
  let total = 0, passed = 0;
  for (const key of TIERS) {
    // 本轮「按目标比例重做」的产物是 ct- 前缀；c- 是上一轮可解样题（用作爬山种子，不是本轮成品）
    let f = path.join(TMP, 'ct-' + key + '.json');
    if (!fs.existsSync(f)) f = path.join(TMP, 'c-' + key + '.json');
    if (!fs.existsSync(f)) { console.log('跳过（无产物）:', key); continue; }
    const d = JSON.parse(fs.readFileSync(f, 'utf8'));
    const t = d.tiers[key];
    if (!t || !t.list || !t.list.length) { console.log('跳过（0 题）:', key); continue; }
    const target = t.target || DEFAULT_TARGET[key];
    const list = t.list.map(p => {
      const c = compact(p);
      c.metrics = p.metrics || metricsOf(p);
      c.metrics.target = target;
      c.metrics.firstHit = c.metrics.firstPassPct >= target[0] - 1e-9 && c.metrics.firstPassPct <= target[1] + 1e-9;
      if (c.metrics.onePct == null) {
        const shape = M.clueShape(p.rowClues, p.colClues);
        c.metrics.onePct = +shape.onePct.toFixed(3);
      }
      return c;
    });
    const baseline = readBaseline(key);
    tiers[key] = {
      R: t.R, C: t.C, target, list,
      baseline,
      baselineMetrics: baseline ? baseline.metrics : null,
    };
    const n = list.filter(p => p.metrics.firstHit).length;
    const oneAvg = list.reduce((s, p) => s + (p.metrics.onePct || 0), 0) / list.length;
    total += list.length; passed += n;
    console.log(`${key.padEnd(9)} ${t.R}x${t.C}  目标 ${(target[0] * 100).toFixed(0)}-${(target[1] * 100).toFixed(0)}%  ` +
      `样题 ${list.length} 道，命中 ${n} 道，线索「1」占比均 ${(oneAvg * 100).toFixed(0)}%，生成耗时 ${t.sec}s`);
  }
  if (!total) { console.error('没有任何样题，终止'); process.exit(1); }

  const data = { builtAt: Date.now(), tiers };
  const tpl = fs.readFileSync(path.join(__dirname, 'nonogram-c-preview.template.html'), 'utf8');
  const html = tpl.replace('/*__SAMPLES__*/', JSON.stringify(data));
  const out = path.join(ROOT, 'nonogram-c-preview.html');
  fs.writeFileSync(out, html);
  console.log(`\n合计 ${total} 道样题，首轮比例命中各自目标区间 ${passed} 道`);
  console.log('输出:', out, '(' + (Buffer.byteLength(html) / 1024).toFixed(0) + ' KB, 单文件离线可玩)');
}
main();
