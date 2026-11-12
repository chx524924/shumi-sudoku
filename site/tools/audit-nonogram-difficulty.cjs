#!/usr/bin/env node
/*
 * audit-nonogram-difficulty.cjs — 数织题库难度体检（只读，绝不写任何题库文件）
 *
 * 回答的问题：玩家开局「看一眼提示数就能整行/整列填死」的线到底有多少？
 *
 * 三个指标：
 *   1) 白拿线 freeLines  : 某行/列的合法摆放数 == 1（线索把整行挤满或唯一），开局即可整行填死。
 *                          合法摆放数 = C(slack + k, k)，slack = L - (sum(clue) + k - 1)。
 *   2) 首轮可定格 solved : 模拟纯约束传播（行列交叉求交集，迭代到不动点）后确定的格子占比。
 *                          这个值越高，说明「不用推理就能涂掉一大片」越严重。
 *   3) 分支节点 nodes    : Nonogram.measureDifficulty（不引导已知解），反映需要猜测/反证的深度。
 *
 * 注意：数织的行列提示数由答案图案唯一决定，**不能像数独那样「抠掉几个数字」**；
 * 想变难只能换图案。本脚本只做体检，供重建题库时当闸门使用。
 *
 * 用法：node site/tools/audit-nonogram-difficulty.cjs [5x5,10x10,15x15]
 */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const BANK = path.join(ROOT, 'bank', 'nonogram');
global.window = global;
require(path.join(ROOT, 'js', 'nonogram.js'));
const N = global.Nonogram;

/** 一条线在不考虑交叉约束时的合法摆放数（组合数，O(k)） */
function placements(clue, L) {
  if (!clue || !clue.length || (clue.length === 1 && clue[0] === 0)) return 1;
  const k = clue.length;
  const sum = clue.reduce((a, b) => a + b, 0);
  const slack = L - (sum + k - 1);
  if (slack < 0) return 0;
  let r = 1;
  for (let i = 1; i <= k; i++) r = r * (slack + i) / i;
  return Math.round(r);
}

/** 枚举一条线所有合法摆放（受 canB/canE 约束），返回 0/1 串数组 */
function enumerate(clue, L, canB, canE) {
  const out = [];
  if (!clue.length || (clue.length === 1 && clue[0] === 0)) {
    const allEmpty = new Array(L).fill(0);
    for (let i = 0; i < L; i++) if (!canE[i]) return [];
    return [allEmpty];
  }
  const k = clue.length;
  // 把 slack 个额外空格分配到 k+1 个间隙，中间 k-1 个间隙强制 >= 1
  const gaps = new Array(k + 1).fill(0);
  function rec(idx, left) {
    if (idx === k + 1) { if (left === 0) emit(); return; }
    for (let g = 0; g <= left; g++) { gaps[idx] = g; rec(idx + 1, left - g); }
  }
  const slack = L - (clue.reduce((a, b) => a + b, 0) + k - 1);
  if (slack < 0) return [];
  function emit() {
    const line = new Array(L).fill(0);
    let p = gaps[0];
    for (let i = 0; i < k; i++) {
      for (let j = 0; j < clue[i]; j++) line[p + j] = 1;
      p += clue[i];
      if (i < k - 1) p += 1 + gaps[i + 1];
    }
    for (let i = 0; i < L; i++) {
      if (line[i] && !canB[i]) return;
      if (!line[i] && !canE[i]) return;
    }
    out.push(line);
  }
  rec(0, slack);
  return out;
}

/** 纯约束传播到不动点，返回已确定格数（未要求全解） */
function propagate(rowClues, colClues, R, C) {
  const canB = Array.from({ length: R }, () => new Array(C).fill(true));
  const canE = Array.from({ length: R }, () => new Array(C).fill(true));
  let changed = true, guard = 0;
  while (changed && guard++ < 60) {
    changed = false;
    for (let r = 0; r < R; r++) {
      const p = enumerate(rowClues[r], C, canB[r], canE[r]);
      if (!p.length) break;
      const anyB = new Array(C).fill(false), anyE = new Array(C).fill(false);
      for (const line of p) for (let c = 0; c < C; c++) { if (line[c]) anyB[c] = true; else anyE[c] = true; }
      for (let c = 0; c < C; c++) {
        if (canB[r][c] && !anyB[c]) { canB[r][c] = false; changed = true; }
        if (canE[r][c] && !anyE[c]) { canE[r][c] = false; changed = true; }
      }
    }
    for (let c = 0; c < C; c++) {
      const b = [], e = [];
      for (let r = 0; r < R; r++) { b.push(canB[r][c]); e.push(canE[r][c]); }
      const p = enumerate(colClues[c], R, b, e);
      if (!p.length) break;
      const anyB = new Array(R).fill(false), anyE = new Array(R).fill(false);
      for (const line of p) for (let r = 0; r < R; r++) { if (line[r]) anyB[r] = true; else anyE[r] = true; }
      for (let r = 0; r < R; r++) {
        if (canB[r][c] && !anyB[r]) { canB[r][c] = false; changed = true; }
        if (canE[r][c] && !anyE[r]) { canE[r][c] = false; changed = true; }
      }
    }
  }
  let solved = 0;
  for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) if (canB[r][c] !== canE[r][c]) solved++;
  return solved;
}

function avg(a) { return a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0; }
function pct(x) { return (x * 100).toFixed(1) + '%'; }

function audit(file, withPropagate, sampleNodes) {
  const list = JSON.parse(fs.readFileSync(path.join(BANK, file), 'utf8'));
  const rows = [];
  for (const p of list) {
    const R = p.R, C = p.C;
    const rowN = p.rowClues.map(c => placements(c, C));
    const colN = p.colClues.map(c => placements(c, R));
    const all = rowN.concat(colN);
    const lines = all.length;
    const free = all.filter(n => n <= 1).length;
    const allClues = p.rowClues.concat(p.colClues);
    const nums = allClues.reduce((s, c) => s + c.length, 0);
    let filled = 0;
    for (const r of p.solution) for (const v of r) if (v) filled++;
    rows.push({
      R, C, lines, free,
      freePct: free / lines,
      minPlacements: Math.min(...all),
      avgPlacements: avg(all),
      groups: nums / lines,
      density: filled / (R * C),
      solvedPct: withPropagate ? propagate(p.rowClues, p.colClues, R, C) / (R * C) : null,
      diff: p.diff || '(无)', nodes: p.nodes,
    });
  }
  const withFree = rows.filter(r => r.free > 0).length;
  const diffDist = {};
  rows.forEach(r => { diffDist[r.diff] = (diffDist[r.diff] || 0) + 1; });
  console.log('\n=== ' + file + '  (' + rows.length + ' 题, ' + rows[0].R + 'x' + rows[0].C + ') ===');
  console.log('  开局「白拿线」(合法摆放=1) 平均 : ' + avg(rows.map(r => r.free)).toFixed(2) + ' 条 / 共 ' + rows[0].lines + ' 条线  = ' + pct(avg(rows.map(r => r.freePct))));
  console.log('  至少存在 1 条白拿线的题目占比    : ' + pct(withFree / rows.length) + '  (' + withFree + '/' + rows.length + ')');
  console.log('  单线最少摆放数(中位数)          : ' + rows.map(r => r.minPlacements).sort((a, b) => a - b)[Math.floor(rows.length / 2)]);
  console.log('  平均每条线摆放数                : ' + avg(rows.map(r => r.avgPlacements)).toFixed(1));
  console.log('  平均每组提示数(组数)            : ' + avg(rows.map(r => r.groups)).toFixed(2) + ' 组');
  console.log('  平均填充密度                    : ' + pct(avg(rows.map(r => r.density))) + '  (≈50% 歧义最大)');
  if (withPropagate) console.log('  纯传播开局即可确定格子占比      : ' + pct(avg(rows.map(r => r.solvedPct))));
  console.log('  题库标注难度分布                : ' + JSON.stringify(diffDist));
  if (sampleNodes) {
    const picks = rows.filter((_, i) => i % Math.max(1, Math.floor(rows.length / sampleNodes)) === 0).slice(0, sampleNodes);
    const vals = [], timed = { n: 0 };
    for (const r of picks) {
      const p = list[rows.indexOf(r)];
      try {
        const m = N.measureDifficulty(p.rowClues, p.colClues, p.R, p.C, Math.max(p.R * p.C * 60, 60000), Date.now() + 1500);
        if (m.timedOut) { timed.n++; continue; }
        vals.push(m.nodes);
      } catch (e) { /* 超时预算内未完成，跳过 */ }
    }
    console.log('  真实分支节点(抽样 ' + vals.length + ' 题) 中位数: ' +
      (vals.length ? vals.sort((a, b) => a - b)[Math.floor(vals.length / 2)] : '—') +
      '  平均: ' + (vals.length ? avg(vals).toFixed(1) : '—') + '  (1 = 完全不用猜)' + (timed.n ? ' 超时 ' + timed.n : ''));
  }
  return rows;
}

const arg = process.argv[2];
const files = arg ? arg.split(',') : ['5x5.json', '10x10.json', '15x15.json', '20x20.json', '25x25.json'];
const heavy = new Set(['5x5.json', '10x10.json', '15x15.json']);
for (const f of files) audit(f, heavy.has(f), heavy.has(f) ? 12 : 0);
console.log('\n口径说明：白拿线/摆放数为组合数学精确值；传播格数为精确不动点；nodes 为抽样实测（引导关闭）。');
console.log('本脚本只读，不修改任何题库文件。');
