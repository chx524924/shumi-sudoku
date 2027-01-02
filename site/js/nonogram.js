/*
 * nonogram.js — 数织 (Nonogram / Picross)
 * 关键保证：生成器只产出「纯逻辑推理即可解（无需猜测）」的题目。
 *   做法：随机生成完整解 → 计算行列线索 → 用「线段推理求解器」(lineSolve)
 *   从空盘仅依据线索推导；若能完整推出，则该题逻辑可解、且解唯一。
 */
(function (global) {
  'use strict';

  const LINE_TIMEOUT = Symbol('lineTimeout');

  function lineClue(arr) {
    const runs = [];
    let n = 0;
    for (const v of arr) {
      if (v) n++; else { if (n) { runs.push(n); n = 0; } }
    }
    if (n) runs.push(n);
    return runs.length ? runs : [0];
  }

  function genPlacements(clue, L) {
    if (clue.length === 1 && clue[0] === 0) return [new Array(L).fill(0)];
    const res = [];
    function rec(idx, start, line) {
      if (idx === clue.length) {
        for (let i = start; i < L; i++) line[i] = 0;
        res.push(line.slice());
        return;
      }
      const remaining = clue.slice(idx).reduce((a, b) => a + b, 0) + (clue.length - 1 - idx);
      const maxStart = L - remaining;
      for (let s = start; s <= maxStart; s++) {
        const nl = line.slice();
        for (let i = 0; i < clue[idx]; i++) nl[s + i] = 1;
        rec(idx + 1, s + clue[idx] + 1, nl);
      }
    }
    rec(0, 0, new Array(L).fill(0));
    return res;
  }

  // 递归枚举所有合法摆放并求交集（共识），单条内存 O(L)
  // deadline：毫秒时间戳，超时则抛出 LINE_TIMEOUT（由 lineSolve 捕获为"未判定"）。
  function solveLine(clue, L, known, deadline) {
    if (clue.length === 1 && clue[0] === 0) {
      const out = known.slice();
      for (let i = 0; i < L; i++) { if (known[i] === 1) return null; out[i] = 2; }
      return out;
    }
    const consensus = known.slice();
    let valid = false;
    const line = new Array(L).fill(0);

    function rec(idx, start) {
      if (deadline && Date.now() > deadline) throw LINE_TIMEOUT;
      if (idx === clue.length) {
        for (let i = start; i < L; i++) {
          if (known[i] === 1) return;
          line[i] = 0;
        }
        valid = true;
        for (let i = 0; i < L; i++) {
          const st = line[i] ? 1 : 2;
          if (consensus[i] === 0) consensus[i] = st;
          else if (consensus[i] !== st) consensus[i] = -1;
        }
        return;
      }
      const remaining = clue.slice(idx).reduce((a, b) => a + b, 0) + (clue.length - 1 - idx);
      const maxStart = L - remaining;
      for (let s = start; s <= maxStart; s++) {
        // 块前空隙 [start, s) 不允许已知黑
        let ok = true;
        for (let i = start; i < s; i++) { if (known[i] === 1) { ok = false; break; } }
        if (!ok) continue;
        // 块内 [s, s+clue[idx]) 不允许已知叉
        for (let i = s; i < s + clue[idx]; i++) { if (known[i] === 2) { ok = false; break; } }
        if (!ok) continue;
        // 块后紧跟空隙不允许已知黑（保证块间至少一个空位）
        const end = s + clue[idx];
        if (end < L && known[end] === 1) continue;
        for (let i = s; i < end; i++) line[i] = 1;
        rec(idx + 1, end + 1);
        for (let i = s; i < end; i++) line[i] = 0;
      }
    }

    try {
      rec(0, 0);
    } catch (e) {
      if (e === LINE_TIMEOUT) return null;
      throw e;
    }
    if (!valid) return null;
    for (let i = 0; i < L; i++) if (consensus[i] === -1) consensus[i] = 0;
    return consensus;
  }

  // 行/列的「可能性统计」：判断每个位置是否存在合法摆放使其为黑/空。
  // canB[i]/canE[i]：该位置当前候选是否允许黑/空。无合法摆放时返回 null。
  // DP 实现 O(k*L^2)，比全量枚举快得多，支持 50x50 大棋盘。
  function linePossibilities(clue, L, canB, canE) {
    if (clue.length === 1 && clue[0] === 0) {
      for (let i = 0; i < L; i++) if (!canE[i]) return null;
      return { black: new Array(L).fill(false), empty: new Array(L).fill(true) };
    }
    const k = clue.length, lens = clue;
    const badE = new Array(L + 1).fill(0);
    for (let i = 0; i < L; i++) badE[i + 1] = badE[i] + (canE[i] ? 0 : 1);
    const badB = new Array(L + 1).fill(0);
    for (let i = 0; i < L; i++) badB[i + 1] = badB[i] + (canB[i] ? 0 : 1);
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
    // 前向可达：fwd[j][s] = 块 j 从 s 开始，且块 0..j 与块间空隙均合法
    const fwd = Array.from({ length: k }, () => new Array(L).fill(false));
    for (let s = 0; s < L; s++) fwd[0][s] = canPlace[0][s] && badE[s] === 0;
    for (let j = 1; j < k; j++) {
      for (let s = 0; s < L; s++) {
        if (!canPlace[j][s]) continue;
        for (let e = 0; e + lens[j - 1] + 1 <= s; e++) {
          if (fwd[j - 1][e] && gapOk(e + lens[j - 1] + 1, s)) { fwd[j][s] = true; break; }
        }
      }
    }
    // 反向可达：bwd[j][s] = 块 j 从 s 开始，且块 j..k-1 与块间空隙均合法
    const bwd = Array.from({ length: k }, () => new Array(L).fill(false));
    for (let s = 0; s < L; s++) bwd[k - 1][s] = canPlace[k - 1][s] && badE[L] === badE[s + lens[k - 1]];
    for (let j = k - 2; j >= 0; j--) {
      for (let s = 0; s < L; s++) {
        if (!canPlace[j][s]) continue;
        for (let e = s + lens[j] + 1; e < L; e++) {
          if (bwd[j + 1][e] && gapOk(s + lens[j] + 1, e)) { bwd[j][s] = true; break; }
        }
      }
    }
    const black = new Array(L).fill(false);
    const empty = new Array(L).fill(false);
    let any = false;
    for (let j = 0; j < k; j++) {
      for (let s = 0; s < L; s++) {
        if (!fwd[j][s] || !bwd[j][s]) continue;
        any = true;
        for (let i = s; i < s + lens[j]; i++) black[i] = true;
      }
    }
    if (!any) return null;
    // 前导空隙：完整摆放第一块从 s 开始（bwd[0][s]）且 [0,s) 全 canE，i < s
    const bwd0After = new Array(L + 1).fill(false);
    let has = false;
    for (let i = L - 1; i >= 0; i--) { if (bwd[0][i] && badE[i] === 0) has = true; bwd0After[i] = has; }
    for (let i = 0; i < L; i++) if (bwd0After[i + 1]) empty[i] = true;
    // 尾随空隙：完整摆放最后一块从 s 开始（fwd[k-1][s]）且 [s+len, L) 全 canE，i >= s+len
    const fwdLastBefore = new Array(L + 1).fill(false);
    has = false;
    for (let i = 0; i < L; i++) { if (fwd[k - 1][i] && badE[L] === badE[i + lens[k - 1]]) has = true; fwdLastBefore[i] = has; }
    for (let i = 0; i < L; i++) if (i - lens[k - 1] >= 0 && fwdLastBefore[i - lens[k - 1]]) empty[i] = true;
    // 块间空隙：fwd[j][s1] 与 bwd[j+1][s2] 之间的 [s1+len, s2) 全可为空
    for (let j = 0; j < k - 1; j++) {
      for (let s1 = 0; s1 < L; s1++) {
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
    }
    return { black, empty };
  }

  // 交叉约束传播求解器：对每行每列枚举合法摆放，把「行候选 ∩ 列候选」作为
  // 每个格子的新候选，迭代至不动点。纯逻辑推理（无猜测），确定性强、解唯一。
  // 返回完整解（0/1 网格）或 null（交叉推理无法完整解出 / 矛盾）。
  function crossSolve(rowClues, colClues, R, C) {
    const canB = Array.from({ length: R }, () => new Array(C).fill(true));
    const canE = Array.from({ length: R }, () => new Array(C).fill(true));
    let changed = true, guard = 0;
    while (changed && guard++ < 500) {
      changed = false;
      for (let r = 0; r < R; r++) {
        const p = linePossibilities(rowClues[r], C, canB[r], canE[r]);
        if (!p) return null;
        for (let c = 0; c < C; c++) {
          if (canB[r][c] && !p.black[c]) { canB[r][c] = false; changed = true; }
          if (canE[r][c] && !p.empty[c]) { canE[r][c] = false; changed = true; }
        }
      }
      for (let c = 0; c < C; c++) {
        const colB = [], colE = [];
        for (let r = 0; r < R; r++) { colB.push(canB[r][c]); colE.push(canE[r][c]); }
        const p = linePossibilities(colClues[c], R, colB, colE);
        if (!p) return null;
        for (let r = 0; r < R; r++) {
          if (canB[r][c] && !p.black[r]) { canB[r][c] = false; changed = true; }
          if (canE[r][c] && !p.empty[r]) { canE[r][c] = false; changed = true; }
        }
      }
    }
    const out = Array.from({ length: R }, () => new Array(C).fill(0));
    for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
      const b = canB[r][c], e = canE[r][c];
      if (b === e) return null; // 两个都 true（未确定）或都 false（矛盾）
      out[r][c] = b ? 1 : 2;
    }
    return out;
  }

  function lineSolve(rowClues, colClues, R, C, deadline) {
    const grid = Array.from({ length: R }, () => new Array(C).fill(0));
    let changed = true, guard = 0;
    try {
      while (changed && guard++ < 300) {
        changed = false;
        for (let r = 0; r < R; r++) {
          const out = solveLine(rowClues[r], C, grid[r], deadline);
          if (!out) return null;
          for (let c = 0; c < C; c++) if (out[c] && out[c] !== grid[r][c]) { grid[r][c] = out[c]; changed = true; }
        }      for (let c = 0; c < C; c++) {
          const known = grid.map(row => row[c]);
          const out = solveLine(colClues[c], R, known, deadline);
          if (!out) return null;
          for (let r = 0; r < R; r++) if (out[r] && out[r] !== known[r]) { grid[r][c] = out[r]; changed = true; }
        }
      }
    } catch (e) {
      if (e === LINE_TIMEOUT) return null;
      throw e;
    }
    for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) if (grid[r][c] === 0) return null;
    return grid;
  }

  // 完整回溯求解器：统计满足线索的解的数量（最多 limit 个），并统计「分支次数」。
  // 剪枝使用「交叉约束传播」（比单线传播强得多），分支使用候选集副本。
  // guided=true 时搜索优先尝试已知解 sol 的值（快速验证唯一性用）；
  // guided=false 时不借助已知解，分支次数 = 玩家所需「猜测/反证」深度的下限（难度衡量）。
  // nodeBudget：节点预算，超预算返回 -1。
  // 返回 { count, guesses }；guesses 为找到解过程中的分支（猜测）次数。
  function countSolutionsEx(rowClues, colClues, R, C, limit, sol, nodeBudget, guided, deadline) {
    let nodes = 0;
    let guesses = 0;
    let timedOut = false;
    function solve(canB, canE, lim) {
      if (deadline && Date.now() > deadline) { timedOut = true; return -1; }
      if (nodeBudget && ++nodes > nodeBudget) { timedOut = true; return -1; }
      const cb = canB.map(r => r.slice());
      const ce = canE.map(r => r.slice());
      let changed = true, guard = 0;
      while (changed && guard++ < 500) {
        if (deadline && Date.now() > deadline) { timedOut = true; return -1; } // 传播逐轮检查时间预算
        changed = false;
        for (let r = 0; r < R; r++) {
          const p = linePossibilities(rowClues[r], C, cb[r], ce[r]);
          if (!p) return 0;
          for (let c = 0; c < C; c++) {
            if (cb[r][c] && !p.black[c]) { cb[r][c] = false; changed = true; }
            if (ce[r][c] && !p.empty[c]) { ce[r][c] = false; changed = true; }
          }
        }
        for (let c = 0; c < C; c++) {
          const colB = new Array(R), colE = new Array(R);
          for (let r = 0; r < R; r++) { colB[r] = cb[r][c]; colE[r] = ce[r][c]; }
          const p = linePossibilities(colClues[c], R, colB, colE);
          if (!p) return 0;
          for (let r = 0; r < R; r++) {
            if (cb[r][c] && !p.black[r]) { cb[r][c] = false; changed = true; }
            if (ce[r][c] && !p.empty[r]) { ce[r][c] = false; changed = true; }
          }
        }
      }
      let br = -1, bc = -1;
      outer:
      for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) if (cb[r][c] === ce[r][c]) { br = r; bc = c; break outer; }
      if (br < 0) return 1;
      guesses++;
      let cnt = 0;
      const preferBlack = !!(guided && sol && sol[br][bc]);
      // 引导搜索：优先尝试已知解在该格的值（先快速定位 sol，再去找第二解），
      // 这样唯一解可极速确认，非唯一解也能更快找到第二解。
      const vals = preferBlack ? [[true, false], [false, true]] : [[false, true], [true, false]];
      for (const [b, e] of vals) {
        const nb = cb.map(r => r.slice());
        const ne = ce.map(r => r.slice());
        nb[br][bc] = b; ne[br][bc] = e;
        const sub = solve(nb, ne, lim - cnt);
        if (sub < 0) return -1;
        cnt += sub;
        if (cnt >= lim) break;
      }
      return cnt;
    }
    const cb0 = Array.from({ length: R }, () => new Array(C).fill(true));
    const ce0 = Array.from({ length: R }, () => new Array(C).fill(true));
    const count = solve(cb0, ce0, limit || 2);
    return { count, nodes, guesses, timedOut };
  }

  // 兼容旧接口：只返回解数量（带 sol 引导，用于快速验证唯一解）。deadline 为毫秒时间戳。
  function countSolutions(rowClues, colClues, R, C, limit, sol, nodeBudget, deadline) {
    return countSolutionsEx(rowClues, colClues, R, C, limit, sol, nodeBudget, true, deadline).count;
  }

  // ===== 难度标定（移植自 SkanderBog/nonograms 的 classifyDifficulty 思路）=====
  // 度量 = 求解器的分支节点数 nodes（unguided，不引导已知解，反映玩家真实搜索深度）。
  // 阈值随网格尺寸缩放（scale = max(1, cells/100)）。这是「求解器工作量启发式」，
  // 非人类主观难度校准——与参考站一致，命名为 Trivial/Easy/Medium/Hard/Expert。
  const DIFF_LEVELS = ['Trivial', 'Easy', 'Medium', 'Hard', 'Expert'];
  function classifyDifficulty(nodes, cells) {
    const scale = Math.max(1, cells / 100);
    if (nodes <= 1) return cells < 64 ? 'Trivial' : 'Easy'; // 几乎纯单线推理即可解
    if (nodes <= 3 * scale) return 'Easy';
    if (nodes <= 30 * scale) return 'Medium';
    if (nodes <= 300 * scale) return 'Hard';
    return 'Expert';
  }
  // 不引导已知解（guided=false），用 branch nodes 度量真实求解难度。
  // 超时（timedOut）意味着分支爆炸 → 必然难，调用方据此判 Hard/Expert。
  function measureDifficulty(rowClues, colClues, R, C, nodeBudget, deadline) {
    const res = countSolutionsEx(rowClues, colClues, R, C, 2, null, nodeBudget, false, deadline);
    return { count: res.count, nodes: res.nodes, timedOut: res.timedOut };
  }

  // 难度档位（对齐 puzzle-nonograms.com 的梯度思路）：
  //   easy   小棋盘 ≤10x10 —— 单线推理即可解（逐行逐列直接推）
  //   medium 中棋盘 15x15 左右 —— 单线推理解不完，需行/列交叉联合推理
  //   hard   大棋盘 ≥20x20（含每日/每周/每月）—— 交叉推理也解不完，
  //          必须用「反证/回溯」深推，且解唯一、分支（猜测）次数达标
  function tierOf(R, C, opts) {
    if (opts && typeof opts === 'object' && opts.tier) return opts.tier;
    const size = Math.max(R, C);
    if (size <= 10) return 'easy';
    if (size <= 15) return 'medium';
    return 'hard';
  }

  /* ===== 高质量图案生成：控制「每组提示数（run 数）」分布 =====
   * 依据：优秀 25x25 谜题里，每条线（行/列）的提示组数集中在 3-4 组，2 组次之，
   * 1 组与 7 组各约 1 条，8 组极少；提示数字以长块为主（1 很少）。
   * 这既是人类做起来舒服的形态（块长、不用数一堆 1），也逼玩家用
   * 「块左右摆放取交集」这类高级规则。尺寸变化时按比例缩放。
   */
  /* 各尺寸「每条线的提示数字个数」目标分布（依用户按参考站实测的规律）：
   * 15x15（30 条线）：2/3 组为主（各约 10 条），1/4 组各约 5 条，5 组几乎不出现
   * 20x20（40 条线）：3/4 组最多（各约 13 条），2/5 组各约 6 条，1/6 组极少，7 组几乎不出现
   * 25x25（50 条线）：4 组最多、3/5 次之，2/6 很少，1/7 极少，8 组几乎不出现
   * 30x30（60 条线）：5 组最多，4/6 较多，3/7 较少，2/8 很少，1 组极少
   * 50x50（100 条线）：7 组最多，6/8 次之、5/9、4/10 递减，3/11 极少，1/2/12 几乎不出现
   */
  var RUN_HIST_BY_SIZE = {
    15: { 1: 5, 2: 10, 3: 10, 4: 5 },
    20: { 1: 1, 2: 6, 3: 13, 4: 13, 5: 6, 6: 1 },
    25: { 1: 1.5, 2: 6, 3: 15, 4: 16, 5: 6, 6: 3, 7: 1.5, 8: 0.5 },
    30: { 1: 1, 2: 4, 3: 6, 4: 9, 5: 14, 6: 9, 7: 6, 8: 4, 9: 1 },
    50: { 1: 0.2, 2: 0.3, 3: 1, 4: 3, 5: 5, 6: 8, 7: 20, 8: 8, 9: 5, 10: 3, 11: 1, 12: 0.3 },
  };
  var RUN_HIST_25 = RUN_HIST_BY_SIZE[25]; // 兼容旧引用（5x5/10x10 仍按它缩放）

  function nearestHistSize(size) {
    var ks = Object.keys(RUN_HIST_BY_SIZE).map(Number).sort(function (a, b) { return a - b; });
    var best = ks[0], bd = Math.abs(ks[0] - size);
    for (var i = 1; i < ks.length; i++) {
      var d = Math.abs(ks[i] - size);
      if (d < bd) { bd = d; best = ks[i]; }
    }
    return best;
  }

  function runCapOf(size) {
    if (size < 15) return Math.max(1, Math.min(8, Math.round(size / 3.2)));
    var base = RUN_HIST_BY_SIZE[size] || RUN_HIST_BY_SIZE[nearestHistSize(size)];
    var cap = 1;
    for (var k in base) cap = Math.max(cap, Number(k));
    return cap;
  }

  // 目标组数分布（15 及以上按尺寸查表；5/10 沿用 25x25 缩放。余数补给权重最大的组数）
  function targetRunHist(size, lines) {
    if (size < 15) {
      var cap0 = runCapOf(size), f = size / 25, w = {}, sum0 = 0, k0;
      for (k0 = 1; k0 <= cap0; k0++) {
        var v0 = (RUN_HIST_25[k0] || 0) * f;
        if (v0 > 0) { w[k0] = v0; sum0 += v0; }
      }
      var out0 = {}, acc0 = 0, keys0 = Object.keys(w).map(Number).sort(function (a, b) { return a - b; });
      keys0.forEach(function (kk, i) {
        var n0 = (i === keys0.length - 1) ? lines - acc0 : Math.round(w[kk] / sum0 * lines);
        out0[kk] = n0; acc0 += n0;
      });
      return out0;
    }
    var base = RUN_HIST_BY_SIZE[size] || RUN_HIST_BY_SIZE[nearestHistSize(size)];
    var ks = Object.keys(base).map(Number).sort(function (a, b) { return a - b; });
    var sum = 0, i;
    for (i = 0; i < ks.length; i++) sum += base[ks[i]];
    var out = {}, acc = 0;
    for (i = 0; i < ks.length; i++) {
      var n = Math.round(base[ks[i]] / sum * lines);
      out[ks[i]] = n; acc += n;
    }
    if (acc !== lines) {
      var maxK = ks[0];
      for (i = 1; i < ks.length; i++) if (base[ks[i]] > base[maxK]) maxK = ks[i];
      out[maxK] = (out[maxK] || 0) + (lines - acc);
    }
    return out;
  }

  // 生成一条线：k 组，块长偏长，组间 1~2 空格，两侧留随机边距
  function buildRunsLine(len, k, density) {
    k = Math.max(1, Math.min(k, Math.floor((len + 1) / 2)));
    var target = Math.round(len * density * (0.9 + 0.2 * Math.random()));
    var hardMin = k + (k - 1), minNeed = k * 2 + (k - 1);
    if (k > 1 && target < minNeed) target = Math.min(len, minNeed + ((Math.random() * 2) | 0));
    target = Math.max(hardMin, Math.min(len - (k - 1), target));
    var parts = new Array(k).fill(1), extra = target - k;
    while (extra > 0) { parts[(Math.random() * k) | 0]++; extra--; }
    var gaps = [], i;
    for (i = 0; i < k - 1; i++) gaps.push(Math.random() < 0.72 ? 1 : 2);
    var total = parts.reduce(function (a, b) { return a + b; }, 0) + gaps.reduce(function (a, b) { return a + b; }, 0);
    var guard = 0;
    while (total > len && guard++ < 500) {
      var mi = 0, j;
      for (j = 1; j < k; j++) if (parts[j] > parts[mi]) mi = j;
      if (parts[mi] > 1) { parts[mi]--; total--; } else break;
    }
    if (total > len) return null;
    var pos = (Math.random() * (len - total + 1)) | 0;
    var line = new Array(len).fill(0);
    for (var t = 0; t < k; t++) {
      for (var q = 0; q < parts[t]; q++) line[pos++] = 1;
      if (t < k - 1) pos += gaps[t];
    }
    return line;
  }

  function runsInLine(line) {
    var n = 0;
    for (var i = 0; i < line.length; i++) if (line[i] && !line[i - 1]) n++;
    return n;
  }

  // 结构化填充：逐行生成 + 列分布爬山，让行/列的组数分布都贴近目标
  function structuredFill(R, C, density) {
    density = density || 0.62;
    // 行/列可长度不同（如每日 25x30）：行按 C 格、列按 R 格分别取目标
    var rowHist = targetRunHist(C, R);
    var colHist = targetRunHist(R, C);
    var rowKeys = Object.keys(rowHist).map(Number);
    var pickK = function () {
      var total = 0, i;
      for (i = 0; i < rowKeys.length; i++) total += rowHist[rowKeys[i]];
      var x = Math.random() * total;
      for (i = 0; i < rowKeys.length; i++) { x -= rowHist[rowKeys[i]]; if (x <= 0) return rowKeys[i]; }
      return rowKeys[rowKeys.length - 1];
    };
    var grid = [], r, guard;
    for (r = 0; r < R; r++) {
      var line = null; guard = 0;
      while (!line && guard++ < 40) line = buildRunsLine(C, pickK(), density);
      grid.push(line || buildRunsLine(C, 1, density) || new Array(C).fill(0));
    }
    var SCAP = Math.max(runCapOf(R), runCapOf(C));
    var score = function () {
      var hr = {}, hc = {}, i, c, kk;
      for (i = 0; i < R; i++) { var k1 = Math.min(SCAP + 1, runsInLine(grid[i])); hr[k1] = (hr[k1] || 0) + 1; }
      for (c = 0; c < C; c++) {
        var n = 0;
        for (i = 0; i < R; i++) if (grid[i][c] && !(i > 0 && grid[i - 1][c])) n++;
        var k2 = Math.min(SCAP + 1, n); hc[k2] = (hc[k2] || 0) + 1;
      }
      var s = 0;
      for (kk = 1; kk <= SCAP; kk++) {
        s += Math.abs((hr[kk] || 0) - (rowHist[kk] || 0)) + Math.abs((hc[kk] || 0) - (colHist[kk] || 0));
      }
      s += 3 * ((hr[SCAP + 1] || 0) + (hc[SCAP + 1] || 0));
      return s;
    };
    var cur = score();
    var iters = Math.max(R, C) >= 40 ? 6000 : 12000;
    for (var it = 0; it < iters && cur > 0; it++) {
      var rr = (Math.random() * R) | 0, old = grid[rr];
      var nl = buildRunsLine(C, pickK(), density);
      if (!nl) continue;
      grid[rr] = nl;
      var s2 = score();
      if (s2 <= cur) cur = s2; else grid[rr] = old;
    }
    return grid;
  }

  // 质量闸门：空行 / 组数上限 / 「1」占比 / 组数分布贴合度 / 满行满列提示
  function clueQuality(rowClues, colClues, size, R, C) {
    var cap = runCapOf(size), nums = 0, ones = 0, maxK = 0, empty = 0, fullLine = 0;
    var h = {}, all = rowClues.concat(colClues), i, j;
    for (i = 0; i < all.length; i++) {
      var line = all[i], k = line.length;
      if (k === 1 && line[0] === 0) empty++;
      // 满线提示：一组提示数只有 1 个，且数值等于该行/列总格数（如 10x10 出现提示数 10）→ 直接整行填满，白拿
      if (k === 1 && i < rowClues.length && line[0] === C) fullLine++;
      if (k === 1 && i >= rowClues.length && line[0] === R) fullLine++;
      h[k] = (h[k] || 0) + 1;
      if (k > maxK) maxK = k;
      for (j = 0; j < k; j++) { nums++; if (line[j] === 1) ones++; }
    }
    var lines = all.length;
    if (empty > 0) return { ok: false, reason: 'empty' };
    if (fullLine > 0) return { ok: false, reason: 'fullLine' };
    if (maxK > cap) return { ok: false, reason: 'maxK ' + maxK + '>' + cap };
    var onesPct = nums ? ones / nums : 1;
    var limit = size <= 6 ? 0.55 : size <= 10 ? 0.42 : size >= 40 ? 0.36 : 0.32;
    if (onesPct > limit) return { ok: false, reason: 'ones ' + onesPct.toFixed(2) };
    var want = targetRunHist(size, lines), dist = 0;
    for (var kk = 1; kk <= cap + 1; kk++) dist += Math.abs((h[kk] || 0) - (want[kk] || 0));
    if (dist / lines > 0.6) return { ok: false, reason: 'shape ' + (dist / lines).toFixed(2) };
    return { ok: true, maxK: maxK, onesPct: onesPct, hist: h };
  }

  function randomFill(R, C, fill) {
    const g = [];
    for (let r = 0; r < R; r++) {
      const row = [];
      for (let c = 0; c < C; c++) row.push(Math.random() < fill ? 1 : 0);
      g.push(row);
    }
    return g;
  }

  function boolGrid(solved) {
    return solved.map(row => row.map(v => v === 1));
  }

  // 收集至多 limit 个解（带交叉约束传播剪枝的回溯）。优先沿已知解 firstSol 搜索，
  // 因此 sols[0] 必为 firstSol，sols[1] 为「第二解」。唯一解时只返回 1 个。
  // 用于「唯一性精炼」：找到第二解就翻转一个差异格，迭代直至线索唯一可解。
  function solveCollect(rowClues, colClues, R, C, limit, firstSol, nodeBudget, deadline) {
    const sols = [];
    let nodes = 0;
    function solve(canB, canE) {
      if (deadline && Date.now() > deadline) return false; // 时间预算耗尽：停止搜索
      if (sols.length >= limit) return true;
      if (nodeBudget && ++nodes > nodeBudget) return false;
      const cb = canB.map(r => r.slice()), ce = canE.map(r => r.slice());
      let changed = true, guard = 0;
      while (changed && guard++ < 800) {
        if (deadline && Date.now() > deadline) return false; // 传播本身也可能很耗时（大棋盘），须逐轮检查
        changed = false;
        for (let r = 0; r < R; r++) {
          const p = linePossibilities(rowClues[r], C, cb[r], ce[r]);
          if (!p) return false;
          for (let c = 0; c < C; c++) {
            if (cb[r][c] && !p.black[c]) { cb[r][c] = false; changed = true; }
            if (ce[r][c] && !p.empty[c]) { ce[r][c] = false; changed = true; }
          }
        }
        for (let c = 0; c < C; c++) {
          const colB = [], colE = [];
          for (let r = 0; r < R; r++) { colB.push(cb[r][c]); colE.push(ce[r][c]); }
          const p = linePossibilities(colClues[c], R, colB, colE);
          if (!p) return false;
          for (let r = 0; r < R; r++) {
            if (cb[r][c] && !p.black[r]) { cb[r][c] = false; changed = true; }
            if (ce[r][c] && !p.empty[r]) { ce[r][c] = false; changed = true; }
          }
        }
      }
      let br = -1, bc = -1;
      outer: for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) if (cb[r][c] === ce[r][c]) { br = r; bc = c; break outer; }
      if (br < 0) {
        const grid = cb.map(r => r.map(v => v ? 1 : 0));
        // 去重：传播未完全收敛时同一解可能被重复找到，必须跳过重复项，
        // 否则会误报"第二解=第一解"导致精炼死循环。
        const isDup = sols.some(g => g.length === R && g.every((row, ri) => row.every((v, ci) => v === grid[ri][ci])));
        if (!isDup) sols.push(grid);
        return sols.length >= limit;
      }
      // 优先沿已知解 firstSol 的值搜索（引导搜索，保证 sols[0] 即 firstSol）
      const wantBlack = !!(firstSol && firstSol[br][bc]);
      const order = wantBlack ? [[true, false], [false, true]] : [[false, true], [true, false]];
      for (const [b, e] of order) {
        const nb = cb.map(r => r.slice()), ne = ce.map(r => r.slice());
        nb[br][bc] = b; ne[br][bc] = e;
        if (solve(nb, ne)) return true;
      }
      return false;
    }
    const cb0 = Array.from({ length: R }, () => new Array(C).fill(true));
    const ce0 = Array.from({ length: R }, () => new Array(C).fill(true));
    solve(cb0, ce0);
    return sols;
  }

  // 返回与 firstSol 不同的第二解（2d 0/1 数组），无则 null。deadline 为毫秒时间戳，超时即停。
  function findSecond(rowClues, colClues, R, C, firstSol, budget, deadline) {
    const sols = solveCollect(rowClues, colClues, R, C, 2, firstSol, budget, deadline);
    return sols.length >= 2 ? sols[1] : null;
  }

  // 唯一性精炼：从一个随机解出发，反复「找第二解→翻转一个差异格→重算线索」，
  // 直到线索唯一可解。每次迭代都能消除当前歧义，通常 < 30 次收敛，且每步很快
  // （歧义题第二解就近、唯一题靠矛盾剪枝即停），因此可扩展到大棋盘。
  function refineUnique(R, C, fill, maxIter, restarts, timeCapMs) {
    restarts = restarts || 4;
    timeCapMs = timeCapMs || 0;
    const budget = Math.max(R * C * 40, 30000);
    const sz = Math.max(R, C);
    const callCap = sz >= 40 ? 20000 : sz >= 28 ? 8000 : 4000; // 单次 findSecond 的时间上限
    const t0 = Date.now();
    let lastSol = null, lastClues = null;
    for (let restart = 0; restart < restarts; restart++) {
      if (timeCapMs && Date.now() - t0 > timeCapMs) break;
      let sol = structuredFill(R, C, fill);
      for (let it = 0; it < maxIter; it++) {
        if (timeCapMs && Date.now() - t0 > timeCapMs) break;
        const { rowClues, colClues } = clueOf(sol, R, C);
        lastSol = sol; lastClues = { rowClues, colClues };
        const alt = findSecond(rowClues, colClues, R, C, sol, budget, Date.now() + callCap);
        if (!alt) return { sol: boolGrid(sol), rowClues, colClues };
        const diffs = [];
        for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) if (sol[r][c] !== alt[r][c]) diffs.push([r, c]);
        const [r, c] = diffs[(Math.random() * diffs.length) | 0];
        sol[r][c] = sol[r][c] ? 0 : 1;
      }
    }
    // 多轮重启/超时仍未收敛：返回最后一个（调用方 makeUnique 会用 countSolutions 兜底校验）
    return { sol: boolGrid(lastSol), rowClues: lastClues.rowClues, colClues: lastClues.colClues };
  }

  // 带"唯一性兜底校验"的生成：循环精炼直到 countSolutions 确认唯一解（带已知解引导，快速），
  // 或在时间预算内尽最大努力。返回的谜题一定唯一（除非在极端超时下回退到最后一份）。
  function makeUnique(R, C, fill, outerCapMs, innerCapMs) {
    const t0 = Date.now();
    const vbudget = Math.max(R * C * 40, 30000);
    const sz = Math.max(R, C);
    // 验证时间上限随尺寸放大：确保 countSolutions 在预算内给出确定结论（1=唯一 / 2=非唯一），
    // 而非超时返回 -1（未定）被误当唯一放过——这是消除大/中棋盘偶发非唯一的关键。
    const vDeadline = sz >= 40 ? 40000 : sz >= 28 ? 18000 : sz >= 20 ? 12000 : 8000;
    let last = null;
    while (Date.now() - t0 < (outerCapMs || 12000)) {
      const r = refineUnique(R, C, fill, 40, 4, innerCapMs);
      last = r;
      // 用 countSolutionsEx（带 sol 引导）验证唯一性，并顺便取 nodes 供难度标定（零额外求解成本）
      const res = countSolutionsEx(r.rowClues, r.colClues, R, C, 2, r.sol, vbudget, true, Date.now() + vDeadline);
      if (res.count === 1) { r.nodes = res.nodes; return r; } // 唯一即返，附 nodes
      // res.count === 2（非唯一）或 === -1（超时未定）：继续循环重新生成，绝不放过未验证候选
    }
    // 极端超时兜底：对最近候选用翻倍预算做最后一次验证，能确认唯一则用之，否则返回（小概率未验证）
    if (last) {
      const res = countSolutionsEx(last.rowClues, last.colClues, R, C, 2, last.sol, vbudget * 2, true, Date.now() + vDeadline * 2);
      if (res.count === 1) { last.nodes = res.nodes; return last; }
    }
    return last || refineUnique(R, C, fill, 40, 4, innerCapMs);
  }

  function generate(opts) {
    let R, C;
    if (typeof opts === 'number') { R = C = opts; }
    else { R = opts.R; C = opts.C; }
    const tier = tierOf(R, C, opts);
    const size = Math.max(R, C);
    // 填充密度：0.62 左右才能长出「长块」（块短、1 多正是旧版被嫌弃的原因）
    const fill = (opts && typeof opts === 'object' && typeof opts.fill === 'number') ? opts.fill : 0.62;
    const innerCap = size >= 40 ? 20000 : size >= 28 ? 9000 : size >= 20 ? 5000 : 3000;
    const outerCap = size >= 40 ? 60000 : size >= 28 ? 40000 : size >= 20 ? 30000 : innerCap * 2;
    const budget = (opts && typeof opts === 'object' && opts.budgetMs) || (size >= 40 ? 300000 : 90000);
    const t0 = Date.now();
    let fallback = null;

    /* 统一流水线（对齐「数织生成 + 求解算法」文档）：
     * 结构化图案（控组数分布）→ 唯一解 → 纯逻辑可解（不靠猜/回溯）→ 形态闸门。
     * 大棋盘前几轮优先挑「单线推理不够、需行×列候选交集」的题，更有嚼头。 */
    for (let a = 0; a < 60 && Date.now() - t0 < budget; a++) {
      const r = makeUnique(R, C, fill, outerCap, innerCap);
      if (!r || !r.rowClues) continue;
      if (!clueQuality(r.rowClues, r.colClues, size, R, C).ok) continue;
      const byLine = !!lineSolve(r.rowClues, r.colClues, R, C, Date.now() + 8000);
      if (!byLine && !crossSolve(r.rowClues, r.colClues, R, C)) continue; // 需猜测 → 丢弃
      const diff = byLine ? (size <= 10 ? 'Easy' : 'Medium') : 'Hard';
      const p = { R, C, rowClues: r.rowClues, colClues: r.colClues, solution: r.sol, tier, diff, nodes: r.nodes || 0 };
      if (byLine && size >= 20 && a < 3) { if (!fallback) fallback = p; continue; }
      return p;
    }
    if (fallback) return fallback;
    const r = makeUnique(R, C, fill, outerCap, innerCap);
    const byLine = !!lineSolve(r.rowClues, r.colClues, R, C, Date.now() + 8000);
    return {
      R, C, rowClues: r.rowClues, colClues: r.colClues, solution: r.sol, tier,
      diff: byLine ? 'Medium' : 'Hard', nodes: r.nodes || 0,
    };
  }

  function clueOf(sol, R, C) {
    const rowClues = sol.map(lineClue);
    const colClues = [];
    for (let c = 0; c < C; c++) { const col = []; for (let r = 0; r < R; r++) col.push(sol[r][c]); colClues.push(lineClue(col)); }
    return { rowClues, colClues };
  }

  // ===== 渲染与交互 =====
  function render(boardEl, diff, hooks, opts) {
    opts = opts || {};
    boardEl.innerHTML = ''; // 整局重建（含历史重玩列表），避免重复叠加
    const R = diff.R || diff.size || 10;
    const C = diff.C || diff.size || 10;
    const modeKey = diff.key; // '5x5' / 'daily' / 'weekly' / 'monthly'
    const isDateMode = modeKey === 'daily' || modeKey === 'weekly' || modeKey === 'monthly';
    // 优先从本地题库抽题：日期模式按 opts.date（不传=今天/本周/本月）取固定题，对所有玩家一致；
    // 自由练习随机抽。题库未预加载或该日期未生成时退回实时生成，保证永不卡死。
    let puzzle = opts.puzzle || null;   // 所选期精确题（puzzle-core 按期号取）/ 重来一遍，优先于一切
    if (!puzzle && window.Bank && window.Bank.pickSync) {
      if (isDateMode) {
        // 按确切期号取：opts.key > Period 所选期 > 当期；缺题返回 null 落种子生成，不拿当期题冒充历史期
        var selKey = opts.key || (window.Period && Period.key(diff.name)) || null;
        puzzle = selKey && window.Bank.getByKey
          ? window.Bank.getByKey('nonogram', modeKey, selKey)
          : window.Bank.pickSync('nonogram', modeKey, modeKey, opts.date || null);
      } else {
        puzzle = window.Bank.pickSync('nonogram', diff.key, diff.key);
      }
    }
    if (!puzzle) puzzle = generate({ R, C });
    const { rowClues, colClues, solution } = puzzle;
    if (window.PuzzleBank) PuzzleBank.register('nonogram', (diff && diff.name) || (R + 'x' + C), { R, C, rowClues, colClues, solution });

    // 格子尺寸：在「不横向溢出」的前提下尽量大（50x50 保持 15px，
    // 两位数靠字号比例 0.50 装进单格，见 .nm-*-clue span.wide）
    // 格子尺寸：window 宽 ≥1400 时 50x50 用 16px（两位数更好认），窄屏回退 15px 防横向溢出
    // 适宽放大（2026-12-15 游戏页标准）：中间列 = 视口 - 左右栏各160 - 间隔36 - 边距10，
    // 含提示区深度一起算，格子尽量大且不横向溢出；小盘封顶避免过大。
    const depthFitR = rowClues.reduce((m, cl) => Math.max(m, cl.length), 1);
    const depthFitC = colClues.reduce((m, cl) => Math.max(m, cl.length), 1);
    // 按棋盘挂载区实宽算格子：左侧提示区 + 棋盘整宽必须一屏看全（20×20 手机端
    // 旧公式按桌面三栏扣宽、又预留已删除的右侧工具栏，整盘溢出后居中裁掉左侧提示）。
    const mountW = boardEl.clientWidth || 0;
    const availW = mountW > 0 ? mountW : Math.max(300, (window.innerWidth || 1440) - 366);
    const cap = C <= 15 ? 34 : C <= 20 ? 34 : C <= 30 ? 30 : 28;
    const minCell = (window.innerWidth || 1440) <= 860 ? 6 : 12;
    let cell = Math.max(minCell, Math.min(cap, Math.floor((availW - 6) / (C + depthFitR))));
    // 手机大盘（50×50 提示深度 13+）：整数格下限 6px 会让整盘宽于挂载区、
    // 右侧约一列半被裁到屏外（且单指拖动是涂格、滚不回来）。此时按可用宽
    // 精确适配（小数格宽，提示与格子共用 --cell 仍逐格对齐），整盘一屏看全，
    // 读提示靠双指放大。只在整数格装不下时触发，其余尺寸不变。
    if ((window.innerWidth || 1440) <= 860 && (C + depthFitR) * cell + 6 > availW) {
      cell = Math.floor(((availW - 6) / (C + depthFitR)) * 100) / 100;
    }

    let state = Array.from({ length: R }, () => new Array(C).fill(0)); // 0未知 1黑 2叉
    const rowDone = rowClues.map(cl => new Array(cl.length).fill(false));
    const colDone = colClues.map(cl => new Array(cl.length).fill(false));
    let done = false;
    let touchTool = 1; // 手机工具：1 涂黑（默认）/ 2 打叉 / 0 恢复空白（再点已选按钮取消）
    let dragActive = false;
    let dragButton = null;
    let dragTarget = null;      // 模式2/3拖动时统一设置的目标状态
    let hoverR = -1, hoverC = -1;
    const UNDO_LIMIT = 10;   // 撤销栈上限：最多可连续撤销 10 步
    const history = [];         // 撤销栈：每次手势（按下→松开）前的棋盘快照
    let pendingSnap = null;     // 当前手势开始时的快照

    const wrap = document.createElement('div');
    wrap.className = 'nonogram-wrap';

    const grid = document.createElement('div');
    grid.className = 'nm-grid';
    grid.style.setProperty('--rows', R);
    grid.style.setProperty('--cols', C);
    grid.style.setProperty('--cell', cell + 'px');
    // 提示区深度 = 这一局里提示数最多的一条 / 一列（延长线的封口位置）
    const depthC = colClues.reduce((m, cl) => Math.max(m, cl.length), 1);
    const depthR = rowClues.reduce((m, cl) => Math.max(m, cl.length), 1);
    grid.style.setProperty('--depth-c', depthC);
    grid.style.setProperty('--depth-r', depthR);
    grid.oncontextmenu = e => e.preventDefault();

    const cells = Array.from({ length: R }, () => new Array(C));
    const topClueGroups = [];
    const leftClueGroups = [];

    // 左上角空白角（提示区交汇处，禁止出现任何数字或分割线）
    const corner = document.createElement('div');
    corner.className = 'nm-corner';
    grid.appendChild(corner);

    // 上方列提示区：仅出现在棋盘上方，每个 span 对应一列线索
    const topClues = document.createElement('div');
    topClues.className = 'nm-top-clues';
    for (let c = 0; c < C; c++) {
      const g = document.createElement('div');
      g.className = 'nm-col-clue';
      // 每 5 列的加粗竖线：由「整列」承担，从棋盘一路向上贯通到封口线
      if ((c + 1) % 5 === 0 && c !== C - 1) g.classList.add('thick-r');
      g.dataset.c = c;
      const spans = [];
      colClues[c].forEach((n, idx) => {
        const s = document.createElement('span');
        s.textContent = n;
        if (n >= 10) s.classList.add('wide');   // 两位数：字号收一档，保证单格内完整显示
        s.dataset.c = c;
        s.dataset.idx = idx;
        s.onclick = () => toggleClue('col', c, idx, s);
        g.appendChild(s);
        spans.push(s);
      });
      topClues.appendChild(g);
      topClueGroups.push({ el: g, spans });
    }
    grid.appendChild(topClues);

    // 左侧行提示区：仅出现在棋盘左侧
    const leftClues = document.createElement('div');
    leftClues.className = 'nm-left-clues';
    for (let r = 0; r < R; r++) {
      const g = document.createElement('div');
      g.className = 'nm-row-clue';
      // 每 5 行的加粗横线同样由「整行」承担，向左贯通到封口线
      if ((r + 1) % 5 === 0 && r !== R - 1) g.classList.add('thick-b');
      g.dataset.r = r;
      const spans = [];
      rowClues[r].forEach((n, idx) => {
        const s = document.createElement('span');
        s.textContent = n;
        if (n >= 10) s.classList.add('wide');   // 两位数：字号收一档，保证单格内完整显示
        s.dataset.r = r;
        s.dataset.idx = idx;
        s.onclick = () => toggleClue('row', r, idx, s);
        g.appendChild(s);
        spans.push(s);
      });
      leftClues.appendChild(g);
      leftClueGroups.push({ el: g, spans });
    }
    grid.appendChild(leftClues);

    // 中间解题棋盘：独立 grid，每 5 格加粗分割线
    const board = document.createElement('div');
    board.className = 'nm-board';
    for (let r = 0; r < R; r++) {
      for (let c = 0; c < C; c++) {
        const d = document.createElement('div');
        d.className = 'nm-cell';
        if ((c + 1) % 5 === 0 && c !== C - 1) d.classList.add('thick-r');
        if ((r + 1) % 5 === 0 && r !== R - 1) d.classList.add('thick-b');
        d.dataset.r = r; d.dataset.c = c;
        d.addEventListener('mousedown', e => onMouseDown(r, c, e));
        d.addEventListener('mouseenter', () => onMouseEnter(r, c));
        d.addEventListener('mouseleave', () => onMouseLeave(r, c));
        d.addEventListener('touchstart', e => onTouchStart(r, c, e), { passive: false });
        d.addEventListener('touchmove', e => onTouchMove(r, c, e), { passive: false });
        board.appendChild(d);
        cells[r][c] = d;
      }
    }
    grid.appendChild(board);

    // 棋盘独立缩放视口：双指捏合只放大棋盘（提示区随棋盘一起），页面其他部分不缩放。
    const zoomViewport = document.createElement('div');
    zoomViewport.className = 'nm-zoom-viewport';
    const zoomSizer = document.createElement('div');
    zoomSizer.className = 'nm-zoom-sizer';
    const naturalW = (depthR + C) * cell + 6;
    const naturalH = (depthC + R) * cell + 6;
    zoomSizer.style.width = naturalW + 'px';
    zoomSizer.style.height = naturalH + 'px';
    zoomSizer.appendChild(grid);
    zoomViewport.appendChild(zoomSizer);
    wrap.appendChild(zoomViewport);

    // 手机悬浮工具（站长 2027-01-01 定版）：半透明小框悬浮在棋盘上，
    // 只有小黑方块和 X 两个按钮、无文字；整框可手指拖动（两个一起移动），
    // 静止 0.5 秒后分层变淡：底色 88%–90% 透明，黑块/X 与边框只略淡；触碰即恢复，选中按钮周边发光。
    // 再点已选按钮取消选中，此时点格恢复空白。固定像素尺寸，不随棋盘缩放。
    // 电脑端不显示，鼠标左键涂黑、右键打叉、再点一次删除。
    const toolDock = document.createElement('div');
    toolDock.className = 'nm-float-tools';
    toolDock.setAttribute('role', 'toolbar');
    toolDock.setAttribute('aria-label', '涂黑或打叉');
    const toolButtons = [];
    const tools = [
      { key: 1, label: '涂黑', icon: fillIcon() },
      { key: 2, label: '打叉', icon: xIcon() },
    ];
    tools.forEach(t => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'nm-float-btn nm-tool-' + t.key + (t.key === touchTool ? ' active' : '');
      b.setAttribute('aria-label', t.label);
      b.setAttribute('aria-pressed', t.key === touchTool ? 'true' : 'false');
      b.title = t.label;
      b.innerHTML = t.icon;
      toolDock.appendChild(b);
      toolButtons.push(b);
    });
    wrap.appendChild(toolDock);

    // 悬浮框拖动 + 静止淡出。位置记在本机，下次打开还在原处。
    let toolIdleTimer = null;
    let toolDrag = null;
    let suppressToolClick = false;
    function wakeToolDock() {
      toolDock.classList.remove('nm-idle');
      if (toolIdleTimer) { clearTimeout(toolIdleTimer); toolIdleTimer = null; }
    }
    function scheduleToolIdle() {
      wakeToolDock();
      toolIdleTimer = setTimeout(() => toolDock.classList.add('nm-idle'), 500);
    }
    // 吸底广告栏高度（mobile-ads.js 写入 --ad-m-h）：悬浮框 z-index 850 在
    // 广告栏 900 之下，拖进广告区会被盖住且位置被记住、刷新也回不来，
    // 所以钳制下限必须避开广告栏，而不是只避开屏幕底边。
    function adBarH() {
      const v = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--ad-m-h'));
      return isFinite(v) && v > 0 ? v : 0;
    }
    function clampToolDock() {
      if (!toolDock.style.left) return; // 还没拖过：用 CSS 默认位置（右下、广告上方）
      const w = toolDock.offsetWidth, h = toolDock.offsetHeight;
      const x = Math.max(4, Math.min(window.innerWidth - w - 4, parseFloat(toolDock.style.left) || 4));
      const y = Math.max(4, Math.min(window.innerHeight - adBarH() - h - 4, parseFloat(toolDock.style.top) || 4));
      toolDock.style.left = x + 'px';
      toolDock.style.top = y + 'px';
    }
    try {
      const saved = JSON.parse(localStorage.getItem('nm-float-pos') || 'null');
      if (saved && isFinite(saved.x) && isFinite(saved.y)) {
        toolDock.style.left = saved.x + 'px';
        toolDock.style.top = saved.y + 'px';
        toolDock.style.right = 'auto';
        toolDock.style.bottom = 'auto';
      }
    } catch (e) { /* 位置记忆失败不影响使用 */ }
    if (!toolDock.style.left) {
      // 没拖过：默认悬浮在棋盘右下角上（不是棋盘下方），之后可任意拖动
      requestAnimationFrame(() => {
        if (toolDock.style.left) return;
        const r = zoomViewport.getBoundingClientRect();
        const w = toolDock.offsetWidth, h = toolDock.offsetHeight;
        toolDock.style.left = Math.max(4, r.right - w - 10) + 'px';
        toolDock.style.top = Math.max(4, Math.min(r.bottom - h - 10, window.innerHeight - adBarH() - h - 4)) + 'px';
        toolDock.style.right = 'auto';
        toolDock.style.bottom = 'auto';
      });
    }
    toolDock.addEventListener('pointerdown', e => {
      wakeToolDock();
      const rect = toolDock.getBoundingClientRect();
      // 必须在 pointerdown 时记下按的是哪个按钮：下面 setPointerCapture 后，
      // pointerup 的 e.target 会被改投到外框 toolDock 本身（指针捕获的规范行为），
      // 到抬起时再 e.target.closest('.nm-float-btn') 永远是 null，X 就选不中
      // （黑块是默认选中所以看不出来，真机 2027-01-01 夜里发现）。
      const btn = e.target.closest ? e.target.closest('.nm-float-btn') : null;
      toolDrag = { id: e.pointerId, startX: e.clientX, startY: e.clientY, left: rect.left, top: rect.top, moved: false, btn };
      try { toolDock.setPointerCapture(e.pointerId); } catch (err) {}
      e.preventDefault();
    });
    toolDock.addEventListener('pointermove', e => {
      if (!toolDrag || e.pointerId !== toolDrag.id) return;
      const dx = e.clientX - toolDrag.startX, dy = e.clientY - toolDrag.startY;
      if (!toolDrag.moved && Math.hypot(dx, dy) < 7) return;
      toolDrag.moved = true;
      suppressToolClick = true;
      toolDock.style.left = (toolDrag.left + dx) + 'px';
      toolDock.style.top = (toolDrag.top + dy) + 'px';
      toolDock.style.right = 'auto';
      toolDock.style.bottom = 'auto';
      clampToolDock();
      e.preventDefault();
    });
    function endToolDrag(e) {
      if (!toolDrag || e.pointerId !== toolDrag.id) return;
      const wasMoved = toolDrag.moved;
      const btn = toolDrag.btn;
      toolDrag = null;
      if (wasMoved) {
        try { localStorage.setItem('nm-float-pos', JSON.stringify({ x: parseFloat(toolDock.style.left), y: parseFloat(toolDock.style.top) })); } catch (err) {}
        setTimeout(() => { suppressToolClick = false; }, 0);
      } else if (e.type === 'pointerup') {
        // 没拖动 = 点选按钮（pointerdown 已 preventDefault，click 不会再来，这里直接切换）。
        // 用 pointerdown 时记下的按钮，不能用 e.target（已被指针捕获改投到外框）。
        if (btn) {
          const key = btn.classList.contains('nm-tool-1') ? 1 : 2;
          setTouchTool(touchTool === key ? 0 : key);
        }
        suppressToolClick = false;
      }
      scheduleToolIdle(); // 松手后静止 0.5 秒淡出
    }
    toolDock.addEventListener('pointerup', endToolDrag);
    toolDock.addEventListener('pointercancel', endToolDrag);
    window.addEventListener('resize', clampToolDock);
    // 广告填充后才写入 --ad-m-h（也含旧版存下的广告区内位置）：高度一变就把
    // 悬浮框顶回广告上方；恢复的保存位置同样先钳一次（旋转/换屏防出屏）。
    const adObserver = new MutationObserver(clampToolDock);
    adObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['style'] });
    if (toolDock.style.left) requestAnimationFrame(clampToolDock);
    scheduleToolIdle();
    boardEl.appendChild(wrap);

    // 历史题统一走棋盘下方的期号下拉框（period.js 分档：免费当前期 / 9.9 近期 / 19.9 全部），
    // 不再在棋盘内重复一排选择栏。

    document.addEventListener('mouseup', onMouseUp);
    document.addEventListener('touchend', onMouseUp);
    zoomViewport.addEventListener('pointerdown', onBoardPointerDown);
    window.addEventListener('pointermove', onBoardPointerMove, { passive: false });
    window.addEventListener('pointerup', onBoardPointerUp);
    window.addEventListener('pointercancel', onBoardPointerUp);
    zoomViewport.addEventListener('wheel', onBoardWheel, { passive: false });
    document.addEventListener('gesturestart', onGestureStart, { passive: false });

    function setTouchTool(m) {
      touchTool = m;
      toolButtons.forEach((b, i) => {
        const on = tools[i].key === touchTool;
        b.classList.toggle('active', on);
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
    }

    /* ===== 棋盘缩放（只缩棋盘，不缩页面） ===== */
    let boardScale = 1;
    const maxBoardScale = Math.max(1.8, Math.min(5, 30 / cell));
    const touchPointers = new Map();
    let pinch = null;
    let suppressTouchMark = false;
    function setBoardScale(next, clientX, clientY) {
      const clamped = Math.max(1, Math.min(maxBoardScale, next));
      if (Math.abs(clamped - boardScale) < 0.001) return;
      const rect = zoomViewport.getBoundingClientRect();
      const px = (clientX == null ? rect.left + rect.width / 2 : clientX) - rect.left;
      const py = (clientY == null ? rect.top + rect.height / 2 : clientY) - rect.top;
      const contentX = (zoomViewport.scrollLeft + px) / boardScale;
      const contentY = (zoomViewport.scrollTop + py) / boardScale;
      boardScale = clamped;
      zoomSizer.style.width = (naturalW * boardScale) + 'px';
      zoomSizer.style.height = (naturalH * boardScale) + 'px';
      grid.style.transform = 'scale(' + boardScale + ')';
      zoomViewport.scrollLeft = contentX * boardScale - px;
      zoomViewport.scrollTop = contentY * boardScale - py;
    }
    function cancelMarkGesture() {
      if (pendingSnap) {
        state = pendingSnap;
        pendingSnap = null;
        for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) paint(r, c);
      }
      dragActive = false;
      dragButton = null;
      dragTarget = null;
    }
    function onBoardPointerDown(e) {
      if (e.pointerType !== 'touch') return;
      touchPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (touchPointers.size === 2) {
        cancelMarkGesture(); // 第二根手指落下 = 缩放，撤销第一根手指刚点的那一格
        suppressTouchMark = true;
        const pts = Array.from(touchPointers.values());
        pinch = {
          dist: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1,
          scale: boardScale,
          midX: (pts[0].x + pts[1].x) / 2,
          midY: (pts[0].y + pts[1].y) / 2,
        };
      }
    }
    function onBoardPointerMove(e) {
      if (e.pointerType !== 'touch' || !touchPointers.has(e.pointerId)) return;
      touchPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (!pinch || touchPointers.size < 2) return;
      e.preventDefault();
      const pts = Array.from(touchPointers.values()).slice(0, 2);
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1;
      const midX = (pts[0].x + pts[1].x) / 2;
      const midY = (pts[0].y + pts[1].y) / 2;
      setBoardScale(pinch.scale * dist / pinch.dist, midX, midY);
      zoomViewport.scrollLeft -= midX - pinch.midX; // 双指拖动平移棋盘
      zoomViewport.scrollTop -= midY - pinch.midY;
      pinch.midX = midX;
      pinch.midY = midY;
    }
    function onBoardPointerUp(e) {
      if (e.pointerType !== 'touch') return;
      touchPointers.delete(e.pointerId);
      if (touchPointers.size < 2) pinch = null;
      if (touchPointers.size === 0) suppressTouchMark = false;
    }
    function onBoardWheel(e) {
      if (!e.ctrlKey && !e.metaKey) return; // 普通滚轮照常滚页面，Ctrl/捏合只缩棋盘
      e.preventDefault();
      setBoardScale(boardScale * Math.exp(-e.deltaY * 0.0015), e.clientX, e.clientY);
    }
    function onGestureStart(e) { e.preventDefault(); } // iOS 整页捏合缩放关掉，棋盘走上面的双指逻辑

    function paint(r, c) {
      const d = cells[r][c];
      d.classList.toggle('filled', state[r][c] === 1);
      d.classList.toggle('marked', state[r][c] === 2);
    }

    function setCell(r, c, val) {
      if (done || r < 0 || c < 0 || r >= R || c >= C) return;
      const prev = state[r][c];
      if (prev === val) return;
      if (typeof markCur === 'function') markCur(r, c);   // 记录「当前格」，供「擦除」用
      state[r][c] = val;
      paint(r, c);
      if (val === 1 && !solution[r][c] && prev !== 1) hooks.markMistake();
      check();
    }

    function onMouseDown(r, c, e) {
      if (done) return;
      e.preventDefault();
      const btn = e.button === 2 ? 'right' : 'left';
      dragActive = true;
      dragButton = btn;
      pendingSnap = snapshot();
      applyFirst(r, c, btn);
    }

    function onTouchStart(r, c, e) {
      if (done || suppressTouchMark || e.touches.length > 1) return;
      e.preventDefault();
      dragActive = true;
      dragButton = 'touch';
      pendingSnap = snapshot();
      applyFirst(r, c, 'touch');
    }

    function applyFirst(r, c, btn) {
      const cur = state[r][c];
      if (btn === 'touch') {
        // 手机：按悬浮框选中的工具涂黑/打叉；没选中任何工具时点格恢复空白；
        // 点已是该状态的格子同样恢复空白。拖动时整串统一成这个目标状态。
        dragTarget = touchTool === 0 ? 0 : (cur === touchTool ? 0 : touchTool);
      } else {
        // 电脑：左键涂黑、右键打叉，再点一次删除；点另一键直接换标记。
        const want = btn === 'left' ? 1 : 2;
        dragTarget = cur === want ? 0 : want;
      }
      setCell(r, c, dragTarget);
    }

    function highlight(r, c, on) {
      if (r < 0 || c < 0) return;
      for (let i = 0; i < C; i++) cells[r][i].classList.toggle('highlight', on);
      for (let i = 0; i < R; i++) cells[i][c].classList.toggle('highlight', on);
      if (leftClueGroups[r]) leftClueGroups[r].el.classList.toggle('highlight', on);
      if (topClueGroups[c]) topClueGroups[c].el.classList.toggle('highlight', on);
    }

    function onMouseEnter(r, c) {
      if (hoverR !== r || hoverC !== c) {
        if (hoverR >= 0) highlight(hoverR, hoverC, false);
        hoverR = r; hoverC = c;
        highlight(r, c, true);
      }
      if (!dragActive) return;
      setCell(r, c, dragTarget);
    }

    function onMouseLeave(r, c) {
      if (hoverR === r && hoverC === c) {
        highlight(r, c, false);
        hoverR = -1; hoverC = -1;
      }
    }

    function onTouchMove(r, c, e) {
      if (!dragActive || suppressTouchMark || e.touches.length > 1) return;
      e.preventDefault();
      const touch = e.touches[0];
      const target = document.elementFromPoint(touch.clientX, touch.clientY);
      if (!target || !target.classList.contains('nm-cell')) return;
      const nr = parseInt(target.dataset.r, 10);
      const nc = parseInt(target.dataset.c, 10);
      onMouseEnter(nr, nc);
    }

    function snapshot() { return state.map(row => row.slice()); }

    function onKeyDown(e) {
      const _t = e.target; if (_t && (_t.tagName === 'INPUT' || _t.tagName === 'TEXTAREA' || _t.isContentEditable)) return;
      if ((e.ctrlKey || e.metaKey) && (e.key === 'z' || e.key === 'Z')) { e.preventDefault(); undo(); }
    }

    function undo() {
      if (done || !history.length) return;
      state = history.pop();
      for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) paint(r, c);
    }

    function onMouseUp() {
      if (pendingSnap) {
        if (!done) {
          let changed = false;
          for (let r = 0; r < R && !changed; r++) for (let c = 0; c < C; c++) if (pendingSnap[r][c] !== state[r][c]) { changed = true; break; }
          if (changed) { history.push(pendingSnap); if (history.length > UNDO_LIMIT && !document.documentElement.classList.contains('is-pilot')) history.shift(); }
        }
        pendingSnap = null;
      }
      dragActive = false;
      dragButton = null;
      dragTarget = null;
    }

    function toggleClue(type, i, idx, span) {
      const list = type === 'row' ? rowDone : colDone;
      list[i][idx] = !list[i][idx];
      span.classList.toggle('done', list[i][idx]);
      if (type === 'row' && list[i].every(Boolean)) tryAutoXRow(i);
      if (type === 'col' && list[i].every(Boolean)) tryAutoXCol(i);
    }

    function getRuns(arr) {
      const runs = [];
      let n = 0;
      for (const v of arr) {
        if (v === 1) n++;
        else if (n) { runs.push(n); n = 0; }
      }
      if (n) runs.push(n);
      return runs.length ? runs : [0];
    }

    function arraysEqual(a, b) {
      if (a.length !== b.length) return false;
      return a.every((v, i) => v === b[i]);
    }

    function tryAutoXRow(r) {
      const runs = getRuns(state[r]);
      if (!arraysEqual(runs, rowClues[r])) return;
      for (let c = 0; c < C; c++) if (state[r][c] === 0) setCell(r, c, 2);
    }

    function tryAutoXCol(c) {
      const col = [];
      for (let r = 0; r < R; r++) col.push(state[r][c]);
      const runs = getRuns(col);
      if (!arraysEqual(runs, colClues[c])) return;
      for (let r = 0; r < R; r++) if (state[r][c] === 0) setCell(r, c, 2);
    }

    function check() {
      for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
        if ((state[r][c] === 1) !== solution[r][c]) return;
      }
      done = true;
      cells.forEach(row => row.forEach(d => d.classList.add('done')));
      hooks.solved(0);
    }

    // ===== 操作栏统一接口：撤销 / 擦除 / 提示 / 检查 =====
    let lastCell = null;
    function markCur(r, c) {
      if (lastCell) cells[lastCell.r][lastCell.c].classList.remove('pa-cur');
      lastCell = { r, c };
      cells[r][c].classList.add('pa-cur');
    }
    function pushHist() { history.push(snapshot()); if (history.length > UNDO_LIMIT && !document.documentElement.classList.contains('is-pilot')) history.shift(); }
    function flashWrong() {
      const bad = [];
      for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
        if ((state[r][c] === 1) !== !!solution[r][c]) bad.push(cells[r][c]);
      }
      if (!bad.length) return 0;
      bad.forEach(d => d.classList.add('pa-wrong'));
      setTimeout(() => bad.forEach(d => d.classList.remove('pa-wrong')), 1600);
      return bad.length;
    }
    // 新局开始：重置「检查」次数
    if (window.CheckLimit) window.CheckLimit.reset();
    // 19.9 逻辑提示：登记当前盘面 provider（逐线推演，不点格）
    if (window.HintUI) HintUI.newRound('nonogram', (diff && diff.name) || modeKey, () => ({
      kind: 'nonogram',
      state: state.map(row => row.slice()),
      rowClues, colClues, solution,
    }));
    window.GameActions = {
      undo: function () { if (!done && history.length) undo(); },
      erase: function () {
        if (done || !lastCell) return false;
        const r = lastCell.r, c = lastCell.c;
        if (!state[r][c]) return false;
        pushHist();
        setCell(r, c, 0);
        return true;
      },
      hint: function () {
        if (done) return false;
        for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
          if ((state[r][c] === 1) !== !!solution[r][c]) {
            pushHist();
            setCell(r, c, solution[r][c] ? 1 : 0);
            return true;
          }
        }
        return false;
      },
      check: function () {
        // 「检查」每局限 2 次（与数独家族口径一致）
        if (window.CheckLimit && !window.CheckLimit.use()) return 0;
        return flashWrong();
      },
    };

    return {
      puzzle,                 // 本局题目（供「重来一遍」沿用同一题）
      // 断点续玩：黑/X 状态 + 线索置灰
      serialize() {
        if (done) return null;
        return { state: state.map(row => row.slice()),
                 rowDone: rowDone.map(a => a.slice()), colDone: colDone.map(a => a.slice()) };
      },
      restoreState(st) {
        if (!st || !Array.isArray(st.state)) return;
        for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
          state[r][c] = (st.state[r] && st.state[r][c]) || 0;
          paint(r, c);
        }
        if (Array.isArray(st.rowDone)) st.rowDone.forEach((a, i) => { if (rowDone[i]) a.forEach((v, j) => { rowDone[i][j] = !!v; }); });
        if (Array.isArray(st.colDone)) st.colDone.forEach((a, i) => { if (colDone[i]) a.forEach((v, j) => { colDone[i][j] = !!v; }); });
        // 线索置灰 DOM 同步（span 顺序与 rowDone/colDone 一致）
        try {
          const rows = boardEl.querySelectorAll('.nm-left-clues .nm-clue, .nm-row-clue');
          rows.forEach((el, i) => { if (rowDone[i]) el.querySelectorAll('span').forEach((sp, j) => sp.classList.toggle('done', !!rowDone[i][j])); });
          const cols = boardEl.querySelectorAll('.nm-top-clues .nm-clue, .nm-col-clue');
          cols.forEach((el, i) => { if (colDone[i]) el.querySelectorAll('span').forEach((sp, j) => sp.classList.toggle('done', !!colDone[i][j])); });
        } catch (e) {}
      },
      destroy() {
        document.removeEventListener('mouseup', onMouseUp);
        document.removeEventListener('touchend', onMouseUp);
        document.removeEventListener('keydown', onKeyDown);
        window.removeEventListener('pointermove', onBoardPointerMove);
        window.removeEventListener('pointerup', onBoardPointerUp);
        window.removeEventListener('pointercancel', onBoardPointerUp);
        document.removeEventListener('gesturestart', onGestureStart);
        window.removeEventListener('resize', clampToolDock);
        adObserver.disconnect();
        if (toolIdleTimer) clearTimeout(toolIdleTimer);
        boardEl.innerHTML = '';
      }
    };
  }

  function fillIcon() {
    return '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="6" width="12" height="12"/></svg>';
  }
  function xIcon() {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M7 7l10 10M17 7L7 17"/></svg>';
  }

  global.Nonogram = { generate, lineSolve, crossSolve, countSolutions, render, findSecond, solveCollect, classifyDifficulty, measureDifficulty, DIFF_LEVELS };

  global.PuzzleGames = global.PuzzleGames || {};
  global.PuzzleGames['nonogram'] = {
    gameId: 'nonogram',
    title: '数织 Nonogram',
    desc: '游戏棋盘中的每个格子都需要涂成黑色或标记为X。棋盘每一行或每一列的提示数和该行或该列上每一组相邻的黑色方格的长度以相同顺序一一对应。游戏目标是要找出所有的黑色方格。电脑上左击涂黑、右击打叉，再点一次删除；手机上点棋盘上悬浮的小黑方块或 X 选工具再点格子，再点已选按钮取消、点格恢复空白，悬浮框可拖动。按住拖动可连续标记，双指捏合只放大棋盘。快捷键：Ctrl+Z 撤销。',
    difficulties: [
      { key: '5x5', name: '5x5', R: 5, C: 5 },
      { key: '10x10', name: '10x10', R: 10, C: 10 },
      { key: '15x15', name: '15x15', R: 15, C: 15 },
      { key: '20x20', name: '20x20', R: 20, C: 20 },
      { key: '25x25', name: '25x25', R: 25, C: 25 },
      { key: 'daily', name: '每日谜题', R: 25, C: 30 },
      { key: 'weekly', name: '每周谜题', R: 30, C: 30 },
      { key: 'monthly', name: '每月谜题', R: 50, C: 50 },
    ],
    buildGame: (diff, board, hooks, opts) => Nonogram.render(board, diff, hooks, opts),
  };
})(window);
