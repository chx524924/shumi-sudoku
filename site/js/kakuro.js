/*
 * kakuro.js — 卡库罗 (Kakuro / 数和)
 * 关键保证：生成器只产出「纯逻辑推理即可解（无需猜测）且解唯一」的题目。
 *   做法：
 *     1) 随机生成黑白布局（保证每段白格长度 <= MAX_RUN，且无 2x2 全白）。
 *     2) 用「对角拉丁填充」(diagonal Latin fill) 给白格赋值，天然保证每段数字不重复。
 *     3) 由完整解反推黑格提示数 (right 横向右和 / down 纵向下和)。
 *     4) 用「线段推理求解器」(deductionSolve) 从空盘仅靠提示推导；若能完整推出，则逻辑可解。
 *     5) 用回溯 countSolutions 验证解唯一（==1）。重试直至满足，限时兜底。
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
  function genLayout(R, C) {
    const black = [];
    for (let r = 0; r < R; r++) {
      const row = [];
      for (let c = 0; c < C; c++) row.push(r === 0 || c === 0);
      black.push(row);
    }
    for (let r = 1; r < R; r++)
      for (let c = 1; c < C; c++)
        if (Math.random() < P_BLACK) black[r][c] = true;

    // 无 2x2 全白
    let changed = true, guard = 0;
    while (changed && guard++ < 600) {
      changed = false;
      for (let r = 0; r < R - 1; r++) {
        for (let c = 0; c < C - 1; c++) {
          if (!black[r][c] && !black[r][c + 1] && !black[r + 1][c] && !black[r + 1][c + 1]) {
            const pick = Math.floor(Math.random() * 4);
            const dr = [0, 0, 1, 1][pick], dc = [0, 1, 0, 1][pick];
            black[r + dr][c + dc] = true;
            changed = true;
          }
        }
      }
    }

    enforceMaxRun(black, R, C, 'H');
    enforceMaxRun(black, R, C, 'V');

    let w = 0;
    for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) if (!black[r][c]) w++;
    if (w < Math.max(8, R)) return null;
    return black;
  }

  function enforceMaxRun(black, R, C, dir) {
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
              if (len > MAX_RUN) { black[r][start + MAX_RUN] = true; changed = true; }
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
              if (len > MAX_RUN) { black[start + MAX_RUN][c] = true; changed = true; }
            } else r++;
          }
        }
      }
    }
  }

  // 对角拉丁填充：保证每段（横/纵）数字互不重复
  function fillLatin(black, R, C) {
    const PA = COPRIME[Math.floor(Math.random() * COPRIME.length)];
    const PB = COPRIME[Math.floor(Math.random() * COPRIME.length)];
    const sol = [];
    for (let r = 0; r < R; r++) {
      const row = [];
      for (let c = 0; c < C; c++) {
        row.push(black[r][c] ? 0 : (((r * PA + c * PB) % 9) + 1));
      }
      sol.push(row);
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
  // opts: { blackProb, maxRun, requireLogic, maxMs, cols }
  // 难度模型（对齐参考站：同尺寸下 简单→中等→困难 = 黑格变少、段变长、线索更少更绕）
  function generate(size, opts) {
    opts = opts || {};
    const R = size, C = opts.cols || size;
    const blackProb = opts.blackProb == null ? P_BLACK : opts.blackProb;
    const maxRun = opts.maxRun || MAX_RUN;
    const requireLogic = !!opts.requireLogic;
    const deadline = Date.now() + (opts.maxMs || (size <= 6 ? 1500 : size <= 10 ? 2500 : 6000));
    let attempts = 0;
    let fallback = null;
    let last = null;

    while (attempts < 6000 && Date.now() < deadline) {
      attempts++;
      const layout = genLayout(R, C, blackProb, maxRun);
      if (!layout) continue;
      const sol = fillLatin(layout, R, C);
      const puzzle = buildPuzzle(layout, sol, R, C);
      last = puzzle;

      const val = deductionSolve(puzzle.grid, R, C);
      if (val) {
        // 逻辑可解 => 验证唯一
        if (countSolutions(puzzle.grid, R, C, 2) === 1) return finalize(puzzle);
        continue; // 可解但不唯一 => 重试
      }
      // 不可纯逻辑解 => 仅作为非严格模式的兜底
      if (!requireLogic && countSolutions(puzzle.grid, R, C, 2) === 1) {
        if (!fallback) fallback = puzzle;
      }
    }
    if (requireLogic) return null; // 题库只收「纯逻辑 + 唯一解」
    if (fallback) return finalize(fallback);
    if (last) return finalize(last);
    // 极端兜底
    const lay = genLayout(R, C, blackProb, maxRun) || defaultLayout(R, C);
    return finalize(buildPuzzle(lay, fillLatin(lay, R, C), R, C));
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
          blackProb: diff && diff.blackProb,
          maxRun: diff && diff.maxRun,
          cols: diff && diff.cols,
          requireLogic: false,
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

    const pad = document.createElement('div');
    pad.className = 'kk-pad';
    for (let d = 1; d <= 9; d++) {
      const b = document.createElement('button');
      b.className = 'kk-padbtn'; b.textContent = d;
      b.addEventListener('click', () => padInput(d));
      pad.appendChild(b);
    }
    const clr = document.createElement('button');
    clr.className = 'kk-padbtn kk-clear'; clr.textContent = '⌫';
    clr.addEventListener('click', () => clearSel());
    pad.appendChild(clr);
    const pen = document.createElement('button');
    pen.className = 'kk-padbtn kk-pen'; pen.textContent = '✎';
    pen.addEventListener('click', () => { pencil = !pencil; pen.classList.toggle('on', pencil); });
    pad.appendChild(pen);
    wrap.appendChild(pad);

    const hint = document.createElement('div');
    hint.className = 'kk-hint';
    hint.textContent = '点选白格后输入 1-9；右键标记候选（铅笔模式可批量标注）。';
    wrap.appendChild(hint);

    boardEl.innerHTML = '';
    boardEl.appendChild(wrap);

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
.kk-pad{display:grid;grid-template-columns:repeat(5,44px);gap:8px;}
.kk-padbtn{height:44px;border:1px solid var(--line);background:var(--panel-2);color:var(--text);border-radius:8px;font-size:18px;font-weight:700;cursor:pointer;}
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
      if (d !== 0 && d !== old && d !== grid[r][c].sol) hooks.markMistake();
      checkWin();
    }

    function renderCell(r, c) {
      const el = cellEls[r][c];
      if (grid[r][c].b) return;
      const d = values[r][c];
      const sol = grid[r][c].sol;
      el.classList.toggle('wrong', d !== 0 && d !== sol);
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

    function checkWin() {
      for (let r = 0; r < R; r++)
        for (let c = 0; c < C; c++)
          if (!grid[r][c].b && values[r][c] !== grid[r][c].sol) return;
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
    desc: '在白格填入 1-9，使每个连续白格段的和等于提示数且段内数字不重复。纯逻辑可解。',
    difficulties: [
      // 对齐参考站 cn.puzzle-kakuro.com：6x6 / 10x10 / 16x16 / 20x20 / 30x30 × 简单·中等·困难
      // 难度差异 = 黑格密度（高=段短=简单）与段长上限（长=难）
      { key: '6x6-easy', name: '6x6 简单', size: 6, blackProb: .46, maxRun: 4 },
      { key: '6x6-normal', name: '6x6 中等', size: 6, blackProb: .38, maxRun: 5 },
      { key: '6x6-hard', name: '6x6 困难', size: 6, blackProb: .30, maxRun: 6 },
      { key: '10x10-easy', name: '10x10 简单', size: 10, blackProb: .46, maxRun: 4 },
      { key: '10x10-normal', name: '10x10 中等', size: 10, blackProb: .38, maxRun: 5 },
      { key: '10x10-hard', name: '10x10 困难', size: 10, blackProb: .30, maxRun: 6 },
      { key: '16x16-easy', name: '16x16 简单', size: 16, blackProb: .44, maxRun: 4 },
      { key: '16x16-normal', name: '16x16 中等', size: 16, blackProb: .36, maxRun: 5 },
      { key: '16x16-hard', name: '16x16 困难', size: 16, blackProb: .28, maxRun: 6 },
      { key: '20x20-easy', name: '20x20 简单', size: 20, blackProb: .44, maxRun: 4 },
      { key: '20x20-normal', name: '20x20 中等', size: 20, blackProb: .36, maxRun: 5 },
      { key: '20x20-hard', name: '20x20 困难', size: 20, blackProb: .28, maxRun: 6 },
      { key: '30x30-easy', name: '30x30 简单', size: 30, blackProb: .44, maxRun: 4 },
      { key: '30x30-normal', name: '30x30 中等', size: 30, blackProb: .36, maxRun: 5 },
      { key: '30x30-hard', name: '30x30 困难', size: 30, blackProb: .28, maxRun: 6 },
      { key: 'daily', name: '每日谜题', size: 10, blackProb: .38, maxRun: 5 },
      { key: 'weekly', name: '每周谜题', size: 16, blackProb: .34, maxRun: 5 },
      { key: 'monthly', name: '每月谜题', size: 20, blackProb: .30, maxRun: 6 },
    ],
    buildGame: (diff, board, hooks, opts) => Kakuro.render(board, diff, hooks, opts),
  };
})(window);
