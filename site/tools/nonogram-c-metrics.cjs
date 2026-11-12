#!/usr/bin/env node
/*
 * nonogram-c-metrics.cjs — 数织「C 档难度」度量内核（只读、零依赖、不上线）
 *
 * 与线上 js/nonogram.js 的区别：这里不改引擎，只把「玩家开局怎么推」量化出来。
 * 核心是逐轮交叉约束传播（DP 版 linePossibilities，O(k*L^2)，支持 50x50），
 * 记录每一轮新确定的格子数 —— 这就是玩家实际要走的「逻辑步数」。
 *
 * C 档硬闸门（gradeC）：
 *   freeLines === 0      没有任何一行/列看一眼提示就能整行填死
 *   converged === true   纯逻辑可解，全程不需要猜
 *   firstPassPct <= 0.40 开局第一轮不能涂掉 40% 以上格子
 *   rounds >= 4          至少 4 轮行列交替推理才收敛
 *
 * 口径：[精确] 摆放数是组合数学闭式解，传播格数是确定性 DP 不动点，全部可复算。
 */
'use strict';

/** 一条线的合法摆放数 = C(slack + k, k)，slack = L - (sum + k - 1) */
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

/** 从 0/1 网格算行列提示数；全空行用 [0]（与线上 lineClue 一致） */
function clueOf(grid, R, C) {
  const lineClue = line => {
    const out = [];
    let n = 0;
    for (const v of line) { if (v) n++; else if (n) { out.push(n); n = 0; } }
    if (n) out.push(n);
    return out.length ? out : [0];
  };
  const rowClues = [], colClues = [];
  for (let r = 0; r < R; r++) rowClues.push(lineClue(grid[r]));
  for (let c = 0; c < C; c++) {
    const col = [];
    for (let r = 0; r < R; r++) col.push(grid[r][c]);
    colClues.push(lineClue(col));
  }
  return { rowClues, colClues };
}

/** DP 版「每格是否可能为黑 / 为空」（移植自线上 linePossibilities，不改线上文件） */
function linePossibilities(clue, L, canB, canE) {
  if (clue.length === 1 && clue[0] === 0) {
    for (let i = 0; i < L; i++) if (!canE[i]) return null;
    return { black: new Array(L).fill(false), empty: new Array(L).fill(true) };
  }
  const k = clue.length, lens = clue;
  const badE = new Array(L + 1).fill(0), badB = new Array(L + 1).fill(0);
  for (let i = 0; i < L; i++) { badE[i + 1] = badE[i] + (canE[i] ? 0 : 1); badB[i + 1] = badB[i] + (canB[i] ? 0 : 1); }
  const gapOk = (a, b) => a >= b || (badE[b] === badE[a]);
  const canPlace = Array.from({ length: k }, () => new Array(L).fill(false));
  for (let j = 0; j < k; j++) {
    const len = lens[j];
    for (let s = 0; s + len <= L; s++) {
      if (badB[s + len] !== badB[s]) continue;
      const end = s + len;
      if (end < L && !canE[end]) continue;
      canPlace[j][s] = true;
    }
  }
  const fwd = Array.from({ length: k }, () => new Array(L).fill(false));
  for (let s = 0; s < L; s++) fwd[0][s] = canPlace[0][s] && badE[s] === 0;
  for (let j = 1; j < k; j++) for (let s = 0; s < L; s++) {
    if (!canPlace[j][s]) continue;
    for (let e = 0; e + lens[j - 1] + 1 <= s; e++)
      if (fwd[j - 1][e] && gapOk(e + lens[j - 1] + 1, s)) { fwd[j][s] = true; break; }
  }
  const bwd = Array.from({ length: k }, () => new Array(L).fill(false));
  for (let s = 0; s < L; s++) bwd[k - 1][s] = canPlace[k - 1][s] && badE[L] === badE[s + lens[k - 1]];
  for (let j = k - 2; j >= 0; j--) for (let s = 0; s < L; s++) {
    if (!canPlace[j][s]) continue;
    for (let e = s + lens[j] + 1; e < L; e++)
      if (bwd[j + 1][e] && gapOk(s + lens[j] + 1, e)) { bwd[j][s] = true; break; }
  }
  const black = new Array(L).fill(false), empty = new Array(L).fill(false);
  let any = false;
  for (let j = 0; j < k; j++) for (let s = 0; s < L; s++) {
    if (!fwd[j][s] || !bwd[j][s]) continue;
    any = true;
    for (let i = s; i < s + lens[j]; i++) black[i] = true;
  }
  if (!any) return null;
  const bwd0After = new Array(L + 1).fill(false);
  let has = false;
  for (let i = L - 1; i >= 0; i--) { if (bwd[0][i] && badE[i] === 0) has = true; bwd0After[i] = has; }
  for (let i = 0; i < L; i++) if (bwd0After[i + 1]) empty[i] = true;
  const fwdLastBefore = new Array(L + 1).fill(false);
  has = false;
  for (let i = 0; i < L; i++) { if (fwd[k - 1][i] && badE[L] === badE[i + lens[k - 1]]) has = true; fwdLastBefore[i] = has; }
  for (let i = 0; i < L; i++) if (i - lens[k - 1] >= 0 && fwdLastBefore[i - lens[k - 1]]) empty[i] = true;
  for (let j = 0; j < k - 1; j++) for (let s1 = 0; s1 < L; s1++) {
    if (!fwd[j][s1]) continue;
    const gapStart = s1 + lens[j];
    if (gapStart >= L) continue;
    let maxS2 = L;
    for (let i = gapStart + 1; i < L; i++) if (!canE[i]) { maxS2 = i; break; }
    let best = -1;
    for (let s2 = gapStart + 1; s2 <= maxS2; s2++) if (bwd[j + 1][s2]) best = s2;
    if (best < 0) continue;
    for (let i = gapStart; i < best; i++) empty[i] = true;
  }
  return { black, empty };
}

/** 逐轮交叉约束传播，返回每一轮新确定格数 */
function propagateRounds(rowClues, colClues, R, C, maxRounds) {
  const canB = Array.from({ length: R }, () => new Array(C).fill(true));
  const canE = Array.from({ length: R }, () => new Array(C).fill(true));
  const gains = [];
  let prev = 0;
  const cap = maxRounds || 80;
  for (let round = 0; round < cap; round++) {
    let changed = false;
    for (let r = 0; r < R; r++) {
      const p = linePossibilities(rowClues[r], C, canB[r], canE[r]);
      if (!p) return { gains, rounds: gains.length, solvedPct: 0, converged: false, contradiction: true };
      for (let c = 0; c < C; c++) {
        if (canB[r][c] && !p.black[c]) { canB[r][c] = false; changed = true; }
        if (canE[r][c] && !p.empty[c]) { canE[r][c] = false; changed = true; }
      }
    }
    for (let c = 0; c < C; c++) {
      const b = [], e = [];
      for (let r = 0; r < R; r++) { b.push(canB[r][c]); e.push(canE[r][c]); }
      const p = linePossibilities(colClues[c], R, b, e);
      if (!p) return { gains, rounds: gains.length, solvedPct: 0, converged: false, contradiction: true };
      for (let r = 0; r < R; r++) {
        if (canB[r][c] && !p.black[r]) { canB[r][c] = false; changed = true; }
        if (canE[r][c] && !p.empty[r]) { canE[r][c] = false; changed = true; }
      }
    }
    let solved = 0;
    for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) if (canB[r][c] !== canE[r][c]) solved++;
    gains.push(solved - prev);
    prev = solved;
    if (!changed) break;
  }
  const solvedPct = prev / (R * C);
  return { gains, rounds: gains.length, solvedPct, converged: solvedPct >= 1 - 1e-9, contradiction: false };
}

/** 汇总一道题的全部 C 档指标 */
function measure(rowClues, colClues, R, C) {
  const rowN = rowClues.map(c => placements(c, C));
  const colN = colClues.map(c => placements(c, R));
  const all = rowN.concat(colN);
  const prop = propagateRounds(rowClues, colClues, R, C);
  const firstPassPct = prop.gains.length ? prop.gains[0] / (R * C) : 0;
  return {
    lines: all.length,
    freeLines: all.filter(n => n <= 1).length,
    minPlacements: Math.min(...all),
    avgPlacements: all.reduce((a, b) => a + b, 0) / all.length,
    firstPassPct,
    rounds: prop.rounds,
    gains: prop.gains,
    solvedPct: prop.solvedPct,
    converged: prop.converged,
    contradiction: prop.contradiction,
  };
}

/** C 档硬闸门；小棋盘可传 relaxed 放宽（5x5 物理上很难 4 轮） */
function gradeC(m, relaxed) {
  const minRounds = relaxed ? 3 : 4;
  const maxFirst = relaxed ? 0.60 : 0.40;
  return m.freeLines === 0 && m.converged && !m.contradiction &&
    m.firstPassPct <= maxFirst && m.rounds >= minRounds;
}

/** 线索里数值 = 1 的占比、平均块长（用于约束「提示数全是 1」的观感） */
function clueShape(rowClues, colClues) {
  let ones = 0, nums = 0, sum = 0;
  for (const clue of rowClues.concat(colClues)) {
    for (const v of clue) {
      if (!v) continue;
      nums++; sum += v; if (v === 1) ones++;
    }
  }
  return { onePct: nums ? ones / nums : 0, nums, avgRun: nums ? sum / nums : 0 };
}

/**
 * 按「用户指定的首轮比例区间」验收（本轮新增，取代旧的一刀切 <=40%）。
 * target: [lo, hi]；minRounds: 推理轮数下限；maxOne: 线索中 1 占比上限（可为 null）。
 * 口径：首轮确定格 = 逐轮交叉传播第一轮新确定的格子数 / 总格数，精确可复算。
 */
function gradeTarget(m, target, minRounds, maxOne, onePct) {
  const lo = target[0] - 1e-9, hi = target[1] + 1e-9;
  return m.freeLines === 0 && m.converged && !m.contradiction &&
    m.firstPassPct >= lo && m.firstPassPct <= hi &&
    m.rounds >= (minRounds || 4) &&
    (maxOne == null || onePct == null || onePct <= maxOne);
}

module.exports = { placements, clueOf, linePossibilities, propagateRounds, measure, gradeC, clueShape, gradeTarget };
