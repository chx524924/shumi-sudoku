/* ===== 数谜 ShuMi — VX 数独生成器（V/X 标记为约束，唯一解且标记更少=更难）=====
 * 规则：相邻两格标 V 则和=5，标 X 则和=10；所有和为 5/10 的相邻对都会被标记，
 *       未标记的相邻对和不得为 5/10。开局全空（除少量提示），线索=V/X 标记。
 * 难度：标记越少越难 → 优先生成"和为5/10的相邻对"更少的解。
 * 唯一性：用 V/X 约束求解器验证。
 */
(function (global) {
  'use strict';
  const N = 9;
  const IDX = (r, c) => r * N + c;
  function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const t = a[i]; a[i] = a[j]; a[j] = t; } return a; }

  const GROUPS = [];
  for (let r = 0; r < 9; r++) { const g = []; for (let c = 0; c < 9; c++) g.push(IDX(r, c)); GROUPS.push(g); }
  for (let c = 0; c < 9; c++) { const g = []; for (let r = 0; r < 9; r++) g.push(IDX(r, c)); GROUPS.push(g); }
  for (let br = 0; br < 3; br++) for (let bc = 0; bc < 3; bc++) { const g = []; for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) g.push(IDX(br * 3 + r, bc * 3 + c)); GROUPS.push(g); }
  const CELL_GROUPS = Array.from({ length: 81 }, () => []);
  GROUPS.forEach((g, gi) => g.forEach(i => CELL_GROUPS[i].push(gi)));
  // 正交邻居
  const NB = Array.from({ length: 81 }, () => []);
  for (let r = 0; r < 9; r++) for (let c = 0; c < 9; c++) { const i = IDX(r, c); if (r > 0) NB[i].push(IDX(r - 1, c)); if (r < 8) NB[i].push(IDX(r + 1, c)); if (c > 0) NB[i].push(IDX(r, c - 1)); if (c < 8) NB[i].push(IDX(r, c + 1)); }

  // bias: 'few'=倾向少 V/X 对（更难），'many'=倾向多 V/X 对（更易），省略=纯随机
  // （旧版候选值按 1→9 固定顺序、首个成功即返回 → 每次生成同一个解，V/X 布局永不变化）
  function genSolution(bias) {
    const b = new Array(81).fill(0);
    const mask = new Array(27).fill(0);
    const ok = (i, v) => { const bit = 1 << v; for (const gi of CELL_GROUPS[i]) if (mask[gi] & bit) return false; return true; };
    const place = (i, v) => { b[i] = v; const bit = 1 << v; for (const gi of CELL_GROUPS[i]) mask[gi] |= bit; };
    const unplace = (i, v) => { b[i] = 0; const bit = 1 << v; for (const gi of CELL_GROUPS[i]) mask[gi] &= ~bit; };
    // 与已填邻居形成和 5/10 的数量（即该格贡献的 V/X 标记数）
    function vxScore(i, v) { let s = 0; for (const nb of NB[i]) if (b[nb]) { const t = v + b[nb]; if (t === 5 || t === 10) s++; } return s; }
    function solve() {
      let best = -1, bestC = null;
      for (let i = 0; i < 81; i++) { if (b[i] !== 0) continue; const cd = []; for (let v = 1; v <= 9; v++) if (ok(i, v)) cd.push(v); if (!cd.length) return false; if (!bestC || cd.length < bestC.length) { best = i; bestC = cd; if (cd.length === 1) break; } }
      if (best === -1) return true;
      const vals = bestC.slice();
      shuffle(vals);                       // 先随机 → 解本身随机
      if (bias) vals.sort((x, y) => bias === 'few' ? vxScore(best, x) - vxScore(best, y) : vxScore(best, y) - vxScore(best, x));
      for (const v of vals) { place(best, v); if (solve()) return true; unplace(best, v); }
      return false;
    }
    return solve() ? b : null;
  }

  // 从解推导所有 V/X 标记（和=5 → V，和=10 → X）
  function deriveMarks(sol) {
    const marks = [];
    for (let r = 0; r < 9; r++) for (let c = 0; c < 9; c++) {
      const a = IDX(r, c);
      if (c < 8) { const b = IDX(r, c + 1), s = sol[a] + sol[b]; if (s === 5) marks.push({ a, b, type: 'V' }); else if (s === 10) marks.push({ a, b, type: 'X' }); }
      if (r < 8) { const b = IDX(r + 1, c), s = sol[a] + sol[b]; if (s === 5) marks.push({ a, b, type: 'V' }); else if (s === 10) marks.push({ a, b, type: 'X' }); }
    }
    return marks;
  }

  // V/X 约束求解器：数独 + V(和5) + X(和10) + 未标记相邻对(和≠5且≠10)
  // givens: 长度81数组（0=空），作为初始给定
  function countSolutions(marks, givens, budget) {
    // 标记对索引
    const markOf = new Map(); // "a,b" -> sum
    marks.forEach(m => { const k = Math.min(m.a, m.b) + ',' + Math.max(m.a, m.b); markOf.set(k, m.type === 'V' ? 5 : 10); });
    const markedPartner = Array.from({ length: 81 }, () => []); // i -> [{j, sum}]
    marks.forEach(m => { markedPartner[m.a].push({ j: m.b, sum: m.type === 'V' ? 5 : 10 }); markedPartner[m.b].push({ j: m.a, sum: m.type === 'V' ? 5 : 10 }); });
    const isMarked = (a, b) => markOf.has(Math.min(a, b) + ',' + Math.max(a, b));

    const b = new Array(81).fill(0);
    const gmask = new Array(27).fill(0);
    let nodes = 0, aborted = false;

    function sudokuOK(i, v) { const bit = 1 << v; for (const gi of CELL_GROUPS[i]) if (gmask[gi] & bit) return false; return true; }
    function place(i, v) { b[i] = v; const bit = 1 << v; for (const gi of CELL_GROUPS[i]) gmask[gi] |= bit; }
    function unplace(i, v) { b[i] = 0; const bit = 1 << v; for (const gi of CELL_GROUPS[i]) gmask[gi] &= ~bit; }

    function cellOK(i, v) {
      if (!sudokuOK(i, v)) return false;
      for (const mp of markedPartner[i]) { const want = mp.sum - v; if (want < 1 || want > 9) return false; if (b[mp.j] !== 0 && b[mp.j] !== want) return false; }
      for (const nb of NB[i]) {
        if (isMarked(i, nb)) continue;
        if (b[nb] !== 0) { const s = v + b[nb]; if (s === 5 || s === 10) return false; }
      }
      return true;
    }
    function propagate(forced) {
      let changed = true;
      while (changed) {
        changed = false;
        for (let i = 0; i < 81; i++) for (const mp of markedPartner[i]) {
          const vi = b[i], vj = b[mp.j];
          if (vi !== 0 && vj === 0) { const want = mp.sum - vi; if (want < 1 || want > 9 || !cellOK(mp.j, want)) return false; place(mp.j, want); forced.push(mp.j); changed = true; }
          else if (vj !== 0 && vi === 0) { const want = mp.sum - vj; if (want < 1 || want > 9 || !cellOK(i, want)) return false; place(i, want); forced.push(i); changed = true; }
          else if (vi !== 0 && vj !== 0) { if (vi + vj !== mp.sum) return false; }
        }
      }
      return true;
    }
    function rollback(f) { for (const i of f) unplace(i, b[i]); }

    // 预放给定数
    if (givens) {
      for (let i = 0; i < 81; i++) {
        const v = givens[i];
        if (!v) continue;
        if (!cellOK(i, v)) return { count: 0, complete: true };
        place(i, v);
      }
    }

    let count = 0;
    function dfs() {
      if (aborted) return;
      if (++nodes > budget) { aborted = true; return; }
      const forced = [];
      if (!propagate(forced)) { rollback(forced); return; }
      let best = -1, bestC = null;
      for (let i = 0; i < 81; i++) {
        if (b[i] !== 0) continue;
        const cd = []; for (let v = 1; v <= 9; v++) if (cellOK(i, v)) cd.push(v);
        if (!cd.length) { rollback(forced); return; }
        if (!bestC || cd.length < bestC.length) { best = i; bestC = cd; if (cd.length === 1) break; }
      }
      if (best === -1) { count++; rollback(forced); return; }
      for (const v of bestC) { place(best, v); dfs(); unplace(best, v); if (count >= 2 || aborted) break; }
      rollback(forced);
    }
    dfs();
    return { count, complete: !aborted };
  }

  // 难度双维度：① V/X 标记目标数（少=约束弱=难，爬山可精确命中）② 提示数下限（融入标准数独难度：少=难）。
  function target(level) {
    if (level === '简单') return 33;
    if (level === '中等') return 30;
    if (level === '困难') return 27;
    if (level === '每日') return 25;
    if (level === '每周') return 23;
    return 21; // 每月
  }
  // 挖提示数的下限：到这个数量就停手（简单多留提示，难挖到底）
  // 2026-10-08 调整：VX 标记数不变，仅下调提示数下限（每月最狠、简单最松）
  function givensFloor(level) {
    if (level === '简单') return 17;
    if (level === '中等') return 12;
    if (level === '困难') return 8;
    if (level === '每日') return 6;
    if (level === '每周') return 4;
    return 3; // 每月
  }

  // 数字置换爬山：随机解 + 重标记（任意数字置换保持解合法）→ 精确调到目标 V/X 标记数
  function hillClimbMarks(sol, targetMarks, iters) {
    const map = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
    const relabel = () => sol.map(v => map[v]);
    let cur = deriveMarks(relabel()).length;
    for (let it = 0; it < (iters || 600); it++) {
      if (cur === targetMarks) break;
      const a = 1 + Math.floor(Math.random() * 9), b = 1 + Math.floor(Math.random() * 9);
      if (a === b) continue;
      [map[a], map[b]] = [map[b], map[a]];
      const m = deriveMarks(relabel()).length;
      if (Math.abs(m - targetMarks) < Math.abs(cur - targetMarks)) cur = m;
      else [map[a], map[b]] = [map[b], map[a]]; // 回退
    }
    return relabel();
  }

  function generate(rule, level) {
    const floor = givensFloor(level);
    const tgtMarks = target(level);
    // 1) 随机解 → 爬山调到本难度的 V/X 标记目标数（每次解都随机、标记数锁定档位）
    const digOne2 = (cd) => {
      const r = digOne(rule, floor, cd);
      if (r) return r;
      return null;
    };
    let res = null;
    const make = () => {
      const s0 = genSolution();
      if (!s0) return null;
      const sol = hillClimbMarks(s0, tgtMarks);
      return { sol, marks: deriveMarks(sol) };
    };
    const first = make();
    if (first) res = digOne2(first);
    for (let k = 0; !res && k < 5; k++) { const cd = make(); if (cd) res = digOne2(cd); }
    if (res) return res;
    // 兜底：直接给满盘（保证有题可玩；实际几乎不可达，digOne 唯一解失败概率极低）
    const fb = first || { sol: genSolution() || Array.from({ length: 81 }, (_, i) => (i % 9) + 1), marks: null };
    if (!fb.marks) fb.marks = deriveMarks(fb.sol);
    return { puzzle: fb.sol.slice(), solution: fb.sol, extras: { marks: fb.marks }, ruleId: rule.id };
  }

  // 挖给定数至 VX 唯一。标记数仅作难度风味（少=难），不再因阈值跳过候选而退化为满盘
  function digOne(rule, floor, cd) {
    const puzzle = cd.sol.slice();                    // 先全给定
    const order = shuffle([...Array(81).keys()]);
    for (const i of order) {
      if (puzzle[i] === 0) continue;
      // 达到本难度提示数下限 → 停止挖洞
      let gv = 0; for (let k = 0; k < 81; k++) if (puzzle[k]) gv++;
      if (gv <= floor) break;
      const bak = puzzle[i];
      puzzle[i] = 0;
      // 挖到很少提示数时分支变多，预算调高以免误判"非唯一"而提前停手（上次 15w 在低档位会卡在 3-5 提示数）
      const res = countSolutions(cd.marks, puzzle, 400000);
      if (!(res.complete && res.count === 1)) puzzle[i] = bak;  // 破坏唯一性 → 保留给定
    }
    // 唯一解即采用
    const final = countSolutions(cd.marks, puzzle, 800000);
    return (final.complete && final.count === 1)
      ? { puzzle, solution: cd.sol, extras: { marks: cd.marks }, ruleId: rule.id }
      : null;
  }

  global.VXGen = { generate, genSolution, deriveMarks, countSolutions, hillClimbMarks };
})(typeof window !== 'undefined' ? window : globalThis);
if (typeof module !== 'undefined' && module.exports) module.exports = globalThis.VXGen;
