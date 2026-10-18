const path = require('path');
const KG = require(path.join(__dirname, '..', 'js', 'killer-gen.js'));

const N = 9;
const IDX = (r, c) => r * N + c;
function buildGroups() {
  const G = [];
  for (let r = 0; r < 9; r++) { const g = []; for (let c = 0; c < 9; c++) g.push(IDX(r, c)); G.push(g); }
  for (let c = 0; c < 9; c++) { const g = []; for (let r = 0; r < 9; r++) g.push(IDX(r, c)); G.push(g); }
  for (let br = 0; br < 3; br++) for (let bc = 0; bc < 3; bc++) { const g = []; for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) g.push(IDX(br * 3 + r, bc * 3 + c)); G.push(g); }
  return G;
}
const GROUPS = buildGroups();
const CELL_GROUPS = Array.from({ length: 81 }, () => []);
GROUPS.forEach((g, gi) => g.forEach(i => CELL_GROUPS[i].push(gi)));

// 朴素求解器：标准数独回溯，完成时校验笼和
function naiveSolve(cages, maxCount) {
  const b = new Array(81).fill(0);
  const gmask = new Array(27).fill(0);
  let count = 0, nodes = 0;
  function cellOK(i, v) {
    const bit = 1 << v;
    for (const gi of CELL_GROUPS[i]) if (gmask[gi] & bit) return false;
    return true;
  }
  function place(i, v) { b[i] = v; const bit = 1 << v; for (const gi of CELL_GROUPS[i]) gmask[gi] |= bit; }
  function unplace(i, v) { b[i] = 0; const bit = 1 << v; for (const gi of CELL_GROUPS[i]) gmask[gi] &= ~bit; }
  function checkCages() {
    for (const cg of cages) {
      let s = 0; let seen = 0;
      for (const i of cg.cells) { s += b[i]; seen |= (1 << b[i]); }
      if (s !== cg.sum) return false;
      // 不重复：每格不同数字 → seen 有 cells.length 个 bit
      if (cg.cells.length !== popcount(seen)) return false;
    }
    return true;
  }
  function popcount(x) { let c = 0; while (x) { c += x & 1; x >>= 1; } return c; }
  function dfs() {
    if (count >= maxCount) return;
    if (++nodes > 2000000) return;
    let best = -1, bestCands = null;
    for (let i = 0; i < 81; i++) {
      if (b[i] !== 0) continue;
      const cands = [];
      for (let v = 1; v <= 9; v++) if (cellOK(i, v)) cands.push(v);
      if (cands.length === 0) return;
      if (!bestCands || cands.length < bestCands.length) { best = i; bestCands = cands; if (cands.length === 1) break; }
    }
    if (best === -1) { if (checkCages()) count++; return; }
    for (const v of bestCands) { place(best, v); dfs(); unplace(best, v); if (count >= maxCount) return; }
  }
  dfs();
  return { count, nodes };
}

const sol = KG.genSolution();
// 3 格行笼
const cages2 = [];
for (let r = 0; r < 9; r++) for (let g = 0; g < 3; g++) {
  const cells = []; for (let c = g * 3; c < g * 3 + 3; c++) cells.push(r * 9 + c);
  let s = 0; cells.forEach(i => s += sol[i]); cages2.push({ cells, sum: s });
}
const naive = naiveSolve(cages2, 5);
console.log('naive 3格行笼:', JSON.stringify(naive));
const kg = KG.countSolutions(cages2, 500000);
console.log('KG   3格行笼:', JSON.stringify(kg));

// 行笼（弱约束，应多解）
const rowCages = [];
for (let r = 0; r < 9; r++) { const cells = []; for (let c = 0; c < 9; c++) cells.push(r * 9 + c); rowCages.push({ cells, sum: 45 }); }
console.log('naive 行笼:', JSON.stringify(naiveSolve(rowCages, 3)));
console.log('KG   行笼:', JSON.stringify(KG.countSolutions(rowCages, 500000)));
