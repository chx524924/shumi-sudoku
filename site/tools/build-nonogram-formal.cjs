#!/usr/bin/env node
/*
 * build-nonogram-formal.cjs — 把 site/tmp/formal-*.json 的 C 档题目落成正式题库
 *
 * 默认「只体检 + 写 site/tmp/formal-bank/」，加 --apply 才写 site/bank/nonogram/。
 * 加 --restore=<备份目录> 可把备份的 8 个文件原样还原（用于回滚）。
 *
 * 落地规则（重要，勿随意改）：
 *  1) 自由练习 5 档是「随机抽一题」，必须整档替换，只塞几道新题玩家几乎抽不到；
 *     历史题不保留，否则仍有大量「开局一遍传播就全解」的简单题。
 *  2) 每日/每周/每月按日期键固定取题：只替换「当前期及以后」的键，
 *     历史期原题一字不动，避免已通关成绩与题目对不上、榜单失效。
 *     「当前期」= 今天 / 本周(ISO 周) / 本月，玩家当天就能玩到新难度。
 *  3) 只收 EXACT_ONLY 命中目标区间的题；按答案去重；逐题复核提示数↔答案、
 *     白拿线=0、首轮比例、推理轮数、纯逻辑收敛；每档抽查唯一解。
 *  4) 字段与正式题库对齐：diff 按尺寸映射，src='genC'，nodes=0（纯逻辑可解）。
 *
 * 用法：
 *   node site/tools/build-nonogram-formal.cjs                 # 体检 + 生成待落地文件
 *   node site/tools/build-nonogram-formal.cjs --apply         # 写入正式题库
 *   node site/tools/build-nonogram-formal.cjs --restore=site/tmp/backup-bank-xxx
 */
'use strict';
const fs = require('fs');
const path = require('path');
const M = require('./nonogram-c-metrics.cjs');
const Presets = require('./nonogram-difficulty-presets.cjs');
const ROOT = path.join(__dirname, '..');
const TMP = path.join(ROOT, 'tmp');
const BANK = path.join(ROOT, 'bank', 'nonogram');
const OUT = path.join(TMP, 'formal-bank');
const APPLY = process.argv.indexOf('--apply') >= 0;
const restoreArg = process.argv.find(a => a.indexOf('--restore=') === 0);

global.window = global;
require(path.join(ROOT, 'js', 'nonogram.js'));
const N = global.Nonogram;

const TIERS = Presets.get(process.env.NONOGRAM_PRESET || Presets.DEFAULT);
const ARRAY_KEYS = ['5x5', '10x10', '15x15', '20x20', '25x25'];
const DATE_KEYS = ['daily', 'weekly', 'monthly'];
const DIFF = { '5x5': 'Easy', '10x10': 'Easy', '15x15': 'Medium', '20x20': 'Medium',
  '25x25': 'Medium', daily: 'Medium', weekly: 'Medium', monthly: 'Hard' };

/* ---------- 回滚 ---------- */
if (restoreArg) {
  const dir = path.resolve(ROOT, '..', restoreArg.slice('--restore='.length));
  if (!fs.existsSync(dir)) { console.error('备份目录不存在:', dir); process.exit(1); }
  let n = 0;
  for (const f of fs.readdirSync(dir)) {
    if (!f.endsWith('.json') || f === 'manifest.json') continue;
    fs.copyFileSync(path.join(dir, f), path.join(BANK, f));
    console.log('还原', f); n++;
  }
  console.log(`=== 已还原 ${n} 个文件（来自 ${dir}）`);
  process.exit(n === 8 ? 0 : 1);
}

/* ---------- 日期键 ---------- */
function isoWeekMonday(y, w) {
  const jan4 = new Date(Date.UTC(y, 0, 4));
  const jdn = (jan4.getUTCDay() + 6) % 7;
  return new Date(jan4.getTime() - jdn * 86400000 + (w - 1) * 7 * 86400000);
}
function keyToDate(kind, key) {
  let m;
  if (kind === 'daily') {
    m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(key);
    return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])) : null;
  }
  if (kind === 'weekly') {
    m = /^(\d{4})-W(\d+)$/.exec(key);
    return m ? isoWeekMonday(+m[1], +m[2]) : null;
  }
  m = /^(\d{4})-(\d{1,2})$/.exec(key);
  return m ? new Date(Date.UTC(+m[1], +m[2] - 1, 1)) : null;
}
function currentKey(kind) {
  const d = new Date();
  const y = d.getUTCFullYear(), mo = d.getUTCMonth() + 1, day = d.getUTCDate();
  if (kind === 'daily') return y + '-' + mo + '-' + day;
  if (kind === 'monthly') return y + '-' + mo;
  const t = new Date(Date.UTC(y, mo - 1, day));
  const dn = (t.getUTCDay() + 6) % 7;
  t.setUTCDate(t.getUTCDate() - dn + 3);
  const iy = t.getUTCFullYear();
  const jan4 = new Date(Date.UTC(iy, 0, 4));
  const jdn = (jan4.getUTCDay() + 6) % 7;
  jan4.setUTCDate(jan4.getUTCDate() - jdn + 3);
  return iy + '-W' + (1 + Math.round((t - jan4) / 604800000));
}

/* ---------- 读取生成产物 ---------- */
function readList(key) {
  const items = [];
  if (key === 'monthly') {
    for (const f of fs.readdirSync(TMP).filter(x => /^formal-monthly-p\d+\.json$/.test(x)).sort()) {
      const d = JSON.parse(fs.readFileSync(path.join(TMP, f), 'utf8'));
      items.push(...(((d.tiers || {}).monthly || {}).list || []));
    }
  } else {
    const f = path.join(TMP, 'formal-' + key + '.json');
    if (!fs.existsSync(f)) return items;
    const d = JSON.parse(fs.readFileSync(f, 'utf8'));
    items.push(...(((d.tiers || {})[key] || {}).list || []));
  }
  const seen = new Set(), out = [];
  for (const p of items) {
    if (!p || p.exact !== true || !p.solution) continue;
    const sig = p.solution.map(r => r.map(v => v ? '1' : '0').join('')).join('/');
    if (seen.has(sig)) continue;
    seen.add(sig);
    out.push(p);
  }
  return out;
}

/* ---------- 逐题体检 ---------- */
function check(p, tier) {
  const errs = [];
  if (p.R !== tier.R || p.C !== tier.C) errs.push('尺寸 ' + p.R + 'x' + p.C);
  const g = p.solution.map(r => r.map(v => v ? 1 : 0));
  const cl = M.clueOf(g, p.R, p.C);
  if (JSON.stringify(cl.rowClues) !== JSON.stringify(p.rowClues)) errs.push('行提示不符');
  if (JSON.stringify(cl.colClues) !== JSON.stringify(p.colClues)) errs.push('列提示不符');
  const m = M.measure(p.rowClues, p.colClues, p.R, p.C);
  if (m.freeLines !== 0) errs.push('白拿线 ' + m.freeLines);
  if (!m.converged || m.contradiction) errs.push('非纯逻辑可解');
  if (m.rounds < tier.minR) errs.push('轮数 ' + m.rounds);
  if (m.firstPassPct < tier.target[0] - 1e-4 || m.firstPassPct > tier.target[1] + 1e-4)
    errs.push('首轮 ' + (m.firstPassPct * 100).toFixed(1) + '%');
  const sh = M.clueShape(p.rowClues, p.colClues);
  if (tier.maxOne != null && sh.onePct > tier.maxOne + 1e-4)
    errs.push('1占比 ' + (sh.onePct * 100).toFixed(1) + '%');
  return { errs, m, sh };
}
function checkUnique(p) {
  const g = p.solution.map(r => r.map(v => v ? 1 : 0));
  const budget = Math.max(p.R * p.C * 60, 60000);
  return N.countSolutions(p.rowClues, p.colClues, p.R, p.C, 2, g, budget, Date.now() + 30000) === 1;
}
function normalize(p, key) {
  return { R: p.R, C: p.C, rowClues: p.rowClues, colClues: p.colClues,
    solution: p.solution, diff: DIFF[key], nodes: 0, src: 'genC' };
}

/* ---------- 主流程 ---------- */
function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const manifest = { generatedAt: new Date().toISOString(), preset: process.env.NONOGRAM_PRESET || Presets.DEFAULT,
    applied: APPLY, tiers: {}, problems: [] };
  let fatal = 0, totalNew = 0, totalOld = 0;

  for (const key of ARRAY_KEYS.concat(DATE_KEYS)) {
    const tier = TIERS.find(t => t.key === key);
    const bankFile = path.join(BANK, key + '.json');
    const old = JSON.parse(fs.readFileSync(bankFile, 'utf8'));
    const list = readList(key);
    const oldCount = Array.isArray(old) ? old.length : Object.keys(old).length;

    // 体检
    let bad = 0;
    for (const p of list) {
      const r = check(p, tier);
      if (r.errs.length) { bad++; if (bad <= 3) manifest.problems.push(key + ': ' + r.errs.join(' / ')); }
    }
    // 每档抽查 2 题唯一解
    let uniqBad = 0;
    for (const p of list.filter((_, i) => i === 0 || i === Math.floor(list.length / 2)).slice(0, 2)) {
      if (!checkUnique(p)) uniqBad++;
    }

    let next;
    let replaced = 0, kept = 0;
    if (Array.isArray(old)) {
      const need = Math.ceil(oldCount * 0.8);
      if (list.length < need) {
        console.log(`FAIL ${key}: 仅有 ${list.length} 道达标题，少于原题数的 80%（${need}），需补跑生成`);
        manifest.problems.push(key + ': 题量不足 ' + list.length + '/' + oldCount); fatal++;
        continue;
      }
      next = list.map(p => normalize(p, key));
      replaced = next.length;
    } else {
      const start = keyToDate(key, currentKey(key));
      const keys = Object.keys(old).slice().sort((a, b) => {
        const da = keyToDate(key, a), db = keyToDate(key, b);
        return (da ? da.getTime() : 0) - (db ? db.getTime() : 0);
      });
      const future = keys.filter(k => { const d = keyToDate(key, k); return d && d >= start; });
      if (list.length < future.length) {
        console.log(`FAIL ${key}: 达标题 ${list.length} 道 < 待替换日期键 ${future.length} 个，需补跑生成`);
        manifest.problems.push(key + ': 题量不足 ' + list.length + '/' + future.length); fatal++;
        continue;
      }
      next = { ...old };
      future.forEach((k, i) => { next[k] = normalize(list[i], key); });
      replaced = future.length;
      kept = keys.length - future.length;
    }

    fs.writeFileSync(path.join(OUT, key + '.json'), JSON.stringify(next));
    const avgFirst = list.length
      ? list.reduce((s, p) => s + check(p, tier).m.firstPassPct, 0) / list.length : 0;
    manifest.tiers[key] = { oldCount, newCount: next.length, replaced, kept,
      target: tier.target, avgFirstPct: +(avgFirst * 100).toFixed(2),
      badPuzzles: bad, uniqueCheckFail: uniqBad };
    totalOld += oldCount; totalNew += Array.isArray(next) ? next.length : Object.keys(next).length;
    console.log(`${key.padEnd(9)} 原 ${String(oldCount).padEnd(4)} → 新 ${String(Array.isArray(next) ? next.length : Object.keys(next).length).padEnd(4)} ` +
      `替换 ${String(replaced).padEnd(4)} 历史保留 ${String(kept).padEnd(4)} ` +
      `平均首轮 ${(avgFirst * 100).toFixed(1)}%  体检异常 ${bad}  唯一解抽查失败 ${uniqBad}`);
    if (bad || uniqBad) fatal++;
  }

  fs.writeFileSync(path.join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 2));
  console.log(`\n合计 ${totalOld} → ${totalNew} 题；体检异常/致命问题 ${fatal} 项`);
  if (fatal) { console.log('未落地：存在致命问题，先修复再运行。'); process.exit(1); }
  if (!APPLY) {
    console.log('体检通过。待落地文件已写入 ' + OUT + '，加 --apply 才写正式题库。');
    return;
  }
  for (const key of ARRAY_KEYS.concat(DATE_KEYS)) {
    fs.copyFileSync(path.join(OUT, key + '.json'), path.join(BANK, key + '.json'));
  }
  console.log('=== 已写入正式题库 ' + BANK + '（8 个文件）');
}
main();
