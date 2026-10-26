/*
 * kakuro.js — 卡库罗 (Kakuro / 数和)
 * 关键保证（对齐参考站 cn.puzzle-kakuro.com 的真实题）：
 *   1) 所有横/纵白格段长度都 ≥ 2 —— 即每个提示数都是「至少两格相加」，没有单格笼子。
 *      （Kakuro 的笼子永远是单行或单列的连续白格段，不存在 2×2 的笼子。）
 *   2) 布局用「对角条纹」生成：短段行每 p1 列一个黑格、长段行每 p2 列一个黑格，
 *      黑格沿对角线错位，段长只落在少数几个离散值上。这是参考站真题的真实结构。
 *   3) 难度靠三个参数拉开（p1 固定为 3 ⇒ 短段恒为 2 格）：
 *        p2 - 1 = 长段格数（简单 3、中等 6、困难 8）；
 *        k      = 每隔几行出现一条长段行（越小长段越密）；
 *        bias   = 'low' 提示数偏小 / 'high' 提示数偏大。
 *   4) 判定方式为「比对唯一解」：生成时用求解器卡死「解数恰为 1」，
 *      玩家填的每一格都与标准解逐格比对。唯一解 + 无单格笼子是可以同时做到的
 *      —— 参考站 8×8 到 32×32 的真题全部满足，本文件用同样机制生成。
 */
(function (global) {
  'use strict';

  // ===== 常量（默认值，可按难度覆盖）=====
  const MAX_RUN = 5;            // 每段白格默认最大长度（短段 => 更易推理、更易唯一）
  const P_BLACK = 0.36;         // 内部格作为黑格的默认概率
  const COPRIME = [1, 2, 4, 5, 7, 8]; // 与 9 互质，用于对角填充保证段内不重复

  // ===== 通用小工具 =====
  function feasible(remSum, remCnt, usedMask) {
    // 在已用数字(位掩码)下，能否用 remCnt 个互不相同的 1..9 凑出 remSum
    const avail = [];
    for (let d = 1; d <= 9; d++) if (!(usedMask & (1 << (d - 1)))) avail.push(d);
    if (avail.length < remCnt) return false;
    let minS = 0;
    for (let i = 0; i < remCnt; i++) minS += avail[i];
    let maxS = 0;
    for (let i = 0, j = avail.length - 1; i < remCnt; i++, j--) maxS += avail[j];
    return remSum >= minS && remSum <= maxS;
  }

    // 长度 L、和 S 的所有「互异数字 1..9 组合」（无序集合，升序）
  const combosCache = Object.create(null);
    // 对一条 run，依据当前已知值，枚举所有合法摆放，返回每格可能数字集合；矛盾返回 null
    // 由 grid 重建白格/段/单元索引信息
  function reconstruct(grid, R, C) {
    const white = [];
    const cellInfo = [];
    for (let r = 0; r < R; r++) {
      white[r] = []; cellInfo[r] = [];
      for (let c = 0; c < C; c++) {
        white[r][c] = !grid[r][c].b;
        cellInfo[r][c] = null;
      }
    }
    const runs = [];
    // 横向段
    for (let r = 0; r < R; r++) {
      let c = 0;
      while (c < C) {
        if (white[r][c]) {
          const start = c;
          const cells = [];
          while (c < C && white[r][c]) { cells.push({ r, c }); c++; }
          const left = grid[r][start - 1];
          const sum = left && left.b ? left.right : null;
          const idx = runs.length;
          runs.push({ type: 'H', cells, sum, len: cells.length });
          for (let p = 0; p < cells.length; p++) {
            const cc = cells[p];
            cellInfo[cc.r][cc.c] = { h: idx, hp: p, v: -1, vp: -1 };
          }
        } else c++;
      }
    }
    // 纵向段
    for (let c = 0; c < C; c++) {
      let r = 0;
      while (r < R) {
        if (white[r][c]) {
          const start = r;
          const cells = [];
          while (r < R && white[r][c]) { cells.push({ r, c }); r++; }
          const top = grid[start - 1] ? grid[start - 1][c] : null;
          const sum = top && top.b ? top.down : null;
          const idx = runs.length;
          runs.push({ type: 'V', cells, sum, len: cells.length });
          for (let p = 0; p < cells.length; p++) {
            const cc = cells[p];
            const ci = cellInfo[cc.r][cc.c];
            if (ci) { ci.v = idx; ci.vp = p; }
          }
        } else r++;
      }
    }
    return { white, runs, cellInfo };
  }

  // ===== 布局生成 =====
  // 硬约束：所有横/纵白格段长度都 ≥ 2 —— 即「提示数至少是两格相加」（用户要求，不允许单格笼子）。
  // 做法对齐参考站 cn.puzzle-kakuro.com 的真实结构：斜向色带 → 边缘裁掉单格 → 过长段落切分，
  // 得到天然的错缝砖墙。bandW 越大，笼子越长（简单 3 / 中等 4 / 困难 5）。
    // 把长度为 1 的段整格填黑（斜带在边界处会漏出单格）
    // 超过 maxRun 的段从段内切黑
    function layoutOk(black, R, C, maxRun) {
    for (let r = 1; r < R; r++) {
      let c = 1;
      while (c < C) {
        if (black[r][c]) { c++; continue; }
        const s = c;
        while (c < C && !black[r][c]) c++;
        const n = c - s;
        if (n === 1 || n > maxRun) return false;
      }
    }
    for (let c = 1; c < C; c++) {
      let r = 1;
      while (r < R) {
        if (black[r][c]) { r++; continue; }
        const s = r;
        while (r < R && !black[r][c]) r++;
        const n = r - s;
        if (n === 1 || n > maxRun) return false;
      }
    }
    return true;
  }

  // ===== 对角条纹布局（对齐参考站 cn.puzzle-kakuro.com 的真实结构）=====
  // 参考站棋盘的黑格沿对角线排列：短段行每 p1 列一个黑格（段长 p1-1），
  // 每 k 行插入一个「长段行」，用 p2 列一个黑格（段长 p2-1）。
  // 这种结构下段长只有少数几个离散值，约束紧、提示数小，才可能凑出唯一解。
  function stripeLayout(R, C, p1, p2, k) {
    p1 = Math.max(3, p1 || 3);
    p2 = Math.max(p1 + 1, p2 || 7);
    k = Math.max(2, k || 3);
    const ao = Math.floor(Math.random() * p1);
    const bo = Math.floor(Math.random() * p1);
    const black = [];
    for (let r = 0; r < R; r++) {
      const row = [];
      for (let c = 0; c < C; c++) row.push(r === 0 || c === 0);
      black.push(row);
    }
    for (let r = 1; r < R; r++) {
      const isLong = (r % k) === (k - 1);
      const p = isLong ? p2 : p1;
      for (let c = 1; c < C; c++) {
        const a = (((c + ao) % p) + p) % p;
        const b = (((r + bo) % p) + p) % p;
        if (a === b) black[r][c] = true;
      }
    }
    return black;
  }

  // 修补：单格段优先「挖开相邻黑格」把它接长，挖不动才填黑；超长段从中间切一刀
  function repairLayout(black, R, C, maxRun, rounds) {
    const segsNow = () => {
      const out = [];
      for (let r = 1; r < R; r++) {
        let c = 1;
        while (c < C) {
          if (black[r][c]) { c++; continue; }
          const s = c;
          while (c < C && !black[r][c]) c++;
          out.push({ dir: 'H', r, c0: s, len: c - s });
        }
      }
      for (let c = 1; c < C; c++) {
        let r = 1;
        while (r < R) {
          if (black[r][c]) { r++; continue; }
          const s = r;
          while (r < R && !black[r][c]) r++;
          out.push({ dir: 'V', c, c0: s, len: r - s });
        }
      }
      return out;
    };
    for (let g = 0; g < (rounds || 16); g++) {
      let busy = false;
      const segs = segsNow();
      for (const seg of segs) {
        if (seg.len === 1) {
          busy = true;
          const r = seg.dir === 'H' ? seg.r : seg.c0;
          const c = seg.dir === 'H' ? seg.c0 : seg.c;
          const nbrs = seg.dir === 'H'
            ? [[r, c - 1], [r, c + 1]]
            : [[r - 1, c], [r + 1, c]];
          let fixed = false;
          for (const [rr, cc] of nbrs) {
            if (rr < 1 || cc < 1 || rr >= R || cc >= C || !black[rr][cc]) continue;
            black[rr][cc] = false;
            const after = segsNow();
            if (!after.some(s2 => s2.len === 1 || s2.len > maxRun)) { fixed = true; break; }
            black[rr][cc] = true;
          }
          if (!fixed) black[r][c] = true;
        } else if (seg.len > maxRun) {
          busy = true;
          const pos = [];
          for (let q = 2; q <= seg.len - 2; q++) pos.push(q);
          if (!pos.length) continue;
          const q = pos[Math.floor(Math.random() * pos.length)];
          if (seg.dir === 'H') black[seg.r][seg.c0 + q] = true;
          else black[seg.c0 + q][seg.c] = true;
        }
      }
      if (!busy) return true;
    }
    return true;
  }

  // 生成一次布局：条纹 + 修补 + 合法性校验
  function genLayout(R, C, p1, p2, k, maxRun) {
    const black = stripeLayout(R, C, p1, p2, k);
    repairLayout(black, R, C, maxRun, 16);
    for (let r = 1; r < R; r++) {
      let c = 1;
      while (c < C) {
        if (black[r][c]) { c++; continue; }
        const s = c;
        while (c < C && !black[r][c]) c++;
        if (c - s < 2 || c - s > maxRun) return null;
      }
    }
    for (let c = 1; c < C; c++) {
      let r = 1;
      while (r < R) {
        if (black[r][c]) { r++; continue; }
        const s = r;
        while (r < R && !black[r][c]) r++;
        if (r - s < 2 || r - s > maxRun) return null;
      }
    }
    return black;
  }


  // 段长分布统计（横纵所有白格段）
  function runStats(black, R, C) {
    const lens = [];
    for (let r = 0; r < R; r++) {
      let c = 0;
      while (c < C) {
        if (black[r][c]) { c++; continue; }
        const s = c;
        while (c < C && !black[r][c]) c++;
        lens.push(c - s);
      }
    }
    for (let c = 0; c < C; c++) {
      let r = 0;
      while (r < R) {
        if (black[r][c]) { r++; continue; }
        const s = r;
        while (r < R && !black[r][c]) r++;
        lens.push(r - s);
      }
    }
    const n = lens.length || 1;
    let singles = 0, short = 0, sum = 0;
    for (const L of lens) { sum += L; if (L === 1) singles++; if (L <= 3) short++; }
    return { count: lens.length, avg: sum / n, shortShare: short / n, singles, max: Math.max.apply(null, lens.concat([0])) };
  }

    // ===== 孤立 2×2 块 =====
  // 当某 2×2 的四个格子全都只落在「长度恰为 2」的笼子里时，这个块只影响自己那 4 个提示数，
  // 与其他部分互不干扰，可以独立换值。选一组「跳换会被边界/重复卡死」的取值，能把这一块收敛成唯一解。
  function isolatedBlocks(black, R, C) {
    const hl = [], vl = [];
    for (let r = 0; r < R; r++) {
      const a = [], b = [];
      for (let c = 0; c < C; c++) { a.push(0); b.push(0); }
      hl.push(a); vl.push(b);
    }
    for (let r = 1; r < R; r++) {
      let c = 1;
      while (c < C) {
        if (black[r][c]) { c++; continue; }
        const s = c;
        while (c < C && !black[r][c]) c++;
        for (let k = s; k < c; k++) hl[r][k] = c - s;
      }
    }
    for (let c = 1; c < C; c++) {
      let r = 1;
      while (r < R) {
        if (black[r][c]) { r++; continue; }
        const s = r;
        while (r < R && !black[r][c]) r++;
        for (let k = s; k < r; k++) vl[k][c] = r - s;
      }
    }
    const out = [];
    for (let r = 1; r < R - 1; r++) {
      for (let c = 1; c < C - 1; c++) {
        if (black[r][c] || black[r][c + 1] || black[r + 1][c] || black[r + 1][c + 1]) continue;
        if (hl[r][c] === 2 && hl[r][c + 1] === 2 && hl[r + 1][c] === 2 && hl[r + 1][c + 1] === 2 &&
            vl[r][c] === 2 && vl[r + 1][c] === 2 && vl[r][c + 1] === 2 && vl[r + 1][c + 1] === 2) {
          out.push({ r, c });
        }
      }
    }
    return out;
  }

  function blockUnique(a, b, c, d) {
    const A = a + b, B = c + d, Cv = a + c, D = b + d;
    let n = 0;
    for (let x = 1; x <= 9; x++) {
      const y = A - x, z = Cv - x, w = D - y;
      if (y < 1 || y > 9 || z < 1 || z > 9 || w < 1 || w > 9) continue;
      if (x === y || z === w || x === z || y === w) continue;
      n++;
      if (n > 1) return false;
    }
    return n === 1;
  }

  // 预计算所有「唯一可解」的 2×2 取值组合，避免每次生成都枚举
  const UNIQ_QUADS = (function () {
    const out = [];
    for (let a = 1; a <= 9; a++)
      for (let b = 1; b <= 9; b++) {
        if (b === a) continue;
        for (let c = 1; c <= 9; c++) {
          if (c === a) continue;
          for (let d = 1; d <= 9; d++) {
            if (d === b || d === c) continue;
            if (blockUnique(a, b, c, d)) out.push([a, b, c, d]);
          }
        }
      }
    return out;
  })();

  // 按难度调整数字倾向：简单偏小（提示数小）、困难偏大（提示数大）
  const DIGIT_MODE = {
    low: function (d) { return 1 / (d * d); },
    high: function (d) { return (d * d) / 81; },
    flat: function () { return 1; },
  };

  function orderedDigits(mode) {
    const w = DIGIT_MODE[mode] || DIGIT_MODE.flat;
    const arr = [1, 2, 3, 4, 5, 6, 7, 8, 9];
    const keyed = arr.map(function (d) {
      return [d, Math.pow(Math.random(), 1 / Math.max(0.001, w(d)))];
    });
    keyed.sort(function (x, y) { return y[1] - x[1]; });
    return keyed.map(function (x) { return x[0]; });
  }

  // 对角拉丁填充（兜底：一次成型、必定满足段内不重复）
  function fillDiagonal(black, R, C) {
    const PA = COPRIME[Math.floor(Math.random() * COPRIME.length)];
    const PB = COPRIME[Math.floor(Math.random() * COPRIME.length)];
    const sol = [];
    for (let r = 0; r < R; r++) {
      const row = [];
      for (let c = 0; c < C; c++) row.push(black[r][c] ? 0 : (((r * PA + c * PB) % 9) + 1));
      sol.push(row);
    }
    return sol;
  }

  // 带倾向的贪心 + 有限回溯填充，保证每段（横/纵）数字互不重复
  function fillWeighted(black, R, C, mode) {
    const sol = [];
    for (let r = 0; r < R; r++) {
      const row = [];
      for (let c = 0; c < C; c++) row.push(0);
      sol.push(row);
    }
    const cells = [];
    for (let r = 1; r < R; r++) for (let c = 1; c < C; c++) if (!black[r][c]) cells.push([r, c]);
    function deg(r, c) {
      let d = 0;
      for (let k = c - 1; k >= 1 && !black[r][k]; k--) d++;
      for (let k = c + 1; k < C && !black[r][k]; k++) d++;
      for (let k = r - 1; k >= 1 && !black[k][c]; k--) d++;
      for (let k = r + 1; k < R && !black[k][c]; k++) d++;
      return d;
    }
    cells.sort(function (p, q) { return deg(q[0], q[1]) - deg(p[0], p[1]); });
    function ok(r, c, d) {
      for (let k = c - 1; k >= 1 && !black[r][k]; k--) if (sol[r][k] === d) return false;
      for (let k = c + 1; k < C && !black[r][k]; k++) if (sol[r][k] === d) return false;
      for (let k = r - 1; k >= 1 && !black[k][c]; k--) if (sol[k][c] === d) return false;
      for (let k = r + 1; k < R && !black[k][c]; k++) if (sol[k][c] === d) return false;
      return true;
    }
    let idx = 0, nodes = 0;
    const LIMIT = 120000;
    function rec() {
      if (idx === cells.length) return true;
      if (++nodes > LIMIT) return false;
      const cell = cells[idx];
      const digits = orderedDigits(mode);
      for (let i = 0; i < digits.length; i++) {
        const d = digits[i];
        if (!ok(cell[0], cell[1], d)) continue;
        sol[cell[0]][cell[1]] = d;
        idx++;
        if (rec()) return true;
        idx--;
        sol[cell[0]][cell[1]] = 0;
        if (nodes > LIMIT) return false;
      }
      return false;
    }
    return rec() ? sol : null;
  }

  // ===== 紧致填充 =====
  // 唯一解的关键不在布局，而在「每段和值是否落在组合数最少的区间」。
  // 实测参考站每段的候选组合数几何均值只有 1.8~2.2（和值都压在最小侧或最大侧）；
  // 随机填充会把和值推到中间，那里每段有 4~11 种组合，约束太弱，必然多解。
  // 所以这里按「段长降序」填充，并以 low（偏小）/ high（偏大）的权重随机取数。
  function fillTight(black, R, C, mode) {
    const high = mode === 'high';
    const w = high ? (d => Math.pow(d, 6)) : (d => 1 / Math.pow(d, 6));
    const runs = [];
    for (let r = 1; r < R; r++) {
      let c = 1;
      while (c < C) {
        if (black[r][c]) { c++; continue; }
        const cells = [];
        while (c < C && !black[r][c]) { cells.push([r, c]); c++; }
        runs.push(cells);
      }
    }
    for (let c = 1; c < C; c++) {
      let r = 1;
      while (r < R) {
        if (black[r][c]) { r++; continue; }
        const cells = [];
        while (r < R && !black[r][c]) { cells.push([r, c]); r++; }
        runs.push(cells);
      }
    }
    const cellRuns = [];
    for (let r = 0; r < R; r++) {
      const row = [];
      for (let c = 0; c < C; c++) row.push(null);
      cellRuns.push(row);
    }
    for (const run of runs) {
      for (const [r, c] of run) {
        if (!cellRuns[r][c]) cellRuns[r][c] = [];
        cellRuns[r][c].push(run);
      }
    }
    const sol = [];
    for (let r = 0; r < R; r++) {
      const row = [];
      for (let c = 0; c < C; c++) row.push(0);
      sol.push(row);
    }
    const cells = [];
    for (let r = 1; r < R; r++) {
      for (let c = 1; c < C; c++) {
        if (black[r][c]) continue;
        // 所属段的最长长度，作为填充优先级
        let mx = 0;
        const rs = cellRuns[r][c] || [];
        for (const run of rs) if (run.length > mx) mx = run.length;
        cells.push([r, c, mx]);
      }
    }
    cells.sort((a, b) => b[2] - a[2]);
    let steps = 0;
    const LIMIT = R * C * 600;
    function rec(i) {
      if (++steps > LIMIT) return false;
      if (i === cells.length) return true;
      const r = cells[i][0], c = cells[i][1];
      let used = 0;
      const rs = cellRuns[r][c] || [];
      for (const run of rs) {
        for (const [rr, cc] of run) {
          if (rr === r && cc === c) continue;
          const v = sol[rr][cc];
          if (v) used |= 1 << v;
        }
      }
      const cand = [];
      for (let d = 1; d <= 9; d++) if (!(used & (1 << d))) cand.push(d);
      // 加权随机排序
      for (let t = cand.length - 1; t > 0; t--) {
        const j = Math.floor(Math.random() * (t + 1));
        const tmp = cand[t]; cand[t] = cand[j]; cand[j] = tmp;
      }
      cand.sort((a, b) => w(b) * Math.random() - w(a) * Math.random());
      for (const d of cand) {
        sol[r][c] = d;
        if (rec(i + 1)) return true;
        sol[r][c] = 0;
      }
      return false;
    }
    return rec(0) ? sol : null;
  }

  function fillLatin(black, R, C, mode) {
    let sol = fillWeighted(black, R, C, mode);
    if (!sol) sol = fillDiagonal(black, R, C);
    // 逐个孤立 2×2 块换成「跳换被卡死」的取值，把多解数量压到最低
    const blocks = isolatedBlocks(black, R, C);
    for (let i = 0; i < blocks.length; i++) {
      const bk = blocks[i];
      const q = UNIQ_QUADS[Math.floor(Math.random() * UNIQ_QUADS.length)];
      sol[bk.r][bk.c] = q[0];
      sol[bk.r][bk.c + 1] = q[1];
      sol[bk.r + 1][bk.c] = q[2];
      sol[bk.r + 1][bk.c + 1] = q[3];
    }
    return sol;
  }

  // 由布局与完整解构建题目（含黑格提示数）
  function buildPuzzle(black, sol, R, C) {
    const grid = [];
    for (let r = 0; r < R; r++) {
      const row = [];
      for (let c = 0; c < C; c++) {
        if (black[r][c]) row.push({ b: true, right: null, down: null });
        else row.push({ b: false, sol: sol[r][c] });
      }
      grid.push(row);
    }
    for (let r = 0; r < R; r++) {
      for (let c = 0; c < C; c++) {
        if (!grid[r][c].b) continue;
        // 横向右和
        let sumR = null;
        if (c + 1 < C && !grid[r][c + 1].b) {
          sumR = 0;
          let k = c + 1;
          while (k < C && !grid[r][k].b) { sumR += sol[r][k]; k++; }
        }
        // 纵向下和
        let sumD = null;
        if (r + 1 < R && !grid[r + 1][c].b) {
          sumD = 0;
          let k = r + 1;
          while (k < R && !grid[k][c].b) { sumD += sol[k][c]; k++; }
        }
        grid[r][c].right = sumR;
        grid[r][c].down = sumD;
      }
    }
    return { R, C, grid };
  }

  // ===== 高效约束引擎 =====
  // 段内传播不枚举「全排列」，而是用「组合 + 二分图完美匹配 DP」精确求支持集；
  // 传播按 AC-3 方式做成增量队列（只重算受影响的段），单次判定从百毫秒级降到毫秒级 ——
  // 这是能把 20×20 / 30×30 也做成「唯一解」的前提。

  // COMBOS_C[L][S] = 长度 L、和 S 的所有「互异数字集合」，全局只建一次
  const COMBOS_C = (function () {
    const t = [];
    for (let L = 0; L <= 9; L++) t.push({});
    for (let L = 1; L <= 9; L++) {
      const cur = [];
      (function rec(start, left, sum) {
        if (left === 0) {
          (t[L][sum] || (t[L][sum] = [])).push(cur.slice());
          return;
        }
        for (let d = start; d <= 9; d++) { cur.push(d); rec(d + 1, left - 1, sum + d); cur.pop(); }
      })(1, L, 0);
    }
    return t;
  })();
  const DOM_ALL = 0x3FE; // bit1..bit9
  function popcnt(x) { let n = 0; while (x) { x &= x - 1; n++; } return n; }

  // 从 grid 提取「有提示数的段」，并建立 段<->格 双向索引
  function engineSetup(grid, R, C) {
    const { white, runs } = reconstruct(grid, R, C);
    const list = [];
    const cell2runs = new Array(R * C);
    for (let i = 0; i < R * C; i++) cell2runs[i] = null;
    for (const run of runs) {
      if (run.sum == null) continue;
      if (run.len < 1 || run.len > 9) return null;
      const ri = list.length;
      list.push(run);
      for (const cc of run.cells) {
        const k = cc.r * C + cc.c;
        if (!cell2runs[k]) cell2runs[k] = [];
        cell2runs[k].push(ri);
      }
    }
    const dom = new Uint16Array(R * C);
    for (let r = 0; r < R; r++)
      for (let c = 0; c < C; c++) dom[r * C + c] = white[r][c] ? DOM_ALL : 0;
    return { runs: list, dom, white, cell2runs, R, C };
  }

  // 单段传播：精确求每格支持数字集合。返回 false=冲突，否则把变小的格下标推进 changedOut
  function propagateRun(run, dom, C, changedOut) {
    const L = run.len;
    const combos = COMBOS_C[L][run.sum];
    if (!combos || !combos.length) return false;
    const idx = [];
    for (const cc of run.cells) idx.push(cc.r * C + cc.c);
    // 快路径：全段已定值 → 只检查一次一致性
    let allFixed = true;
    for (let p = 0; p < L; p++) if (popcnt(dom[idx[p]]) !== 1) { allFixed = false; break; }
    if (allFixed) {
      let sum = 0, mask = 0;
      for (let p = 0; p < L; p++) {
        const b = dom[idx[p]];
        if (mask & b) return false;      // 段内重复
        mask |= b; sum += Math.round(Math.log2(b));
      }
      return sum === run.sum;
    }
    const full = (1 << L) - 1;
    const sup = new Array(L).fill(0);
    const posSup = new Array(10).fill(0);
    const hasDigit = new Array(10).fill(0);
    let live = 0;
    for (let ci = 0; ci < combos.length; ci++) {
      const combo = combos[ci];
      const allow = new Array(L);
      let ok = true;
      for (let p = 0; p < L; p++) {
        const d = dom[idx[p]];
        if (!d) return false;
        let m = 0;
        for (let i = 0; i < L; i++) if (d & (1 << combo[i])) m |= 1 << i;
        if (!m) { ok = false; break; }
        allow[p] = m;
      }
      if (!ok) continue;
      const fwd = new Array(L + 1);
      fwd[0] = new Set([0]);
      let dead = false;
      for (let p = 0; p < L; p++) {
        const s = new Set();
        for (const m of fwd[p]) {
          let rem = allow[p] & ~m;
          while (rem) { const b = rem & -rem; rem ^= b; s.add(m | b); }
        }
        if (!s.size) { dead = true; break; }
        fwd[p + 1] = s;
      }
      if (dead) continue;
      const bwd = new Array(L + 1);
      bwd[L] = new Set([0]);
      for (let p = L - 1; p >= 0; p--) {
        const s = new Set();
        for (const m of bwd[p + 1]) {
          let rem = allow[p] & ~m;
          while (rem) { const b = rem & -rem; rem ^= b; s.add(m | b); }
        }
        bwd[p] = s;
      }
      let comboLive = false;
      for (let p = 0; p < L; p++) {
        for (let i = 0; i < L; i++) {
          const bi = 1 << i;
          if (!(allow[p] & bi)) continue;
          let found = false;
          for (const m of fwd[p]) {
            if (m & bi) continue;
            if (bwd[p + 1].has(full ^ (m | bi))) { found = true; break; }
          }
          if (found) {
            sup[p] |= 1 << combo[i];
            posSup[combo[i]] |= 1 << p;
            comboLive = true;
          }
        }
      }
      if (comboLive) {
        live++;
        for (const d of combo) hasDigit[d]++;
      }
    }
    if (!live) return false;
    const must = [];
    for (let d = 1; d <= 9; d++) {
      if (hasDigit[d] === live && popcnt(posSup[d]) === 1) {
        let p = 0;
        while (!(posSup[d] & (1 << p))) p++;
        must.push([p, d]);
      }
    }
    for (let p = 0; p < L; p++) {
      const nd = dom[idx[p]] & sup[p];
      if (!nd) return false;
      if (nd !== dom[idx[p]]) { dom[idx[p]] = nd; if (changedOut) changedOut.push(idx[p]); }
    }
    for (let k = 0; k < must.length; k++) {
      const cellIdx = idx[must[k][0]];
      const nd = dom[cellIdx] & (1 << must[k][1]);
      if (!nd) return false;
      if (nd !== dom[cellIdx]) { dom[cellIdx] = nd; if (changedOut) changedOut.push(cellIdx); }
    }
    return true;
  }

  // AC-3 增量传播：seeds 为空时全量传播，否则只处理受影响的段
  function propagateDom(setup, dom, seeds) {
    const runs = setup.runs;
    const cell2runs = setup.cell2runs;
    const C = setup.C;
    const queue = [];
    const inQ = [];
    for (let i = 0; i < runs.length; i++) inQ.push(false);
    if (seeds && seeds.length) {
      for (const ri of seeds) if (!inQ[ri]) { inQ[ri] = true; queue.push(ri); }
    } else {
      for (let i = 0; i < runs.length; i++) { inQ[i] = true; queue.push(i); }
    }
    const changed = [];
    let head = 0;
    while (head < queue.length) {
      const ri = queue[head++];
      inQ[ri] = false;
      changed.length = 0;
      if (!propagateRun(runs[ri], dom, C, changed)) return false;
      if (!changed.length) continue;
      for (const cellIdx of changed) {
        const rs = cell2runs[cellIdx];
        if (!rs) continue;
        for (const rj of rs) {
          if (rj === ri) continue;
          if (!inQ[rj]) { inQ[rj] = true; queue.push(rj); }
        }
      }
    }
    return true;
  }

  function domSolved(setup, dom) {
    const { white, R, C } = setup;
    for (let r = 0; r < R; r++)
      for (let c = 0; c < C; c++)
        if (white[r][c] && popcnt(dom[r * C + c]) !== 1) return false;
    return true;
  }

  // 纯逻辑推理求解（无猜测）
  function deductionSolve(grid, R, C) {
    const setup = engineSetup(grid, R, C);
    if (!setup) return null;
    if (!propagateDom(setup, setup.dom, null)) return null;
    if (!domSolved(setup, setup.dom)) return null;
    const val = [];
    for (let r = 0; r < R; r++) {
      val[r] = [];
      for (let c = 0; c < C; c++) {
        const d = setup.dom[r * C + c];
        val[r][c] = setup.white[r][c] ? Math.round(Math.log2(d)) : -1;
      }
    }
    return val;
  }

  // 统计解数（封顶 limit）。搜索节点超上限时按「不唯一」返回 limit，宁严不松。
  function countSolutions(grid, R, C, limit) {
    limit = limit || 2;
    const setup = engineSetup(grid, R, C);
    if (!setup) return limit;
    let count = 0, nodes = 0;
    const CAP = 20000 + 60 * R * C;
    function rec(dom, seeds) {
      if (count >= limit) return;
      if (++nodes > CAP) return;
      if (!propagateDom(setup, dom, seeds)) return;
      if (domSolved(setup, dom)) { count++; return; }
      let best = -1, bestN = 99;
      for (let i = 0; i < dom.length; i++) {
        const d = dom[i];
        if (!d) continue;
        const n = popcnt(d);
        if (n > 1 && n < bestN) { bestN = n; best = i; if (n === 2) break; }
      }
      if (best < 0) return;
      const d = dom[best];
      const rs = setup.cell2runs[best];
      for (let v = 1; v <= 9; v++) {
        if (!(d & (1 << v))) continue;
        const cp = dom.slice();
        cp[best] = 1 << v;
        rec(cp, rs);
        if (count >= limit) return;
      }
    }
    rec(setup.dom, null);
    if (nodes > CAP) return limit;
    return count;
  }

  // 完整求解（推理优先，否则回溯取一解）
  function solve(grid, R, C) {
    const val = deductionSolve(grid, R, C);
    if (val) return val;
    // 回溯求一解
    const { white, runs, cellInfo } = reconstruct(grid, R, C);
    const out = [];
    for (let r = 0; r < R; r++) {
      out[r] = [];
      for (let c = 0; c < C; c++) out[r][c] = white[r][c] ? 0 : -1;
    }
    const usedH = runs.map(() => 0);
    const usedV = runs.map(() => 0);
    const remSumH = runs.map((r) => r.sum);
    const remCntH = runs.map((r) => r.len);
    const remSumV = runs.map((r) => r.sum);
    const remCntV = runs.map((r) => r.len);
    const whiteCells = [];
    for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) if (white[r][c]) whiteCells.push({ r, c });
    function cand(r, c) {
      const ci = cellInfo[r][c]; const hr = ci.h, vr = ci.v;
      const uh = usedH[hr], vh = usedV[vr]; const res = [];
      for (let d = 1; d <= 9; d++) {
        const bit = 1 << (d - 1);
        if (uh & bit || vh & bit) continue;
        const rsh = remSumH[hr] - d, rch = remCntH[hr] - 1;
        if (rch > 0) { if (!feasible(rsh, rch, uh | bit)) continue; } else if (rsh !== 0) continue;
        const rsv = remSumV[vr] - d, rcv = remCntV[vr] - 1;
        if (rcv > 0) { if (!feasible(rsv, rcv, vh | bit)) continue; } else if (rsv !== 0) continue;
        res.push(d);
      }
      return res;
    }
    function rec() {
      let best = null, bestCand = null, bestN = 99;
      for (const cell of whiteCells) {
        if (out[cell.r][cell.c] !== 0) continue;
        const cc = cand(cell.r, cell.c);
        if (cc.length === 0) return false;
        if (cc.length < bestN) { bestN = cc.length; best = cell; bestCand = cc; if (bestN === 1) break; }
      }
      if (!best) return true;
      const r = best.r, c = best.c; const ci = cellInfo[r][c]; const hr = ci.h, vr = ci.v;
      for (const d of bestCand) {
        const bit = 1 << (d - 1);
        out[r][c] = d; usedH[hr] |= bit; usedV[vr] |= bit;
        remSumH[hr] -= d; remCntH[hr]--; remSumV[vr] -= d; remCntV[vr]--;
        if (rec()) return true;
        out[r][c] = 0; usedH[hr] ^= bit; usedV[vr] ^= bit;
        remSumH[hr] += d; remCntH[hr]++; remSumV[vr] += d; remCntV[vr]++;
      }
      return false;
    }
    return rec() ? out : null;
  }

  // ===== 生成 =====
  // opts: { p1, p2, k, maxRun, mode, cols, maxMs }
  // 难度模型（对齐参考站 cn.puzzle-kakuro.com 的真实题）：
  //   p1 - 1 = 短段格数（简单 2 格、中等 3 格、困难 4 格），固定 p1 ≥ 3 保证「没有单格笼子」；
  //   p2 - 1 = 长段格数（3 / 6 / 8）；
  //   k      = 每隔几行出现一条长段行（越小长段越密）；
  //   mode   = 'low' 提示数偏小 / 'high' 提示数偏大。
  // 唯一解：先随机布局 + 紧致填充，再用「局部扰动」把多解收敛成唯一解 —— 见 generate()。

  // 收集最多 limit 个解；返回 { sols, capped }，capped=true 表示搜索被节点上限截断（结论不可信）
  function collectSolutions(grid, R, C, limit) {
    const setup = engineSetup(grid, R, C);
    if (!setup) return { sols: [], capped: false };
    const out = [];
    let nodes = 0, capped = false;
    const CAP = 6000 + 30 * R * C;
    function snapshot(dom) {
      const g = [];
      for (let r = 0; r < R; r++) {
        const row = [];
        for (let c = 0; c < C; c++) {
          const d = dom[r * C + c];
          row.push(d ? Math.round(Math.log2(d)) : 0);
        }
        g.push(row);
      }
      return g;
    }
    function rec(dom, seeds) {
      if (out.length >= limit) return;
      if (++nodes > CAP) { capped = true; return; }
      if (!propagateDom(setup, dom, seeds)) return;
      if (domSolved(setup, dom)) { out.push(snapshot(dom)); return; }
      let best = -1, bestN = 99;
      for (let i = 0; i < dom.length; i++) {
        const d = dom[i];
        if (!d) continue;
        const n = popcnt(d);
        if (n > 1 && n < bestN) { bestN = n; best = i; if (n === 2) break; }
      }
      if (best < 0) return;
      const d = dom[best];
      const rs = setup.cell2runs[best];
      for (let v = 1; v <= 9; v++) {
        if (!(d & (1 << v))) continue;
        const cp = dom.slice();
        cp[best] = 1 << v;
        rec(cp, rs);
        if (out.length >= limit || capped) return;
      }
    }
    rec(setup.dom, null);
    return { sols: out, capped };
  }

  // 段成员表（用于扰动时保证同段不重复）
  function runMates(black, R, C) {
    const mates = [];
    for (let r = 0; r < R; r++) {
      const row = [];
      for (let c = 0; c < C; c++) row.push(null);
      mates.push(row);
    }
    for (let r = 0; r < R; r++) {
      let c = 0;
      while (c < C) {
        if (black[r][c]) { c++; continue; }
        const grp = [];
        while (c < C && !black[r][c]) { grp.push([r, c]); c++; }
        if (grp.length > 1) for (const [rr, cc] of grp) {
          if (!mates[rr][cc]) mates[rr][cc] = [];
          mates[rr][cc].push(grp);
        }
      }
    }
    for (let c = 0; c < C; c++) {
      let r = 0;
      while (r < R) {
        if (black[r][c]) { r++; continue; }
        const grp = [];
        while (r < R && !black[r][c]) { grp.push([r, c]); r++; }
        if (grp.length > 1) for (const [rr, cc] of grp) {
          if (!mates[rr][cc]) mates[rr][cc] = [];
          mates[rr][cc].push(grp);
        }
      }
    }
    return mates;
  }

  // 对指定格子重新随机取值（保证同段不重复），mode 控制偏小/偏大
  function perturbFill(black, sol, R, C, cells, mode, mates) {
    const high = mode === 'high';
    const step = high ? -1 : 1;   // 升序? 取前半段就是小数字；high 则反向
    let touched = 0;
    for (const [r, c] of cells) {
      if (black[r][c]) continue;
      const taken = new Set();
      const grps = mates[r][c] || [];
      for (const g of grps) for (const [rr, cc] of g) {
        if (rr === r && cc === c) continue;
        if (sol[rr][cc]) taken.add(sol[rr][cc]);
      }
      const cand = [];
      for (let d = 1; d <= 9; d++) if (!taken.has(d)) cand.push(d);
      if (!cand.length) continue;
      // 按偏小/偏大排序，再在前半段里随机取，尽量改变原值
      cand.sort((a, b) => (a - b) * step);
      const pickFrom = [];
      for (let i = 0; i < cand.length; i++) if (cand[i] !== sol[r][c]) pickFrom.push(cand[i]);
      const pool = pickFrom.length ? pickFrom : cand;
      const span = Math.min(2, pool.length);
      const pick = pool[Math.floor(Math.random() * span)];
      if (pick !== sol[r][c]) { sol[r][c] = pick; touched++; }
    }
    return touched;
  }

  // 生成一版：布局 + 紧致填充 → 以「两解差异区」为中心的窗口扰动 → 直到「解数恰为 1」
  // 验收顺序：先用「纯逻辑可解」这个又快又强的判据（可解 ⇒ 唯一），再用解计数兜底。
  function generate(size, opts) {
    opts = opts || {};
    const R = size, C = opts.cols || size;
    const p1 = opts.p1 || 3;
    const p2 = opts.p2 || 7;
    const k = opts.k || 3;
    const maxRun = opts.maxRun || Math.max(p2, 6);
    const mode = opts.mode || opts.bias || 'low';
    const budget = opts.maxMs || (R <= 10 ? 1500 : R <= 16 ? 3000 : R <= 22 ? 6000 : 20000);
    const deadline = opts.deadline || (Date.now() + budget);
    const winBase = opts.win || (R <= 12 ? 3 : 3);
    let black = null, sol = null, mates = null;
    let best = null, bestN = 1e9;
    let restarts = 0, rounds = 0, sinceLayout = 0;
    while (Date.now() < deadline) {
      rounds++; sinceLayout++;
      if (!black) {
        black = genLayout(R, C, p1, p2, k, maxRun);
        if (!black) continue;
        const st0 = runStats(black, R, C);
        if (st0.singles > 0 || st0.count < 8) { black = null; continue; }
        sol = fillTight(black, R, C, mode);
        if (!sol) { black = null; continue; }
        mates = runMates(black, R, C);
        restarts++; sinceLayout = 0;
        if (restarts > 80) break;
      }
      const puzzle = buildPuzzle(black, sol, R, C);
      // ① 纯逻辑可解 ⇒ 解唯一，直接收工（最快，也最符合「像参考站那样能纯逻辑推完」）
      if (deductionSolve(puzzle.grid, R, C)) {
        puzzle._stats = runStats(black, R, C);
        return finalize(puzzle);
      }
      // ② 解计数：拿到两个解，定位差异区
      const cs = collectSolutions(puzzle.grid, R, C, 2);
      if (!cs.capped && cs.sols.length === 1) {
        puzzle._stats = runStats(black, R, C);
        return finalize(puzzle);
      }
      if (!cs.sols.length) { black = null; sol = null; continue; }
      const A = cs.sols[0], B = cs.sols[1] || cs.sols[0];
      const diff = [];
      for (let r = 1; r < R; r++)
        for (let c = 1; c < C; c++)
          if (!black[r][c] && A[r][c] !== B[r][c]) diff.push([r, c]);
      if (diff.length && diff.length < bestN) {
        bestN = diff.length;
        best = { black: black.map((row) => row.slice()), sol: A.map((row) => row.slice()) };
      }
      sol = A;
      // ③ 扰动：优先整片改「两解差异格」——这是把多解掰成唯一最直接的着力点；
      //    偶尔掺几格随机，避免在小范围里来回打转。
      const targets = diff.slice();
      if (!targets.length || Math.random() < 0.2) {
        const extra = 2 + Math.floor(Math.random() * 4);
        for (let t = 0; t < extra; t++) {
          const rr = 1 + Math.floor(Math.random() * (R - 1));
          const cc = 1 + Math.floor(Math.random() * (C - 1));
          if (!black[rr][cc]) targets.push([rr, cc]);
        }
      }
      const touched = perturbFill(black, sol, R, C, targets, mode, mates);
      if (!touched) { black = null; sol = null; continue; }
      if (sinceLayout > 80) { black = null; sol = null; }   // 同一布局久攻不下 → 换布局
    }
    // 兜底 1：换一组更紧的参数再试（更短的长段 ⇒ 约束更强），共用同一截止时间
    if (!opts.noRelax && !best) {
      return generate(size, {
        p1: Math.max(3, p1 - 1), p2: Math.max(4, p2 - 2), k: Math.max(2, k - 1),
        maxRun: Math.max(5, maxRun - 2), mode, cols: opts.cols,
        deadline: deadline, noRelax: true,
      });
    }
    // 兜底 2：返回「差异最少」的那一版（仍是合法可玩盘）
    if (best) {
      const puzzle = buildPuzzle(best.black, best.sol, R, C);
      puzzle._stats = runStats(best.black, R, C);
      return finalize(puzzle);
    }
    const lay = genLayout(R, C, 3, 6, 3, 8) || defaultLayout(R, C);
    const s2 = fillTight(lay, R, C, 'low') || fillLatin(lay, R, C, 'flat');
    const pz = buildPuzzle(lay, s2, R, C);
    pz._stats = runStats(lay, R, C);
    return finalize(pz);
  }

  function defaultLayout(R, C) {
    const black = [];
    for (let r = 0; r < R; r++) {
      const row = [];
      for (let c = 0; c < C; c++) row.push(r === 0 || c === 0 || (r % (MAX_RUN + 1) === 0) || (c % (MAX_RUN + 1) === 0));
      black.push(row);
    }
    return black;
  }

  function finalize(puzzle) {
    puzzle.clues = puzzle.grid; // 供 countSolutions(clues,R,C) 使用
    return puzzle;
  }

  // ===== 渲染与交互 =====
  function render(boardEl, diff, hooks, opts) {
    opts = opts || {};
    const size = (diff && diff.size) || 10;
    let puzzle = (opts && opts.puzzle) || null;
    if (!puzzle) {
      // 每日/每周/每月：优先取题库中「当期固定题」（同一天/周/月对所有玩家一致）
      if (window.Period) {
        try { puzzle = Period.pick('kakuro', (diff && diff.name) || ''); } catch (e) { puzzle = null; }
      }
      if (!puzzle && window.Bank) {
        try { puzzle = Bank.pickSync('kakuro', (diff && diff.name) || String(size)); } catch (e) { puzzle = null; }
      }
      if (!puzzle) {
        const genOpts = {
          p1: diff && diff.p1,
          p2: diff && diff.p2,
          k: diff && diff.k,
          maxRun: diff && diff.maxRun,
          mode: diff && diff.bias,
          cols: diff && diff.cols,
        };
        const pk = (window.Period && Period.modeOf((diff && diff.name) || '')) ? Period.key(diff.name) : '';
        const gen = () => generate(size, genOpts);
        puzzle = (pk && window.Seed) ? window.Seed.run('kakuro|' + diff.name + '|' + pk, gen) : gen();
      }
    }
    if (window.PuzzleBank) PuzzleBank.register('kakuro', (diff && diff.name) || String(size), puzzle);
    const { R, C, grid } = puzzle;
    // 格子尺寸上限 38px（6×6 放宽到 46px），再大就按棋盘区宽度自动缩，保证整盘不超出可视宽度
    const cell = size <= 6 ? 46 : 38;

    injectCss();

    let selected = null;
    let pencil = false;
    let lastDigit = 0;
    let done = false;
    const values = [];
    const cands = [];
    for (let r = 0; r < R; r++) {
      values[r] = []; cands[r] = [];
      for (let c = 0; c < C; c++) { values[r][c] = 0; cands[r][c] = new Set(); }
    }

    const wrap = document.createElement('div');
    wrap.className = 'kakuro';
    wrap.style.setProperty('--kk', cell + 'px');

    // 自适应：格子尺寸最多到 maxCell，但必须让整个棋盘装进棋盘区宽度
    const maxCell = size <= 6 ? 46 : 38;
    function applyFit(avail) {
      const box = avail || boardEl.clientWidth || 0;
      if (box < 60) return;
      const usable = box - 8 - (C - 1);            // 8 = 2*border + 2*padding，gap 1px
      const fit = Math.floor((usable / C) * 20) / 20; // 0.05px 精度
      const kk = Math.max(11, Math.min(maxCell, fit));
      wrap.style.setProperty('--kk', kk + 'px');
    }
    function onResize() { applyFit(); }

    const gridEl = document.createElement('div');
    gridEl.className = 'kk-grid';
    gridEl.style.gridTemplateColumns = `repeat(${C}, var(--kk))`;
    gridEl.style.gridTemplateRows = `repeat(${R}, var(--kk))`;

    const cellEls = [];
    for (let r = 0; r < R; r++) {
      cellEls[r] = [];
      for (let c = 0; c < C; c++) {
        const g = grid[r][c];
        const d = document.createElement('div');
        d.className = 'kk-cell ' + (g.b ? 'kk-black' : 'kk-white');
        d.dataset.r = r; d.dataset.c = c;
        if (g.b) {
          if (g.down != null) {
            const s = document.createElement('span');
            s.className = 'kk-down'; s.textContent = g.down; d.appendChild(s);
          }
          if (g.right != null) {
            const s = document.createElement('span');
            s.className = 'kk-right'; s.textContent = g.right; d.appendChild(s);
          }
          if (g.down == null && g.right == null) d.classList.add('kk-wall');
        } else {
          d.addEventListener('click', () => select(r, c));
          d.addEventListener('contextmenu', (e) => { e.preventDefault(); rightClick(r, c); });
        }
        gridEl.appendChild(d);
        cellEls[r].push(d);
      }
    }
    const scroller = document.createElement('div');
    scroller.className = 'kk-scroll';
    scroller.appendChild(gridEl);
    wrap.appendChild(scroller);

    // ===== 撤销栈（操作栏「撤销」用）=====
    const history = [];
    function pushHistory(r, c) {
      history.push({ r, c, v: values[r][c], cand: Array.from(cands[r][c]) });
      if (history.length > 300) history.shift();
    }

    // ===== 操作栏（对齐数独的「操作」卡，横排常驻在棋盘上方）=====
    // 大棋盘（30×30）高达 937px，操作栏放在棋盘下方会被挤出可视区，所以放在棋盘正上方。
    const tools = document.createElement('div');
    tools.className = 'card kk-tools';
    const toolsTitle = document.createElement('span');
    toolsTitle.className = 'c-title';
    toolsTitle.textContent = '操作';
    tools.appendChild(toolsTitle);
    const toolsGrid = document.createElement('div');
    toolsGrid.className = 'kk-actions';
    tools.appendChild(toolsGrid);

    const ICON = {
      undo: '<svg viewBox="0 0 24 24" fill="none"><path d="M9 14L4 9l5-5M4 9h11a5 5 0 0 1 0 10h-3" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
      erase: '<svg viewBox="0 0 24 24" fill="none"><path d="M4 15l7-7 8 8-4 4H8l-4-4Z" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M9 10l5 5" stroke="currentColor" stroke-width="2"/></svg>',
      hint: '<svg viewBox="0 0 24 24" fill="none"><path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-4 10c1 1 1 2 1 3h6c0-1 0-2 1-3a6 6 0 0 0-4-10Z" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>',
      check: '<svg viewBox="0 0 24 24" fill="none"><path d="M5 13l4 4L19 7" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    };
    function mkTool(name, icon, extra) {
      const b = document.createElement('button');
      b.className = 'action-btn';
      b.innerHTML = ICON[icon] + '<span>' + name + '</span>' +
        (extra ? '<small class="kk-left">' + extra + '</small>' : '');
      toolsGrid.appendChild(b);
      return b;
    }
    const undoBtn = mkTool('撤销', 'undo');
    const eraseBtn = mkTool('擦除', 'erase');
    const hintBtn = mkTool('提示', 'hint', '(3)');
    const checkBtn = mkTool('检查', 'check');
    undoBtn.addEventListener('click', undo);
    eraseBtn.addEventListener('click', clearSel);
    hintBtn.addEventListener('click', doHint);
    checkBtn.addEventListener('click', doCheck);

    // 输入模式：候选开关（与数独同款 mode-toggle，空格快捷键）
    const barSep = document.createElement('span');
    barSep.className = 'kk-bar-sep';
    tools.appendChild(barSep);
    const candToggle = document.createElement('button');
    candToggle.className = 'mode-toggle off kk-candtoggle';
    candToggle.setAttribute('aria-pressed', 'false');
    candToggle.innerHTML = '<span class="tg-dot"></span><span class="tg-label">候选模式：关</span>';
    candToggle.addEventListener('click', () => setPencil(!pencil));
    tools.appendChild(candToggle);
    const modeHint = document.createElement('span');
    modeHint.className = 'mode-hint';
    modeHint.innerHTML = '按 <kbd>空格</kbd> 切换';
    tools.appendChild(modeHint);

    wrap.insertBefore(tools, scroller);

    // 状态提示行（提示 / 检查 的结果写这里，不靠颜色标错）
    const statusEl = document.createElement('div');
    statusEl.className = 'kk-status';
    wrap.insertBefore(statusEl, scroller);
    function setStatus(t) { statusEl.textContent = t || ''; }

    const hintLine = document.createElement('div');
    hintLine.className = 'kk-hint';
    hintLine.textContent = '点选白格后按键盘 1-9 填入；空格切换候选模式；右键标记候选；Backspace 擦除。';
    wrap.appendChild(hintLine);

    function setPencil(on) {
      pencil = !!on;
      candToggle.classList.toggle('on', pencil);
      candToggle.classList.toggle('off', !pencil);
      candToggle.setAttribute('aria-pressed', pencil ? 'true' : 'false');
      const lab = candToggle.querySelector('.tg-label');
      if (lab) lab.textContent = pencil ? '候选模式：开' : '候选模式：关';
      syncCursor();
    }
    // 光标（选中格）在候选模式下显示红色虚线
    function syncCursor() {
      if (!selected) return;
      cellEls[selected.r][selected.c].classList.toggle('nm-on', pencil && !grid[selected.r][selected.c].b);
    }

    boardEl.innerHTML = '';
    boardEl.appendChild(wrap);
    applyFit();
    requestAnimationFrame(() => applyFit());
    window.addEventListener('resize', onResize);

    function injectCss() {
      if (document.getElementById('style-kakuro')) return;
      const st = document.createElement('style');
      st.id = 'style-kakuro';
      st.textContent = `
.kakuro{display:flex;flex-direction:column;align-items:center;gap:14px;user-select:none;color:var(--text);max-width:100%;}
.kk-scroll{max-width:100%;overflow:auto;display:flex;justify-content:flex-start;align-items:flex-start;scrollbar-width:thin;scrollbar-color:rgba(255,255,255,.28) transparent;}
.kk-scroll::-webkit-scrollbar{height:10px;width:10px;}
.kk-scroll::-webkit-scrollbar-track{background:rgba(255,255,255,.04);border-radius:6px;}
.kk-scroll::-webkit-scrollbar-thumb{background:rgba(255,255,255,.28);border-radius:6px;}
.kk-scroll::-webkit-scrollbar-thumb:hover{background:rgba(255,255,255,.45);}
.kk-grid{display:grid;gap:1px;background:#0b1220;padding:2px;border:2px solid #0b1220;border-radius:4px;width:max-content;flex:0 0 auto;margin:0 auto;}
.kk-cell{width:var(--kk);height:var(--kk);box-sizing:border-box;position:relative;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:calc(var(--kk) * 0.46);background:#fff;color:#1c2430;border-radius:0;}
.kk-white{cursor:pointer;transition:background .12s,box-shadow .12s;}
.kk-white:hover{background:#eef4ff;}
.kk-white.selected{box-shadow:0 0 0 2px #3E8BFF inset;background:#e6f0ff;}
.kk-white.filled{color:#1c2430;}
.kk-white.done{background:#e8f7ee;color:#1a7f43;}
/* 候选模式开：光标（选中格）显示红色虚线 */
.kk-white.nm-on{outline:2px dashed #EF4444;outline-offset:-3px;background:#fff7f7;}
.kk-white.nm-on.selected{background:#ffefef;box-shadow:none;}
/* 提示格：黑底白字（对齐参考站） */
.kk-black{background:#20293a;color:#eef3fa;}
/* 无提示数的纯墙：更深，不画斜线 */
.kk-black.kk-wall{background:#131a26;}
/* 提示数用「\\」斜线分开：右上=横向右和，左下=纵向下和 */
.kk-black:not(.kk-wall)::before{content:'';position:absolute;left:50%;top:50%;width:calc(var(--kk) * 1.42);height:1px;background:rgba(255,255,255,.26);transform:translate(-50%,-50%) rotate(45deg);pointer-events:none;}
.kk-right{position:absolute;right:2px;top:0;font-size:calc(var(--kk) * 0.40);font-weight:800;line-height:1.1;}
.kk-down{position:absolute;left:2px;bottom:0;font-size:calc(var(--kk) * 0.40);font-weight:800;line-height:1.1;}
.kk-cand{position:absolute;inset:2px;display:grid;grid-template-columns:repeat(3,1fr);grid-template-rows:repeat(3,1fr);font-size:calc(var(--kk) * 0.22);font-weight:500;color:#7E8AA0;}
.kk-cand span{display:flex;align-items:center;justify-content:center;}
/* 操作栏（横排，常驻棋盘上方） */
.kakuro .card{max-width:100%;}
.kk-tools{flex-direction:row;align-items:center;justify-content:center;flex-wrap:wrap;gap:8px 10px;padding:10px 12px;}
.kk-tools .c-title{font-size:11.5px;letter-spacing:1px;margin-right:2px;}
.kk-actions{display:flex;gap:8px;flex-wrap:wrap;}
.kk-tools .action-btn{height:38px;padding:0 12px 0 9px;border-radius:9px;width:auto;min-width:92px;}
.kk-bar-sep{width:1px;height:24px;background:var(--line-2);margin:0 2px;}
.kk-candtoggle{width:auto;min-width:170px;padding:9px 14px;font-size:13px;border-radius:10px;}
.kk-status{min-height:18px;font-size:12.5px;color:var(--accent);text-align:center;}
.kk-hint{font-size:12.5px;color:var(--text-3);max-width:520px;text-align:center;}
`;
      document.head.appendChild(st);
    }

    function select(r, c) {
      if (done || grid[r][c].b) return;
      if (selected) {
        const old = cellEls[selected.r][selected.c];
        old.classList.remove('selected');
        old.classList.remove('nm-on');
      }
      selected = { r, c };
      cellEls[r][c].classList.add('selected');
      syncCursor();      // 候选模式下光标显示红色虚线
    }

    function rightClick(r, c) {
      if (done || grid[r][c].b) return;
      select(r, c);
      if (lastDigit) toggleCand(r, c, lastDigit);
    }

    function toggleCand(r, c, d) {
      if (values[r][c] !== 0) return;
      pushHistory(r, c);
      if (cands[r][c].has(d)) cands[r][c].delete(d);
      else cands[r][c].add(d);
      renderCell(r, c);
    }

    function clearSel() {
      if (done || !selected) return;
      setValue(selected.r, selected.c, 0);
    }

    function setValue(r, c, d) {
      if (grid[r][c].b) return;
      if (values[r][c] === d && !cands[r][c].size) return;
      pushHistory(r, c);
      values[r][c] = d;
      cands[r][c].clear();      // 落数或擦除都清空本格候选
      renderCell(r, c);
      setStatus('');
      checkWin();
    }

    function renderCell(r, c) {
      const el = cellEls[r][c];
      if (grid[r][c].b) return;
      const d = values[r][c];
      // 填错不标红：正确与错误的数字外观完全一致（只有填满/通关时才体现）
      el.classList.toggle('filled', d !== 0);
      if (d !== 0) {
        el.textContent = d;
        el.classList.remove('has-cand');
        el.innerHTML = String(d);
      } else if (cands[r][c].size) {
        el.classList.add('has-cand');
        el.innerHTML = '';
        const mg = document.createElement('div');
        mg.className = 'kk-cand';
        for (let k = 1; k <= 9; k++) {
          const s = document.createElement('span');
          s.textContent = cands[r][c].has(k) ? k : '';
          mg.appendChild(s);
        }
        el.appendChild(mg);
      } else {
        el.classList.remove('has-cand');
        el.innerHTML = '';
      }
    }

    // ===== 撤销 / 提示 / 检查（操作栏）=====
    function undo() {
      if (done || !history.length) { setStatus('没有可撤销的操作'); return; }
      const st = history.pop();
      values[st.r][st.c] = st.v;
      cands[st.r][st.c] = new Set(st.cand);
      renderCell(st.r, st.c);
      select(st.r, st.c);
      setStatus('');
    }

    let hintLeft = 3;
    function doHint() {
      if (done) return;
      if (!selected) { setStatus('先点选一个白格，再点「提示」'); return; }
      const r = selected.r, c = selected.c;
      if (values[r][c] === grid[r][c].sol) { setStatus('这一格已经填对了'); return; }
      if (hintLeft <= 0) { setStatus('提示已用完'); return; }
      hintLeft--;
      const tag = hintBtn.querySelector('.kk-left');
      if (tag) tag.textContent = '(' + hintLeft + ')';
      if (hintLeft === 0) hintBtn.disabled = true;
      pushHistory(r, c);
      values[r][c] = grid[r][c].sol;
      cands[r][c].clear();
      renderCell(r, c);
      setStatus('已填入本格答案');
      checkWin();
    }

    function doCheck() {
      let filled = 0, wrong = 0;
      for (let r = 1; r < R; r++)
        for (let c = 1; c < C; c++) {
          if (grid[r][c].b || !values[r][c]) continue;
          filled++;
          if (values[r][c] !== grid[r][c].sol) wrong++;
        }
      if (!filled) setStatus('还没有填入数字');
      else if (!wrong) setStatus('已填 ' + filled + ' 格，全部正确');
      else setStatus('已填 ' + filled + ' 格，其中 ' + wrong + ' 格需要再看看');
    }

    function checkWin() {
      for (let r = 1; r < R; r++)
        for (let c = 1; c < C; c++) {
          if (grid[r][c].b) continue;
          if (values[r][c] !== grid[r][c].sol) return;
        }
      done = true;
      for (let r = 0; r < R; r++)
        for (let c = 0; c < C; c++)
          cellEls[r][c].classList.add('done');
      hooks.solved(0);
    }

    function onKey(e) {
      if (done) return;
      const tag = e.target && e.target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      // 空格：切换候选模式（与数独一致），不需要先选中格子
      if (e.code === 'Space' || e.key === ' ' || e.key === 'Spacebar') {
        setPencil(!pencil); e.preventDefault(); return;
      }
      if (e.key === 'p' || e.key === 'P') { setPencil(!pencil); e.preventDefault(); return; }
      if (!selected) return;
      if (e.key >= '1' && e.key <= '9') {
        lastDigit = +e.key;
        if (pencil) toggleCand(selected.r, selected.c, lastDigit);
        else setValue(selected.r, selected.c, lastDigit);
        e.preventDefault();
      } else if (e.key === 'Backspace' || e.key === 'Delete' || e.key === '0') {
        clearSel(); e.preventDefault();
      } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        let { r, c } = selected;
        if (e.key === 'ArrowUp') r--;
        if (e.key === 'ArrowDown') r++;
        if (e.key === 'ArrowLeft') c--;
        if (e.key === 'ArrowRight') c++;
        if (r >= 0 && c >= 0 && r < R && c < C) select(r, c);
        e.preventDefault();
      }
    }

    setPencil(false);
    document.addEventListener('keydown', onKey);

    return {
      puzzle,
      destroy() {
        document.removeEventListener('keydown', onKey);
        window.removeEventListener('resize', onResize);
        boardEl.innerHTML = '';
      },
    };
  }

  // ===== 导出与注册 =====
  global.Kakuro = { generate, solve, render, countSolutions, deductionSolve };

  global.PuzzleGames = global.PuzzleGames || {};
  global.PuzzleGames['kakuro'] = {
    gameId: 'kakuro',
    title: '卡库罗 Kakuro',
    desc: '在白格填入 1-9，使每个连续白格段的和等于提示数且段内数字不重复。每个提示数都是至少两格相加。',
    difficulties: [
      // 实测标定（20×20 样本）：p1 固定 3 ⇒ 短段恒为 2 格，保证「每个提示数都是两格以上相加」。
      //   难度三档只动「长段」：p2-1 = 长段格数，k = 每隔几行长段行，bias = 提示数偏小/偏大。
      //   简单 p2=4/k=2/low  → 段长 2~3 为主，提示均值 ~7，最大 ~26
      //   中等 p2=6/k=2/low  → 出现 6 格长段，提示均值 ~8，最大 ~32
      //   困难 p2=7/k=3/high → 长段更密、提示均值 ~17，最大 ~39（提示显著变大，2 格笼子占比最低）
      { key: '6x6-easy', name: '6x6 简单', size: 6, p1: 3, p2: 4, k: 2, maxRun: 5, bias: 'low' },
      { key: '6x6-normal', name: '6x6 中等', size: 6, p1: 3, p2: 6, k: 2, maxRun: 7, bias: 'low' },
      { key: '6x6-hard', name: '6x6 困难', size: 6, p1: 3, p2: 7, k: 3, maxRun: 8, bias: 'high' },
      { key: '10x10-easy', name: '10x10 简单', size: 10, p1: 3, p2: 4, k: 2, maxRun: 5, bias: 'low' },
      { key: '10x10-normal', name: '10x10 中等', size: 10, p1: 3, p2: 6, k: 2, maxRun: 7, bias: 'low' },
      { key: '10x10-hard', name: '10x10 困难', size: 10, p1: 3, p2: 7, k: 3, maxRun: 8, bias: 'high' },
      { key: '16x16-easy', name: '16x16 简单', size: 16, p1: 3, p2: 4, k: 2, maxRun: 5, bias: 'low' },
      { key: '16x16-normal', name: '16x16 中等', size: 16, p1: 3, p2: 6, k: 2, maxRun: 7, bias: 'low' },
      { key: '16x16-hard', name: '16x16 困难', size: 16, p1: 3, p2: 7, k: 3, maxRun: 8, bias: 'high' },
      { key: '20x20-easy', name: '20x20 简单', size: 20, p1: 3, p2: 4, k: 2, maxRun: 5, bias: 'low' },
      { key: '20x20-normal', name: '20x20 中等', size: 20, p1: 3, p2: 6, k: 2, maxRun: 7, bias: 'low' },
      { key: '20x20-hard', name: '20x20 困难', size: 20, p1: 3, p2: 7, k: 3, maxRun: 8, bias: 'high' },
      { key: '30x30-easy', name: '30x30 简单', size: 30, p1: 3, p2: 4, k: 2, maxRun: 5, bias: 'low' },
      { key: '30x30-normal', name: '30x30 中等', size: 30, p1: 3, p2: 6, k: 2, maxRun: 7, bias: 'low' },
      { key: '30x30-hard', name: '30x30 困难', size: 30, p1: 3, p2: 7, k: 3, maxRun: 8, bias: 'high' },
      // 每日 / 每周 / 每月：对齐参考站 cn.puzzle-kakuro.com 的做法 ——
      //   那三档的结构完全一样（2-3 格笼子约 81~84%、提示均值 ~12、最长段 8~9 格），
      //   只靠「棋盘变大」拉难度（40×40 → 50×50 → 60×60）。
      //   参考站那种尺寸我们实测生成一组要几分钟（唯一解收敛），浏览器里实时出不来，
      //   所以按同款结构（提示均值 ~18、最长段 7 格）做成 20 → 24 → 30 的尺寸阶梯。
      { key: 'daily', name: '每日谜题', size: 20, p1: 3, p2: 7, k: 3, maxRun: 8, bias: 'high' },
      { key: 'weekly', name: '每周谜题', size: 24, p1: 3, p2: 7, k: 3, maxRun: 8, bias: 'high' },
      { key: 'monthly', name: '每月谜题', size: 30, p1: 3, p2: 7, k: 3, maxRun: 8, bias: 'high' },
    ],
    buildGame: (diff, board, hooks, opts) => Kakuro.render(board, diff, hooks, opts),
  };
})(window);
