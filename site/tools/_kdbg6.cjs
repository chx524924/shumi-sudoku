// 独立带日志的杀手求解器副本，用于定位 countSolutions 误拒正确解的原因
const N = 9;
const IDX = (r, c) => r * N + c;
const GROUPS = [];
for (let r = 0; r < 9; r++) { const g = []; for (let c = 0; c < 9; c++) g.push(IDX(r, c)); GROUPS.push(g); }
for (let c = 0; c < 9; c++) { const g = []; for (let r = 0; r < 9; r++) g.push(IDX(r, c)); GROUPS.push(g); }
for (let br = 0; br < 3; br++) for (let bc = 0; bc < 3; bc++) { const g = []; for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) g.push(IDX(br * 3 + r, bc * 3 + c)); GROUPS.push(g); }
const CELL_GROUPS = Array.from({ length: 81 }, () => []);
GROUPS.forEach((g, gi) => g.forEach(i => CELL_GROUPS[i].push(gi)));

const COMBO_CACHE = new Map();
function allowedMask(remaining, k, usedMask) {
  const key = remaining + ':' + k + ':' + usedMask;
  let m = COMBO_CACHE.get(key);
  if (m !== undefined) return m;
  m = 0;
  const avail = [];
  for (let v = 1; v <= 9; v++) if (!(usedMask & (1 << v))) avail.push(v);
  (function rec(start, left, sumLeft, mask) {
    if (left === 0) { if (sumLeft === 0) m |= mask; return; }
    if (avail.length - start < left) return;
    for (let i = start; i < avail.length; i++) {
      const v = avail[i];
      if (v > sumLeft) break;
      let minRem = 0, maxRem = 0;
      if (left - 1 > 0) {
        for (let t = 1; t <= left - 1; t++) minRem += avail[i + t];
        for (let t = 0; t < left - 1; t++) maxRem += avail[avail.length - 1 - t];
      }
      if (sumLeft - v < minRem || sumLeft - v > maxRem) continue;
      rec(i + 1, left - 1, sumLeft - v, mask | (1 << v));
    }
  })(0, k, remaining, 0);
  COMBO_CACHE.set(key, m);
  return m;
}

let DEBUG = true;
function countSolutions(cages, nodeBudget) {
  const b = new Array(81).fill(0);
  const gmask = new Array(27).fill(0);
  const cellCage = new Array(81).fill(-1);
  cages.forEach((cg, k) => cg.cells.forEach(i => (cellCage[i] = k)));
  const cageCells = cages.map(cg => cg.cells);
  const cageSum = cages.map(cg => cg.sum);
  const cageUsed = cages.map(() => 0);
  const cageFilled = cages.map(() => 0);
  const cageCnt = cages.map(() => 0);
  let nodes = 0, aborted = false, completes = 0, mrvZero = 0;

  function cellOK(i, v) {
    const bit = 1 << v;
    for (const gi of CELL_GROUPS[i]) if (gmask[gi] & bit) return false;
    const k = cellCage[i];
    if (k < 0) return true;
    if (cageUsed[k] & bit) return false;
    const remaining = cageSum[k] - cageFilled[k] - v;
    if (remaining < 0) return false;
    const emptyLeft = cageCells[k].length - cageCnt[k] - 1;
    if (emptyLeft === 0) { if (remaining !== 0) return false; }
    else if (allowedMask(remaining, emptyLeft, cageUsed[k] | bit) === 0) return false;
    return true;
  }
  function place(i, v) {
    b[i] = v; const bit = 1 << v;
    for (const gi of CELL_GROUPS[i]) gmask[gi] |= bit;
    const k = cellCage[i];
    if (k >= 0) { cageUsed[k] |= bit; cageFilled[k] += v; cageCnt[k]++; }
  }
  function unplace(i, v) {
    b[i] = 0; const bit = 1 << v;
    for (const gi of CELL_GROUPS[i]) gmask[gi] &= ~bit;
    const k = cellCage[i];
    if (k >= 0) { cageUsed[k] &= ~bit; cageFilled[k] -= v; cageCnt[k]--; }
  }
  function propagate(forced) {
    let changed = true;
    while (changed) {
      changed = false;
      for (let k = 0; k < cages.length; k++) {
        let filled = 0, empty = 0;
        const empties = [];
        for (const i of cageCells[k]) { if (b[i] !== 0) filled += b[i]; else { empty++; empties.push(i); } }
        if (empty === 0) { if (filled !== cageSum[k]) return false; continue; }
        const remaining = cageSum[k] - filled;
        if (remaining < 0) return false;
        const allowed = allowedMask(remaining, empty, cageUsed[k]);
        if (!allowed) return false;
        for (let v = 1; v <= 9; v++) {
          const bit = 1 << v;
          if (!(allowed & bit)) continue;
          let spot = -1, cnt = 0;
          for (const i of empties) { if (cellOK(i, v)) { cnt++; spot = i; if (cnt > 1) break; } }
          if (cnt === 1 && b[spot] === 0) { place(spot, v); forced.push(spot); changed = true; }
        }
      }
    }
    return true;
  }
  function rollback(forced) { for (const i of forced) unplace(i, b[i]); }
  let count = 0;
  function dump() {
    let s = '';
    for (let r = 0; r < 9; r++) { for (let c = 0; c < 9; c++) s += (b[r * 9 + c] || '.') + ' '; s += '\n'; }
    return s;
  }
  function dfs(depth) {
    if (aborted) return;
    if (++nodes > nodeBudget) { aborted = true; return; }
    const forced = [];
    if (!propagate(forced)) { rollback(forced); return; }
    let best = -1, bestCands = null;
    for (let i = 0; i < 81; i++) {
      if (b[i] !== 0) continue;
      const cands = [];
      for (let v = 1; v <= 9; v++) if (cellOK(i, v)) cands.push(v);
      if (cands.length === 0) {
        if (DEBUG) { mrvZero++; if (mrvZero <= 3) console.error(`MRV零候选 @cell ${i} (r${((i/9)|0)},c${(i%9)})\n${dump()}`); }
        rollback(forced); return;
      }
      if (!bestCands || cands.length < bestCands.length) { best = i; bestCands = cands; if (cands.length === 1) break; }
    }
    if (best === -1) { count++; completes++; if (DEBUG && completes <= 1) console.error(`完成解:\n${dump()}`); rollback(forced); return; }
    for (const v of bestCands) { place(best, v); dfs(depth + 1); unplace(best, v); if (count >= 2 || aborted) break; }
    rollback(forced);
  }
  dfs(0);
  return { count, complete: !aborted, completes, mrvZero, nodes };
}

// 复现 3 格行笼
function genSolution() {
  const b = new Array(81).fill(0);
  const mask = new Array(27).fill(0);
  function ok(i, v) { const bit = 1 << v; for (const gi of CELL_GROUPS[i]) if (mask[gi] & bit) return false; return true; }
  function place(i, v) { b[i] = v; const bit = 1 << v; for (const gi of CELL_GROUPS[i]) mask[gi] |= bit; }
  function unplace(i, v) { b[i] = 0; const bit = 1 << v; for (const gi of CELL_GROUPS[i]) mask[gi] &= ~bit; }
  function solve() {
    let best = -1, bestCands = null;
    for (let i = 0; i < 81; i++) { if (b[i] !== 0) continue; const cands = []; for (let v = 1; v <= 9; v++) if (ok(i, v)) cands.push(v); if (cands.length === 0) return false; if (!bestCands || cands.length < bestCands.length) { best = i; bestCands = cands; if (cands.length === 1) break; } }
    if (best === -1) return true;
    for (const v of bestCands) { place(best, v); if (solve()) return true; unplace(best, v); }
    return false;
  }
  return solve() ? b : null;
}
const sol = genSolution();
const cages2 = [];
for (let r = 0; r < 9; r++) for (let g = 0; g < 3; g++) {
  const cells = []; for (let c = g * 3; c < g * 3 + 3; c++) cells.push(r * 9 + c);
  let s = 0; cells.forEach(i => s += sol[i]); cages2.push({ cells, sum: s });
}
console.error('cages2 数量:', cages2.length, '首个笼 sum=', cages2[0].sum);

// 直接沿 sol 路径（按索引顺序）模拟放置，检测 cellOK 是否在某步误拒 sol 值
(function simulateSol() {
  const b = new Array(81).fill(0);
  const gmask = new Array(27).fill(0);
  const cellCage = new Array(81).fill(-1);
  cages2.forEach((cg, k) => cg.cells.forEach(i => (cellCage[i] = k)));
  const cageCells = cages2.map(cg => cg.cells);
  const cageSum = cages2.map(cg => cg.sum);
  const cageUsed = cages2.map(() => 0);
  const cageFilled = cages2.map(() => 0);
  const cageCnt = cages2.map(() => 0);
  function cellOK(i, v) {
    const bit = 1 << v;
    for (const gi of CELL_GROUPS[i]) if (gmask[gi] & bit) return false;
    const k = cellCage[i];
    if (k < 0) return true;
    if (cageUsed[k] & bit) return false;
    const remaining = cageSum[k] - cageFilled[k] - v;
    if (remaining < 0) return false;
    const emptyLeft = cageCells[k].length - cageCnt[k] - 1;
    if (emptyLeft === 0) { if (remaining !== 0) return false; }
    else if (allowedMask(remaining, emptyLeft, cageUsed[k] | bit) === 0) return false;
    return true;
  }
  function place(i, v) {
    b[i] = v; const bit = 1 << v;
    for (const gi of CELL_GROUPS[i]) gmask[gi] |= bit;
    const k = cellCage[i];
    if (k >= 0) { cageUsed[k] |= bit; cageFilled[k] += v; cageCnt[k]++; }
  }
  let firstReject = null;
  for (let i = 0; i < 81; i++) {
    const v = sol[i];
    if (!cellOK(i, v)) { firstReject = { i, r: (i / 9) | 0, c: i % 9, v, cage: cellCage[i] }; break; }
    place(i, v);
  }
  if (firstReject) console.error('沿sol路径首次误拒:', JSON.stringify(firstReject));
  else console.error('沿sol路径全部通过 cellOK（应能到达解）');
})();

const res = countSolutions(cages2, 200000);
console.error('结果:', JSON.stringify(res));

// sol 引导 DFS：完全复刻真实 DFS（每节点先 propagate），但强制选 sol 值，定位 propagate 是否误杀 sol 路径
(function solGuided() {
  const b = new Array(81).fill(0);
  const gmask = new Array(27).fill(0);
  const cellCage = new Array(81).fill(-1);
  cages2.forEach((cg, k) => cg.cells.forEach(i => (cellCage[i] = k)));
  const cageCells = cages2.map(cg => cg.cells);
  const cageSum = cages2.map(cg => cg.sum);
  const cageUsed = cages2.map(() => 0);
  const cageFilled = cages2.map(() => 0);
  const cageCnt = cages2.map(() => 0);
  function cellOK(i, v) {
    const bit = 1 << v;
    for (const gi of CELL_GROUPS[i]) if (gmask[gi] & bit) return false;
    const k = cellCage[i];
    if (k < 0) return true;
    if (cageUsed[k] & bit) return false;
    const remaining = cageSum[k] - cageFilled[k] - v;
    if (remaining < 0) return false;
    const emptyLeft = cageCells[k].length - cageCnt[k] - 1;
    if (emptyLeft === 0) { if (remaining !== 0) return false; }
    else if (allowedMask(remaining, emptyLeft, cageUsed[k] | bit) === 0) return false;
    return true;
  }
  function place(i, v) { b[i] = v; const bit = 1 << v; for (const gi of CELL_GROUPS[i]) gmask[gi] |= bit; const k = cellCage[i]; if (k >= 0) { cageUsed[k] |= bit; cageFilled[k] += v; cageCnt[k]++; } }
  function unplace(i, v) { b[i] = 0; const bit = 1 << v; for (const gi of CELL_GROUPS[i]) gmask[gi] &= ~bit; const k = cellCage[i]; if (k >= 0) { cageUsed[k] &= ~bit; cageFilled[k] -= v; cageCnt[k]--; } }
  function propagate(forced) {
    let changed = true;
    while (changed) {
      changed = false;
      for (let k = 0; k < cages2.length; k++) {
        let filled = 0, empty = 0; const empties = [];
        for (const i of cageCells[k]) { if (b[i] !== 0) filled += b[i]; else { empty++; empties.push(i); } }
        if (empty === 0) { if (filled !== cageSum[k]) return false; continue; }
        const remaining = cageSum[k] - filled;
        if (remaining < 0) return false;
        const allowed = allowedMask(remaining, empty, cageUsed[k]);
        if (!allowed) return false;
        for (let v = 1; v <= 9; v++) {
          const bit = 1 << v; if (!(allowed & bit)) continue;
          let spot = -1, cnt = 0;
          for (const i of empties) { if (cellOK(i, v)) { cnt++; spot = i; if (cnt > 1) break; } }
          if (cnt === 1 && b[spot] === 0) {
            if (sol[spot] !== v) console.error(`  [propagate误推] cage ${k} cell ${spot}(r${((spot/9)|0)},c${spot%9}) 推 v=${v} 但sol=${sol[spot]}`);
            place(spot, v); forced.push(spot); changed = true;
          }
        }
      }
    }
    return true;
  }
  function rollback(forced) { for (const i of forced) unplace(i, b[i]); }
  let failAt = null, placedSol = 0;
  function dfs() {
    const forced = [];
    if (!propagate(forced)) { rollback(forced); if (!failAt) failAt = { placedSol, b: b.slice() }; return; }
    let best = -1, bestCands = null;
    for (let i = 0; i < 81; i++) {
      if (b[i] !== 0) continue;
      const cands = [];
      for (let v = 1; v <= 9; v++) if (cellOK(i, v)) cands.push(v);
      if (cands.length === 0) { rollback(forced); if (!failAt) failAt = { placedSol, cell: i, b: b.slice() }; return; }
      if (!bestCands || cands.length < bestCands.length) { best = i; bestCands = cands; if (cands.length === 1) break; }
    }
    if (best === -1) { return; } // 完成
    const v = sol[best];
    if (!cellOK(best, v)) { if (!failAt) failAt = { placedSol, cell: best, solVal: v, msg: 'cellOK拒绝sol值' }; rollback(forced); return; }
    place(best, v); placedSol++; dfs(); unplace(best, v);
    rollback(forced);
  }
  dfs();
  if (failAt) console.error('sol引导DFS失败:', JSON.stringify(failAt));
  else console.error('sol引导DFS成功到达解（说明 propagate 未误杀 sol 路径——问题在别处）');
})();
