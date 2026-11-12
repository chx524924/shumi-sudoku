#!/usr/bin/env node
/*
 * build-nonogram-c-preview.cjs — 把 C 档样题打包成可离线试玩的单文件页面
 *
 * 只读 site/tmp/c-<tier>.json（生成器产物）与 site/bank/nonogram/*.json（现有题，仅取第 1 题做对照），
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
  return {
    freeLines: m.freeLines, lines: m.lines,
    firstPassPct: +m.firstPassPct.toFixed(3), rounds: m.rounds,
    gains: m.gains, solvedPct: +m.solvedPct.toFixed(3),
    converged: m.converged, pass: M.gradeC(m, p.R <= 5),
  };
}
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
    const f = path.join(TMP, 'c-' + key + '.json');
    if (!fs.existsSync(f)) { console.log('跳过（无产物）:', key); continue; }
    const d = JSON.parse(fs.readFileSync(f, 'utf8'));
    const t = d.tiers[key];
    if (!t || !t.list || !t.list.length) { console.log('跳过（0 题）:', key); continue; }
    const list = t.list.map(p => { const c = compact(p); c.metrics = p.metrics || metricsOf(p); return c; });
    const baseline = readBaseline(key);
    tiers[key] = {
      R: t.R, C: t.C, list,
      baseline,
      baselineMetrics: baseline ? baseline.metrics : null,
    };
    const n = list.filter(p => p.metrics && p.metrics.pass).length;
    total += list.length; passed += n;
    console.log(`${key.padEnd(9)} ${t.R}x${t.C}  样题 ${list.length} 道，C 档达标 ${n} 道，生成耗时 ${t.sec}s`);
  }
  if (!total) { console.error('没有任何样题，终止'); process.exit(1); }

  const data = { builtAt: Date.now(), tiers };
  const tpl = fs.readFileSync(path.join(__dirname, 'nonogram-c-preview.template.html'), 'utf8');
  const html = tpl.replace('/*__SAMPLES__*/', JSON.stringify(data));
  const out = path.join(ROOT, 'nonogram-c-preview.html');
  fs.writeFileSync(out, html);
  console.log(`\n合计 ${total} 道样题，C 档达标 ${passed} 道`);
  console.log('输出:', out, '(' + (Buffer.byteLength(html) / 1024).toFixed(0) + ' KB, 单文件离线可玩)');
}
main();
