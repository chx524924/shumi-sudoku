/* ============================================================
   adgate.js —— 去广告门（赞助权益落地）
   ------------------------------------------------------------
   有效赞助用户（¥9.9 / ¥19.9，权益期内）不加载 ads.js，
   广告容器与 ads.js 本身一律不动；赞助卡（sponsor-card.js）
   只随广告一起加载，去广告时根本不进页面，不会误触发。
   判定口径：服务端 /api/me 的 benefits.adFree 为准
   （过期/游客/免费档均为 false）。
   时序：
     - 游客/未登录：立即加载广告，不发请求、不拖慢页面；
     - 已登录且本地缓存的去广告有效期未过：同步跳过，
       后台再查一次 /api/me 刷新缓存（权益被收回/过期则补加载）；
     - 已登录无缓存：等 /api/me（最长 2 秒）再决定，
       查不到/超时则按免费档加载广告（fail-open，不误伤广告收入，
       赞助用户下次进页有缓存即直接去广告）。
   缓存绑定 uid，同一浏览器换账号不串权益；退出登录清缓存并补加载。
   用法：页面引本脚本即自动执行（首页/群英阁/档案页）；
   游戏页由 game-shell 在生成广告容器后调 ShumiAdGate.load()。
   ============================================================ */
(function () {
  'use strict';

  var LS_CACHE = 'shumi_adfree'; // { uid, until }
  var state = { decided: false, loaded: false, checking: false };

  function lsGet(k) { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } }
  function loggedIn() { return lsGet('shumi_logged_in') === '1' && !!lsGet('shumi_player_name'); }
  function clientId() {
    if (window.Auth && Auth.clientId) return Auth.clientId();
    return lsGet('shumi_client_id');
  }
  function readCache() {
    try {
      var c = JSON.parse(lsGet(LS_CACHE) || 'null');
      if (c && c.uid && c.uid === lsGet('shumi_uid') && Number(c.until) > Date.now()) return c;
    } catch (e) {}
    return null;
  }
  function writeCache(uid, until) {
    try {
      if (uid && until > Date.now()) {
        localStorage.setItem(LS_CACHE, JSON.stringify({ uid: uid, until: until }));
      } else {
        localStorage.removeItem(LS_CACHE);
      }
    } catch (e) {}
  }

  function loadScript(src) {
    if (document.querySelector('script[src$="' + src + '"]')) return;
    var s = document.createElement('script');
    s.src = src;
    document.head.appendChild(s);
  }
  // 真正加载广告 + 关广告赞助卡（容器已由页面/外壳备好，这里只加脚本）
  function loadAds() {
    if (state.loaded) return;
    state.loaded = true;
    state.decided = true;
    window.__SHUMI_ADFREE__ = false;
    loadScript('js/ads.js');
    loadScript('js/sponsor-card.js');
    // 手机 H5 吸底横幅（独立模块，自带 m 域名+手机宽度守卫；
    // 赞助去广告时与 ads.js 一起不加载，PC 广告不受影响）
    loadScript('js/mobile-ads.js');
  }
  function skipAds() {
    state.decided = true;
    window.__SHUMI_ADFREE__ = true;
  }

  // 查服务端权益；cb(adFree:boolean|null) —— null 表示查不到（网络/超时）
  function checkBenefits(cb) {
    var cid = clientId();
    if (!cid) { cb(null); return; }
    var done = false;
    var timer = setTimeout(function () { if (!done) { done = true; cb(null); } }, 2000);
    fetch('/api/me?clientId=' + encodeURIComponent(cid))
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        if (!d || !d.ok) { cb(null); return; }
        var adFree = !!(d.benefits && d.benefits.adFree);
        writeCache(d.uid || lsGet('shumi_uid'), adFree ? Number(d.expiresAt) || 0 : 0);
        cb(adFree);
      })
      .catch(function () {
        if (done) return;
        done = true;
        clearTimeout(timer);
        cb(null);
      });
  }

  function decide() {
    if (state.loaded || state.checking) return;
    if (!loggedIn()) { loadAds(); return; }
    if (readCache()) {
      // 缓存有效：先同步去广告，后台复核（过期/收回则补加载广告）
      skipAds();
      checkBenefits(function (adFree) { if (adFree === false) loadAds(); });
      return;
    }
    state.checking = true;
    checkBenefits(function (adFree) {
      state.checking = false;
      if (adFree) skipAds();
      else loadAds(); // 免费档或查不到：加载广告
    });
  }

  // 登录/退出后身份变化：退出清缓存补广告；登录且广告还没加载则重新判定
  window.addEventListener('shumi:auth', function (e) {
    if (e && e.detail && !e.detail.loggedIn) {
      writeCache('', 0);
      if (!state.loaded) loadAds();
    } else if (!state.loaded && !state.checking) {
      state.decided = false;
      decide();
    }
  });

  window.ShumiAdGate = { load: decide, _state: state };

  // 非游戏页（首页/群英阁/档案页）引脚本即自动判定；
  // 游戏页容器由 game-shell 生成后调 load()，此处自动判定也无妨
  // （ads.js 自带容器等待/轮询），但为与外壳时序一致，游戏页不自动跑。
  if (!document.getElementById('lobby')) {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', decide);
    } else {
      decide();
    }
  }
})();
