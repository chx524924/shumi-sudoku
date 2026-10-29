/* test_kakuro.cjs — 数和引擎自检 */
global.window = global;
require('./js/kakuro.js');
const K = global.Kakuro;
if (!K) { console.error('FAIL: Kakuro 未注册'); process.exit(1); }

let pass = 0, fail = 0;
function assert(cond, msg) { if (cond) { pass++; } else { fail++; console.error('  ✗ ' + msg); } }

const sizes = [6, 10, 16];
for (const size of sizes) {
  for (let i = 0; i < 30; i++) {
    const p = K.generate(size);
    assert(p && p.grid, `size=${size} #${i}: generate 返回有效对象`);
    if (!p || !p.grid) continue;
    // 纯逻辑可解（deductionSolve 不回溯）
    // ⚠ generate(size) 返回的 R/C = size + 2（外圈黑框），求解器必须传 p.R/p.C，
    //    传 size 会让求解器只读到棋盘左上角一小块，必然返回 null（2026-10-29 修正）
    const solved = K.deductionSolve(p.grid, p.R, p.C);
    assert(solved, `size=${size} #${i}: 纯逻辑可解 (deductionSolve 返回非 null)`);
    if (!solved) continue;
    // 解唯一
    const cnt = K.countSolutions(p.grid, p.R, p.C, 2);
    assert(cnt === 1, `size=${size} #${i}: 解唯一 countSolutions=${cnt}`);
  }
}
console.log(`数和: 通过 ${pass} / 失败 ${fail}`);
process.exit(fail ? 1 : 0);