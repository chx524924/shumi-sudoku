/* test_bridges.cjs — 搭桥引擎自检 */
global.window = global;
require('./js/bridges.js');
const B = global.Bridges;
if (!B) { console.error('FAIL: Bridges 未注册'); process.exit(1); }

let pass = 0, fail = 0;
function assert(cond, msg) { if (cond) { pass++; } else { fail++; console.error('  ✗ ' + msg); } }

const sizes = [7, 10, 15];
for (const size of sizes) {
  for (let i = 0; i < 30; i++) {
    const p = B.generate(size);
    assert(p && p.islands, `size=${size} #${i}: generate 返回有效对象`);
    if (!p || !p.islands) continue;
    const solved = B.solve(p.islands, size, size);
    assert(solved, `size=${size} #${i}: 纯逻辑可解 (solve 返回非 null)`);
    if (!solved) continue;
    const cnt = B.countSolutions(p.islands, size, size);
    assert(cnt === 1, `size=${size} #${i}: 解唯一 countSolutions=${cnt}`);
  }
}
console.log(`搭桥: 通过 ${pass} / 失败 ${fail}`);
process.exit(fail ? 1 : 0);