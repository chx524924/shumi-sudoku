/* test_slitherlink.cjs — 数回引擎自检 */
global.window = global;
require('./js/slitherlink.js');
const S = global.Slitherlink;
if (!S) { console.error('FAIL: Slitherlink 未注册'); process.exit(1); }

let pass = 0, fail = 0;
function assert(cond, msg) { if (cond) { pass++; } else { fail++; console.error('  ✗ ' + msg); } }

const sizes = [7, 10, 15];
for (const size of sizes) {
  for (let i = 0; i < 20; i++) {
    const p = S.generate(size);
    assert(p && p.clues, `size=${size} #${i}: generate 返回有效对象`);
    if (!p || !p.clues) continue;
    const solved = S.solve(p.clues, size, size);
    assert(solved, `size=${size} #${i}: 纯逻辑可解 (solve 返回非 null)`);
    if (!solved) continue;
    const cnt = S.countSolutions(p.clues, size, size);
    assert(cnt === 1, `size=${size} #${i}: 解唯一 countSolutions=${cnt}`);
  }
}
console.log(`数回: 通过 ${pass} / 失败 ${fail}`);
process.exit(fail ? 1 : 0);