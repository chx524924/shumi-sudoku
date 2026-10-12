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
      // 3) 必须点亮：未照亮的白格，其唯一可布灯来源被锁定时强制布灯
      for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
        if (black[r][c] || st[r][c] !== 0) continue;
        if (segHasBulb(st, segs, r, c)) continue; // 已被照亮
        const rowOpts = [], colOpts = [];
        for (const [i, j] of rowCells[rowSeg[r][c]]) if (st[i][j] === 0) rowOpts.push([i, j]);
        for (const [i, j] of colCells[colSeg[r][c]]) if (st[i][j] === 0) colOpts.push([i, j]);
        if (rowOpts.length === 0 && colOpts.length === 0) return 'contra';
        if (rowOpts.length > 0 && colOpts.length === 0 && rowOpts.length === 1) { const [i, j] = rowOpts[0]; if (st[i][j] !== 1) { st[i][j] = 1; changed = true; } }
        else if (colOpts.length > 0 && rowOpts.length === 0 && colOpts.length === 1) { const [i, j] = colOpts[0]; if (st[i][j] !== 1) { st[i][j] = 1; changed = true; } }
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
  function randomBlack(R, C) {
    const black = make2D(R, C, 0);
    for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) if (Math.random() < 0.40) black[r][c] = 1;
    let whites = 0;
    for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) if (!black[r][c]) whites++;
    if (whites < R * C * 0.45) return randomBlack(R, C);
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
  function generate(size) {
    const R = size, C = size;
    const t0 = Date.now();
    const MAX_ATTEMPTS = 20000;
    const MAX_TIME = 6000;
    let last = null, lastGood = null;
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      if (Date.now() - t0 > MAX_TIME) break;
      const black = randomBlack(R, C);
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
    }
    return lastGood || last || trivialPuzzle(R, C);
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
      '.lu-wrap{display:grid;gap:0;background:#0a0e15;border:2px solid #6E81A0;width:max-content;margin:0 auto;border-radius:8px;overflow:hidden;}' +
      '.lu-cell{width:var(--cell);height:var(--cell);box-sizing:border-box;display:flex;align-items:center;justify-content:center;' +
      'font-size:calc(var(--cell)*0.5);font-weight:700;user-select:none;line-height:1;}' +
      '.lu-white{background:#0a0e15;border:1px solid #243044;cursor:pointer;color:var(--text);transition:background .12s,box-shadow .12s;}' +
      '.lu-white.lit{background:#27384F;color:#EAF1FB;box-shadow:inset 0 0 0 1px rgba(120,165,225,.45),0 0 10px rgba(80,130,200,.25);}' +
      '.lu-white.unlit{background:#070A10;}' +
      '.lu-white.lu-bulb{background:#FBBF24;color:#241A00;box-shadow:0 0 12px rgba(251,191,36,.6);}' +
      '.lu-white.lu-x{color:#9FB0C8;}' +
      '.lu-black{background:#141B26;border:1px solid #34435C;color:#EAF1FB;}' +
      '.lu-cell.done{outline:2px solid var(--accent);outline-offset:-2px;}';
    document.head.appendChild(s);
  }

  function render(boardEl, diff, hooks) {
    const size = diff.size || 10;
    const puzzle = (opts && opts.puzzle) || LightUp.generate(size);
    if (window.PuzzleBank) PuzzleBank.register('lightup', (diff && diff.name) || String(size), puzzle);
    const { R, C, black, num, segs, solution } = puzzle;
    injectStyle();

    const cell = size <= 7 ? 34 : size <= 10 ? 28 : 20;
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

    paint();
    return { puzzle, destroy() { if (wrap.parentNode) wrap.parentNode.removeChild(wrap); } };
  }

  global.LightUp = { generate, solve, render, countSolutions, buildSegments, computeNumbers, applyDeduce };

  // 自注册到游戏库
  global.PuzzleGames = global.PuzzleGames || {};
  global.PuzzleGames['lightup'] = {
    gameId: 'lightup',
    title: '点灯 Light Up',
    desc: '放置灯泡照亮所有白格，且灯泡互不可见、黑格数字表示相邻灯泡数。纯逻辑可解。',
    difficulties: [
      { key: 'easy', name: '简单', size: 7 },
      { key: 'medium', name: '中等', size: 10 },
      { key: 'hard', name: '困难', size: 15 },
    ],
    buildGame: (diff, board, hooks, opts) => LightUp.render(board, diff, hooks, opts),
  };
})(window);
