/*
 * games.js — 谜题注册表加载器
 * 每个引擎文件（nonogram.js / thermometers.js / …）在加载时把自身注册进
 * window.PuzzleGames[id]。本文件根据 URL ?g=<id> 取对应配置并启动 PuzzleCore。
 */
(function () {
  'use strict';
  const params = new URLSearchParams(location.search);
  // 独立页面（nonogram.html / kakuro.html …）用 __PUZZLE_G__ 指定游戏；
  // 旧的集合页 puzzle.html?g=xxx 仍然优先按参数走，链接不受影响。
  const g = params.get('g') || window.__PUZZLE_G__ || 'nonogram';
  const reg = window.PuzzleGames && window.PuzzleGames[g];
  const titleEl = document.getElementById('game-title');
  const descEl = document.getElementById('game-desc');

  if (!reg) {
    if (titleEl) titleEl.textContent = '游戏未找到';
    if (descEl) descEl.textContent = '暂不支持的游戏：' + g;
    return;
  }
  if (titleEl) titleEl.textContent = reg.title;
  if (descEl) descEl.textContent = reg.desc || '';
  // 独立页已有自己的静态 <title>（关键词前置），不覆盖；集合页才动态改写
  if (!window.__PUZZLE_G__) document.title = '数谜 ShuMi — ' + reg.title;
  window.PuzzleCore.init(reg);
  // 预热本地题库（各难度静态 JSON），render 内用同步 pickSync 抽题。
  // 注意必须用 d.name（render 的 pickSync 也用 name → fileKey 映射文件名），用 d.key 会预热到不存在的文件。
  if (window.Bank && reg.difficulties) {
    window.Bank.preload(reg.gameId, reg.difficulties.map(function (d) { return d.name || d.key; }));
  }
})();
