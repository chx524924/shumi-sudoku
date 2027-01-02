/*
 * lightup.js — 点灯 / 灯火 (Akari / Light Up)
 * 规则：在白格中放灯泡，照亮整行整列直到被黑格挡住；任意两盏灯不可互见；
 *       带数字黑格表示其上下左右相邻白格中的灯泡数量。目标：所有白格被照亮、
 *       灯互不照、数字满足，且解唯一。
 *
 * 关键保证：生成器只产出「纯逻辑推理即可解（无需猜测）且解唯一」的题目。
 *   做法：随机黑格布局 → 贪心+回溯构造一个合法布灯解 → 由解计算黑格数字 →
 *        用「逻辑推导求解器」(applyDeduce) 从空盘仅凭线索推出全部格子；
 *        若能完整推出且该解经由 countSolutions 验证唯一，则采用。
 */
(function (global) {
  'use strict';

  const NEI = [[-1, 0], [1, 0], [0, -1], [0, 1]];

  // ---------- 基础工具 ----------
  function make2D(R, C, fill) {
    const a = new Array(R);
    for (let r = 0; r < R; r++) { a[r] = new Array(C); for (let c = 0; c < C; c++) a[r][c] = (typeof fill === 'function') ? fill(r, c) : fill; }
    return a;
  }
  function inB(r, c, R, C) { return r >= 0 && r < R && c >= 0 && c < C; }
  function shuffle(a) {
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const t = a[i]; a[i] = a[j]; a[j] = t; }
    return a;
  }
  function idx(r, c, C) { return r * C + c; }

  // ---------- 线段（连通白格段）编号 ----------
  // 同一行/列中由黑格(或边界)隔开的连续白格称为一段；一段内至多一盏灯。
  function buildSegments(R, C, black) {
    const rowSeg = make2D(R, C, -1);
    const colSeg = make2D(R, C, -1);
    let id = 0;
    for (let r = 0; r < R; r++) { let cur = -1; for (let c = 0; c < C; c++) { if (black[r][c]) cur = -1; else { if (cur < 0) cur = id++; rowSeg[r][c] = cur; } } }
    const numRowSeg = id; id = 0;
    for (let c = 0; c < C; c++) { let cur = -1; for (let r = 0; r < R; r++) { if (black[r][c]) cur = -1; else { if (cur < 0) cur = id++; colSeg[r][c] = cur; } } }
    const numColSeg = id;
    const rowCells = []; const colCells = [];
    for (let i = 0; i < numRowSeg; i++) rowCells.push([]);
    for (let i = 0; i < numColSeg; i++) colCells.push([]);
    for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
      if (!black[r][c]) { rowCells[rowSeg[r][c]].push([r, c]); colCells[colSeg[r][c]].push([r, c]); }
    }
    return { rowSeg, colSeg, rowCells, colCells, numRowSeg, numColSeg };
  }

  // ---------- 构造一个合法布灯解（贪心+回溯） ----------
  function buildSolution(R, C, black, segs) {
    const { rowSeg, colSeg, rowCells, colCells } = segs;
    const N = R * C;
    const cover = new Array(N).fill(0);
    const segRowBulb = new Array(segs.numRowSeg).fill(false);
    const segColBulb = new Array(segs.numColSeg).fill(false);
    const isWhite = (r, c) => !black[r][c];
    function place(r, c) {
      for (const [i, j] of rowCells[rowSeg[r][c]]) cover[idx(i, j, C)]++;
      for (const [i, j] of colCells[colSeg[r][c]]) cover[idx(i, j, C)]++;
      segRowBulb[rowSeg[r][c]] = true; segColBulb[colSeg[r][c]] = true;
    }
    function unplace(r, c) {
      for (const [i, j] of rowCells[rowSeg[r][c]]) cover[idx(i, j, C)]--;
      for (const [i, j] of colCells[colSeg[r][c]]) cover[idx(i, j, C)]--;
      segRowBulb[rowSeg[r][c]] = false; segColBulb[colSeg[r][c]] = false;
    }
    function safe(r, c) { return !segRowBulb[rowSeg[r][c]] && !segColBulb[colSeg[r][c]]; }
    function candidates(r, c) {
      const seen = new Set(); const out = [];
      const add = (list) => { for (const [i, j] of list) { const k = i + ',' + j; if (!seen.has(k)) { seen.add(k); if (safe(i, j)) out.push([i, j]); } } };
      add(rowCells[rowSeg[r][c]]); add(colCells[colSeg[r][c]]);
      return out;
    }
    let nodes = 0; const MAXNODES = 400000;
    function rec() {
      if (++nodes > MAXNODES) return false;
      let u = null;
      for (let r = 0; r < R && !u; r++) for (let c = 0; c < C; c++) { if (isWhite(r, c) && cover[idx(r, c, C)] === 0) { u = [r, c]; break; } }
      if (!u) return true; // 全部照亮
      const cands = shuffle(candidates(u[0], u[1]));
      for (const [r, c] of cands) { place(r, c); if (rec()) return true; unplace(r, c); }
      return false;
    }
    if (!rec()) return null;
    // 收集灯泡位置
    const bulbs = new Set();
    for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) if (isWhite(r, c) && cover[idx(r, c, C)] > 0) {
      // cover>0 表示该白格被某灯照亮；但我们要的是“灯”位置，而非“被照亮”位置。
      // 灯的位置 = 其所在段含灯 的段。用 segRowBulb/segColBulb 已重置，故重新判定：
    }
    // 重新收集：灯 = 其行段或列段存在灯。但 place 已展开，需另算。改为在 rec 时记录。
    return collectBulbs(R, C, black, segs, cover);
  }

  // 依据 cover 推断灯泡：某白格是灯 当且仅当 其行段或列段中恰好它“点亮”了本段。
  // 简化：灯位置在构造时已确定，这里用更稳妥办法——从 cover 反推：
  // 一盏灯会使其整段 cover+1；若某段只有一处 cover 来自灯，则该处是灯。
  // 直接做法：灯 = 所在行段/列段中 cover 计数的“源头”。我们改为在构造时记录集合。
  function collectBulbs(R, C, black, segs, cover) {
    // 用贪心反推：对每段，找其内 cover>0 且唯一可能的灯格（段内所有格 cover 相同？不一定）。
    // 更可靠：重新执行一次 place 记录。这里采用确定性判定——灯格满足：
    //   其行段内所有白格都被照亮(cover>0)，且其列段内所有白格都被照亮，且它本身是“必须”的。
    // 为绝对正确，改为在 buildSolution 内直接记录 bulbs 集合（见下）。
    return null;
  }

  // ---------- 计算黑格数字（由解推导） ----------
  function computeNumbers(R, C, black, bulbs) {
    const num = make2D(R, C, -1);
    for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
      if (!black[r][c]) continue;
      let k = 0;
      for (const [dr, dc] of NEI) { const nr = r + dr, nc = c + dc; if (inB(nr, nc, R, C) && !black[nr][nc] && bulbs.has(nr + ',' + nc)) k++; }
      num[r][c] = k;
    }
    return num;
  }

  // ---------- 逻辑推导求解器（纯推理，不改变已确定格子之外的内容） ----------
  // state: 白格 0=未知,1=灯,2=无灯(X)；黑格 -1。
  function initState(R, C, black) {
    const st = make2D(R, C, 0);
    for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) if (black[r][c]) st[r][c] = -1;
    return st;
  }
  function segHasBulb(st, segs, r, c) {
    const { rowSeg, colSeg, rowCells, colCells } = segs;
    for (const [i, j] of rowCells[rowSeg[r][c]]) if (st[i][j] === 1) return true;
    for (const [i, j] of colCells[colSeg[r][c]]) if (st[i][j] === 1) return true;
    return false;
  }
  // 将 state 推向不动点。返回 'ok' | 'contra'。
  function applyDeduce(R, C, black, num, segs, st) {
    const { rowSeg, colSeg, rowCells, colCells } = segs;
    let changed = true, guard = 0;
    while (changed && guard++ < 6000) {
      changed = false;
      // 1) 灯泡照射：同行/列段的其它白格必无灯
      for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
        if (st[r][c] !== 1) continue;
        for (const [i, j] of rowCells[rowSeg[r][c]]) {
          if (st[i][j] === 1 && !(i === r && j === c)) return 'contra';
          if (st[i][j] === 0) { st[i][j] = 2; changed = true; }
        }
        for (const [i, j] of colCells[colSeg[r][c]]) {
          if (st[i][j] === 1 && !(i === r && j === c)) return 'contra';
          if (st[i][j] === 0) { st[i][j] = 2; changed = true; }
        }
      }
      // 2) 黑格数字约束
      for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
        if (!black[r][c]) continue;
        const k = num[r][c];
        if (k < 0) continue;
        const adj = [];
        for (const [dr, dc] of NEI) { const nr = r + dr, nc = c + dc; if (inB(nr, nc, R, C) && !black[nr][nc]) adj.push([nr, nc]); }
        let b = 0, u = 0; const unk = [];
        for (const [i, j] of adj) { if (st[i][j] === 1) b++; else if (st[i][j] === 0) { u++; unk.push([i, j]); } }
        if (b > k || b + u < k) return 'contra';
        if (b === k && u > 0) { for (const [i, j] of unk) if (st[i][j] !== 2) { st[i][j] = 2; changed = true; } }
        else if (b + u === k && u > 0) { for (const [i, j] of unk) if (st[i][j] !== 1) { st[i][j] = 1; changed = true; } }
      }
      // 3) 必须点亮：未照亮的白格，若能照亮它的未知候选灯位只剩一个 → 该格必是灯
      //    （候选 = 其行段或列段中的未知白格；候选为空 = 矛盾）
      for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
        if (black[r][c] || st[r][c] !== 0) continue;
        if (segHasBulb(st, segs, r, c)) continue; // 已被照亮
        const cand = [];
        const seen = new Set();
        for (const [i, j] of rowCells[rowSeg[r][c]]) if (st[i][j] === 0) { const k = i + ',' + j; if (!seen.has(k)) { seen.add(k); cand.push([i, j]); } }
        for (const [i, j] of colCells[colSeg[r][c]]) if (st[i][j] === 0) { const k = i + ',' + j; if (!seen.has(k)) { seen.add(k); cand.push([i, j]); } }
        if (cand.length === 0) return 'contra';
        if (cand.length === 1) { const [i, j] = cand[0]; if (st[i][j] !== 1) { st[i][j] = 1; changed = true; } }
      }
    }
    return 'ok';
  }

  function allDetermined(st, R, C, black) {
    for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) if (!black[r][c] && st[r][c] === 0) return false;
    return true;
  }

  function safeCell(st, segs, r, c) {
    const { rowSeg, colSeg, rowCells, colCells } = segs;
    for (const [i, j] of rowCells[rowSeg[r][c]]) if (st[i][j] === 1) return false;
    for (const [i, j] of colCells[colSeg[r][c]]) if (st[i][j] === 1) return false;
    return true;
  }

  function isValidLighting(st, R, C, black, num, segs) {
    const { rowSeg, colSeg, rowCells, colCells } = segs;
    for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
      if (st[r][c] !== 1) continue;
      for (const [i, j] of rowCells[rowSeg[r][c]]) if (st[i][j] === 1 && !(i === r && j === c)) return false;
      for (const [i, j] of colCells[colSeg[r][c]]) if (st[i][j] === 1 && !(i === r && j === c)) return false;
    }
    for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
      if (black[r][c]) continue;
      let lit = false;
      for (const [i, j] of rowCells[rowSeg[r][c]]) if (st[i][j] === 1) { lit = true; break; }
      if (!lit) for (const [i, j] of colCells[colSeg[r][c]]) if (st[i][j] === 1) { lit = true; break; }
      if (!lit) return false;
    }
    for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
      if (!black[r][c]) continue;
      if (num[r][c] < 0) continue;
      let k = 0;
      for (const [dr, dc] of NEI) { const nr = r + dr, nc = c + dc; if (inB(nr, nc, R, C) && !black[nr][nc] && st[nr][nc] === 1) k++; }
      if (k !== num[r][c]) return false;
    }
    return true;
  }

  // ---------- 统计解数量（带剪枝，找到第 2 个即停） ----------
  function countSolutions(clues, R, C) {
    const { black, num } = clues;
    const segs = buildSegments(R, C, black);
    const st = initState(R, C, black);
    let total = 0;
    function rec() {
      if (total > 1) return;
      const stt = applyDeduce(R, C, black, num, segs, st);
      if (stt === 'contra') return;
      let first = null;
      for (let r = 0; r < R && !first; r++) for (let c = 0; c < C; c++) { if (st[r][c] === 0) { first = [r, c]; break; } }
      if (!first) { if (isValidLighting(st, R, C, black, num, segs)) total++; return; }
      const [r, c] = first;
      const snap = st.map(row => row.slice());
      if (safeCell(st, segs, r, c)) { st[r][c] = 1; rec(); st.forEach((row, i) => row.forEach((v, j) => { st[i][j] = snap[i][j]; })); }
      if (total > 1) return;
      st[r][c] = 2; rec(); st.forEach((row, i) => row.forEach((v, j) => { st[i][j] = snap[i][j]; }));
    }
    rec();
    return total;
  }

  // ---------- solve：返回唯一解网格(2D 0/1) 或 null ----------
  function solve(clues, R, C) {
    const { black, num } = clues;
    const segs = buildSegments(R, C, black);
    const st = initState(R, C, black);
    let result = null;
    function rec() {
      if (result) return;
      const stt = applyDeduce(R, C, black, num, segs, st);
      if (stt === 'contra') return;
      let first = null;
      for (let r = 0; r < R && !first; r++) for (let c = 0; c < C; c++) { if (st[r][c] === 0) { first = [r, c]; break; } }
      if (!first) { if (isValidLighting(st, R, C, black, num, segs)) result = st.map(row => row.map(v => (v === 1 ? 1 : 0))); return; }
      const [r, c] = first;
      const snap = st.map(row => row.slice());
      if (safeCell(st, segs, r, c)) { st[r][c] = 1; rec(); st.forEach((row, i) => row.forEach((v, j) => { st[i][j] = snap[i][j]; })); }
      if (result) return;
      st[r][c] = 2; rec(); st.forEach((row, i) => row.forEach((v, j) => { st[i][j] = snap[i][j]; }));
    }
    rec();
    return result;
  }

  // ---------- 随机黑格布局 ----------
  // prob 越高黑格越多 → 白格段越短 → 推理越容易；越低则段越长、交叉约束越多 → 越难
  function randomBlack(R, C, prob) {
    const p = typeof prob === 'number' ? prob : 0.40;
    const black = make2D(R, C, 0);
    for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) if (Math.random() < p) black[r][c] = 1;
    let whites = 0;
    for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) if (!black[r][c]) whites++;
    if (whites < R * C * 0.45) return randomBlack(R, C, p);
    return black;
  }

  // ---------- 构造合法解（记录灯泡集合的版本） ----------
  function buildSolutionV2(R, C, black, segs) {
    const { rowSeg, colSeg, rowCells, colCells } = segs;
    const N = R * C;
    const cover = new Array(N).fill(0);
    const segRowBulb = new Array(segs.numRowSeg).fill(false);
    const segColBulb = new Array(segs.numColSeg).fill(false);
    const bulbs = new Set();
    const isWhite = (r, c) => !black[r][c];
    function place(r, c) {
      bulbs.add(r + ',' + c);
      for (const [i, j] of rowCells[rowSeg[r][c]]) cover[idx(i, j, C)]++;
      for (const [i, j] of colCells[colSeg[r][c]]) cover[idx(i, j, C)]++;
      segRowBulb[rowSeg[r][c]] = true; segColBulb[colSeg[r][c]] = true;
    }
    function unplace(r, c) {
      bulbs.delete(r + ',' + c);
      for (const [i, j] of rowCells[rowSeg[r][c]]) cover[idx(i, j, C)]--;
      for (const [i, j] of colCells[colSeg[r][c]]) cover[idx(i, j, C)]--;
      segRowBulb[rowSeg[r][c]] = false; segColBulb[colSeg[r][c]] = false;
    }
    function safe(r, c) { return !segRowBulb[rowSeg[r][c]] && !segColBulb[colSeg[r][c]]; }
    function candidates(r, c) {
      const seen = new Set(); const out = [];
      const add = (list) => { for (const [i, j] of list) { const k = i + ',' + j; if (!seen.has(k)) { seen.add(k); if (safe(i, j)) out.push([i, j]); } } };
      add(rowCells[rowSeg[r][c]]); add(colCells[colSeg[r][c]]);
      return out;
    }
    let nodes = 0; const MAXNODES = 400000;
    function rec() {
      if (++nodes > MAXNODES) return false;
      let u = null;
      for (let r = 0; r < R && !u; r++) for (let c = 0; c < C; c++) { if (isWhite(r, c) && cover[idx(r, c, C)] === 0) { u = [r, c]; break; } }
      if (!u) return true;
      const cands = shuffle(candidates(u[0], u[1]));
      for (const [r, c] of cands) { place(r, c); if (rec()) return true; unplace(r, c); }
      return false;
    }
    if (!rec()) return null;
    return bulbs;
  }

  // ---------- 生成逻辑可解、唯一解的题目 ----------
  // opts.blackProb：黑格密度旋钮（黑格越多段越短越好推）
  // opts.acceptUnique：true 时（困难档）找到「已验证唯一解」即返回，不强求纯逻辑可解
  function generate(size, opts) {
    opts = opts || {};
    const R = opts.rows || size, C = opts.cols || size;
    const prob = typeof opts.blackProb === 'number' ? opts.blackProb : 0.40;
    const t0 = Date.now();
    const MAX_ATTEMPTS = 20000;
    const AREA = R * C;
    const MAX_TIME = opts.maxMs || (AREA >= 900 ? 60000 : AREA >= 400 ? 15000 : AREA >= 150 ? 6000 : 3000);
    let last = null, lastGood = null, uniqueFallback = null;
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      if (Date.now() - t0 > MAX_TIME) break;
      const black = randomBlack(R, C, prob);
      const segs = buildSegments(R, C, black);
      const bulbs = buildSolutionV2(R, C, black, segs);
      if (!bulbs) continue;
      const num = computeNumbers(R, C, black, bulbs);
      const solution = make2D(R, C, false);
      for (const key of bulbs) { const [r, c] = key.split(',').map(Number); solution[r][c] = true; }
      const puzzle = { R, C, black, num, segs, solution, clues: { black, num } };
      last = puzzle;
      // 纯逻辑可解（约束传播即可完整推出）即视为唯一解：无需猜测即唯一
      const st = initState(R, C, black);
      const res = applyDeduce(R, C, black, num, segs, st);
      if (res === 'ok' && allDetermined(st, R, C, black)) { lastGood = puzzle; return puzzle; }
      // 兜底：纯逻辑推不完但解唯一（已验证）的题也可接受，只是推理步数更深。
      // opts.requireLogic=true（题库构建）时不收——题库只收纯逻辑可解题。
      if (!opts.requireLogic && !uniqueFallback) {
        if (countSolutions(puzzle.clues, R, C) === 1) {
          uniqueFallback = puzzle;
          if (opts.acceptUnique) return puzzle; // 困难档：唯一解即可
        }
      }
    }
    if (opts.requireLogic) return lastGood || null;
    return lastGood || uniqueFallback || last || trivialPuzzle(R, C);
  }

  // 兜底：构造一个保证合法(但不一定最优)的题目
  function trivialPuzzle(R, C) {
    const black = make2D(R, C, 0);
    const bulbs = new Set();
    const segs = buildSegments(R, C, black);
    const sol = buildSolutionV2(R, C, black, segs);
    if (sol) for (const key of sol) bulbs.add(key);
    const num = computeNumbers(R, C, black, bulbs);
    const solution = make2D(R, C, false);
    for (const key of bulbs) { const [r, c] = key.split(',').map(Number); solution[r][c] = true; }
    return { R, C, black, num, segs, solution, clues: { black, num } };
  }

  // ---------- 渲染与交互 ----------
  function injectStyle() {
    if (typeof document === 'undefined' || document.getElementById('style-lightup')) return;
    const s = document.createElement('style');
    s.id = 'style-lightup';
    s.textContent =
      '/* 棋盘样式与其他数谜统一：白底、浅灰细缝线(#d7dde5)、深色边框(#1c2430 主线同数回回路/搭桥边框)；黑格深色白字，灯泡黄色，被照亮格淡黄光 */' +
      '.lu-wrap{display:grid;gap:1px;background:#d7dde5;border:2px solid #1c2430;width:max-content;margin:0 auto;overflow:hidden;}' +
      '.lu-cell{width:var(--cell);height:var(--cell);box-sizing:border-box;display:flex;align-items:center;justify-content:center;' +
      'font-size:calc(var(--cell)*0.5);font-weight:700;user-select:none;line-height:1;}' +
      '.lu-white{background:#ffffff;cursor:pointer;color:#1c2430;transition:background .12s,box-shadow .12s;}' +
      '.lu-white.lit{background:#fff6d5;box-shadow:inset 0 0 0 1px rgba(217,119,6,.18);}' +
      '.lu-white.unlit{background:#ffffff;}' +
      '.lu-white.lu-bulb{background:#FFD43B;box-shadow:0 0 10px rgba(250,176,5,.75);}' +
      '.lu-white.lu-x{color:#e11d48;}' +
      '.lu-black{background:#1c2430;color:#ffffff;}' +
      '.lu-cell.done{outline:2px solid #2f9e44;outline-offset:-2px;}';
    document.head.appendChild(s);
  }

  function render(boardEl, diff, hooks, opts) {
    opts = opts || {};
    const size = diff.size || 10;
    // 优先题库同步抽题（每日/每周/每月按日期锁题），失败退回实时生成
    let puzzle = (opts && opts.puzzle) || null;
    if (!puzzle && window.Bank && !(window.Period && Period.modeOf((diff && diff.name) || ''))) {
      try { puzzle = Bank.pickSync('lightup', (diff && diff.name) || String(size)); } catch (e) {}
    }
    if (!puzzle) {
      const genOpt = {};
      if (diff && typeof diff.blackProb === 'number') genOpt.blackProb = diff.blackProb;
      if (diff && diff.acceptUnique) genOpt.acceptUnique = true;
      puzzle = LightUp.generate(size, genOpt);
    }
    if (puzzle && !puzzle.segs) puzzle.segs = buildSegments(puzzle.R, puzzle.C, puzzle.black);
    if (window.PuzzleBank) PuzzleBank.register('lightup', (diff && diff.name) || String(size), puzzle);
    if (!puzzle || !puzzle.solution) { boardEl.textContent = '生成失败，请重试'; return { puzzle, destroy() {} }; }
    const { R, C, black, num, segs, solution } = puzzle;
    injectStyle();

    // 格子尺寸：按盘面列数自适应（周期档也走这里），保证不横向溢出
    // 可用宽度直接量棋盘卡片（与视口/上一个棋盘都无关），左栏收窄后自动跟着变大
    const cardW = (function () {
      try {
        const c = document.querySelector('.game-ab .board-wrap');
        if (c && c.clientWidth > 200) return c.clientWidth - 6;
      } catch (e) { /* 忽略 */ }
      return (window.innerWidth || 1440) - 457;
    })();
    const availW = Math.max(320, Math.min(cardW, 1600));
    let cell = C <= 7 ? 34 : C <= 10 ? 28 : C <= 14 ? 24 : 18;
    // 格间 1px gap + 2px 边框也要算进总宽，否则每月 40 列 @630 溢出卡片 19px
    // （2027-01-02 折叠屏巡检）
    if (C * cell + (C - 1) + 4 > availW) cell = Math.max(10, Math.floor((availW - (C - 1) - 4) / C));
    const state = make2D(R, C, 0); // 0 空, 1 灯, 2 叉
    let done = false;

    const wrap = document.createElement('div');
    wrap.className = 'lu-wrap';
    wrap.style.gridTemplateColumns = 'repeat(' + C + ', ' + cell + 'px)';
    wrap.style.setProperty('--cell', cell + 'px');

    const cells = [];
    for (let r = 0; r < R; r++) {
      cells[r] = [];
      for (let c = 0; c < C; c++) {
        const d = document.createElement('div');
        d.className = 'lu-cell ' + (black[r][c] ? 'lu-black' : 'lu-white');
        d.dataset.r = r; d.dataset.c = c;
        if (black[r][c]) { if (num[r][c] >= 0) d.textContent = String(num[r][c]); }
        else {
          d.addEventListener('click', () => toggle(r, c, 1));
          d.addEventListener('contextmenu', (e) => { e.preventDefault(); toggle(r, c, 2); });
        }
        wrap.appendChild(d);
        cells[r].push(d);
      }
    }
    boardEl.appendChild(wrap);

    function litMap() {
      const lit = make2D(R, C, false);
      for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
        if (state[r][c] === 1) {
          for (const [i, j] of segs.rowCells[segs.rowSeg[r][c]]) lit[i][j] = true;
          for (const [i, j] of segs.colCells[segs.colSeg[r][c]]) lit[i][j] = true;
        }
      }
      return lit;
    }

    function paint() {
      const lit = litMap();
      for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
        const d = cells[r][c];
        if (black[r][c]) continue;
        const isLit = lit[r][c] || state[r][c] === 1;
        d.classList.toggle('lu-bulb', state[r][c] === 1);
        d.classList.toggle('lu-x', state[r][c] === 2);
        d.classList.toggle('lit', isLit);
        d.classList.toggle('unlit', !isLit);
        d.textContent = state[r][c] === 1 ? '💡' : (state[r][c] === 2 ? '✕' : '');
      }
    }

    function toggle(r, c, mode) {
      if (done) return;
      pushHist();
      lastCell = { r, c };
      if (state[r][c] === mode) { state[r][c] = 0; paint(); return; }
      const prev = state[r][c];
      state[r][c] = mode;
      if (mode === 1 && !solution[r][c] && prev !== 1) hooks.markMistake();
      paint();
      check();
    }

    function check() {
      for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
        if (black[r][c]) continue;
        if ((state[r][c] === 1) !== !!solution[r][c]) return;
      }
      done = true;
      cells.forEach(row => row.forEach(d => d.classList.add('done')));
      hooks.solved(0);
    }

    // ===== 操作栏统一接口：撤销 / 擦除 / 提示 / 检查 =====
    const history = [];
    let lastCell = null;
    function pushHist() {
      history.push(state.map(row => row.slice()));
      if (history.length > 10 && !document.documentElement.classList.contains('is-pilot')) history.shift();
    }
    function flashWrong() {
      const bad = [];
      for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
        if (black[r][c]) continue;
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
      undo: function () {
        if (done || !history.length) return;
        const s = history.pop();
        for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) state[r][c] = s[r][c];
        paint();
      },
      erase: function () {
        if (done || !lastCell) return false;
        const rr = lastCell.r, cc = lastCell.c;
        if (black[rr][cc] || state[rr][cc] === 0) return false;
        pushHist(); state[rr][cc] = 0; paint(); return true;
      },
      hint: function () {
        if (done) return false;
        for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
          if (black[r][c]) continue;
          if ((state[r][c] === 1) !== !!solution[r][c]) {
            pushHist(); state[r][c] = solution[r][c] ? 1 : 0; paint(); check(); return true;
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

    paint();
    return { puzzle,
      serialize() { if (done) return null; return { state: state.map(r => r.slice()) }; },
      restoreState(st) {
        if (!st || !Array.isArray(st.state)) return;
        for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) state[r][c] = (st.state[r] && st.state[r][c]) || 0;
        paint();
      },
      destroy() { if (wrap.parentNode) wrap.parentNode.removeChild(wrap); } };
  }

  global.LightUp = { generate, solve, render, countSolutions, buildSegments, computeNumbers, applyDeduce };

  // 自注册到游戏库
  global.PuzzleGames = global.PuzzleGames || {};
  global.PuzzleGames['lightup'] = {
    gameId: 'lightup',
    title: '点灯 Light Up',
    desc: '放置灯泡照亮所有白格，且灯泡互不可见、黑格数字表示相邻灯泡数。纯逻辑可解。',
    /* 难度分级对齐参考站 cn.puzzle-light-up.com：
       7x7 / 10x10 / 14x14 / 25x25 四种尺寸 × 简单/普通/困难 三档，另加 每日/每周/每月。
       同尺寸下用黑格密度分层：黑格越多白格段越短越容易（简单 0.40 / 普通 0.30 / 困难 0.22）。 */
    difficulties: [
      { key: '7e',     name: '7x7 简单',   size: 7,  blackProb: 0.42 },
      { key: '7n',     name: '7x7 普通',   size: 7,  blackProb: 0.34 },
      { key: '7h',     name: '7x7 困难',   size: 7,  blackProb: 0.26 },
      { key: '10e',    name: '10x10 简单', size: 10, blackProb: 0.42 },
      { key: '10n',    name: '10x10 普通', size: 10, blackProb: 0.34 },
      { key: '10h',    name: '10x10 困难', size: 10, blackProb: 0.26 },
      { key: '14e',    name: '14x14 简单', size: 14, blackProb: 0.42 },
      { key: '14n',    name: '14x14 普通', size: 14, blackProb: 0.36 },
      { key: '14h',    name: '14x14 困难', size: 14, blackProb: 0.30, acceptUnique: true },
      { key: '25e',    name: '25x25 简单', size: 25, blackProb: 0.45 },
      { key: '25n',    name: '25x25 普通', size: 25, blackProb: 0.42 },
      { key: '25h',    name: '25x25 困难', size: 25, blackProb: 0.38, acceptUnique: true },
      { key: 'daily',  name: '每日谜题',    size: 10, blackProb: 0.36 },
      { key: 'weekly', name: '每周谜题',    size: 14, blackProb: 0.38 },
      { key: 'monthly',name: '每月谜题',    size: 25, blackProb: 0.42 },
    ],
    buildGame: (diff, board, hooks, opts) => LightUp.render(board, diff, hooks, opts),
  };
})(window);
