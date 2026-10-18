const path = require('path');
const KG = require(path.join(__dirname, '..', 'js', 'killer-gen.js'));

// 暴力枚举 k 个不同数字(1-9, 排除 usedMask) 求和=remaining 的可行数字集
function brute(remaining, k, usedMask) {
  let m = 0;
  const used = [];
  for (let v = 1; v <= 9; v++) if (!(usedMask & (1 << v))) used.push(v);
  (function rec(start, left, sumLeft, mask) {
    if (left === 0) { if (sumLeft === 0) m |= mask; return; }
    for (let i = start; i < used.length; i++) {
      const v = used[i];
      if (v > sumLeft) break;
      rec(i + 1, left - 1, sumLeft - v, mask | (1 << v));
    }
  })(0, k, remaining, 0);
  return m;
}

// 对比 allowedMask (通过 countSolutions 内部不可直接访问，改测生成器的行为)
// 直接重新实现对比：把 killer-gen 的 allowedMask 复制过来测
function kgAllowed(remaining, k, usedMask) {
  // 复制 killer-gen 内部（经我的修改）的逻辑
  const COMBO = new Map();
  const avail = [];
  for (let v = 1; v <= 9; v++) if (!(usedMask & (1 << v))) avail.push(v);
  let m = 0;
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
  return m;
}

let mismatches = 0;
for (let k = 1; k <= 8; k++) {
  for (let remaining = 1; remaining <= 45; remaining++) {
    for (let um = 0; um < (1 << 10); um += 37) { // 抽样 usedMask
      const a = kgAllowed(remaining, k, um);
      const b = brute(remaining, k, um);
      if (a !== b) {
        mismatches++;
        if (mismatches <= 20) console.log(`MISMATCH k=${k} rem=${remaining} um=${um} kg=${a} brute=${b}`);
      }
    }
  }
}
console.log('总不匹配:', mismatches);

// 额外：单个典型笼 (sum=17, 2格, used=0) 应输出 0b1100000000? 实际 8+9=17 仅一组
console.log('sum17 k2 um0 ->', kgAllowed(17, 2, 0).toString(2), '(期望含 bit8,bit9 => 8+9)');
console.log('sum6  k3 um0 ->', kgAllowed(6, 3, 0).toString(2), '(期望 1110=bit1,2,3)');
console.log('sum45 k9 um0 ->', kgAllowed(45, 9, 0).toString(2), '(期望 1111111110)');
