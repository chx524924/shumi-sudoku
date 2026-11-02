/*
 * score.js — 数谜统一积分算法（浏览器 + Node 双端复用，零依赖、无构建）
 *
 * 规则（2026-11 版，按产品要求固化）：
 *   1) 得分区间 [1.00, 10.00]；
 *   2) 末位（rank === total）恒为 1.00；
 *   3) 同一名次，榜上人数越多得分越高（绝不因人多而降分）；
 *   4) 同榜内名次越靠后得分越低，曲线为向上开口的抛物线。
 *
 * 公式：
 *   q = (total - rank) / (total - 1)      // 0 = 末位，1 = 第 1 名
 *   S = 1 + 9 · q^α                       // α 默认 2 → 抛物线
 *   score = round(S × 100) / 100
 *
 * 为什么这个写法满足第 3 条：
 *   固定 rank 时，q 对 total 的导数 = (rank-1)/(total-1)^2 ≥ 0，
 *   所以人数增加 q 单调不减 → 分数单调不减。末位 rank=total 时 q 恒为 0。
 *
 * 用法：
 *   浏览器：<script src="js/score.js"></script> → window.Score
 *   Node  ：const Score = require('./js/score.js')
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Score = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var ALPHA = 2;      // 曲线指数：2 = 抛物线（默认）；>2 头部更陡，<2 更平缓
  var MIN = 1;        // 最低分
  var MAX = 10;       // 最高分

  // 单人得分：rank 从 1 开始，total 为该榜玩家数
  function score(rank, total, alpha) {
    rank = Math.floor(Number(rank) || 0);
    total = Math.floor(Number(total) || 0);
    var a = Number(alpha) > 0 ? Number(alpha) : ALPHA;
    if (rank < 1 || total < 1 || rank > total) return 0;
    // 榜上只有自己：他就是第 1 名 → 满分 10.00（产品 2026-11 明确）
    if (total === 1) return MAX;
    var q = (total - rank) / (total - 1);   // 末位 q=0 → 1.00；第 1 名 q=1 → 10.00
    var s = MIN + (MAX - MIN) * Math.pow(q, a);
    return Math.round(s * 100) / 100;
  }

  // 把「已按成绩升序排好的玩家数组」转成带名次与得分的榜
  // items: [{ uid, name, v }]，v 越小越好（用时 / 平均用时）
  // 并列处理：竞赛排名（1,2,2,4），并列者取该并列的最小名次
  function rankBoard(items, alpha) {
    var arr = (items || []).slice().sort(function (a, b) {
      return (a.v - b.v) || String(a.uid).localeCompare(String(b.uid));
    });
    var total = arr.length;
    var out = [];
    for (var i = 0; i < total; i++) {
      var rank = i + 1;
      if (i > 0 && arr[i].v === arr[i - 1].v) rank = out[i - 1].rank;
      out.push({
        uid: arr[i].uid,
        name: arr[i].name,
        v: arr[i].v,
        rank: rank,
        total: total,
        score: score(rank, total, alpha),
      });
    }
    return out;
  }

  // 求某个 uid 在榜上的条目（没有则 null）
  function findMe(board, uid) {
    if (!board || !uid) return null;
    for (var i = 0; i < board.length; i++) if (board[i].uid === uid) return board[i];
    return null;
  }

  return { score: score, rankBoard: rankBoard, findMe: findMe, ALPHA: ALPHA, MIN: MIN, MAX: MAX };
});
