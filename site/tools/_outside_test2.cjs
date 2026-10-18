// 验证新 outside-gen：全 6 档唯一性（独立朴素求解器交叉校验）+ 提示数梯度 + 耗时
const path = require('path');
const OG = require(path.join(__dirname, '..', 'js', 'outside-gen.js'));

const IDX = (r, c) => r * 9 + c;
const GROUPS = [];
for (let r = 0; r < 9; r++) { const g = []; for (let c = 0; c < 9; c++) g.push(IDX(r, c)); GROUPS.push(g); }
for (let c = 0; c < 9; c++) { const g = []; for (let r = 0; r < 9; r++) g.push(IDX(r, c)); GROUPS.push(g); }
for (let br = 0; br < 3; br++) for (let bc = 0; bc < 3; bc++) { const g = []; for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) g.push(IDX(br * 3 + r, bc * 3 + c)); GROUPS.push(g); }
const CELL_GROUPS = Array.from({ length: 81 }, () => []);
GROUPS.forEach((g, gi) => g.forEach(i => CELL_GROUPS[i].push(gi)));

// 独立朴素求解器（标准数独约束 + 窗口满足性叶子校验；中间仅做"窗口已满却缺数字"矛盾剪枝）
// 注意：外提示是满足性约束（数字须出现在窗口内），不能在中途剪枝，只在棋盘填满的叶子校验。
function indepCount(hints, limit) {
  const b = new Array(81).fill(0);
  const gmask = new Array(27).fill(0);
  let count = 0, nodes = 0; const NODE_BUDGET = 8_000_000;
  function cellOK(i, v) { const bit = 1 << v; for (const gi of CELL_GROUPS[i]) if (gmask[gi] & bit) return false; return true; }
  function place(i, v) { b[i] = v; const bit = 1 << v; for (const gi of CELL_GROUPS[i]) gmask[gi] |= bit; }
  function unplace(i, v) { b[i] = 0; const bit = 1 << v; for (const gi of CELL_GROUPS[i]) gmask[gi] &= ~bit; }
  // 矛盾剪枝：窗口已填满却仍有提示数字未出现 → 此路必死
  function winContradiction() {
    for (const h of hints) {
      const got = new Set();
      let empties = 0;
      for (const i of h.cells) { if (b[i]) got.add(b[i]); else empties++; }
      if (empties === 0) for (const d of h.digits) if (!got.has(d)) return true;
    }
    return false;
  }
  function winOK() {
    for (const h of hints) {
      const got = new Set();
      for (const i of h.cells) if (b[i]) got.add(b[i]);
      for (const d of h.digits) if (!got.has(d)) return false;
    }
    return true;
  }
  function dfs() {
    if (count >= limit || nodes > NODE_BUDGET) return;
    nodes++;
    let best = -1, bestC = null;
    for (let i = 0; i < 81; i++) { if (b[i] !== 0) continue; const cd = []; for (let v = 1; v <= 9; v++) if (cellOK(i, v)) cd.push(v); if (!cd.length) return; if (!bestC || cd.length < bestC.length) { best = i; bestC = cd; if (cd.length === 1) break; } }
    if (best === -1) { if (winOK()) count++; return; }
    for (const v of bestC) { place(best, v); if (!winContradiction()) dfs(); unplace(best, v); if (count >= limit) return; }
  }
  dfs();
  return count;
}

const levels = ['简单', '中等', '困难', '每日', '每周', '每月'];
for (const lvl of levels) {
  for (let t = 0; t < 3; t++) {
    const s = Date.now();
    const out = OG.generate({ id: 'outside' }, lvl);
    const ms = Date.now() - s;
    const ext = out.extras.outside;
    const hints = [];
    for (let c = 0; c < 9; c++) for (const side of ['top', 'bottom', 'left', 'right']) {
      const str = ext[side][c]; if (!str) continue;
      const cells = side === 'top' ? [IDX(0, c), IDX(1, c), IDX(2, c)]
        : side === 'bottom' ? [IDX(8, c), IDX(7, c), IDX(6, c)]
          : side === 'left' ? [IDX(c, 0), IDX(c, 1), IDX(c, 2)]
            : [IDX(c, 8), IDX(c, 7), IDX(c, 6)];
      hints.push({ side, cells, digits: str.split(',').map(Number) });
    }
    const indep = indepCount(hints, 2);
    const n3 = hints.filter(h => h.digits.length === 3).length;
    const empty = 36 - hints.length;
    console.log(`${lvl}#${t}: 生成=${ms}ms 提示数=${hints.length}(空缺${empty}) n3=${n3} 独立解数=${indep} ${indep === 1 ? '唯一✓' : '⚠非唯一'}`);
  }
}
