// 实测：外提示数独能否在"删空整条提示(窗口)"后仍保持唯一解。
// 用于确定 #3 难度梯度（空缺提示越多越难）是否可行。
const path = require('path');
const OG = require(path.join(__dirname, '..', 'js', 'outside-gen.js'));

// 加载 VariantsData 仅用于 makeOutsideFromSolution 对照（可选）
let VD = null;
try { VD = require(path.join(__dirname, '..', 'js', 'variants-data.js')); } catch (e) {}

// 把 36 窗口完整 3 数字提示，贪心尝试逐个删除，每次用求解器验证唯一性。
// 返回能删到的最少窗口数（越强删除能力 → 难度空间越大）。
function maxRemovable(sol) {
  let hints = OG.allWindows().map(w => ({
    side: w.side, idx: w.idx, cells: w.cells,
    digits: [...new Set(w.cells.map(i => sol[i]))].sort((a, b) => a - b),
  }));
  // 先全 3 数字，求解器应报唯一
  const full = OG.countSolutions(hints, 300000);
  if (!full.complete || full.count !== 1) return { fullUnique: false, removable: -1, remaining: hints.length };
  // 贪心删除：随机顺序，能删就删
  const order = hints.map((_, k) => k);
  for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
  let removed = 0;
  // 反复扫描：删一条 → 验证；若某轮没有任何一条能删，停止
  let progressed = true;
  while (progressed) {
    progressed = false;
    for (const k of order) {
      if (!hints[k]) continue;
      const trial = hints.filter((h, i) => i !== k && h);
      const r = OG.countSolutions(trial, 300000);
      if (r.complete && r.count === 1) { hints[k] = null; removed++; progressed = true; }
    }
  }
  const remaining = hints.filter(Boolean).length;
  return { fullUnique: true, removable: removed, remaining };
}

let totRemovable = 0, minRemaining = 99, maxRemaining = 0, ok = 0;
const N = 12;
for (let t = 0; t < N; t++) {
  const sol = OG.genSolution();
  if (!sol) { console.log('genSolution 失败'); continue; }
  const r = maxRemovable(sol);
  if (!r.fullUnique) { console.log('样例' + t + ': 满提示竟非唯一（异常）'); continue; }
  ok++; totRemovable += r.removable; minRemaining = Math.min(minRemaining, r.remaining); maxRemaining = Math.max(maxRemaining, r.remaining);
  console.log(`样例${t}: 可删 ${r.removable}/36, 剩余 ${r.remaining}`);
}
console.log('---');
console.log(`满提示均唯一: ${ok}/${N}`);
if (ok) console.log(`平均可删 ${(totRemovable / ok).toFixed(1)} 条; 剩余窗口范围 ${minRemaining}~${maxRemaining}`);
