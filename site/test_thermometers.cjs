/* test_thermometers.cjs — 温度计引擎自检 */
global.window = global;
require('./js/thermometers.js');
const T = global.Thermometers;
if (!T) { console.error('FAIL: Thermometers 未注册'); process.exit(1); }

let pass = 0, fail = 0;
function assert(cond, msg) { if (cond) { pass++; } else { fail++; console.error('  ✗ ' + msg); } }

const sizes = [5, 6, 7];
for (const size of sizes) {
  for (let i = 0; i < 30; i++) {
    const p = T.generate(size);
    assert(p && p.solution, `size=${size} #${i}: generate 返回有效对象`);
    if (!p || !p.solution) continue;
    const solved = T.solve(p.clues, p.thermos, size, size);
    assert(solved, `size=${size} #${i}: 纯逻辑可解 (solve 返回非 null)`);
    if (!solved) continue;
    const cnt = T.countSolutions(p.clues, p.thermos, size, size);
    assert(cnt === 1, `size=${size} #${i}: 解唯一 countSolutions=${cnt}`);
    for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) {
      assert(solved[r][c] === p.solution[r][c], `size=${size} #${i}: 解在 (${r},${c}) 一致`);
    }
  }
}
console.log(`温度计: 通过 ${pass} / 失败 ${fail}`);
process.exit(fail ? 1 : 0);