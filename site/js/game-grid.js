/* 游戏页底部游戏区：首页同款小卡网格。
 * 维护：新游戏正式上线时，在 GAMES 数组追加一条即可（group: logic 逻辑数谜 / sudoku 数独家族；
 * beta:true 为内测中，正式开放后去掉 beta 并确认 url 可达）。 */
(function (global) {
  'use strict';
  var GAMES = [
    // —— 逻辑数谜 ——
    { key: 'nonogram', name: '数织', en: 'Nonogram', url: 'nonogram.html', group: 'logic', desc: '按提示涂格，还原像素图案', art: '▦', bg: '#e4ebff', fg: '#1d4ed8' },
    { key: 'kakuro', name: '数和', en: 'Kakuro', url: 'kakuro.html', group: 'logic', desc: '填 1–9，段内和等于提示数', art: '∑', bg: '#fff4ec', fg: '#c24e10' },
    { key: 'thermometers', name: '温度计', en: 'Thermometers', url: 'thermometers.html', group: 'logic', beta: true, desc: '水银从球泡连续上升', art: '🌡', bg: '#fdeae5', fg: '#c2410c' },
    { key: 'slant', name: '划斜线', en: 'Slant', url: 'slant.html', group: 'logic', beta: true, desc: '每格一条斜线对齐角数', art: '╱╲', bg: '#e2f4ee', fg: '#0a7d6c' },
    { key: 'lightup', name: '点灯', en: 'Light Up', url: 'lightup.html', group: 'logic', beta: true, desc: '放灯照亮全盘，互不照射', art: '💡', bg: '#fdf0da', fg: '#b45309' },
    { key: 'slitherlink', name: '数回', en: 'Slitherlink', url: 'slitherlink.html', group: 'logic', beta: true, desc: '连出一条闭合回路', art: '⬡', bg: '#ede8fd', fg: '#6d4bd8' },
    { key: 'bridges', name: '搭桥', en: 'Bridges', url: 'bridges.html', group: 'logic', beta: true, desc: '岛间搭桥，连成一片', art: '⚉', bg: '#e4ebff', fg: '#1d4ed8' },
    // —— 数独家族 ——
    { key: 'sudoku', name: '标准数独', en: 'Classic', url: 'sudoku.html', group: 'sudoku', desc: '行、列、宫各填 1–9', art: '9×9', bg: '#e4ebff', fg: '#1d4ed8' },
    { key: 'genius', name: '九联数独', en: 'Genius', url: 'genius.html', group: 'sudoku', desc: '九张数独拼成 21×21 大盘', art: '21²', bg: '#e8ebf1', fg: '#151a22' },
    { key: 'killer', name: '杀手数独', en: 'Killer', url: 'killer.html', group: 'sudoku', desc: '虚线笼内和等于角标', art: '∑9', bg: '#fdeae5', fg: '#c2410c' },
    { key: 'vx', name: 'VX 数独', en: 'VX', url: 'vx.html', group: 'sudoku', desc: 'V 和为 5，X 和为 10', art: 'VX', bg: '#ede8fd', fg: '#6d4bd8' },
    { key: 'outside', name: '外提示数 3', en: 'Outside', url: 'outside.html', group: 'sudoku', desc: '盘外数在该行列前三格', art: '↥3', bg: '#fbe7f0', fg: '#be185d' },
    { key: 'consecutive', name: '连续数独', en: 'Consecutive', url: 'consecutive.html', group: 'sudoku', desc: '标记相邻差 1，无标记差≠1', art: '3·4', bg: '#e2f4ee', fg: '#0a7d6c' },
    { key: 'nonconsecutive', name: '不连续数独', en: 'Nonconsecutive', url: 'nonconsecutive.html', group: 'sudoku', desc: '相邻格数字绝不相邻', art: '1≠2', bg: '#e4ebff', fg: '#1d4ed8' },
    { key: 'jigsaw', name: '锯齿数独', en: 'Jigsaw', url: 'jigsaw.html', group: 'sudoku', desc: '不规则区域各填 1–9', art: '🧩', bg: '#fdf0da', fg: '#b45309' },
    { key: 'diagonal', name: '对角线数独', en: 'Sudoku X', url: 'diagonal.html', group: 'sudoku', desc: '两条对角线也各填 1–9', art: '✕', bg: '#e2f4ee', fg: '#0a7d6c' },
    { key: 'pyramid', name: '金字塔数独', en: 'Pyramid', url: 'pyramid.html', group: 'sudoku', desc: '四个金字塔区域各填 1–9', art: '△', bg: '#fdf0da', fg: '#b45309' },
    { key: 'pyramid-diag', name: '金字塔对角线', en: 'Pyramid X', url: 'pyramid-diag.html', group: 'sudoku', desc: '金字塔区域加对角线', art: '△✕', bg: '#fdeae5', fg: '#c2410c' },
    { key: 'honeycomb', name: '蜂巢数独', en: 'Honeycomb', url: 'honeycomb.html', group: 'sudoku', desc: '61 格蜂窝，每线连续不重复', art: '⬢', bg: '#fdf0da', fg: '#b45309' },
    { key: 'windoku', name: '窗口数独', en: 'Windoku', url: 'windoku.html', group: 'sudoku', desc: '四个窗口区域各填 1–9', art: '⊞', bg: '#e4ebff', fg: '#1d4ed8' },
    { key: 'window-diag', name: '窗口对角线', en: 'Window X', url: 'window-diag.html', group: 'sudoku', desc: '窗口区域加对角线', art: '⊞✕', bg: '#ede8fd', fg: '#6d4bd8' }
  ];

  function card(g, activeKey) {
    var cls = 'gb-card' + (g.key === activeKey ? ' is-current' : '') + (g.beta ? ' is-beta' : '');
    var inner =
      (g.beta ? '<span class="gb-badge">内测中</span>' : '') +
      '<span class="gb-art" style="background:' + g.bg + ';color:' + g.fg + '">' + g.art + '</span>' +
      '<span class="gb-name">' + g.name + '</span>' +
      '<span class="gb-en">' + g.en + '</span>' +
      '<span class="gb-desc2">' + g.desc + '</span>';
    if (g.beta) return '<div class="' + cls + '" aria-disabled="true" title="内测中，暂未开放">' + inner + '</div>';
    return '<a class="' + cls + '" data-key="' + g.key + '" href="' + g.url + '">' + inner + '</a>';
  }

  function renderInto(el, activeKey) {
    if (!el) return;
    var logic = GAMES.filter(function (g) { return g.group === 'logic'; });
    var sudoku = GAMES.filter(function (g) { return g.group === 'sudoku'; });
    el.innerHTML =
      '<div class="gb-head"><h2 class="gb-title">换个游戏玩</h2>' +
      '<span class="gb-desc">逻辑数谜 ' + logic.length + ' 款 · 数独家族 ' + sudoku.length + ' 款，点卡片直达</span></div>' +
      '<div class="gb-sub">逻辑数谜</div><div class="gb-grid">' +
      logic.map(function (g) { return card(g, activeKey); }).join('') + '</div>' +
      '<div class="gb-sub">数独家族</div><div class="gb-grid">' +
      sudoku.map(function (g) { return card(g, activeKey); }).join('') + '</div>';
  }

  global.GameGrid = { renderInto: renderInto, GAMES: GAMES };
})(window);
