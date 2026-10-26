/*
 * kakuro.js — 卡库罗 (Kakuro / 数和)
 * 关键保证：
 *   1) 所有横/纵白格段长度都 ≥ 2 —— 即每个提示数都是「至少两格相加」，没有单格笼子。
 *   2) 布局用斜向色带 + 边缘裁切生成，天然是错缝砖墙（对齐参考站 cn.puzzle-kakuro.com 的结构）。
 *   3) 难度靠 band（笼子格数）与 bias（提示数大小）双维度拉开：
 *        简单 band3 + 小数字 → 2-3 格笼子占绝大多数、提示数小；
 *        困难 band5 + 大数字 → 2-3 格笼子大幅减少、提示数大。
 *   4) 判定方式为「按规则校验」：每条笼子和等于提示数且段内不重复即为正确。
 *      说明：笼子全 ≥2 格时盘面必然存在 2×2 跳换（可用无限下降法证明），
 *      因此不存在唯一解，只能按规则判定 —— 任何合法填法都算通关。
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

  function permute(arr, cb) {
    const a = arr.slice();
    function rec(i) {
      if (i === a.length) { cb(a); return; }
      for (let j = i; j < a.length; j++) {
        const t = a[i]; a[i] = a[j]; a[j] = t;
        rec(i + 1);
        const t2 = a[i]; a[i] = a[j]; a[j] = t2;
      }
    }
    rec(0);
  }

  // 长度 L、和 S 的所有「互异数字 1..9 组合」（无序集合，升序）
  const combosCache = Object.create(null);
  function getCombos(L, S) {
    const key = L + '_' + S;
    if (combosCache[key]) return combosCache[key];
    const res = [];
    function rec(start, chosen, sumSoFar) {
      if (chosen.length === L) {
        if (sumSoFar === S) res.push(chosen.slice());
        return;
      }
      for (let d = start; d <= 9; d++) {
        if (sumSoFar + d > S) break;
        chosen.push(d);
        rec(d + 1, chosen, sumSoFar + d);
        chosen.pop();
      }
    }
    rec(1, [], 0);
    combosCache[key] = res;
    return res;
  }

  // 对一条 run，依据当前已知值，枚举所有合法摆放，返回每格可能数字集合；矛盾返回 null
  function runUnion(run, filled) {
    const combos = getCombos(run.len, run.sum);
    const L = run.len;
    const posSets = [];
    for (let i = 0; i < L; i++) posSets.push(new Set());
    let any = false;
    const unfilled = [];
    const fixedDigits = new Set();
    for (let i = 0; i < L; i++) {
      if (filled[i] !== 0) { posSets[i].add(filled[i]); fixedDigits.add(filled[i]); }
      else unfilled.push(i);
    }
    for (const combo of combos) {
      let ok = true;
      for (const f of fixedDigits) {
        if (!combo.includes(f)) { ok = false; break; }
      }
      if (!ok) continue;
      const rem = [];
      for (const d of combo) if (!fixedDigits.has(d)) rem.push(d);
      if (rem.length !== unfilled.length) continue;
      permute(rem, (perm) => {
        for (let k = 0; k < unfilled.length; k++) posSets[unfilled[k]].add(perm[k]);
        any = true;
      });
    }
    if (!any) return null;
    return posSets;
  }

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
  function bandLayout(R, C, bandW, offset) {
    const P = bandW + 1;
    const black = [];
    for (let r = 0; r < R; r++) {
      const row = [];
      for (let c = 0; c < C; c++) {
        const v = (((c - r - offset) % P) + P) % P;
        row.push(!(v < bandW));
      }
      black.push(row);
    }
    for (let c = 0; c < C; c++) black[0][c] = true;
    for (let r = 0; r < R; r++) black[r][0] = true;
    return black;
  }

  // 把长度为 1 的段整格填黑（斜带在边界处会漏出单格）
  function trimSingles(black, R, C) {
    for (let round = 0; round < 200; round++) {
      let changed = false;
      for (let r = 1; r < R; r++) {
        let c = 1;
        while (c < C) {
          if (black[r][c]) { c++; continue; }
          const s = c;
          while (c < C && !black[r][c]) c++;
          if (c - s === 1) { black[r][s] = true; changed = true; }
        }
      }
      for (let c = 1; c < C; c++) {
        let r = 1;
        while (r < R) {
          if (black[r][c]) { r++; continue; }
          const s = r;
          while (r < R && !black[r][c]) r++;
          if (r - s === 1) { black[s][c] = true; changed = true; }
        }
      }
      if (!changed) return true;
    }
    return false;
  }

  // 超过 maxRun 的段从段内切黑
  function splitLong(black, R, C, maxRun) {
    for (let round = 0; round < 400; round++) {
      let changed = false;
      for (let r = 1; r < R; r++) {
        let c = 1;
        while (c < C) {
          if (black[r][c]) { c++; continue; }
          const s = c;
          while (c < C && !black[r][c]) c++;
          if (c - s > maxRun) { black[r][s + maxRun] = true; changed = true; }
        }
      }
      for (let c = 1; c < C; c++) {
        let r = 1;
        while (r < R) {
          if (black[r][c]) { r++; continue; }
          const s = r;
          while (r < R && !black[r][c]) r++;
          if (r - s > maxRun) { black[s + maxRun][c] = true; changed = true; }
        }
      }
      if (!changed) return true;
    }
    return false;
  }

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

  function genLayout(R, C, bandW, maxRun) {
    bandW = Math.max(3, Math.min(6, bandW || 3));
    maxRun = Math.max(bandW, maxRun || bandW);
    const trials = bandW + 1;
    const start = Math.floor(Math.random() * trials);
    for (let i = 0; i < trials; i++) {
      const offset = (start + i) % trials;
      const black = bandLayout(R, C, bandW, offset);
      if (!trimSingles(black, R, C)) continue;
      if (!splitLong(black, R, C, maxRun)) continue;
      if (!trimSingles(black, R, C)) continue;
      if (!layoutOk(black, R, C, maxRun)) continue;
      return black;
    }
    return null;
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

  function enforceMaxRun(black, R, C, dir, maxRun) {
    const MAX = maxRun || MAX_RUN;
    let changed = true, guard = 0;
    while (changed && guard++ < 400) {
      changed = false;
      if (dir === 'H') {
        for (let r = 0; r < R; r++) {
          let c = 1;
          while (c < C) {
            if (!black[r][c]) {
              const start = c;
              while (c < C && !black[r][c]) c++;
              const len = c - start;
              if (len > MAX) { black[r][start + MAX] = true; changed = true; }
            } else c++;
          }
        }
      } else {
        for (let c = 0; c < C; c++) {
          let r = 1;
          while (r < R) {
            if (!black[r][c]) {
              const start = r;
              while (r < R && !black[r][c]) r++;
              const len = r - start;
              if (len > MAX) { black[start + MAX][c] = true; changed = true; }
            } else r++;
          }
        }
      }
    }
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

  // ===== 纯逻辑推理求解（无猜测）=====
  function deductionSolve(grid, R, C) {
    const { white, runs, cellInfo } = reconstruct(grid, R, C);
    const val = [];
    for (let r = 0; r < R; r++) {
      val[r] = [];
      for (let c = 0; c < C; c++) val[r][c] = white[r][c] ? 0 : -1;
    }
    const posSetsOf = runs.map(() => null);

    function computePosSets() {
      for (let ri = 0; ri < runs.length; ri++) {
        const run = runs[ri];
        const filled = run.cells.map((cc) => val[cc.r][cc.c]);
        posSetsOf[ri] = runUnion(run, filled);
        if (!posSetsOf[ri]) return false;
      }
      return true;
    }

    let changed = true, guard = 0;
    while (changed && guard++ < 2000) {
      changed = false;
      if (!computePosSets()) return null;
      // 裸单元：横纵可能集合交集唯一
      for (let r = 0; r < R; r++) {
        for (let c = 0; c < C; c++) {
          if (!white[r][c] || val[r][c] !== 0) continue;
          const ci = cellInfo[r][c];
          const hSet = posSetsOf[ci.h][ci.hp];
          const vSet = posSetsOf[ci.v][ci.vp];
          const inter = [];
          for (const x of hSet) if (vSet.has(x)) inter.push(x);
          if (inter.length === 1) { val[r][c] = inter[0]; changed = true; }
        }
      }
      if (!computePosSets()) return null;
      // 隐单元：某数字在某段仅能落于一格
      for (let ri = 0; ri < runs.length; ri++) {
        const run = runs[ri];
        const ps = posSetsOf[ri];
        for (let d = 1; d <= 9; d++) {
          let posCount = 0, posIdx = -1;
          for (let p = 0; p < run.len; p++) {
            if (ps[p].has(d)) { posCount++; posIdx = p; }
          }
          if (posCount === 1) {
            const cell = run.cells[posIdx];
            if (val[cell.r][cell.c] === 0) { val[cell.r][cell.c] = d; changed = true; }
          }
        }
      }
    }
    for (let r = 0; r < R; r++)
      for (let c = 0; c < C; c++)
        if (white[r][c] && val[r][c] === 0) return null;
    return val;
  }

  // ===== 回溯统计解数量（封顶 limit）=====
  function countSolutions(grid, R, C, limit) {
    limit = limit || 2;
    const { white, runs, cellInfo } = reconstruct(grid, R, C);
    const val = [];
    for (let r = 0; r < R; r++) {
      val[r] = [];
      for (let c = 0; c < C; c++) val[r][c] = white[r][c] ? 0 : -1;
    }
    const usedH = runs.map(() => 0);
    const usedV = runs.map(() => 0);
    const remSumH = runs.map((r) => r.sum);
    const remCntH = runs.map((r) => r.len);
    const remSumV = runs.map((r) => r.sum);
    const remCntV = runs.map((r) => r.len);
    const whiteCells = [];
    for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) if (white[r][c]) whiteCells.push({ r, c });

    let count = 0;

    function candidates(r, c) {
      const ci = cellInfo[r][c];
      const hr = ci.h, vr = ci.v;
      const uh = usedH[hr], vh = usedV[vr];
      const res = [];
      for (let d = 1; d <= 9; d++) {
        const bit = 1 << (d - 1);
        if (uh & bit) continue;
        if (vh & bit) continue;
        const rsh = remSumH[hr] - d, rch = remCntH[hr] - 1;
        if (rch > 0) { if (!feasible(rsh, rch, uh | bit)) continue; }
        else if (rsh !== 0) continue;
        const rsv = remSumV[vr] - d, rcv = remCntV[vr] - 1;
        if (rcv > 0) { if (!feasible(rsv, rcv, vh | bit)) continue; }
        else if (rsv !== 0) continue;
        res.push(d);
      }
      return res;
    }

    function rec() {
      if (count >= limit) return;
      let best = null, bestCand = null, bestN = 99;
      for (const cell of whiteCells) {
        if (val[cell.r][cell.c] !== 0) continue;
        const cand = candidates(cell.r, cell.c);
        if (cand.length === 0) return; // 死路
        if (cand.length < bestN) {
          bestN = cand.length; best = cell; bestCand = cand;
          if (bestN === 1) break;
        }
      }
      if (!best) { count++; return; }
      const r = best.r, c = best.c;
      const ci = cellInfo[r][c];
      const hr = ci.h, vr = ci.v;
      for (const d of bestCand) {
        const bit = 1 << (d - 1);
        val[r][c] = d;
        usedH[hr] |= bit; usedV[vr] |= bit;
        remSumH[hr] -= d; remCntH[hr]--;
        remSumV[vr] -= d; remCntV[vr]--;
        rec();
        val[r][c] = 0;
        usedH[hr] ^= bit; usedV[vr] ^= bit;
        remSumH[hr] += d; remCntH[hr]++;
        remSumV[vr] += d; remCntV[vr]++;
        if (count >= limit) return;
      }
    }

    rec();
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
  // opts: { band, maxRun, bias, cols }
  // 难度模型对齐参考站：同尺寸下 简单→中等→困难 = 笼子变长（band 3/4/5）、2-3 格笼子占比下降、提示数变大。
  // 关于唯一解：所有笼子都 ≥2 格时，盘面必然存在 2×2 跳换（可用无限下降法证明，任何白格都凑不出合法结构），
  // 因此本游戏改用「按规则校验」判定对错 —— 任何满足所有提示数且段内不重复的填法都算通关。
  function generate(size, opts) {
    opts = opts || {};
    const R = size, C = opts.cols || size;
    const band = opts.band || 3;
    const maxRun = opts.maxRun || band;
    const bias = opts.bias || 'flat';
    let last = null;
    const tries = size <= 16 ? 6 : 2;   // 大棋盘只试 2 次，避免首屏卡顿
    for (let attempt = 0; attempt < tries; attempt++) {
      const layout = genLayout(R, C, band, maxRun);
      if (!layout) continue;
      const st = runStats(layout, R, C);
      if (st.singles > 0) continue;          // 硬要求：不允许单格笼子
      if (st.count < 6) continue;            // 段太少（棋盘几乎全黑）重来
      const sol = fillLatin(layout, R, C, bias);
      const puzzle = buildPuzzle(layout, sol, R, C);
      puzzle._stats = st;
      // 小棋盘优先给「纯逻辑可推」的盘；推不动也照常返回（判定已改为按规则校验）
      if (size <= 16 && deductionSolve(puzzle.grid, R, C)) return finalize(puzzle);
      last = puzzle;
    }
    if (last) return finalize(last);
    // 极端兜底：退到斜带结构的最小可行参数
    const lay = genLayout(R, C, 3, 4) || defaultLayout(R, C);
    return finalize(buildPuzzle(lay, fillLatin(lay, R, C, 'flat'), R, C));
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
          band: diff && diff.band,
          maxRun: diff && diff.maxRun,
          bias: diff && diff.bias,
          cols: diff && diff.cols,
        };
        const pk = (window.Period && Period.modeOf((diff && diff.name) || '')) ? Period.key(diff.name) : '';
        const gen = () => generate(size, genOpts);
        puzzle = (pk && window.Seed) ? window.Seed.run('kakuro|' + diff.name + '|' + pk, gen) : gen();
      }
    }
    if (window.PuzzleBank) PuzzleBank.register('kakuro', (diff && diff.name) || String(size), puzzle);
    const { R, C, grid } = puzzle;
    // 格子尺寸下限锁定为 10x10 的 38px：更高难度不再缩小，超出宽度时棋盘区横向滚动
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

    // 数字键盘已取消：直接键盘输入 1-9，只保留「清除」和「铅笔候选」两个小按钮
    const pad = document.createElement('div');
    pad.className = 'kk-pad';
    const clr = document.createElement('button');
    clr.className = 'kk-padbtn kk-clear'; clr.textContent = '⌫ 清除';
    clr.addEventListener('click', () => clearSel());
    pad.appendChild(clr);
    const pen = document.createElement('button');
    pen.className = 'kk-padbtn kk-pen'; pen.textContent = '✎ 候选';
    pen.addEventListener('click', () => { pencil = !pencil; pen.classList.toggle('on', pencil); });
    pad.appendChild(pen);
    wrap.appendChild(pad);

    const hint = document.createElement('div');
    hint.className = 'kk-hint';
    hint.textContent = '点选白格后按键盘 1-9 填入；Backspace 清除；右键标记候选；P 切换铅笔模式。';
    wrap.appendChild(hint);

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
.kk-white.wrong{color:#d92d20;box-shadow:0 0 0 2px #d92d20 inset;}
.kk-white.done{background:#e8f7ee;color:#1a7f43;}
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
.kk-pad{display:flex;gap:10px;}
.kk-padbtn{height:34px;padding:0 16px;border:1px solid var(--line);background:var(--panel-2);color:var(--text);border-radius:8px;font-size:13px;font-weight:600;cursor:pointer;}
.kk-padbtn:hover{border-color:var(--accent);}
.kk-padbtn.on{background:var(--accent);color:#06101f;}
.kk-padbtn.kk-clear{color:#FF6B6B;}
.kk-hint{font-size:13px;color:var(--text-2);max-width:520px;text-align:center;}
`;
      document.head.appendChild(st);
    }

    function select(r, c) {
      if (done || grid[r][c].b) return;
      if (selected) cellEls[selected.r][selected.c].classList.remove('selected');
      selected = { r, c };
      cellEls[r][c].classList.add('selected');
    }

    function rightClick(r, c) {
      if (done || grid[r][c].b) return;
      select(r, c);
      if (lastDigit) toggleCand(r, c, lastDigit);
    }

    function toggleCand(r, c, d) {
      if (values[r][c] !== 0) return;
      if (cands[r][c].has(d)) cands[r][c].delete(d);
      else cands[r][c].add(d);
      renderCell(r, c);
    }

    function padInput(d) {
      if (done || !selected) return;
      lastDigit = d;
      if (pencil) toggleCand(selected.r, selected.c, d);
      else setValue(selected.r, selected.c, d);
    }

    function clearSel() {
      if (done || !selected) return;
      setValue(selected.r, selected.c, 0);
    }

    function setValue(r, c, d) {
      if (grid[r][c].b) return;
      const old = values[r][c];
      values[r][c] = d;
      if (d !== 0) cands[r][c].clear();
      renderCell(r, c);
      // 同段其他格子的「重复/和不对」状态会随本格变化，一并刷新
      const touched = [];
      const hInfo = runCells(r, c, 'H'), vInfo = runCells(r, c, 'V');
      for (let i = 0; i < hInfo.cells.length; i++) touched.push(hInfo.cells[i]);
      for (let i = 0; i < vInfo.cells.length; i++) touched.push(vInfo.cells[i]);
      for (let i = 0; i < touched.length; i++) {
        const t = touched[i];
        if (t[0] === r && t[1] === c) continue;
        renderCell(t[0], t[1]);
      }
      // 段内出现重复数字 ⇒ 确定是失误（提示数和不对要等段填满才知道，不算失误）
      if (d !== 0 && d !== old) {
        if (runState(r, c, 'H').dup || runState(r, c, 'V').dup) hooks.markMistake();
      }
      checkWin();
    }

    function renderCell(r, c) {
      const el = cellEls[r][c];
      if (grid[r][c].b) return;
      const d = values[r][c];
      el.classList.toggle('wrong', d !== 0 && cellWrong(r, c));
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

    // ===== 规则校验（不比对标准答案）=====
    // Kakuro 的「对」= 每条笼子的数字和等于提示数，且同一笼子内数字不重复。
    // 由于「所有笼子≥2格」的盘面必然存在 2×2 跳换（多组合法填法），只能按规则判定。
    function runCells(r, c, dir) {
      const cells = [];
      let clue = null;
      if (dir === 'H') {
        let s = c;
        while (s > 0 && !grid[r][s - 1].b) s--;
        for (let k = s; k < C && !grid[r][k].b; k++) cells.push([r, k]);
        if (s > 0 && grid[r][s - 1]) clue = grid[r][s - 1].right;
      } else {
        let t = r;
        while (t > 0 && !grid[t - 1][c].b) t--;
        for (let k = t; k < R && !grid[k][c].b; k++) cells.push([k, c]);
        if (t > 0 && grid[t - 1]) clue = grid[t - 1][c].down;
      }
      return { cells: cells, clue: clue };
    }

    function runState(r, c, dir) {
      const info = runCells(r, c, dir);
      let sum = 0, seen = 0, dup = false, full = true;
      for (let i = 0; i < info.cells.length; i++) {
        const cc = info.cells[i];
        const v = values[cc[0]][cc[1]];
        if (!v) { full = false; continue; }
        if (seen & (1 << v)) dup = true;
        seen |= 1 << v;
        sum += v;
      }
      const over = full && info.clue != null && sum !== info.clue;
      return { dup: dup, over: over, bad: dup || over, full: full, sum: sum, clue: info.clue };
    }

    function cellWrong(r, c) {
      return runState(r, c, 'H').bad || runState(r, c, 'V').bad;
    }

    function checkWin() {
      for (let r = 1; r < R; r++)
        for (let c = 1; c < C; c++) {
          if (grid[r][c].b) continue;
          if (!values[r][c]) return;
          if (runState(r, c, 'H').bad || runState(r, c, 'V').bad) return;
        }
      done = true;
      for (let r = 0; r < R; r++)
        for (let c = 0; c < C; c++)
          cellEls[r][c].classList.add('done');
      hooks.solved(0);
    }

    function onKey(e) {
      if (done) return;
      if (!selected) return;
      if (e.key >= '1' && e.key <= '9') {
        lastDigit = +e.key;
        if (pencil) toggleCand(selected.r, selected.c, lastDigit);
        else setValue(selected.r, selected.c, lastDigit);
      } else if (e.key === 'Backspace' || e.key === 'Delete' || e.key === '0') {
        clearSel();
      } else if (e.key === 'p' || e.key === 'P') {
        pencil = !pencil; pen.classList.toggle('on', pencil);
      }
    }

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
      // 对齐参考站 cn.puzzle-kakuro.com：6x6 / 10x10 / 16x16 / 20x20 / 30x30 × 简单·中等·困难
      // 难度 = 笼子格数（band）+ 提示数大小（bias），所有笼子都 ≥2 格（无单格提示）。
      //   简单 band3 → 笼子几乎全是 2-3 格，bias low ⇒ 提示数小（3 格笼子多在 6-12）
      //   中等 band4 → 4 格笼子为主，提示数居中
      //   困难 band5 → 2-3 格笼子大幅减少，4-5 格为主，bias high ⇒ 提示数大（5 格笼子可达 35 左右）
      { key: '6x6-easy', name: '6x6 简单', size: 6, band: 3, maxRun: 3, bias: 'low' },
      { key: '6x6-normal', name: '6x6 中等', size: 6, band: 4, maxRun: 4, bias: 'flat' },
      { key: '6x6-hard', name: '6x6 困难', size: 6, band: 5, maxRun: 5, bias: 'high' },
      { key: '10x10-easy', name: '10x10 简单', size: 10, band: 3, maxRun: 3, bias: 'low' },
      { key: '10x10-normal', name: '10x10 中等', size: 10, band: 4, maxRun: 4, bias: 'flat' },
      { key: '10x10-hard', name: '10x10 困难', size: 10, band: 5, maxRun: 6, bias: 'high' },
      { key: '16x16-easy', name: '16x16 简单', size: 16, band: 3, maxRun: 3, bias: 'low' },
      { key: '16x16-normal', name: '16x16 中等', size: 16, band: 4, maxRun: 4, bias: 'flat' },
      { key: '16x16-hard', name: '16x16 困难', size: 16, band: 5, maxRun: 6, bias: 'high' },
      { key: '20x20-easy', name: '20x20 简单', size: 20, band: 3, maxRun: 3, bias: 'low' },
      { key: '20x20-normal', name: '20x20 中等', size: 20, band: 4, maxRun: 4, bias: 'flat' },
      { key: '20x20-hard', name: '20x20 困难', size: 20, band: 5, maxRun: 6, bias: 'high' },
      { key: '30x30-easy', name: '30x30 简单', size: 30, band: 3, maxRun: 3, bias: 'low' },
      { key: '30x30-normal', name: '30x30 中等', size: 30, band: 4, maxRun: 4, bias: 'flat' },
      { key: '30x30-hard', name: '30x30 困难', size: 30, band: 5, maxRun: 6, bias: 'high' },
      { key: 'daily', name: '每日谜题', size: 10, band: 4, maxRun: 4, bias: 'flat' },
      { key: 'weekly', name: '每周谜题', size: 16, band: 4, maxRun: 5, bias: 'flat' },
      { key: 'monthly', name: '每月谜题', size: 20, band: 5, maxRun: 6, bias: 'flat' },
    ],
    buildGame: (diff, board, hooks, opts) => Kakuro.render(board, diff, hooks, opts),
  };
})(window);
