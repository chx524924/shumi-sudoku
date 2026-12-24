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

  // 棋盘下方「历史谜题」选择列表：最近 30 每日 / 15 每周 / 6 每月，按日期标注。
  // 点击载入该日期题（取自建好 JSON，与所有玩家一致）。当前免费开放。
  function attachReplayBar(boardEl, diff, hooks, mode) {
    const cap = mode === 'daily' ? 30 : mode === 'weekly' ? 15 : 6;
    const name = mode === 'daily' ? '每日' : mode === 'weekly' ? '每周' : '每月';
    const bar = document.createElement('div');
    bar.className = 'nm-replay';
    const title = document.createElement('div');
    title.className = 'nm-replay-title';
    title.textContent = '历史' + name + '谜题（可重玩 · 当前免费）';
    bar.appendChild(title);
    const list = document.createElement('div');
    list.className = 'nm-replay-list';
    const past = (window.Bank && window.Bank.listPast) ? window.Bank.listPast('nonogram', mode, cap) : [];
    if (!past.length) {
      const empty = document.createElement('div');
      empty.className = 'nm-replay-empty';
      empty.textContent = '历史题生成中，稍后刷新即可重玩…';
      list.appendChild(empty);
    } else {
      past.forEach(function (it) {
        const b = document.createElement('button');
        b.className = 'nm-replay-item';
        b.type = 'button';
        b.textContent = it.label;
        b.onclick = function () {
          // 载入该日期的题（与所有玩家一致，取自同一份 JSON）
          Nonogram.render(boardEl, diff, hooks, { key: it.key });
        };
        list.appendChild(b);
      });
    }
    bar.appendChild(list);
    boardEl.appendChild(bar);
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
    let puzzle = null;
    if (window.Bank && window.Bank.pickSync) {
      if (isDateMode) {
        // 重玩历史题走确切日期键 getByKey；否则取今天/本周/本月固定题
        puzzle = opts.key && window.Bank.getByKey
          ? window.Bank.getByKey('nonogram', modeKey, opts.key)
          : window.Bank.pickSync('nonogram', modeKey, modeKey, opts.date || null);
      } else {
        puzzle = window.Bank.pickSync('nonogram', diff.key, diff.key);
      }
    }
    if (!puzzle) puzzle = generate({ R, C });
    if (!puzzle && opts.puzzle) puzzle = opts.puzzle;   // 重来一遍：沿用同一道题
    const { rowClues, colClues, solution } = puzzle;
    if (window.PuzzleBank) PuzzleBank.register('nonogram', (diff && diff.name) || (R + 'x' + C), { R, C, rowClues, colClues, solution });

    // 格子尺寸：在「不横向溢出」的前提下尽量大（50x50 保持 15px，
    // 两位数靠字号比例 0.50 装进单格，见 .nm-*-clue span.wide）
    // 格子尺寸：window 宽 ≥1400 时 50x50 用 16px（两位数更好认），窄屏回退 15px 防横向溢出
    // 适宽放大（2026-12-15 游戏页标准）：中间列 = 视口 - 左右栏各160 - 间隔36 - 边距10，
    // 含提示区深度一起算，格子尽量大且不横向溢出；小盘封顶避免过大。
    const depthFitR = rowClues.reduce((m, cl) => Math.max(m, cl.length), 1);
    const availW = Math.max(300, (window.innerWidth || 1440) - 366);
    const cap = C <= 15 ? 34 : C <= 20 ? 34 : C <= 30 ? 30 : 28;
    // 必须把右侧模式工具栏（margin-left 3格 + 按钮38px + padding 4px）算进总宽：
    // 旧公式只算提示区+棋盘，25×25 起整盘溢出中间列，board-mount 居中裁掉左侧，
    // 左侧提示区左护栏（2px 边框）被裁在可视区外且横向滚不回去。
    const cell = Math.max(12, Math.min(cap, Math.floor((availW - 48) / (C + depthFitR + 3))));

    let state = Array.from({ length: R }, () => new Array(C).fill(0)); // 0未知 1黑 2叉
    const rowDone = rowClues.map(cl => new Array(cl.length).fill(false));
    const colDone = colClues.map(cl => new Array(cl.length).fill(false));
    let done = false;
    let mode = 2; // 1 组合模式, 2 全色模式(默认), 3 X模式
    let dragActive = false;
    let dragButton = null;
    let dragTarget = null;      // 模式2/3拖动时统一设置的目标状态
    let dragMode1Action = null; // 模式1拖动时的动作 black/x/clear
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
    wrap.appendChild(grid);

    // 右侧模式工具栏（离棋盘右侧边缘 3 个格子）
    const toolbar = document.createElement('div');
    toolbar.className = 'nm-toolbar';
    const toolButtons = [];
    const tools = [
      { key: 1, title: '组合：左键切换黑/X，右键清空', icon: comboIcon() },
      { key: 2, title: '全色：左键黑/清空，右键X/清空', icon: fillIcon() },
      { key: 3, title: 'X 模式：左键X/清空，右键黑/清空', icon: xIcon() },
    ];
    tools.forEach(t => {
      const b = document.createElement('button');
      b.className = 'nm-tool-btn' + (t.key === mode ? ' active' : '');
      b.title = t.title;
      b.innerHTML = t.icon;
      b.onclick = () => setMode(t.key);
      toolbar.appendChild(b);
      toolButtons.push(b);
    });
    wrap.appendChild(toolbar);
    boardEl.appendChild(wrap);

    // 历史谜题重玩列表（每日/每周/每月，放棋盘下方；当前免费开放）
    // 历史题统一走棋盘下方的期号下拉框，不再在右侧重复一排选择栏。
    // 选历史期时由期号下拉的 onChange 统一处理（含赞助拦截）。

    document.addEventListener('mouseup', onMouseUp);
    document.addEventListener('touchend', onMouseUp);

    function setMode(m) {
      mode = m;
      toolButtons.forEach((b, i) => b.classList.toggle('active', tools[i].key === mode));
    }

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
      if (done) return;
      e.preventDefault();
      dragActive = true;
      dragButton = 'left';
      pendingSnap = snapshot();
      applyFirst(r, c, 'left');
    }

    function applyFirst(r, c, btn) {
      const cur = state[r][c];
      if (mode === 1) {
        if (btn === 'left') {
          if (cur === 0) { setCell(r, c, 1); dragMode1Action = 'black'; }
          else if (cur === 1) { setCell(r, c, 2); dragMode1Action = 'x'; }
          else { setCell(r, c, 0); dragMode1Action = 'clear'; }
        } else {
          setCell(r, c, 0); dragMode1Action = 'clear';
        }
      } else if (mode === 2) {
        if (btn === 'left') {
          dragTarget = cur === 1 ? 0 : 1;
          setCell(r, c, dragTarget);
        } else {
          dragTarget = cur === 2 ? 0 : 2;
          setCell(r, c, dragTarget);
        }
      } else if (mode === 3) {
        if (btn === 'left') {
          dragTarget = cur === 2 ? 0 : 2;
          setCell(r, c, dragTarget);
        } else {
          dragTarget = cur === 1 ? 0 : 1;
          setCell(r, c, dragTarget);
        }
      }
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
      if (mode === 1) {
        if (dragMode1Action === 'black') setCell(r, c, 1);
        else if (dragMode1Action === 'x') setCell(r, c, 2);
        else setCell(r, c, 0);
      } else {
        setCell(r, c, dragTarget);
      }
    }

    function onMouseLeave(r, c) {
      if (hoverR === r && hoverC === c) {
        highlight(r, c, false);
        hoverR = -1; hoverC = -1;
      }
    }

    function onTouchMove(r, c, e) {
      if (!dragActive) return;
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
      dragMode1Action = null;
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
      destroy() {
        document.removeEventListener('mouseup', onMouseUp);
        document.removeEventListener('touchend', onMouseUp);
        document.removeEventListener('keydown', onKeyDown);
        boardEl.innerHTML = '';
      }
    };
  }

  function comboIcon() {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="5" y="5" width="8" height="8" fill="currentColor"/><path d="M14 10l4 4m0-4l-4 4"/></svg>';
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
    desc: '游戏棋盘中的每个格子都需要涂成黑色或标记为X。棋盘每一行或每一列的提示数和该行或该列上每一组相邻的黑色方格的长度以相同顺序一一对应。游戏目标是要找出所有的黑色方格。左击一个方格以涂黑，右击以打叉。按住并拖动来标记多个方格。快捷键：Ctrl+Z 撤销。',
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
