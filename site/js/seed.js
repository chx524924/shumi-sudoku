/* ===== 数谜 ShuMi — 期号种子随机（确定性生成兜底） =====
 * 作用：同样的 seed（游戏 + 难度 + 期号）=> 同样的伪随机序列 => 同样的题目。
 * 这样即使某期题库还没补齐，所有玩家本地生成的也是同一道题（不再各人一题）。
 * 用法：Seed.run('sudoku|每日数独|2026-10-25', () => 生成函数())
 * 注意：生成函数内若使用 Date.now() 做限时判断（如温度计），结果可能不完全一致；
 *       这类游戏仍以静态题库为主，种子生成只作兜底。
 */
(function (global) {
  'use strict';

  function hashStr(s) {
    var h = 2166136261 >>> 0;
    for (var i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return h >>> 0;
  }

  function mulberry32(a) {
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // 用确定性随机替换 Math.random 执行 fn，结束后恢复
  function run(seed, fn) {
    var orig = Math.random;
    Math.random = mulberry32(hashStr(String(seed || '')));
    try {
      return fn();
    } finally {
      Math.random = orig;
    }
  }

  global.Seed = { run: run, hash: hashStr };
})(typeof window !== 'undefined' ? window : globalThis);
