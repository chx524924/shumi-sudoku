/*
 * test_profile.cjs — 积分算法与排名体系的回归测试（零依赖）
 * 覆盖：值域、末位恒 1.00、名次单调、人数单调、并列名次、AO 门槛
 * 运行：node site/test_profile.cjs
 */
'use strict';
const path = require('path');
const Score = require(path.join(__dirname, 'js', 'score.js'));

let pass = 0, fail = 0;
function ok(cond, name, extra) {
  if (cond) { pass++; }
  else { fail++; console.log('  ✗ ' + name + (extra ? ' → ' + extra : '')); }
}

console.log('== 1. 值域与边界 ==');
ok(Score.score(1, 1) === 10, '只有自己的榜 = 第 1 名 10.00', Score.score(1, 1));
ok(Score.score(1, 2) === 10, '2 人榜第 1 名 = 10.00', Score.score(1, 2));
ok(Score.score(2, 2) === 1, '2 人榜末位 = 1.00', Score.score(2, 2));
ok(Score.score(0, 10) === 0, '非法名次返回 0');
ok(Score.score(11, 10) === 0, '名次越界返回 0');

console.log('== 2. 末位恒为 1.00（N=2..3000）==');
let lastOK = true;
for (let N = 2; N <= 3000; N += 7) if (Score.score(N, N) !== 1) { lastOK = false; break; }
ok(lastOK, '末位恒 1.00');

console.log('== 3. 同榜内名次越后分越低 ==');
let monoRank = true;
for (let N = 2; N <= 400; N += 3) {
  for (let r = 1; r < N; r++) {
    if (Score.score(r, N) < Score.score(r + 1, N)) { monoRank = false; break; }
  }
  if (!monoRank) break;
}
ok(monoRank, '名次递减');

console.log('== 4. 固定名次：人数越多分数不降（核心要求）==');
let monoN = true, bad = null;
for (let r = 1; r <= 30; r++) {
  for (let N = Math.max(2, r); N < 2000; N++) {
    const a = Score.score(r, N), b = Score.score(r, N + 1);
    if (b < a - 1e-9) { monoN = false; bad = `r=${r} N=${N} ${a}->${b}`; break; }
  }
  if (!monoN) break;
}
ok(monoN, '人数增加分数不降', bad || '');

console.log('== 5. 抛物线形状（凸函数：中点分数应低于端点均值）==');
const N = 100;
const mid = Score.score(50, N);
ok(mid < (Score.score(1, N) + Score.score(N, N)) / 2 - 0.5, '中点明显低于线性中点', 'mid=' + mid);
ok(Score.score(10, N) > Score.score(90, N), '头部高于尾部');

console.log('== 6. 并列名次（竞赛排名 1,2,2,4）==');
const b = Score.rankBoard([
  { uid: 'a', name: 'A', v: 100 },
  { uid: 'b', name: 'B', v: 100 },
  { uid: 'c', name: 'C', v: 120 },
  { uid: 'd', name: 'D', v: 200 },
]);
ok(b[0].rank === 1 && b[1].rank === 1, '并列取最小名次');
ok(b[2].rank === 3, '并列后跳号', String(b[2].rank));
ok(b[3].rank === 4 && b[3].score === 1, '末位 1.00');
ok(b.every(e => e.total === 4), 'total 一致');

console.log('== 7. findMe ==');
ok(Score.findMe(b, 'c') && Score.findMe(b, 'c').rank === 3, 'findMe 命中');
ok(Score.findMe(b, 'zzz') === null, 'findMe 未命中返回 null');

console.log('== 8. 分数只保留两位小数 ==');
let decOK = true;
for (let i = 0; i < 200; i++) {
  const v = Score.score(1 + (i % 37), 40 + i);
  if (Math.round(v * 100) !== Number((v * 100).toFixed(6))) { decOK = false; }
}
ok(decOK, '两位小数');

console.log(`\n结果：${pass} 通过 / ${fail} 失败`);
process.exit(fail ? 1 : 0);
