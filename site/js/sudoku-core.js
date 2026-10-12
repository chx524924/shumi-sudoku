/* ===== 数谜 ShuMi — 通用数独引擎（支持任意尺寸：9×9 / 12×12 / 16×16 …）=====
 * 通过 config 描述棋盘：
 *   N        棋盘边长（9 / 12 / 16 …）
 *   boxRows  每个宫的行数（9→3, 12→3, 16→4）
 *   boxCols  每个宫的列数（9→3, 12→4, 16→4）
 *   extraGroups  额外"不重复组"（锯齿区域 / 金字塔 / 窗口 / 对角线 等），每项为格索引数组
 *   negative 负约束：'sum'（正交邻居和≠5 且 ≠10，用于 VX）/ 'diff'（正交邻居差≠1，用于连续/不连续）
 *   cages    杀手笼：每笼为格索引数组（自动作为不重复组，和由解推导）
 * 输出：{ puzzle, solution, extras }，puzzle 为扁平数组（长度 N*N，0=空），solution 同长。
 */
function makeEngine(cfg) {
  'use strict';
  const N = cfg.N, BR = cfg.boxRows, BC = cfg.boxCols, cells = N * N;
  const idx = (r, c) => r * N + c;

  // 预构建约束"组"：行 / 列 / 宫 / 额外区域 / 笼
  const groups = [];
  for (let r = 0; r < N; r++) { const g = []; for (let c = 0; c < N; c++) g.push(idx(r, c)); groups.push(g); }
  for (let c = 0; c < N; c++) { const g = []; for (let r = 0; r < N; r++) g.push(idx(r, c)); groups.push(g); }
  for (let br = 0; br < N / BR; br++) for (let bc = 0; bc < N / BC; bc++) {
    const g = [];
    for (let r = 0; r < BR; r++) for (let c = 0; c < BC; c++) g.push(idx(br * BR + r, bc * BC + c));
    groups.push(g);
  }
  for (const g of (cfg.extraGroups || [])) groups.push(g.slice());
  for (const cage of (cfg.cages || [])) groups.push(cage.slice());

  const cellGroups = Array.from({ length: cells }, () => []);
  groups.forEach((g, gi) => g.forEach(i => cellGroups[i].push(gi)));

  // 正交邻居（负约束用）
  const neighbors = Array.from({ length: cells }, () => []);
  for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
    const i = idx(r, c);
    if (r > 0) neighbors[i].push(idx(r - 1, c));
    if (r < N - 1) neighbors[i].push(idx(r + 1, c));
    if (c > 0) neighbors[i].push(idx(r, c - 1));
    if (c < N - 1) neighbors[i].push(idx(r, c + 1));
  }

  function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

  function isLegal(g, i, v) {
    for (const gi of cellGroups[i]) for (const j of groups[gi]) { if (j !== i && g[j] === v) return false; }
    if (cfg.negative) {
      for (const nb of neighbors[i]) {
        const nv = g[nb];
        if (nv !== 0) {
          if (cfg.negative === 'sum') { if (nv + v === 5 || nv + v === 10) return false; }
          else { if (Math.abs(nv - v) === 1) return false; }
        }
      }
    }
    return true;
  }

  function fillGrid(g) {
    for (let i = 0; i < cells; i++) {
      if (g[i] !== 0) continue;
      for (let v = 1; v <= N; v++) {
        if (isLegal(g, i, v)) { g[i] = v; if (fillGrid(g)) return true; g[i] = 0; }
      }
      return false;
    }
    return true;
  }

  function countSolutions(g, limit) {
    limit = limit || 2;
    let i = -1;
    for (let x = 0; x < cells; x++) if (g[x] === 0) { i = x; break; }
    if (i === -1) return 1;
    let count = 0;
    for (let v = 1; v <= N; v++) {
      if (isLegal(g, i, v)) {
        g[i] = v;
        count += countSolutions(g, limit);
        g[i] = 0;
        if (count >= limit) return count;
      }
    }
    return count;
  }

  // 挖空：保证唯一解；遇到破坏唯一解则撤销
  function digHoles(solution, holes, minGivens) {
    const puzzle = solution.slice();
    const pos = shuffle([...Array(cells).keys()]);
    let removed = 0;
    const maxRemove = Math.min(holes, cells - minGivens);
    for (const p of pos) {
      if (removed >= maxRemove) break;
      if (puzzle[p] === 0) continue;
      const backup = puzzle[p];
      puzzle[p] = 0;
      const copy = puzzle.slice();
      if (countSolutions(copy, 2) !== 1) puzzle[p] = backup;
      else removed++;
    }
    return puzzle;
  }

  function newGame(holes, minGivens) {
    holes = holes || Math.floor(cells * 0.55);
    minGivens = minGivens || Math.floor(N * 1.2);
    let sol = null;
    for (let attempt = 0; attempt < 30; attempt++) {
      const g = new Array(cells).fill(0);
      if (fillGrid(g)) { sol = g; break; }
    }
    if (!sol) return null;
    const puzzle = digHoles(sol, holes, minGivens);
    return { puzzle, solution: sol };
  }

  return { N, BR, BC, idx, groups, cellGroups, neighbors, isLegal, fillGrid, countSolutions, digHoles, newGame };
}

if (typeof window !== 'undefined') window.SudokuCore = makeEngine;
if (typeof module !== 'undefined' && module.exports) module.exports = makeEngine;
