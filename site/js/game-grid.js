(function (global) {
  'use strict';
  // 底部「数谜大集合」：分「数谜 / 数独」两块，全部游戏一览无遗、一次点击直达
  const MZ_GRID = `
            <a class="game-card" data-key="nonogram" href="nonogram.html">
              <div class="thumb"><svg viewBox="0 0 245 150"><rect width="245" height="150" rx="12" fill="#0F141D"/><g fill="#1B2230"><rect x="60" y="35" width="125" height="105" rx="6"/></g><g fill="#E8ECF4"><rect x="70" y="45" width="18" height="18"/><rect x="106" y="45" width="18" height="18"/><rect x="142" y="63" width="18" height="18"/><rect x="88" y="81" width="18" height="18"/><rect x="124" y="99" width="18" height="18"/><rect x="160" y="99" width="18" height="18"/></g><g font-family="monospace" font-size="10" fill="#7DB4FF"><text x="46" y="56">2</text><text x="46" y="92">3</text><text x="70" y="32">1</text><text x="124" y="32">2</text></g></svg></div>
              <h3>数织 Nonogram</h3>
              <span class="meta">像素逻辑画</span>
            </a>
            <div class="game-card game-soon" aria-disabled="true" title="内测中，暂未开放" style="opacity:.55;cursor:not-allowed">
              <div class="thumb"><svg viewBox="0 0 245 150"><rect width="245" height="150" rx="12" fill="#0F141D"/><g transform="translate(122,75)"><rect x="-7" y="-45" width="14" height="70" rx="7" fill="#1B2230" stroke="#3C4A60"/><circle cx="0" cy="35" r="18" fill="#EF4444"/><rect x="-4" y="-40" width="8" height="62" rx="4" fill="#EF4444"/><g stroke="#243044"><line x1="-32" y1="-18" x2="32" y2="-18"/><line x1="-32" y1="2" x2="32" y2="2"/></g></g></svg></div>
              <h3>温度计 Thermometers</h3>
              <span class="meta">内测中 · 暂未开放</span>
            </div>
            <div class="game-card game-soon" aria-disabled="true" title="内测中，暂未开放" style="opacity:.55;cursor:not-allowed">
              <div class="thumb"><svg viewBox="0 0 245 150"><rect width="245" height="150" rx="12" fill="#0F141D"/><g transform="translate(70,30)"><g stroke="#3C4A60" stroke-width="1"><line x1="0" y1="0" x2="105" y2="0"/><line x1="0" y1="35" x2="105" y2="35"/><line x1="0" y1="70" x2="105" y2="70"/><line x1="0" y1="0" x2="0" y2="70"/><line x1="35" y1="0" x2="35" y2="70"/><line x1="70" y1="0" x2="70" y2="70"/><line x1="105" y1="0" x2="105" y2="70"/></g><g stroke="#3E8BFF" stroke-width="3"><line x1="2" y1="33" x2="33" y2="2"/><line x1="37" y1="68" x2="68" y2="37"/><line x1="72" y1="33" x2="103" y2="2"/><line x1="72" y1="68" x2="103" y2="37"/></g><g font-family="monospace" font-size="11" fill="#FBBF24"><text x="-3" y="-4">2</text><text x="33" y="-4">1</text><text x="70" y="-4">3</text></g></g></svg></div>
              <h3>划斜线 Slant</h3>
              <span class="meta">内测中 · 暂未开放</span>
            </div>
            <div class="game-card game-soon" aria-disabled="true" title="内测中，暂未开放" style="opacity:.55;cursor:not-allowed">
              <div class="thumb"><svg viewBox="0 0 245 150"><rect width="245" height="150" rx="12" fill="#0F141D"/><g transform="translate(70,30)"><g fill="#1B2230"><rect x="35" y="0" width="35" height="35"/><rect x="0" y="70" width="35" height="35"/><rect x="70" y="70" width="35" height="35"/></g><circle cx="52" cy="52" r="11" fill="#FBBF24"/><g stroke="#FBBF24" stroke-width="2" opacity=".7"><line x1="52" y1="52" x2="52" y2="10"/><line x1="52" y1="52" x2="52" y2="115"/><line x1="52" y1="52" x2="10" y2="52"/><line x1="52" y1="52" x2="115" y2="52"/></g></g></svg></div>
              <h3>点灯 Light Up</h3>
              <span class="meta">内测中 · 暂未开放</span>
            </div>
            <div class="game-card game-soon" aria-disabled="true" title="内测中，暂未开放" style="opacity:.55;cursor:not-allowed">
              <div class="thumb"><svg viewBox="0 0 245 150"><rect width="245" height="150" rx="12" fill="#0F141D"/><g transform="translate(72,32)" fill="none" stroke="#34D399" stroke-width="3"><polyline points="0,0 70,0 70,35 35,35 35,70 105,70 105,35 105,0 140,0 140,105 0,105 0,0"/></g></svg></div>
              <h3>数回 Slitherlink</h3>
              <span class="meta">内测中 · 暂未开放</span>
            </div>
            <div class="game-card game-soon" aria-disabled="true" title="内测中，暂未开放" style="opacity:.55;cursor:not-allowed">
              <div class="thumb"><svg viewBox="0 0 245 150"><rect width="245" height="150" rx="12" fill="#0F141D"/><g transform="translate(75,35)"><g fill="#3E8BFF"><circle cx="20" cy="20" r="13"/><circle cx="100" cy="20" r="13"/><circle cx="60" cy="80" r="13"/><circle cx="140" cy="80" r="13"/></g><g stroke="#E8ECF4" stroke-width="3"><line x1="33" y1="20" x2="87" y2="20"/><line x1="20" y1="33" x2="20" y2="67"/><line x1="100" y1="33" x2="100" y2="67"/><line x1="73" y1="80" x2="127" y2="80"/></g><g font-family="monospace" font-size="12" fill="#fff" text-anchor="middle"><text x="20" y="25">3</text><text x="100" y="25">2</text><text x="60" y="85">4</text><text x="140" y="85">1</text></g></g></svg></div>
              <h3>搭桥 Bridges</h3>
              <span class="meta">内测中 · 暂未开放</span>
            </div>
            <a class="game-card" data-key="kakuro" href="kakuro.html">
              <div class="thumb"><svg viewBox="0 0 245 150"><rect width="245" height="150" rx="12" fill="#0F141D"/><g transform="translate(72,33)"><rect x="0" y="0" width="105" height="84" rx="4" fill="#1B2230"/><g fill="#0F141D" stroke="#3C4A60"><rect x="0" y="0" width="35" height="28"/><rect x="0" y="56" width="35" height="28"/><rect x="70" y="0" width="35" height="28"/><rect x="35" y="28" width="35" height="28"/><rect x="70" y="56" width="35" height="28"/></g><g font-family="monospace" font-size="10" fill="#7DB4FF"><text x="4" y="18">12</text><text x="4" y="74">9</text><text x="74" y="18">15</text><text x="74" y="74">7</text></g><g font-family="monospace" font-size="12" fill="#E8ECF4" text-anchor="middle"><text x="52" y="20">3</text><text x="17" y="48">1</text><text x="52" y="48">4</text><text x="87" y="48">2</text><text x="17" y="76">2</text><text x="52" y="76">3</text><text x="87" y="76">1</text></g></g></svg></div>
              <h3>数和 Kakuro</h3>
              <span class="meta">加法填空</span>
            </a>`;
  const SD_GRID = `            <a class="game-card" data-key="sudoku" href="sudoku.html">
              <div class="thumb"><svg viewBox="0 0 245 120"><rect width="245" height="120" fill="#0F141D"/><g stroke="#4A5A72" stroke-width="1.5"><line x1="81.6" y1="12" x2="81.6" y2="108"/><line x1="163.3" y1="12" x2="163.3" y2="108"/><line x1="12" y1="44" x2="233" y2="44"/><line x1="12" y1="76" x2="233" y2="76"/></g><g stroke="#2A3546" stroke-width="1"><line x1="54.4" y1="12" x2="54.4" y2="108"/><line x1="122.5" y1="12" x2="122.5" y2="108"/><line x1="190.5" y1="12" x2="190.5" y2="108"/><line x1="12" y1="28" x2="233" y2="28"/><line x1="12" y1="60" x2="233" y2="60"/><line x1="12" y1="92" x2="233" y2="92"/></g><g font-family="monospace" font-size="15" font-weight="600" fill="#E8ECF4" text-anchor="middle"><text x="33" y="38">5</text><text x="95" y="38">3</text><text x="150" y="38">8</text><text x="205" y="38">1</text><text x="33" y="70">9</text><text x="70" y="70">7</text><text x="150" y="70">4</text><text x="205" y="70">6</text><text x="95" y="102">2</text></g></svg></div>
              <h3>标准数独</h3>
              <span class="meta">经典</span>
            </a>
            <a class="game-card" data-key="genius" href="genius.html">
              <div class="thumb"><svg viewBox="0 0 245 120"><rect width="245" height="120" fill="#0F141D"/><g stroke="#2A3546" stroke-width="1"><line x1="13" y1="40" x2="232" y2="40"/><line x1="13" y1="80" x2="232" y2="80"/><line x1="86.6" y1="13" x2="86.6" y2="107"/><line x1="160.3" y1="13" x2="160.3" y2="107"/></g><g stroke="#4A5A72" stroke-width="2"><rect x="13" y="13" width="219" height="94" fill="none"/><line x1="86.6" y1="13" x2="86.6" y2="107"/><line x1="160.3" y1="13" x2="160.3" y2="107"/><line x1="13" y1="40" x2="232" y2="40"/><line x1="13" y1="80" x2="232" y2="80"/></g><g font-family="monospace" font-size="13" font-weight="600" fill="#E8ECF4" text-anchor="middle"><text x="49" y="34">5</text><text x="123" y="34">3</text><text x="196" y="34">8</text><text x="49" y="66">9</text><text x="196" y="66">4</text><text x="49" y="98">7</text><text x="123" y="98">2</text></g></svg></div>
              <h3>九联数独</h3>
              <span class="meta">终极</span>
            </a>
            <a class="game-card" data-key="killer" href="killer.html">
              <div class="thumb"><svg viewBox="0 0 245 120"><rect width="245" height="120" fill="#0F141D"/><g stroke="#2A3546" stroke-width="1"><line x1="27" y1="13" x2="27" y2="107"/><line x1="54" y1="13" x2="54" y2="107"/><line x1="81" y1="13" x2="81" y2="107"/><line x1="108" y1="13" x2="108" y2="107"/><line x1="135" y1="13" x2="135" y2="107"/><line x1="162" y1="13" x2="162" y2="107"/><line x1="189" y1="13" x2="189" y2="107"/><line x1="216" y1="13" x2="216" y2="107"/><line x1="13" y1="27" x2="232" y2="27"/><line x1="13" y1="54" x2="232" y2="54"/><line x1="13" y1="81" x2="232" y2="81"/></g><g stroke="#7DB4FF" stroke-width="1.5" stroke-dasharray="4 3"><path d="M27 13H81V40H27Z"/><path d="M81 13H135V40H81Z"/><path d="M135 13H216V54H162V40H135Z"/><path d="M27 40H54V67H27Z"/><path d="M54 40H81V67H54Z"/><path d="M81 40H135V67H81Z"/><path d="M135 40H162V67H135Z"/><path d="M162 40H216V67H162Z"/><path d="M27 67H54V107H27Z"/><path d="M54 67H108V107H54Z"/><path d="M108 67H162V107H108Z"/><path d="M162 67H216V107H162Z"/></g><g font-family="monospace" font-size="13" font-weight="600" fill="#FBBF24"><text x="20" y="22">3</text><text x="74" y="22">7</text><text x="128" y="22">9</text><text x="20" y="49">8</text><text x="74" y="49">6</text><text x="128" y="49">11</text><text x="155" y="49">12</text><text x="20" y="76">6</text><text x="155" y="76">10</text></g></svg></div>
              <h3>杀手数独</h3>
              <span class="meta">求和</span>
            </a>
            <a class="game-card" data-key="vx" href="vx.html">
              <div class="thumb"><svg viewBox="0 0 245 120"><rect width="245" height="120" fill="#0F141D"/><g stroke="#2A3546" stroke-width="1"><line x1="27" y1="13" x2="27" y2="107"/><line x1="54" y1="13" x2="54" y2="107"/><line x1="81" y1="13" x2="81" y2="107"/><line x1="108" y1="13" x2="108" y2="107"/><line x1="135" y1="13" x2="135" y2="107"/><line x1="162" y1="13" x2="162" y2="107"/><line x1="189" y1="13" x2="189" y2="107"/><line x1="216" y1="13" x2="216" y2="107"/><line x1="13" y1="27" x2="232" y2="27"/><line x1="13" y1="54" x2="232" y2="54"/><line x1="13" y1="81" x2="232" y2="81"/></g><g stroke="#34D399" stroke-width="1.5" stroke-dasharray="2 2"><path d="M13 16h12v10H13Z"/><path d="M27 16h12v10H27Z"/><path d="M54 16h12v10H54Z"/><path d="M81 16h12v10H81Z"/></g><g font-family="monospace" font-size="14" fill="#7DB4FF" text-anchor="middle"><text x="19" y="24">V</text><text x="33" y="24">V</text><text x="60" y="24">X</text><text x="87" y="24">X</text><text x="33" y="46">X</text></g><g font-family="monospace" font-size="16" font-weight="600" fill="#E8ECF4" text-anchor="middle"><text x="40" y="100">1</text><text x="67" y="100">4</text><text x="94" y="100">8</text><text x="121" y="100">2</text><text x="148" y="100">3</text><text x="175" y="100">7</text></g></svg></div>
              <h3>VX 数独</h3>
              <span class="meta">终极</span>
            </a>
            <a class="game-card" data-key="outside" href="outside.html">
              <div class="thumb"><svg viewBox="0 0 245 120"><rect width="245" height="120" fill="#0F141D"/><g stroke="#4A5A72" stroke-width="1.5"><line x1="81.6" y1="12" x2="81.6" y2="108"/><line x1="163.3" y1="12" x2="163.3" y2="108"/><line x1="12" y1="44" x2="233" y2="44"/><line x1="12" y1="76" x2="233" y2="76"/></g><g stroke="#2A3546" stroke-width="1"><line x1="54.4" y1="12" x2="54.4" y2="108"/><line x1="122.5" y1="12" x2="122.5" y2="108"/><line x1="190.5" y1="12" x2="190.5" y2="108"/><line x1="12" y1="28" x2="233" y2="28"/><line x1="12" y1="60" x2="233" y2="60"/><line x1="12" y1="92" x2="233" y2="92"/></g><g font-family="monospace" font-size="11" fill="#FBBF24"><text x="22" y="20">1 4 7</text><text x="22" y="108">2 5 9</text><text x="232" y="20">3 6 8</text><text x="232" y="108">2 4 9</text></g><g font-family="monospace" font-size="14" font-weight="600" fill="#E8ECF4" text-anchor="middle"><text x="33" y="38">5</text><text x="95" y="38">3</text><text x="150" y="38">8</text><text x="205" y="38">1</text><text x="33" y="70">9</text><text x="70" y="70">7</text></g></svg></div>
              <h3>外提示数 3</h3>
              <span class="meta">外提示</span>
            </a>
            <a class="game-card" data-key="consecutive" href="consecutive.html">
              <div class="thumb"><svg viewBox="0 0 245 120"><rect width="245" height="120" fill="#0F141D"/><g stroke="#2A3546" stroke-width="1"><line x1="27" y1="13" x2="27" y2="107"/><line x1="54" y1="13" x2="54" y2="107"/><line x1="81" y1="13" x2="81" y2="107"/><line x1="108" y1="13" x2="108" y2="107"/><line x1="135" y1="13" x2="135" y2="107"/><line x1="162" y1="13" x2="162" y2="107"/><line x1="189" y1="13" x2="189" y2="107"/><line x1="216" y1="13" x2="216" y2="107"/><line x1="13" y1="27" x2="232" y2="27"/><line x1="13" y1="54" x2="232" y2="54"/><line x1="13" y1="81" x2="232" y2="81"/></g><g stroke="#34D399" stroke-width="3"><line x1="40" y1="16" x2="40" y2="26"/><line x1="67" y1="43" x2="67" y2="53"/><line x1="94" y1="43" x2="94" y2="53"/><line x1="121" y1="70" x2="121" y2="80"/></g><g font-family="monospace" font-size="16" font-weight="600" fill="#E8ECF4" text-anchor="middle"><text x="33" y="90">3</text><text x="60" y="90">4</text><text x="87" y="90">5</text><text x="114" y="90">7</text><text x="141" y="90">6</text><text x="168" y="90">8</text></g></svg></div>
              <h3>连续数独</h3>
              <span class="meta">连续</span>
            </a>
            <a class="game-card" data-key="nonconsecutive" href="nonconsecutive.html">
              <div class="thumb"><svg viewBox="0 0 245 120"><rect width="245" height="120" fill="#0F141D"/><g stroke="#4A5A72" stroke-width="1.5"><line x1="81.6" y1="12" x2="81.6" y2="108"/><line x1="163.3" y1="12" x2="163.3" y2="108"/><line x1="12" y1="44" x2="233" y2="44"/><line x1="12" y1="76" x2="233" y2="76"/></g><g stroke="#2A3546" stroke-width="1"><line x1="54.4" y1="12" x2="54.4" y2="108"/><line x1="122.5" y1="12" x2="122.5" y2="108"/><line x1="190.5" y1="12" x2="190.5" y2="108"/><line x1="12" y1="28" x2="233" y2="28"/><line x1="12" y1="60" x2="233" y2="60"/><line x1="12" y1="92" x2="233" y2="92"/></g><g font-family="monospace" font-size="15" font-weight="600" fill="#E8ECF4" text-anchor="middle"><text x="33" y="38">1</text><text x="95" y="38">6</text><text x="150" y="38">9</text><text x="205" y="38">4</text><text x="33" y="70">7</text><text x="70" y="70">3</text><text x="150" y="70">5</text><text x="205" y="70">2</text><text x="95" y="102">8</text></g></svg></div>
              <h3>不连续数独</h3>
              <span class="meta">负约束</span>
            </a>
            <a class="game-card" data-key="jigsaw" href="jigsaw.html">
              <div class="thumb"><svg viewBox="0 0 245 120"><rect width="245" height="120" fill="#0F141D"/><g stroke="#2A3546" stroke-width="1"><line x1="27" y1="13" x2="27" y2="107"/><line x1="54" y1="13" x2="54" y2="107"/><line x1="81" y1="13" x2="81" y2="107"/><line x1="108" y1="13" x2="108" y2="107"/><line x1="135" y1="13" x2="135" y2="107"/><line x1="162" y1="13" x2="162" y2="107"/><line x1="189" y1="13" x2="189" y2="107"/><line x1="216" y1="13" x2="216" y2="107"/><line x1="13" y1="27" x2="232" y2="27"/><line x1="13" y1="54" x2="232" y2="54"/><line x1="13" y1="81" x2="232" y2="81"/></g><g stroke="#7DB4FF" stroke-width="2"><path d="M27 13H81V40H54V67H27Z"/><path d="M81 13H135V40H108V67H81Z"/><path d="M135 13H216V54H189V40H135Z"/><path d="M27 67H54V94H27Z"/><path d="M54 94H108V67H135V94H162V107H108V107H54Z"/><path d="M162 94H216V67H189V94H162Z"/></g></svg></div>
              <h3>锯齿数独</h3>
              <span class="meta">不规则</span>
            </a>
            <a class="game-card" data-key="diagonal" href="diagonal.html">
              <div class="thumb"><svg viewBox="0 0 245 120"><rect width="245" height="120" fill="#0F141D"/><g stroke="#4A5A72" stroke-width="1.5"><line x1="81.6" y1="12" x2="81.6" y2="108"/><line x1="163.3" y1="12" x2="163.3" y2="108"/><line x1="12" y1="44" x2="233" y2="44"/><line x1="12" y1="76" x2="233" y2="76"/></g><g stroke="#2A3546" stroke-width="1"><line x1="54.4" y1="12" x2="54.4" y2="108"/><line x1="122.5" y1="12" x2="122.5" y2="108"/><line x1="190.5" y1="12" x2="190.5" y2="108"/><line x1="12" y1="28" x2="233" y2="28"/><line x1="12" y1="60" x2="233" y2="60"/><line x1="12" y1="92" x2="233" y2="92"/></g><g stroke="#3E8BFF" stroke-width="3" opacity=".85"><line x1="20" y1="20" x2="225" y2="100"/><line x1="225" y1="20" x2="20" y2="100"/></g><g font-family="monospace" font-size="15" font-weight="600" fill="#E8ECF4" text-anchor="middle"><text x="33" y="38">1</text><text x="95" y="38">8</text><text x="150" y="38">9</text><text x="205" y="38">4</text><text x="33" y="70">7</text><text x="70" y="70">3</text></g></svg></div>
              <h3>对角线数独</h3>
              <span class="meta">X 数独</span>
            </a>
            <a class="game-card" data-key="pyramid" href="pyramid.html">
              <div class="thumb"><svg viewBox="0 0 245 120"><rect width="245" height="120" fill="#0F141D"/><g stroke="#2A3546" stroke-width="1"><line x1="27" y1="13" x2="27" y2="107"/><line x1="54" y1="13" x2="54" y2="107"/><line x1="81" y1="13" x2="81" y2="107"/><line x1="108" y1="13" x2="108" y2="107"/><line x1="135" y1="13" x2="135" y2="107"/><line x1="162" y1="13" x2="162" y2="107"/><line x1="189" y1="13" x2="189" y2="107"/><line x1="216" y1="13" x2="216" y2="107"/><line x1="13" y1="27" x2="232" y2="27"/><line x1="13" y1="54" x2="232" y2="54"/><line x1="13" y1="81" x2="232" y2="81"/></g><g stroke="#7DB4FF" stroke-width="2" fill="rgba(62,139,255,.10)"><path d="M54 13h54v54H81V94H54Z"/><path d="M135 13h54v27h-27v27h-27Z"/><path d="M13 54h41v54H13Z"/><path d="M162 67h54v40h-54Z"/></g></svg></div>
              <h3>金字塔数独</h3>
              <span class="meta">额外区域</span>
            </a>
            <a class="game-card" data-key="pyramid-diag" href="pyramid-diag.html">
              <div class="thumb"><svg viewBox="0 0 245 120"><rect width="245" height="120" fill="#0F141D"/><g stroke="#2A3546" stroke-width="1"><line x1="27" y1="13" x2="27" y2="107"/><line x1="54" y1="13" x2="54" y2="107"/><line x1="81" y1="13" x2="81" y2="107"/><line x1="108" y1="13" x2="108" y2="107"/><line x1="135" y1="13" x2="135" y2="107"/><line x1="162" y1="13" x2="162" y2="107"/><line x1="189" y1="13" x2="189" y2="107"/><line x1="216" y1="13" x2="216" y2="107"/><line x1="13" y1="27" x2="232" y2="27"/><line x1="13" y1="54" x2="232" y2="54"/><line x1="13" y1="81" x2="232" y2="81"/></g><g stroke="#3E8BFF" stroke-width="2.5" opacity=".9"><line x1="20" y1="20" x2="225" y2="100"/><line x1="225" y1="20" x2="20" y2="100"/></g><g stroke="#7DB4FF" stroke-width="2" fill="rgba(62,139,255,.10)"><path d="M54 13h54v54H81V94H54Z"/><path d="M135 13h54v27h-27v27h-27Z"/><path d="M13 54h41v54H13Z"/><path d="M162 67h54v40h-54Z"/></g></svg></div>
              <h3>金字塔对角线</h3>
              <span class="meta">组合</span>
            </a>
            <a class="game-card" data-key="honeycomb" href="honeycomb.html">
              <div class="thumb"><svg viewBox="0 0 245 120"><rect width="245" height="120" fill="#0F141D"/><g stroke="#2A3546" stroke-width="1"><line x1="27" y1="13" x2="27" y2="107"/><line x1="54" y1="13" x2="54" y2="107"/><line x1="81" y1="13" x2="81" y2="107"/><line x1="108" y1="13" x2="108" y2="107"/><line x1="135" y1="13" x2="135" y2="107"/><line x1="162" y1="13" x2="162" y2="107"/><line x1="189" y1="13" x2="189" y2="107"/><line x1="216" y1="13" x2="216" y2="107"/><line x1="13" y1="27" x2="232" y2="27"/><line x1="13" y1="54" x2="232" y2="54"/><line x1="13" y1="81" x2="232" y2="81"/></g><g stroke="#7DB4FF" stroke-width="2" opacity=".85"><path d="M13 40L120 13L233 40"/><path d="M13 40L120 54L233 40"/><path d="M13 80L120 107L233 80"/><path d="M13 80L120 67L233 80"/></g></svg></div>
              <h3>蜂巢数独</h3>
              <span class="meta">蜂窝</span>
            </a>
            <a class="game-card" data-key="windoku" href="windoku.html">
              <div class="thumb"><svg viewBox="0 0 245 120"><rect width="245" height="120" fill="#0F141D"/><g stroke="#2A3546" stroke-width="1"><line x1="27" y1="13" x2="27" y2="107"/><line x1="54" y1="13" x2="54" y2="107"/><line x1="81" y1="13" x2="81" y2="107"/><line x1="108" y1="13" x2="108" y2="107"/><line x1="135" y1="13" x2="135" y2="107"/><line x1="162" y1="13" x2="162" y2="107"/><line x1="189" y1="13" x2="189" y2="107"/><line x1="216" y1="13" x2="216" y2="107"/><line x1="13" y1="27" x2="232" y2="27"/><line x1="13" y1="54" x2="232" y2="54"/><line x1="13" y1="81" x2="232" y2="81"/></g><g stroke="#7DB4FF" stroke-width="2.5" fill="rgba(62,139,255,.14)"><rect x="27" y="27" width="81" height="81"/><rect x="135" y="27" width="81" height="81"/></g><g font-family="monospace" font-size="13" fill="#E8ECF4"><text x="42" y="44">3</text><text x="56" y="44">8</text><text x="70" y="44">1</text><text x="150" y="44">5</text><text x="164" y="44">2</text></g></svg></div>
              <h3>窗口数独</h3>
              <span class="meta">超数独</span>
            </a>
            <a class="game-card" data-key="window-diag" href="window-diag.html">
              <div class="thumb"><svg viewBox="0 0 245 120"><rect width="245" height="120" fill="#0F141D"/><g stroke="#2A3546" stroke-width="1"><line x1="27" y1="13" x2="27" y2="107"/><line x1="54" y1="13" x2="54" y2="107"/><line x1="81" y1="13" x2="81" y2="107"/><line x1="108" y1="13" x2="108" y2="107"/><line x1="135" y1="13" x2="135" y2="107"/><line x1="162" y1="13" x2="162" y2="107"/><line x1="189" y1="13" x2="189" y2="107"/><line x1="216" y1="13" x2="216" y2="107"/><line x1="13" y1="27" x2="232" y2="27"/><line x1="13" y1="54" x2="232" y2="54"/><line x1="13" y1="81" x2="232" y2="81"/></g><g stroke="#3E8BFF" stroke-width="2.5" opacity=".9"><line x1="20" y1="20" x2="225" y2="100"/><line x1="225" y1="20" x2="20" y2="100"/></g><g stroke="#7DB4FF" stroke-width="2.5" fill="rgba(62,139,255,.14)"><rect x="27" y="27" width="81" height="81"/><rect x="135" y="27" width="81" height="81"/></g></svg></div>
              <h3>窗口对角线</h3>
              <span class="meta">组合</span>
            </a>`;
  function renderInto(el, activeKey) {
    if (!el) return;
    el.innerHTML =
      '<section id="games">' +
        '<div class="section-head" style="padding:0">' +
          '<span class="pill-title">数谜大集合</span>' +
          '<p class="sec-desc">数谜 7 款 + 数独 14 款，全部一屏览尽 · 点卡片直达对应游戏。</p>' +
        '</div>' +
        '<div class="games-sub first"><span class="sub-pill">数谜 · 7 款</span><span class="sub-note">数织 / 温度计 / 划斜线 / 点灯 / 数回 / 搭桥 / 数和</span></div>' +
        '<div class="game-grid">' + MZ_GRID + '</div>' +
        '<div class="games-sub"><span class="sub-pill">数独 · 14 款</span><span class="sub-note">标准数独 + 13 种变形，含九联 / 杀手 / 锯齿 / 蜂巢 / 窗口 / 对角线等</span></div>' +
        '<div class="game-grid sudoku-grid">' + SD_GRID + '</div>' +
      '</section>';
    if (activeKey) {
      el.querySelectorAll('.game-card').forEach(c => {
        if (c.getAttribute('data-key') === activeKey) c.classList.add('is-current');
      });
    }
  }
  global.GameGrid = { renderInto };
})(window);
