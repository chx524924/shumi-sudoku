(function (global) {
  'use strict';
  const GRID_INNER = `<a class="game-card" data-key="variants" href="variants.html">
              <div class="thumb"><svg viewBox="0 0 245 150"><rect width="245" height="150" rx="12" fill="#0F141D"/><g stroke="#3C4A60" stroke-width="1.5"><line x1="81.6" y1="20" x2="81.6" y2="130"/><line x1="163.3" y1="20" x2="163.3" y2="130"/><line x1="20" y1="56.6" x2="225" y2="56.6"/><line x1="20" y1="93.3" x2="225" y2="93.3"/></g><g stroke="#2A3546" stroke-width="1"><line x1="54.4" y1="20" x2="54.4" y2="130"/><line x1="122.5" y1="20" x2="122.5" y2="130"/><line x1="190.5" y1="20" x2="190.5" y2="130"/><line x1="20" y1="38.3" x2="225" y2="38.3"/><line x1="20" y1="75" x2="225" y2="75"/><line x1="20" y1="111.6" x2="225" y2="111.6"/></g><g font-family="monospace" font-size="18" font-weight="600" fill="#E8ECF4" text-anchor="middle"><text x="37" y="52">5</text><text x="99" y="52">3</text><text x="143" y="52">8</text><text x="207" y="52">1</text><text x="37" y="89">9</text><text x="68" y="89">7</text><text x="143" y="89">4</text><text x="207" y="89">6</text><text x="99" y="124">2</text></g></svg></div>
              <h3>独！数之天下</h3>
              <span class="meta">标准 + 12 种变形数独</span>
            </a>
            <a class="game-card" data-key="nonogram" href="puzzle.html?g=nonogram">
              <div class="thumb"><svg viewBox="0 0 245 150"><rect width="245" height="150" rx="12" fill="#0F141D"/><g fill="#1B2230"><rect x="60" y="35" width="125" height="105" rx="6"/></g><g fill="#E8ECF4"><rect x="70" y="45" width="18" height="18"/><rect x="106" y="45" width="18" height="18"/><rect x="142" y="63" width="18" height="18"/><rect x="88" y="81" width="18" height="18"/><rect x="124" y="99" width="18" height="18"/><rect x="160" y="99" width="18" height="18"/></g><g font-family="monospace" font-size="10" fill="#7DB4FF"><text x="46" y="56">2</text><text x="46" y="92">3</text><text x="70" y="32">1</text><text x="124" y="32">2</text></g></svg></div>
              <h3>数织 Nonogram</h3>
              <span class="meta">像素逻辑画</span>
            </a>
            <a class="game-card" data-key="thermometers" href="puzzle.html?g=thermometers">
              <div class="thumb"><svg viewBox="0 0 245 150"><rect width="245" height="150" rx="12" fill="#0F141D"/><g transform="translate(122,75)"><rect x="-7" y="-45" width="14" height="70" rx="7" fill="#1B2230" stroke="#3C4A60"/><circle cx="0" cy="35" r="18" fill="#EF4444"/><rect x="-4" y="-40" width="8" height="62" rx="4" fill="#EF4444"/><g stroke="#243044"><line x1="-32" y1="-18" x2="32" y2="-18"/><line x1="-32" y1="2" x2="32" y2="2"/></g></g></svg></div>
              <h3>温度计 Thermometers</h3>
              <span class="meta">行列计数</span>
            </a>
            <a class="game-card" data-key="slant" href="puzzle.html?g=slant">
              <div class="thumb"><svg viewBox="0 0 245 150"><rect width="245" height="150" rx="12" fill="#0F141D"/><g transform="translate(70,30)"><g stroke="#3C4A60" stroke-width="1"><line x1="0" y1="0" x2="105" y2="0"/><line x1="0" y1="35" x2="105" y2="35"/><line x1="0" y1="70" x2="105" y2="70"/><line x1="0" y1="0" x2="0" y2="70"/><line x1="35" y1="0" x2="35" y2="70"/><line x1="70" y1="0" x2="70" y2="70"/><line x1="105" y1="0" x2="105" y2="70"/></g><g stroke="#3E8BFF" stroke-width="3"><line x1="2" y1="33" x2="33" y2="2"/><line x1="37" y1="68" x2="68" y2="37"/><line x1="72" y1="33" x2="103" y2="2"/><line x1="72" y1="68" x2="103" y2="37"/></g><g font-family="monospace" font-size="11" fill="#FBBF24"><text x="-3" y="-4">2</text><text x="33" y="-4">1</text><text x="70" y="-4">3</text></g></g></svg></div>
              <h3>划斜线 Slant</h3>
              <span class="meta">对角逻辑</span>
            </a>
            <a class="game-card" data-key="lightup" href="puzzle.html?g=lightup">
              <div class="thumb"><svg viewBox="0 0 245 150"><rect width="245" height="150" rx="12" fill="#0F141D"/><g transform="translate(70,30)"><g fill="#1B2230"><rect x="35" y="0" width="35" height="35"/><rect x="0" y="70" width="35" height="35"/><rect x="70" y="70" width="35" height="35"/></g><circle cx="52" cy="52" r="11" fill="#FBBF24"/><g stroke="#FBBF24" stroke-width="2" opacity=".7"><line x1="52" y1="52" x2="52" y2="10"/><line x1="52" y1="52" x2="52" y2="115"/><line x1="52" y1="52" x2="10" y2="52"/><line x1="52" y1="52" x2="115" y2="52"/></g></g></svg></div>
              <h3>点灯 Light Up</h3>
              <span class="meta">照明排布</span>
            </a>
            <a class="game-card" data-key="slitherlink" href="puzzle.html?g=slitherlink">
              <div class="thumb"><svg viewBox="0 0 245 150"><rect width="245" height="150" rx="12" fill="#0F141D"/><g transform="translate(72,32)" fill="none" stroke="#34D399" stroke-width="3"><polyline points="0,0 70,0 70,35 35,35 35,70 105,70 105,35 105,0 140,0 140,105 0,105 0,0"/></g></svg></div>
              <h3>数回 Slitherlink</h3>
              <span class="meta">一笔回路</span>
            </a>
            <a class="game-card" data-key="bridges" href="puzzle.html?g=bridges">
              <div class="thumb"><svg viewBox="0 0 245 150"><rect width="245" height="150" rx="12" fill="#0F141D"/><g transform="translate(75,35)"><g fill="#3E8BFF"><circle cx="20" cy="20" r="13"/><circle cx="100" cy="20" r="13"/><circle cx="60" cy="80" r="13"/><circle cx="140" cy="80" r="13"/></g><g stroke="#E8ECF4" stroke-width="3"><line x1="33" y1="20" x2="87" y2="20"/><line x1="20" y1="33" x2="20" y2="67"/><line x1="100" y1="33" x2="100" y2="67"/><line x1="73" y1="80" x2="127" y2="80"/></g><g font-family="monospace" font-size="12" fill="#fff" text-anchor="middle"><text x="20" y="25">3</text><text x="100" y="25">2</text><text x="60" y="85">4</text><text x="140" y="85">1</text></g></g></svg></div>
              <h3>搭桥 Bridges</h3>
              <span class="meta">岛屿连桥</span>
            </a>
            <a class="game-card" data-key="kakuro" href="puzzle.html?g=kakuro">
              <div class="thumb"><svg viewBox="0 0 245 150"><rect width="245" height="150" rx="12" fill="#0F141D"/><g transform="translate(72,33)"><rect x="0" y="0" width="105" height="84" rx="4" fill="#1B2230"/><g fill="#0F141D" stroke="#3C4A60"><rect x="0" y="0" width="35" height="28"/><rect x="0" y="56" width="35" height="28"/><rect x="70" y="0" width="35" height="28"/><rect x="35" y="28" width="35" height="28"/><rect x="70" y="56" width="35" height="28"/></g><g font-family="monospace" font-size="10" fill="#7DB4FF"><text x="4" y="18">12</text><text x="4" y="74">9</text><text x="74" y="18">15</text><text x="74" y="74">7</text></g><g font-family="monospace" font-size="12" fill="#E8ECF4" text-anchor="middle"><text x="52" y="20">3</text><text x="17" y="48">1</text><text x="52" y="48">4</text><text x="87" y="48">2</text><text x="17" y="76">2</text><text x="52" y="76">3</text><text x="87" y="76">1</text></g></g></svg></div>
              <h3>卡库罗 Kakuro</h3>
              <span class="meta">加法填空</span>
            </a>`;
  function renderInto(el, activeKey) {
    if (!el) return;
    el.innerHTML =
      '<section id="games">' +
        '<div class="section-head" style="padding:0">' +
          '<span class="pill-title">数谜大集合</span>' +
          '<p class="sec-desc">点击卡片进入游戏大厅，选择难度后正式开局。</p>' +
        '</div>' +
        '<div class="game-grid">' + GRID_INNER + '</div>' +
      '</section>';
    if (activeKey) {
      el.querySelectorAll('.game-card').forEach(c => {
        if (c.getAttribute('data-key') === activeKey) c.classList.add('is-current');
      });
    }
  }
  global.GameGrid = { renderInto };
})(window);
