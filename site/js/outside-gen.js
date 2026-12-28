/* ===== 数谜 ShuMi — 外提示数独生成器（专业规则）=====
 * 规则（对齐 sudoku.by / GridPuzzle / GMPuzzles 的 Outside Sudoku）：
 *  - 盘内没有任何提示数，全部线索来自棋盘外围；
 *  - 每个外围数字必须出现在该行/列「离提示最近的 3 格」中（顺序不限）；
 *  - 同一行/列可挂 1~3 个数字（3 数字提示 = 最近 3 格恰为该数字集合，最强；
 *    2/1 数字提示 = 子集约束，更弱）；
 *  - 不保证每条边/每行/每列都有提示。
 * 难度 = 外围提示总数越少越难 + 3 数字提示占比越低越难。
 * 生成：填满解 → 从 36 条边线的完整 3 数字提示出发 → 随机降级(3→2→1→删除)，
 *       每步用「外提示约束求解器」验证唯一解，仅接受仍唯一的降级。
 */
(function (global) {
  'use strict';
  const IDX = (r, c) => r * 9 + c;

  function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const t = a[i]; a[i] = a[j]; a[j] = t; } return a; }

  // ---- 标准数独约束组 ----
  const GROUPS = [];
  for (let r = 0; r < 9; r++) { const g = []; for (let c = 0; c < 9; c++) g.push(IDX(r, c)); GROUPS.push(g); }
  for (let c = 0; c < 9; c++) { const g = []; for (let r = 0; r < 9; r++) g.push(IDX(r, c)); GROUPS.push(g); }
  for (let br = 0; br < 3; br++) for (let bc = 0; bc < 3; bc++) { const g = []; for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) g.push(IDX(br * 3 + r, bc * 3 + c)); GROUPS.push(g); }
  const CELL_GROUPS = Array.from({ length: 81 }, () => []);
  GROUPS.forEach((g, gi) => g.forEach(i => CELL_GROUPS[i].push(gi)));

  function genSolution() {
    const b = new Array(81).fill(0);
    const mask = new Array(27).fill(0);
    const ok = (i, v) => { const bit = 1 << v; for (const gi of CELL_GROUPS[i]) if (mask[gi] & bit) return false; return true; };
    const place = (i, v) => { b[i] = v; const bit = 1 << v; for (const gi of CELL_GROUPS[i]) mask[gi] |= bit; };
    const unplace = (i, v) => { b[i] = 0; const bit = 1 << v; for (const gi of CELL_GROUPS[i]) mask[gi] &= ~bit; };
    function solve() {
      let best = -1, bestC = null;
      for (let i = 0; i < 81; i++) { if (b[i] !== 0) continue; const cd = []; for (let v = 1; v <= 9; v++) if (ok(i, v)) cd.push(v); if (!cd.length) return false; if (!bestC || cd.length < bestC.length) { best = i; bestC = cd; if (cd.length === 1) break; } }
      if (best === -1) return true;
      for (const v of shuffle(bestC.slice())) { place(best, v); if (solve()) return true; unplace(best, v); }
      return false;
    }
    return solve() ? b : null;
  }

  // 36 条边线窗口（离提示最近的 3 格）
  function allWindows() {
    const ws = [];
    for (let c = 0; c < 9; c++) {
      ws.push({ side: 'top', idx: c, cells: [IDX(0, c), IDX(1, c), IDX(2, c)] });
      ws.push({ side: 'bottom', idx: c, cells: [IDX(8, c), IDX(7, c), IDX(6, c)] });
    }
    for (let r = 0; r < 9; r++) {
      ws.push({ side: 'left', idx: r, cells: [IDX(r, 0), IDX(r, 1), IDX(r, 2)] });
      ws.push({ side: 'right', idx: r, cells: [IDX(r, 8), IDX(r, 7), IDX(r, 6)] });
    }
    return ws;
  }

  /* 外提示约束求解器：数独 + 每个提示的数字都必须出现在其窗口 3 格中。
   * hints: [{side, idx, cells:[3], digits:[...]}]
   * 速度：标准数独隐单传播 + 窗口隐藏单数传播；正确性：窗口可行性剪枝 + 叶子窗口满足性校验。 */
  function countSolutions(hints, budget) {
    const b = new Array(81).fill(0);
    const gmask = new Array(27).fill(0);
    let nodes = 0, aborted = false;

    function cellOK(i, v) { const bit = 1 << v; for (const gi of CELL_GROUPS[i]) if (gmask[gi] & bit) return false; return true; }
    function place(i, v) { b[i] = v; const bit = 1 << v; for (const gi of CELL_GROUPS[i]) gmask[gi] |= bit; }
    function unplace(i, v) { b[i] = 0; const bit = 1 << v; for (const gi of CELL_GROUPS[i]) gmask[gi] &= ~bit; }
    function rollback(placed) {
      for (const i of placed) { const v = b[i]; b[i] = 0; const bit = 1 << v; for (const gi of CELL_GROUPS[i]) gmask[gi] &= ~bit; }
    }

    // 窗口可行性（剪枝）：每个提示「未覆盖数字数 ≤ 窗口空格数」；无空格却仍有缺失数字 → 矛盾
    function windowsFeasible() {
      for (const h of hints) {
        let need = 0;
        const got = new Set();
        for (const i of h.cells) { const v = b[i]; if (v) got.add(v); else need++; }
        for (const d of h.digits) if (!got.has(d)) { if (need === 0) return false; need--; }
      }
      return true;
    }
    // 窗口满足性（叶子校验）：每个提示的所有数字都已落在窗口内
    function windowsSatisfied() {
      for (const h of hints) {
        const got = new Set();
        for (const i of h.cells) if (b[i]) got.add(b[i]);
        for (const d of h.digits) if (!got.has(d)) return false;
      }
      return true;
    }

    function propagate() {
      const placed = [];
      let changed = true;
      while (changed) {
        changed = false;
        // 标准数独隐单传播（安全、无副作用）
        for (let gi = 0; gi < 27; gi++) {
          const grp = GROUPS[gi];
          const gmv = gmask[gi];
          for (let v = 1; v <= 9; v++) {
            const bit = 1 << v;
            if (gmv & bit) continue;
            let spot = -1, cnt = 0;
            for (const i of grp) { if (b[i]) continue; if (cellOK(i, v)) { cnt++; spot = i; if (cnt > 1) break; } }
            if (cnt === 0) { rollback(placed); return null; }
            if (cnt === 1) { place(spot, v); placed.push(spot); changed = true; }
          }
        }
        // 窗口隐藏单数传播（每次重算 empties，避免状态陈旧；放置后更新 got）
        for (const h of hints) {
          let got = new Set();
          for (const i of h.cells) if (b[i]) got.add(b[i]);
          for (const d of h.digits) {
            if (got.has(d)) continue;
            const empties = h.cells.filter(i => !b[i]); // 每次重新计算当前空格
            let spot = -1, cnt = 0;
            for (const i of empties) { if (cellOK(i, d)) { cnt++; spot = i; if (cnt > 1) break; } }
            if (cnt === 0) { rollback(placed); return null; }
            if (cnt === 1) { place(spot, d); placed.push(spot); changed = true; got.add(d); }
          }
        }
      }
      return placed;
    }

    let count = 0;
    function dfs() {
      if (aborted) return;
      if (++nodes > budget) { aborted = true; return; }
      const forced = propagate();
      if (forced === null) return;
      if (!windowsFeasible()) { rollback(forced); return; }
      let best = -1, bestC = null;
      for (let i = 0; i < 81; i++) {
        if (b[i] !== 0) continue;
        const cd = [];
        for (let v = 1; v <= 9; v++) if (cellOK(i, v)) cd.push(v);
        if (!cd.length) { rollback(forced); return; }
        if (!bestC || cd.length < bestC.length) { best = i; bestC = cd; if (cd.length === 1) break; }
      }
      if (best === -1) { if (windowsSatisfied()) count++; rollback(forced); return; }
      for (const v of bestC) {
        place(best, v);
        if (windowsFeasible()) dfs();
        unplace(best, v);
        if (count >= 2 || aborted) break;
      }
      rollback(forced);
    }
    dfs();
    return { count, complete: !aborted };
  }

  /* 独立精确覆盖（Algorithm X）计数器：与上面的传播计数器完全不同的建模，
   * 用作入闸复核（防传播剪枝类不健全 bug，类杀手旧案）。
   * 列 = 格(81)+行数(81)+列数(81)+宫数(81)+窗口数字(每条线索数字一列)；
   * 放置 (格,数字) 覆盖其 4 个数独列 + 它满足的窗口数字列。数到 2 即停。 */
  function countSolutionsExact(hints, limit) {
    limit = limit || 2;
    const wdCol = new Map();
    let ncols = 324;
    hints.forEach((h, hi) => { for (const d of h.digits) wdCol.set(hi * 10 + d, ncols++); });
    const rows = [];
    const colRows = Array.from({ length: ncols }, () => []);
    for (let i = 0; i < 81; i++) {
      const r = (i / 9) | 0, c = i % 9, bx = ((r / 3) | 0) * 3 + ((c / 3) | 0);
      for (let d = 1; d <= 9; d++) {
        const cols = [i, 81 + r * 9 + (d - 1), 162 + c * 9 + (d - 1), 243 + bx * 9 + (d - 1)];
        hints.forEach((h, hi) => {
          if (h.digits.includes(d) && h.cells.includes(i)) cols.push(wdCol.get(hi * 10 + d));
        });
        const ri = rows.length;
        rows.push(cols);
        for (const col of cols) colRows[col].push(ri);
      }
    }
    let count = 0;
    const activeCol = new Array(ncols).fill(true);
    const activeRow = new Array(rows.length).fill(true);
    function search(covered) {
      if (count >= limit) return;
      if (covered === ncols) { count++; return; }
      let bestList = null;
      for (let col = 0; col < ncols; col++) {
        if (!activeCol[col]) continue;
        const list = colRows[col].filter(ri => activeRow[ri]);
        if (!list.length) return;
        if (!bestList || list.length < bestList.length) { bestList = list; if (list.length === 1) break; }
      }
      for (const ri of bestList) {
        const deactCols = [], deactRows = [];
        for (const col of rows[ri]) {
          activeCol[col] = false; deactCols.push(col);
          for (const rj of colRows[col]) if (activeRow[rj]) { activeRow[rj] = false; deactRows.push(rj); }
        }
        search(covered + deactCols.length);
        for (const rj of deactRows) activeRow[rj] = true;
        for (const col of deactCols) activeCol[col] = true;
        if (count >= limit) return;
      }
    }
    search(0);
    return count;
  }

  // 难度参数：3 数字提示上限 max3（越少越难）。提示数在唯一性约束下通常无法低于 36，
  // 故难度梯度主要由 max3 驱动：强提示(3数字)越少 → 越难。
  function targets(level) {
    if (level === '入门') return { hints: 36, max3: 30 };
    if (level === '进阶') return { hints: 36, max3: 23 };
    if (level === '精英') return { hints: 33, max3: 18 };
    if (level === '大师') return { hints: 28, max3: 12 };
    if (level === '简单') return { hints: 36, max3: 26 };
    if (level === '中等') return { hints: 34, max3: 20 };
    if (level === '困难') return { hints: 30, max3: 14 };
    if (level === '每日') return { hints: 24, max3: 9 };
    if (level === '每周') return { hints: 19, max3: 6 };
    return { hints: 16, max3: 6 }; // 每月
  }

  // 单次尝试：给一个解，三阶段降级，全程用求解器保证唯一解。
  //  阶段一：删除整条提示（降低提示总数=空缺越多越难），保持唯一；
  //  阶段二：把 3 数字提示降级为 2 数字（降低强提示密度），直到 n3<=max3；
  //  阶段三：把 2 数字提示降级为 1 数字（弱化弱提示，不影响 n3）。
  //  注：提示数可有可无、每组数字不必满 3 个 —— 空缺提示越多、每组数字越少，题目越难。
  function buildForSolution(sol, tgt, nodeBudget, weakBudget) {
    let hints = allWindows().map(w => ({
      side: w.side, idx: w.idx, cells: w.cells,
      digits: [...new Set(w.cells.map(i => sol[i]))].sort((a, b) => a - b),
    }));
    const live = () => hints.filter(Boolean);
    function stats() { const h = live(); return { n: h.length, n3: h.filter(x => x.digits.length === 3).length }; }

    // 阶段一：删除整条提示（每个窗口独立可选；删后必须仍唯一）
    for (let round = 0; round < 400; round++) {
      const s = stats();
      if (s.n <= tgt.hints) break;
      const order = hints.map((_, k) => k).filter(k => hints[k]);
      shuffle(order);
      let accepted = false;
      for (const k of order) {
        const trial = hints.filter((_, i) => i !== k && hints[i]);
        const res = countSolutions(trial, nodeBudget);
        if (res.complete && res.count === 1) { hints[k] = null; accepted = true; break; }
      }
      if (!accepted) break;
    }

    // 阶段二：3→2 降级（较大预算保证精度）
    for (let round = 0; round < 400; round++) {
      const s = stats();
      if (s.n3 <= tgt.max3) break;
      const threes = hints.map((h, k) => h && h.digits.length === 3 ? k : -1).filter(k => k >= 0);
      shuffle(threes);
      let accepted = false;
      for (const k of threes) {
        const h = hints[k];
        const saved = h.digits.slice();
        h.digits.pop();
        const res = countSolutions(live(), nodeBudget);
        if (res.complete && res.count === 1) { accepted = true; break; }
        h.digits = saved;
      }
      if (!accepted) break;
    }

    // 阶段三：2→1 降级（较小预算；超时则安全放弃该降级，仅略保留难度）
    for (let round = 0; round < 400; round++) {
      const twos = hints.map((h, k) => h && h.digits.length === 2 ? k : -1).filter(k => k >= 0);
      if (twos.length === 0) break;
      shuffle(twos);
      let accepted = false;
      for (const k of twos) {
        const h = hints[k];
        const saved = h.digits.slice();
        h.digits.pop();
        const res = countSolutions(live(), weakBudget);
        if (res.complete && res.count === 1) { accepted = true; break; }
        h.digits = saved;
      }
      if (!accepted) break;
    }

    return live();
  }

  function generate(rule, level) {
    const tgt = targets(level);
    let best = null; // {sol, hints, score}
    for (let attempt = 0; attempt < 3; attempt++) {
      const sol = genSolution();
      if (!sol) continue;
      const hints = buildForSolution(sol, tgt, 150000, 40000);
      // 入闸复核：独立精确覆盖计数必须恰为 1，否则整题作废重来
      if (countSolutionsExact(hints, 2) !== 1) continue;
      const n3 = hints.filter(h => h.digits.length === 3).length;
      const score = hints.length * 10 + n3; // 越小越难（越接近目标）
      if (!best || score < best.score) best = { sol, hints, score };
      if (hints.length <= tgt.hints && n3 <= tgt.max3) break;
    }
    if (!best) throw new Error('outside 生成失败');

    // 组装四边提示字符串（无提示的行/列 = 空串）。与 makeOutsideFromSolution 保持逗号分隔一致
    const top = Array(9).fill(''), bottom = Array(9).fill(''), left = Array(9).fill(''), right = Array(9).fill('');
    for (const h of best.hints) {
      const s = h.digits.join(',');
      if (h.side === 'top') top[h.idx] = s;
      else if (h.side === 'bottom') bottom[h.idx] = s;
      else if (h.side === 'left') left[h.idx] = s;
      else right[h.idx] = s;
    }
    return {
      puzzle: new Array(81).fill(0),
      solution: best.sol,
      extras: { outside: { top, bottom, left, right } },
      ruleId: rule.id,
    };
  }

  global.OutsideGen = { generate, genSolution, countSolutions, countSolutionsExact, allWindows };
})(typeof window !== 'undefined' ? window : globalThis);
if (typeof module !== 'undefined' && module.exports) module.exports = globalThis.OutsideGen;
