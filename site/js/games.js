/*
 * games.js — 谜题注册表加载器
 * 每个引擎文件（nonogram.js / thermometers.js / …）在加载时把自身注册进
 * window.PuzzleGames[id]。本文件根据 URL ?g=<id> 取对应配置并启动 PuzzleCore。
 */
(function () {
  'use strict';
  const params = new URLSearchParams(location.search);
  const g = params.get('g') || 'nonogram';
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
  document.title = '数谜 ShuMi — ' + reg.title;
  window.PuzzleCore.init(reg);
  // 预热本地题库（各难度静态 JSON），render 内用同步 pickSync 抽题。
  // 注意必须用 d.name（render 的 pickSync 也用 name → fileKey 映射文件名），用 d.key 会预热到不存在的文件。
  if (window.Bank && reg.difficulties) {
    window.Bank.preload(reg.gameId, reg.difficulties.map(function (d) { return d.name || d.key; }));
  }
})();
