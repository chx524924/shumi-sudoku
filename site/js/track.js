/* ===== 数谜 ShuMi — 新手入门 / 高手进阶 track 状态与标签 =====
 * 本轮只做入口 + 标签视觉 + track 状态（localStorage 记忆），
 * 不改题库分流 / 排行榜 / 难度逻辑。
 * 用法：
 *   ShumiTrack.get() -> 'rookie' | 'master'（未选过默认 master 高手版）
 *   ShumiTrack.set('rookie' | 'master')
 *   ShumiTrack.iconSVG('rookie' | 'master', size) -> SVG 字符串
 * 页面约定：
 *   [data-track-card="rookie|master"]  首页双入口卡（自身即按钮）
 *   #track-tag                          首页导航用户名旁的标签占位
 *   .grid .card-body h3                 首页游戏卡名（自动加图标）
 *   .gb-name                            游戏页底部换个游戏玩卡名（自动加图标）
 *   .ops-gname                          游戏页操作栏游戏名（自动在名称下方加图标行）
 */
(function (global) {
  'use strict';

  var LS_TRACK = 'shumi_track';
  var META = {
    rookie: { label: '新手', color: '#1d4ed8' },
    master: { label: '高手', color: '#ff6a1a' }
  };

  function get() {
    /* 未选过默认高手版；选过新手保持新手 */
    try {
      var t = localStorage.getItem(LS_TRACK);
      return (t === 'rookie' || t === 'master') ? t : 'master';
    } catch (e) { return 'master'; }
  }
  function set(t) {
    if (t !== 'rookie' && t !== 'master') return;
    try { localStorage.setItem(LS_TRACK, t); } catch (e) {}
    paint();
    try {
      global.dispatchEvent(new CustomEvent('shumi:track', { detail: { track: t } }));
    } catch (e) {}
  }

  /* 图标：新手=嫩芽（宝蓝），高手=皇冠（活力橙），全站统一复用 */
  function iconSVG(track, size) {
    size = size || 16;
    if (track === 'master') {
      return '<svg width="' + size + '" height="' + size + '" viewBox="0 0 24 24" aria-hidden="true">' +
        '<path fill="#ff6a1a" d="M3 18.5h18l-1.6-8.2-4.9 3.9L12 6.4l-2.5 7.8-4.9-3.9L3 18.5Z"/>' +
        '<rect x="3.6" y="19.6" width="16.8" height="2.1" rx="1.05" fill="#ff6a1a"/></svg>';
    }
    return '<svg width="' + size + '" height="' + size + '" viewBox="0 0 24 24" aria-hidden="true">' +
      '<path d="M12 21.5v-8.5" stroke="#1d4ed8" stroke-width="2.4" stroke-linecap="round"/>' +
      '<path fill="#1d4ed8" d="M12 13.5C12 9.3 9.4 6.7 5.2 6.7c0 4.2 2.6 6.8 6.8 6.8Z"/>' +
      '<path fill="#2f6bff" d="M12 11.5c0-4.2 2.6-6.8 6.8-6.8 0 4.2-2.6 6.8-6.8 6.8Z"/></svg>';
  }
  function iconSpan(track, size) {
    return '<span class="track-ico" title="' + META[track].label + '" aria-label="' + META[track].label + '">' +
      iconSVG(track, size) + '</span>';
  }
  function tagHTML(track) {
    return '<span class="track-tag track-tag-' + track + '">' + iconSVG(track, 15) +
      '<span>' + META[track].label + '</span></span>';
  }

  var styleInjected = false;
  function ensureStyle() {
    if (styleInjected) return;
    styleInjected = true;
    var style = document.createElement('style');
    style.textContent =
      '.track-ico{display:inline-flex;align-items:center;vertical-align:-2px;line-height:0}' +
      '.track-tag{display:inline-flex;align-items:center;gap:5px;padding:4px 11px 4px 8px;border-radius:999px;' +
        'font-size:13px;font-weight:900;line-height:1.2;white-space:nowrap}' +
      '.track-tag-rookie{background:#e4ebff;color:#1d4ed8;border:1px solid #b9ccff}' +
      '.track-tag-master{background:#fff0e6;color:#e85a0c;border:1px solid #ffc9a8}' +
      '[data-theme="dark"] .track-tag-rookie{background:#1d2c52;color:#8fb0ff;border-color:#33498a}' +
      '[data-theme="dark"] .track-tag-master{background:#3d2412;color:#ffa26b;border-color:#7a4a22}' +
      '.ops-gname-wrap{display:flex;flex-direction:column;align-items:flex-start;gap:3px}' +
      '.ops-track-line{display:inline-flex;align-items:center;gap:5px;font-size:12px;font-weight:900;line-height:1.2}' +
      '.ops-track-line.rookie{color:#1d4ed8}.ops-track-line.master{color:#e85a0c}' +
      '[data-theme="dark"] .ops-track-line.rookie{color:#8fb0ff}' +
      '[data-theme="dark"] .ops-track-line.master{color:#ffa26b}' +
      '.gb-name .track-ico{margin-left:5px}' +
      '.card-body h3 .track-ico{align-self:center}';
    document.head.appendChild(style);
  }

  /* 给某个元素内的图标位上色：track 为 null 时移除 */
  function paintIconSlot(host, track, size, beforeEl) {
    if (!host) return;
    var slot = host.querySelector(':scope > .track-ico');
    if (!track) { if (slot) slot.remove(); return; }
    if (slot && slot.getAttribute('data-track') === track) return;
    var tmp = document.createElement('span');
    tmp.innerHTML = iconSpan(track, size);
    var node = tmp.firstChild;
    node.setAttribute('data-track', track);
    if (slot) slot.replaceWith(node);
    else if (beforeEl && beforeEl.parentNode === host) host.insertBefore(node, beforeEl);
    else host.appendChild(node);
  }

  var painting = false;
  function paint() {
    if (painting || !document.body) return;
    painting = true;
    try {
      ensureStyle();
      var track = get();
      document.documentElement.setAttribute('data-track', track || '');

      /* 首页双入口卡选中态 */
      document.querySelectorAll('[data-track-card]').forEach(function (card) {
        var on = card.getAttribute('data-track-card') === track;
        card.classList.toggle('active', on);
        card.setAttribute('aria-pressed', on ? 'true' : 'false');
      });

      /* 首页导航用户名旁标签 */
      var tag = document.getElementById('track-tag');
      if (tag) {
        var want = track ? tagHTML(track) : '';
        if (tag.getAttribute('data-painted') !== (track || '')) {
          tag.innerHTML = want;
          tag.setAttribute('data-painted', track || '');
        }
      }

      /* 首页游戏卡：名字旁图标（英文名之前） */
      document.querySelectorAll('.grid .card-body h3').forEach(function (h3) {
        paintIconSlot(h3, track, 15, h3.querySelector('.en'));
      });

      /* 游戏页底部「换个游戏玩」卡：名字旁图标 */
      document.querySelectorAll('.gb-name').forEach(function (el) {
        paintIconSlot(el, track, 14, null);
      });

      /* 游戏页操作栏：游戏名称下方图标行 */
      var gn = document.querySelector('.ops-gname');
      if (gn) {
        var wrap = gn.parentNode;
        if (!wrap.classList || !wrap.classList.contains('ops-gname-wrap')) {
          wrap = document.createElement('span');
          wrap.className = 'ops-gname-wrap';
          gn.parentNode.insertBefore(wrap, gn);
          wrap.appendChild(gn);
        }
        var line = wrap.querySelector('.ops-track-line');
        if (!track) {
          if (line) line.remove();
        } else if (!line || line.getAttribute('data-track') !== track) {
          if (!line) {
            line = document.createElement('span');
            wrap.appendChild(line);
          }
          line.className = 'ops-track-line ' + track;
          line.setAttribute('data-track', track);
          line.innerHTML = iconSVG(track, 15) + '<span>' + META[track].label + '</span>';
        }
      }
    } finally {
      painting = false;
    }
  }

  /* 双入口卡点击（事件委托，卡片自身即按钮） */
  document.addEventListener('click', function (e) {
    var card = e.target && e.target.closest ? e.target.closest('[data-track-card]') : null;
    if (card) {
      set(card.getAttribute('data-track-card'));
      var target = document.getElementById('logic');
      if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  });
  /* 跨标签页同步 */
  global.addEventListener('storage', function (e) {
    if (e.key === LS_TRACK) paint();
  });

  function init() {
    paint();
    /* 游戏页外壳/卡片是 JS 后生成的，监听 DOM 补齐（paint 幂等，不会死循环） */
    try {
      var scheduled = false;
      new MutationObserver(function () {
        if (scheduled || painting) return;
        scheduled = true;
        setTimeout(function () { scheduled = false; paint(); }, 60);
      }).observe(document.body, { childList: true, subtree: true });
    } catch (e) {}
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

  global.ShumiTrack = { get: get, set: set, iconSVG: iconSVG, paint: paint };
})(window);
