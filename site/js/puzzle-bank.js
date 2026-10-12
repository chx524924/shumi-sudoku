/*
 * puzzle-bank.js — 数谜 ShuMi 题库客户端（零依赖）
 * 任何游戏、任何难度生成的题目都会登记入库，拿到全局唯一题目 ID。
 * 用途：后续按 ID 重玩历史题目 / 每日每周每月固定题 / 收费回放。
 * 上报为 fire-and-forget：网络失败不影响游戏进行。
 *
 * 用法：const pid = await PuzzleBank.register('nonogram', '每日谜题', puzzleData);
 *       const p = await PuzzleBank.byId(pid);          // 取回题目数据
 *       const list = await PuzzleBank.list('nonogram', '每日谜题'); // 某游戏某难度的历史题
 */
window.PuzzleBank = (function () {
  'use strict';

  var CODE = {
    sudoku: 'SD', variants: 'VR', genius: 'GE', nonogram: 'NM',
    thermometers: 'TH', slant: 'SL', lightup: 'LU',
    slitherlink: 'SK', bridges: 'BR', kakuro: 'KK'
  };

  function codeOf(game) {
    return CODE[game] || String(game || 'PZ').replace(/[^a-zA-Z]/g, '').slice(0, 2).toUpperCase() || 'PZ';
  }

  async function register(game, level, data) {
    try {
      var r = await fetch('/api/puzzle/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ game: game, level: level, data: data })
      });
      var j = await r.json();
      if (j && j.ok && j.id) return j.id;
    } catch (e) { /* 静默失败，不影响游戏 */ }
    return null;
  }

  async function byId(id) {
    try {
      var r = await fetch('/api/puzzle?id=' + encodeURIComponent(id));
      var j = await r.json();
      if (j && j.ok) return j.puzzle || null;
    } catch (e) {}
    return null;
  }

  async function list(game, level) {
    try {
      var q = '/api/puzzles?game=' + encodeURIComponent(game || '');
      if (level) q += '&level=' + encodeURIComponent(level);
      var r = await fetch(q);
      var j = await r.json();
      if (j && j.ok) return j.list || [];
    } catch (e) {}
    return [];
  }

  return { register: register, byId: byId, list: list, codeOf: codeOf };
})();
