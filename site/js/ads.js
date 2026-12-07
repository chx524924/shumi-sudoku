/* ============================================================
   ads.js —— 优量汇（腾讯广告联盟）PC 网页端 · 自渲染广告接入
   ------------------------------------------------------------
   全站唯一广告配置入口：换广告位只改下面 CFG，别处不用动。

   接入约定（对照官方 SDK ylh-pc-ad-sdk.v1.61.61.js）：
     window.GDTAdSDK.init({ appId })
     window.GDTAdSDK.loadNativeAdData({ placementId, count })
       → 命中返回数组；未命中会 reject("Match no ad. ...")
     素材对象提供 getTitle/getDescription/getBtnText/getImageUrl/
     getImageUrls/getImageWidth/getImageHeight/hasVideo/
     bindAdToView/bindMediaView/destroy
   曝光与点击由 SDK 自己上报，我们只负责排版与绑定可点击元素。

   为什么用轮询而不是 Promise 链：
     官方 SDK 在脚本 onload 瞬间调用 init() 会永久挂起（实测隔 2 秒
     再调约 2.2s 返回）。纯回调 + 轮询 + 看门狗，行为确定可控。

   守卫策略：
     1) 只跑 https（本机 localhost 例外，便于调试）
     2) 只跑桌面端，移动端不请求
     3) 容器滚到视口附近才拉广告
     4) 一次页面只请求一次，未命中不立即重试（会被接口过滤）
     5) 拉不到就隐藏容器，绝不留空框
     6) 宽度由 CSS 定死，高度随素材比例自适应
   调试：URL 加 ?adtest=1 打开左下角日志面板
   ============================================================ */
(function () {
  'use strict';

  var CFG = {
    appId: '1219890013',
    sdkUrl: 'https://qzs.gdtimg.com/union/res/pc/ylh-pc-ad-sdk.v1.61.61.js',
    /* 一个位置一个广告位；新位置在这里加一条即可 */
    slots: [
      { el: 'ad-d', placementId: '9453774406591697', name: '侧栏广告' }
    ],
    lazyMargin: '300px',
    initTimeoutMs: 3000,     /* 单次 init 的看门狗 */
    initRetry: 3,            /* init 最多尝试次数 */
    requestTimeoutMs: 12000  /* 单个广告位取素材的超时 */
  };

  var state = {
    script: null,
    sdk: null,
    inited: false,
    initRunning: false,
    logs: [],
    requested: {},
    reported: {},
    debug: /[?&]adtest=1(?:&|$)/.test(location.search)
  };

  window.__shumiAds = { cfg: CFG, state: state, log: log, reload: restart };

  /* ---------------- 日志 ---------------- */
  var panel = null;
  function debugLine(msg) {
    if (!state.debug) return;
    if (!panel) {
      panel = document.createElement('div');
      panel.style.cssText = 'position:fixed;left:12px;bottom:12px;z-index:99999;max-width:360px;max-height:44vh;overflow:auto;' +
        'background:rgba(10,14,20,.92);color:#9fe0b0;border:1px solid #2c3a4d;border-radius:8px;padding:8px 10px;' +
        'font:11px/1.6 ui-monospace,Consolas,monospace;white-space:pre-wrap';
      (document.body || document.documentElement).appendChild(panel);
    }
    panel.textContent += msg + '\n';
  }
  function log() {
    var args = Array.prototype.slice.call(arguments);
    var line = args.join(' ');
    state.logs.push(line);
    if (state.logs.length > 200) state.logs.shift();
    if (state.debug) console.log.apply(console, ['[ads]'].concat(args));
    debugLine('· ' + line);
  }

  /* ---------------- 填充结果上报（本站 /api/ad-beacon） ----------------
     只报「请求→有没有素材」，不报用户身份、IP、UA。
     每次页面每个广告位每种结果只报一次，避免刷新风暴。
     真正的曝光/收益仍以优量汇后台为准。 */
  function report(slot, result, detail) {
    if (!slot) return;
    var key = slot.el + ':' + result;
    if (state.reported[key]) return;
    state.reported[key] = true;
    var payload = JSON.stringify({
      slot: slot.name || slot.el,
      placementId: slot.placementId,
      result: result,
      detail: String(detail || '').slice(0, 120),
      host: location.hostname,
      page: location.pathname,
      ts: Date.now()
    });
    try {
      if (navigator.sendBeacon) navigator.sendBeacon('/api/ad-beacon', payload);
      else fetch('/api/ad-beacon', { method: 'POST', body: payload, keepalive: true }).catch(function () {});
    } catch (e) { /* 上报失败不影响广告 */ }
    log('上报 ' + result + (detail ? '（' + detail + '）' : ''));
  }

  /* ---------------- 环境判断 ---------------- */
  function envBlock() {
    var https = location.protocol === 'https:';
    var local = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
    if (!https && !local) return '非 https';
    if (/Android|iPhone|iPad|iPod|HarmonyOS|Mobile/i.test(navigator.userAgent)) return '移动端';
    return null;
  }

  /* ---------------- SDK 加载（轮询，不依赖 onload 时序） ---------------- */
  function loadSdk(cb) {
    if (window.GDTAdSDK) { state.sdk = window.GDTAdSDK; return cb(null, state.sdk); }
    if (!state.script) {
      var s = document.createElement('script');
      s.src = CFG.sdkUrl;
      s.async = true;
      s.onerror = function () { log('SDK 脚本加载失败'); };
      (document.head || document.documentElement).appendChild(s);
      state.script = s;
    }
    var tries = 0;
    (function poll() {
      if (window.GDTAdSDK) {
        state.sdk = window.GDTAdSDK;
        log('SDK 就绪');
        return cb(null, state.sdk);
      }
      if (++tries > 150) return cb(new Error('SDK 加载超时'));
      setTimeout(poll, 100);
    })();
  }

  /* ---------------- 初始化（看门狗 + 重试） ---------------- */
  function initSdk(SDK, cb) {
    if (state.inited) return cb(null);
    if (state.initRunning) {
      var wait = 0;
      return (function poll() {
        if (state.inited) return cb(null);
        if (++wait > 300) return cb(new Error('SDK 初始化超时'));
        setTimeout(poll, 100);
      })();
    }
    state.initRunning = true;

    var attempt = 0;

    function settle(ok, err) {
      state.initRunning = false;
      if (ok) { state.inited = true; log('init 完成（第 ' + attempt + ' 次成功）'); return cb(null); }
      log('init 失败：' + ((err && err.message) || err));
      cb(err || new Error('SDK 初始化失败'));
    }

    function once() {
      attempt++;
      var done = false;
      var timer = setTimeout(function () {
        if (done) return;
        done = true;
        if (attempt >= CFG.initRetry) return settle(false, new Error('init 无响应'));
        log('init 第 ' + attempt + ' 次无响应，重试');
        setTimeout(once, 400);
      }, CFG.initTimeoutMs);

      try {
        var p = SDK.init({ appId: CFG.appId });
        if (p && typeof p.then === 'function') {
          p.then(function () {
            if (done) return;
            done = true; clearTimeout(timer); settle(true);
          }, function (e) {
            if (done) return;
            done = true; clearTimeout(timer);
            if (attempt >= CFG.initRetry) return settle(false, e);
            log('init 第 ' + attempt + ' 次报错，重试');
            setTimeout(once, 400);
          });
        } else {
          done = true; clearTimeout(timer); settle(true);
        }
      } catch (e) {
        if (done) return;
        done = true; clearTimeout(timer);
        settle(false, e);
      }
    }

    once();
  }

  /* ---------------- 渲染 ---------------- */
  function fail(container, reason, outcome) {
    if (!container) return;
    container.classList.remove('is-live');
    container.classList.add('is-empty');
    container.innerHTML = '';
    log('不展示：' + reason);
    if (outcome) report(container.__adSlot, outcome, reason);
  }

  function teardown(container, ad) {
    try { if (ad && typeof ad.destroy === 'function') ad.destroy(); } catch (e) { /* 忽略 */ }
    fail(container, '用户关闭');
  }

  function setRatio(container, w, h) {
    if (!w || !h) return;
    container.style.setProperty('--ad-ratio', w + ' / ' + h);
  }

  function buildAd(container, ad, count) {
    var urls = [];
    try { urls = (typeof ad.getImageUrls === 'function' && ad.getImageUrls()) || []; } catch (e) { urls = []; }
    var single = '';
    try { single = (typeof ad.getImageUrl === 'function' && ad.getImageUrl()) || ''; } catch (e) { single = ''; }
    if (!urls.length && single) urls = [single];

    var hasVideo = false;
    try { hasVideo = !!(typeof ad.hasVideo === 'function' && ad.hasVideo()); } catch (e) { hasVideo = false; }

    if (!urls.length && !hasVideo) { fail(container, '素材为空', 'error'); return; }

    container.innerHTML = '';
    container.classList.remove('is-empty');
    container.classList.add('is-live');

    var wrap = document.createElement('div');
    wrap.className = 'ad-native';

    var media = document.createElement('div');
    media.className = 'ad-native-media';

    var badge = document.createElement('span');
    badge.className = 'ad-native-badge';
    badge.textContent = '广告';
    media.appendChild(badge);

    var close = document.createElement('button');
    close.type = 'button';
    close.className = 'ad-native-close';
    close.setAttribute('aria-label', '关闭广告');
    close.textContent = '×';
    close.addEventListener('click', function (e) { e.stopPropagation(); teardown(container, ad); });
    media.appendChild(close);

    var clickable = [];

    if (hasVideo) {
      var video = document.createElement('video');
      video.className = 'ad-native-video';
      video.muted = true;
      video.autoplay = true;
      video.loop = true;
      video.setAttribute('playsinline', '');
      video.setAttribute('webkit-playsinline', '');
      media.appendChild(video);
      clickable.push(video);
      try {
        ad.bindMediaView({ mediaView: video, renderType: 'auto', videoOption: { muted: true, autoplay: true } });
      } catch (e) { log('视频绑定失败：' + ((e && e.message) || e)); }
      video.addEventListener('loadedmetadata', function () { setRatio(container, video.videoWidth, video.videoHeight); });
    } else {
      urls.forEach(function (u, i) {
        var img = document.createElement('img');
        img.className = 'ad-native-img';
        img.alt = '';
        img.src = u;
        media.appendChild(img);
        clickable.push(img);
        if (i === 0) img.addEventListener('load', function () { setRatio(container, img.naturalWidth, img.naturalHeight); });
      });
    }

    var text = document.createElement('div');
    text.className = 'ad-native-text';

    function pick(fn) {
      try { return (typeof ad[fn] === 'function' && ad[fn]()) || ''; } catch (e) { return ''; }
    }

    var title = pick('getTitle');
    if (title) {
      var h = document.createElement('div');
      h.className = 'ad-native-title';
      h.textContent = title;
      text.appendChild(h);
      clickable.push(h);
    }

    var desc = pick('getDescription');
    if (desc && desc !== title) {
      var p = document.createElement('div');
      p.className = 'ad-native-desc';
      p.textContent = desc;
      text.appendChild(p);
      clickable.push(p);
    }

    var btn = pick('getBtnText');
    if (btn) {
      var cta = document.createElement('span');
      cta.className = 'ad-native-cta';
      cta.textContent = btn;
      text.appendChild(cta);
      clickable.push(cta);
    }

    wrap.appendChild(media);
    if (text.childNodes.length) wrap.appendChild(text);
    container.appendChild(wrap);

    try {
      ad.bindAdToView({
        containerView: wrap,
        clickableElements: clickable.length ? clickable : [wrap],
        adEventListener: {
          onExpose: function () { log('曝光已上报'); },
          onClick: function () { log('点击已上报'); },
          onError: function (err) { log('渲染错误：' + ((err && err.message) || err)); }
        }
      });
      log('渲染完成');
      report(container.__adSlot, 'fill', 'n=' + (count || 1));
    } catch (e) {
      fail(container, '绑定失败：' + ((e && e.message) || e), 'error');
    }
  }

  /* ---------------- 单个广告位 ---------------- */
  function requestSlot(slot) {
    if (state.requested[slot.el]) return;
    state.requested[slot.el] = true;

    var container = document.getElementById(slot.el);
    if (!container) return;
    container.__adSlot = slot;

    log(slot.name + ' 开始请求 ' + slot.placementId);

    loadSdk(function (err, SDK) {
      if (err) return fail(container, err.message, 'error');

      initSdk(SDK, function (err2) {
        if (err2) return fail(container, '初始化失败', 'error');

        var done = false;
        var guard = setTimeout(function () {
          if (done) return;
          done = true;
          fail(container, '超时：' + CFG.requestTimeoutMs + 'ms 无响应', 'timeout');
        }, CFG.requestTimeoutMs);

        function ok(ads) {
          if (done) return;
          done = true; clearTimeout(guard);
          if (ads && ads.length) { log(slot.name + ' 命中 ' + ads.length + ' 条'); buildAd(container, ads[0], ads.length); }
          else fail(container, '无填充', 'empty');
        }
        function no(e) {
          if (done) return;
          done = true; clearTimeout(guard);
          var msg = (e && e.message) || String(e);
          var noAd = /match no ad/i.test(msg);
          fail(container, noAd ? '无填充（Match no ad）' : ('请求失败：' + msg), noAd ? 'empty' : 'error');
        }

        try {
          var p = SDK.loadNativeAdData({ placementId: slot.placementId, count: 1 });
          if (p && typeof p.then === 'function') p.then(ok, no);
          else ok(p);
        } catch (e) { no(e); }
      });
    });
  }

  function watch(container, cb) {
    if (!('IntersectionObserver' in window)) { cb(); return; }
    /* 容器被 CSS 隐藏（如 :empty 规则）时不会产生 intersection，
       必须直接请求，否则广告链路永远不启动。 */
    var cs = window.getComputedStyle(container);
    if (cs.display === 'none' || cs.visibility === 'hidden') { cb(); return; }
    var io = new IntersectionObserver(function (entries) {
      for (var i = 0; i < entries.length; i++) {
        if (entries[i].isIntersecting) { io.disconnect(); cb(); return; }
      }
    }, { rootMargin: CFG.lazyMargin });
    io.observe(container);
  }

  /* ---------------- 启动 ---------------- */
  var started = false;
  function start() {
    if (started) return;
    started = true;

    var blocked = envBlock();
    if (blocked) { log('跳过：' + blocked); return; }
    if (!CFG.slots.length) return;

    log('启动，共 ' + CFG.slots.length + ' 个位置');

    /* 预热：页面打开即加载并初始化，等滚到广告位时 init 已就绪 */
    loadSdk(function (err, SDK) {
      if (err) return log('预热失败：' + err.message);
      initSdk(SDK, function (e) { if (e) log('预热初始化失败'); });
    });

    CFG.slots.forEach(function (slot) {
      var container = document.getElementById(slot.el);
      if (!container) { log('未找到容器 #' + slot.el); return; }
      watch(container, function () { requestSlot(slot); });
    });
  }

  /* 调试用：控制台执行 __shumiAds.reload() 可重跑一次 */
  function restart() {
    state.requested = {};
    state.logs.length = 0;
    started = false;
    start();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }
})();
