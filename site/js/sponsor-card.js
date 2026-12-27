/* ============================================================
   sponsor-card.js —— 关广告后原位显示本站赞助卡（合规版）
   ------------------------------------------------------------
   规则：
     - 广告的 × 照常关闭广告，本脚本绝不拦截点击、不跳转、
       不遮挡广告、不模拟广告关闭按钮；
     - 只是旁观广告容器状态：容器从 is-live 变为 is-empty，
       且 ads.js 记录为「用户关闭」(state.closed) 时，
       在原广告位（容器之后）显示一张本站自己的赞助卡；
     - 无填充/请求失败同样会变 is-empty，但 closed 为假，不出卡；
     - 赞助卡上有「继续看广告」按钮：点击立即复活广告栏，
       赞助卡移除；
     - 当前页不离开时：关闭广告后隔一个刷新间隔
       30 分钟后自动复活
       广告，赞助卡若还在则被广告替换；用户点了赞助卡的
       ×/「不用了」也照常计时复活；
     - 复活后用户可再次关闭，循环如上。切到别的页面或离开后
       重进本页，ads.js 随页面重载、closed 归零，广告照常出现
       （这是 ads.js 的现状，本脚本不干预）。
   频控：不再限每天一次——卡上有「继续看广告」功能入口，
     每次关闭都可出卡；但用户点 ×/「不用了」后，本次关闭
     周期内不再出（要等广告复活并被再次关闭才再出）。
   复活方式：ads.js 没有暴露单槽请求函数，唯一入口是
     __shumiAds.reload()（restart：清 closed 并重跑全部槽位，
     目前全站只有一个槽位 #ad-d）。reload 会顺带重置刷新
     计数/60 分钟总闸起点/无填充连败计数，本脚本在调用前
     快照、调用后恢复这三项，使总闸与退避不被复活绕过。
   覆盖：#ad-d（首页/游戏页/群英阁/个人页右栏）；
         #ad-top 目前没有配置广告位、不会有广告可关，
         将来配了广告位时本脚本会自动同理生效（横条样式）。
   ============================================================ */
(function () {
  'use strict';

  /* 爱发电主页地址全站唯一出处（profile.js 读 window.SHUMI_AFDIAN_URL）。
     赞助入口先落本站赞助页 sponsor.html，由赞助页再去爱发电。 */
  window.SHUMI_AFDIAN_URL = window.SHUMI_AFDIAN_URL || 'https://ifdian.net/a/51congming';

  var IDS = ['ad-d', 'ad-top'];
  var watched = {};
  var reviveTimers = {}; /* container.id -> 定时复活的 timer */

  var REVIVE_AFTER_CLOSE_MS = 30 * 60 * 1000; /* 关广告后 30 分钟复活（站长定） */
  function refreshIntervalMs() { return REVIVE_AFTER_CLOSE_MS; }

  function removeCard() {
    var card = document.querySelector('.sponsor-card');
    if (card && card.parentNode) card.parentNode.removeChild(card);
  }

  /* 复活广告栏：走 ads.js 唯一的 reload() 入口。
     快照/恢复刷新计数、总闸起点、无填充连败、上报计数，
     避免 reload 把 60 分钟总闸和退避策略一并清零。 */
  function reviveAds() {
    var ads = window.__shumiAds;
    removeCard();
    if (!ads || typeof ads.reload !== 'function') return;
    /* reload 会清掉 ads.js 的跨页节流标记立即重跑；若距上次
       请求不足节流间隔（默认 3 秒，如刚进页就关广告又点继续），
       顺延到间隔满足再复活，避免撞平台「勿立即重试」 */
    var wait = 0;
    try {
      var gap = (ads.cfg && ads.cfg.pageGapMs) || 0;
      var slots = (ads.cfg && ads.cfg.slots) || [];
      slots.forEach(function (s) {
        var last = parseInt(sessionStorage.getItem('shumi_ad_req_gap_' + s.placementId), 10) || 0;
        if (last) wait = Math.max(wait, gap - (Date.now() - last));
      });
    } catch (e) { wait = 0; }
    if (wait > 0) { setTimeout(reviveAds, wait); return; }
    var st = ads.state || {};
    var keep = {
      refreshCount: st.refreshCount,
      refreshStart: st.refreshStart,
      missStreak: st.missStreak,
      reported: st.reported
    };
    ads.reload();
    /* reload 内部是同步清状态 + 异步请求，同步恢复即可：
       之后 scheduleRefresh 读到的仍是复活前的计数与总闸起点 */
    if (ads.state) {
      if (keep.refreshCount) ads.state.refreshCount = keep.refreshCount;
      if (keep.refreshStart) ads.state.refreshStart = keep.refreshStart;
      if (keep.missStreak) ads.state.missStreak = keep.missStreak;
      if (keep.reported) ads.state.reported = keep.reported;
    }
  }

  function cancelRevive(id) {
    if (reviveTimers[id]) { clearTimeout(reviveTimers[id]); reviveTimers[id] = null; }
  }

  /* 关闭后隔一个刷新间隔自动复活；标签页在后台时顺延，
     回到前台再复活（与 ads.js 刷新暂停逻辑一致，不浪费请求） */
  function scheduleRevive(container) {
    var id = container.id;
    cancelRevive(id);
    reviveTimers[id] = setTimeout(function fire() {
      if (document.visibilityState && document.visibilityState !== 'visible') {
        reviveTimers[id] = setTimeout(fire, 5000);
        return;
      }
      reviveTimers[id] = null;
      reviveAds();
    }, refreshIntervalMs());
  }

  function showCard(container) {
    if (window.__SHUMI_ADFREE__) return; /* 去广告用户：赞助卡永不触发 */
    if (!container || !container.parentNode) return;
    if (document.querySelector('.sponsor-card')) return; /* 同页只出一张 */

    var card = document.createElement('aside');
    card.className = 'sponsor-card' + (container.id === 'ad-top' ? ' sponsor-card-strip' : '');
    card.setAttribute('aria-label', '赞助本站');
    card.innerHTML =
      '<button type="button" class="sponsor-card-x" aria-label="关闭赞助卡">×</button>' +
      '<div class="sponsor-card-body">' +
        '<h3>不想看广告？</h3>' +
        '<p>这是我的心声！您<b class="sp-hl-blue">不关闭广告</b>或每一次<b class="sp-hl-orange">爱心赞助</b>，都能收获一份<b class="sp-hl-blue">智慧的成长</b>，以及我的<b class="sp-hl-orange">倾力开发</b>——把<b class="sp-hl-blue">新玩法一直做下去</b>，惠及更多玩家。</p>' +
        '<a class="sponsor-card-go" href="sponsor.html">去赞助本站</a>' +
        '<button type="button" class="sponsor-card-ads">继续看广告</button>' +
        '<button type="button" class="sponsor-card-no">不用了，谢谢</button>' +
      '</div>';

    function dismiss() { removeCard(); } /* 本次周期不再出；定时复活照常 */
    card.querySelector('.sponsor-card-x').addEventListener('click', dismiss);
    card.querySelector('.sponsor-card-no').addEventListener('click', dismiss);
    card.querySelector('.sponsor-card-ads').addEventListener('click', function () {
      cancelRevive(container.id);
      reviveAds();
    });

    container.parentNode.insertBefore(card, container.nextSibling);
  }

  function watch(container) {
    if (!container || watched[container.id]) return;
    watched[container.id] = true;
    var wasLive = container.classList.contains('is-live');
    if (!('MutationObserver' in window)) return;
    var mo = new MutationObserver(function () {
      if (container.classList.contains('is-live')) { wasLive = true; return; }
      if (!wasLive || !container.classList.contains('is-empty')) return;
      wasLive = false;
      /* 只有「用户点了 ×」才出卡并计时复活：
         无填充/失败时 closed 为假，ads.js 自有退避重试 */
      var ads = window.__shumiAds;
      if (ads && ads.state && ads.state.closed && ads.state.closed[container.id]) {
        showCard(container);
        scheduleRevive(container);
      }
    });
    mo.observe(container, { attributes: true, attributeFilter: ['class'], childList: true });
  }

  function scan() {
    var missing = false;
    IDS.forEach(function (id) {
      var el = document.getElementById(id);
      if (el) watch(el); else missing = true;
    });
    return !missing;
  }

  function init() {
    if (scan()) return;
    /* 游戏页容器由 game-shell 动态生成：等它出现再监听（最多等约 10 秒） */
    if (!('MutationObserver' in window) || !document.body) return;
    var tries = 0;
    var mo = new MutationObserver(function () {
      if (scan() || ++tries > 200) mo.disconnect();
    });
    mo.observe(document.body, { childList: true, subtree: true });
    setTimeout(function () { mo.disconnect(); }, 10000);
  }

  /* 调试/自测用：移除赞助卡并取消定时复活 */
  window.__shumiSponsorCard = {
    reset: function () {
      IDS.forEach(cancelRevive);
      removeCard();
    }
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
