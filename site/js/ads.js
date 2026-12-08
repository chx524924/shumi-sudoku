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
     4) 未命中不立即重试（SDK 明确要求；改用 2 分钟退避）
     5) 拉不到就隐藏容器，绝不留空框
     6) 宽度由 CSS 定死，高度随素材比例自适应
     7) 跨页节流：同一广告位两次首次请求至少间隔 3 秒（防止快速切页被判立即重试）
   刷新策略（见 CFG.refresh）：
     - 页面可见 + 广告在视口内，每 2 分钟换一条
     - 单页刷新满 60 分钟停止（次数上限仅作保险丝）
     - 无填充等 2 分钟再试；连续 5 次停 30 分钟后重新计数
     - 标签页切到后台 / 广告滚出视口时暂停，回来再继续
     - 同一条素材不重复绑定；用户点了关闭就永久停止刷新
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
    requestTimeoutMs: 12000, /* 单个广告位取素材的超时 */
    pageGapMs: 3000,         /* 跨页最小请求间隔：防止快速切页被平台判为立即重试 */
    reportCap: 40,           /* 每页每结果最多上报次数（刷新需要多次） */
    refresh: {
      enabled: true,
      intervalMs: 120000,      /* 有填充时：2 分钟换一条 */
      maxPerPage: 60,          /* 次数上限（保险丝）：60 分钟 ÷ 2 分钟 = 30 次，留余量 */
      maxDurationMs: 3600000,  /* 单页刷新总时长上限：60 分钟 */
      missBackoffMs: [120000], /* 无填充：等 2 分钟再试 */
      maxMisses: 5,            /* 连续 5 次无填充 → 停 30 分钟 */
      missPauseMs: 1800000     /* 30 分钟后重新计数，继续尝试（仍受 60 分钟总闸约束） */
    }
  };

  var state = {
    script: null,
    sdk: null,
    inited: false,
    initRunning: false,
    logs: [],
    requested: {},
    reported: {},
    inflight: {},
    inView: {},
    closed: {},
    refreshTimer: {},
    refreshCount: {},
    refreshStart: {},
    missStreak: {},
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

  /* ---------------- 结果上报（本站 /api/ad-beacon） ----------------
     只报「请求→有没有素材」，不报用户身份、IP、UA。
     刷新后允许同一结果多次上报（上限 reportCap），才能看出时间趋势。 */
  function report(slot, result, detail, phase) {
    if (!slot) return;
    var key = slot.el + ':' + result + ':' + (phase || 'initial');
    var n = state.reported[key] || 0;
    if (n >= CFG.reportCap) return;
    state.reported[key] = n + 1;
    var payload = JSON.stringify({
      slot: slot.name || slot.el,
      placementId: slot.placementId,
      result: result,
      detail: String(detail || '').slice(0, 120),
      host: location.hostname,
      page: location.pathname,
      phase: phase || 'initial',
      ts: Date.now()
    });
    try {
      if (navigator.sendBeacon) navigator.sendBeacon('/api/ad-beacon', payload);
      else fetch('/api/ad-beacon', { method: 'POST', body: payload, keepalive: true }).catch(function () {});
    } catch (e) { /* 上报失败不影响广告 */ }
    log('上报 ' + result + (detail ? '（' + detail + '）' : '') + ' [' + (phase || 'initial') + ']');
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
  function destroyCurrent(container) {
    var ad = container.__ad;
    if (!ad) return;
    try { if (typeof ad.destroy === 'function') ad.destroy(); } catch (e) { /* 忽略 */ }
    container.__ad = null;
  }

  function fail(container, reason) {
    if (!container) return;
    destroyCurrent(container);
    container.classList.remove('is-live');
    container.classList.add('is-empty');
    container.innerHTML = '';
    log('不展示：' + reason);
  }

  function teardown(container, ad) {
    var id = container.id;
    state.closed[id] = true;
    clearTimeout(state.refreshTimer[id]);
    state.refreshTimer[id] = null;
    try { if (ad && typeof ad.destroy === 'function') ad.destroy(); } catch (e) { /* 忽略 */ }
    container.__ad = null;
    fail(container, '用户关闭');
    log('已关闭，本次访问不再刷新');
  }

  function setRatio(container, w, h) {
    if (!w || !h) return;
    container.style.setProperty('--ad-ratio', w + ' / ' + h);
  }

  /* 素材指纹：刷新时若平台又给同一条，就不重复绑定 */
  function fingerprint(ad) {
    try {
      var u = (typeof ad.getImageUrl === 'function' && ad.getImageUrl()) || '';
      var t = (typeof ad.getTitle === 'function' && ad.getTitle()) || '';
      return (u + '|' + t).slice(0, 300);
    } catch (e) { return ''; }
  }

  function buildAd(container, ad, count, phase) {
    var urls = [];
    try { urls = (typeof ad.getImageUrls === 'function' && ad.getImageUrls()) || []; } catch (e) { urls = []; }
    var single = '';
    try { single = (typeof ad.getImageUrl === 'function' && ad.getImageUrl()) || ''; } catch (e) { single = ''; }
    if (!urls.length && single) urls = [single];

    var hasVideo = false;
    try { hasVideo = !!(typeof ad.hasVideo === 'function' && ad.hasVideo()); } catch (e) { hasVideo = false; }

    if (!urls.length && !hasVideo) { miss(container, '素材为空', 'error', phase); return; }

    destroyCurrent(container);
    container.__ad = ad;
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
      report(container.__adSlot, 'fill', 'n=' + (count || 1), phase);
    } catch (e) {
      miss(container, '绑定失败：' + ((e && e.message) || e), 'error', phase);
    }
  }

  /* ---------------- 未命中：上报 + 退避 + 决定是否保留旧广告 ---------------- */
  function miss(container, reason, outcome, phase) {
    var id = container.id;
    state.inflight[id] = false;
    report(container.__adSlot, outcome, reason, phase);
    if (phase === 'refresh' && container.classList.contains('is-live')) {
      log('保留当前广告：' + reason);
    } else {
      fail(container, reason);
    }
    state.missStreak[id] = (state.missStreak[id] || 0) + 1;
    scheduleRefresh(container.__adSlot);
  }

  function success(container, ads, phase) {
    var id = container.id;
    state.inflight[id] = false;
    /* 用户在请求途中点了关闭：丢弃刚回来的素材，不再展示 */
    if (state.closed[id]) {
      try { if (ads && ads[0] && typeof ads[0].destroy === 'function') ads[0].destroy(); } catch (e) { /* 忽略 */ }
      return;
    }
    state.missStreak[id] = 0;
    var fp = fingerprint(ads[0]);
    if (fp && fp === container.__fp) {
      log('刷新命中同一素材，跳过绑定');
      report(container.__adSlot, 'empty', '同一素材', phase);
      state.missStreak[id] = 1;
      scheduleRefresh(container.__adSlot);
      return;
    }
    container.__fp = fp;
    buildAd(container, ads[0], ads.length, phase);
    scheduleRefresh(container.__adSlot);
  }

  /* ---------------- 刷新调度 ---------------- */
  function scheduleRefresh(slot) {
    if (!CFG.refresh.enabled || !slot) return;
    var id = slot.el;
    if (state.closed[id]) return;

    /* 60 分钟总闸：从本次页面里第一次排程开始计时，切页会随脚本重载归零 */
    var now = Date.now();
    if (!state.refreshStart[id]) state.refreshStart[id] = now;
    var elapsed = now - state.refreshStart[id];
    if (elapsed >= CFG.refresh.maxDurationMs) {
      log('已刷新 ' + Math.round(elapsed / 60000) + ' 分钟，达 60 分钟总闸，停止');
      return;
    }

    var n = state.refreshCount[id] || 0;
    if (n >= CFG.refresh.maxPerPage) { log('已达刷新次数上限 ' + CFG.refresh.maxPerPage + ' 次'); return; }

    var streak = state.missStreak[id] || 0;
    var backoff = CFG.refresh.missBackoffMs;
    var delay;
    if (streak >= CFG.refresh.maxMisses) {
      /* 连续 5 次无填充：停 30 分钟，并把连续计数清零，回来重新计 */
      delay = CFG.refresh.missPauseMs;
      state.missStreak[id] = 0;
      log('连续 ' + streak + ' 次无填充，暂停 ' + Math.round(delay / 60000) + ' 分钟后重试');
    } else {
      delay = streak > 0 ? backoff[Math.min(streak, backoff.length) - 1] : CFG.refresh.intervalMs;
      log('下次' + (streak ? '重试' : '刷新') + '：' + Math.round(delay / 1000) + 's 后');
    }

    clearTimeout(state.refreshTimer[id]);
    state.refreshTimer[id] = setTimeout(function () { check(id, slot, n); }, delay);
  }

  function check(id, slot, n) {
    if (state.closed[id]) return;
    var c = document.getElementById(id);
    if (!c) return;
    if (document.visibilityState !== 'visible' || !state.inView[id]) {
      /* 后台标签页 / 广告滚出视口：不浪费请求，5 秒后再看 */
      state.refreshTimer[id] = setTimeout(function () { check(id, slot, n); }, 5000);
      return;
    }
    /* 排队等待期间（如暂停 30 分钟）可能已跨过总闸，醒来再核一次 */
    var started = state.refreshStart[id] || 0;
    if (started && Date.now() - started >= CFG.refresh.maxDurationMs) {
      log('第 ' + (n + 1) + ' 次排队时已达 60 分钟总闸，停止');
      return;
    }
    state.refreshCount[id] = n + 1;
    log('第 ' + state.refreshCount[id] + ' 次刷新触发');
    requestSlot(slot, 'refresh');
  }

  /* ---------------- 跨页请求节流 ----------------
     本站是多页面网站：切换页面 = 整页重载 = ads.js 重新执行一次，
     于是每个新页面都会发一次 initial 请求。玩家快速连切几个页面时，
     同一个广告位会在几秒内被请求多次，正好撞上优量汇的
     "Please DON'T retry immediately"，反而可能被过滤、降填充。
     用 sessionStorage（标签页内跨页面保留）记下上次发起时间，
     间隔不足就顺延到满足为止；只节流首次请求，刷新有自己的调度。 */
  var REQ_GAP_KEY = 'shumi_ad_req_gap_';
  function gapGuard(slot, cb) {
    var last = 0;
    try { last = parseInt(sessionStorage.getItem(REQ_GAP_KEY + slot.placementId), 10) || 0; } catch (e) { last = 0; }
    var wait = CFG.pageGapMs - (Date.now() - last);
    function fire() {
      try { sessionStorage.setItem(REQ_GAP_KEY + slot.placementId, String(Date.now())); } catch (e) { /* 隐私模式忽略 */ }
      cb();
    }
    if (wait <= 0) return fire();
    log('跨页节流：' + Math.round(wait) + 'ms 后发起（避免立即重试）');
    setTimeout(fire, wait);
  }

  /* ---------------- 单个广告位 ---------------- */
  function requestSlot(slot, phase) {
    phase = phase || 'initial';
    var id = slot.el;
    if (state.inflight[id]) return;
    var container = document.getElementById(id);
    if (!container || state.closed[id]) return;

    state.inflight[id] = true;
    container.__adSlot = slot;
    log(slot.name + (phase === 'refresh' ? ' 刷新请求 ' : ' 开始请求 ') + slot.placementId);

    function begin() {
      loadSdk(function (err, SDK) {
        if (err) return miss(container, err.message, 'error', phase);

        initSdk(SDK, function (err2) {
          if (err2) return miss(container, '初始化失败', 'error', phase);

          var done = false;
          var timer = setTimeout(function () {
            if (done) return;
            done = true;
            miss(container, '超时：' + CFG.requestTimeoutMs + 'ms 无响应', 'timeout', phase);
          }, CFG.requestTimeoutMs);

          function settle(fn) {
            if (done) return;
            done = true; clearTimeout(timer);
            fn();
          }
          function ok(ads) {
            settle(function () {
              if (ads && ads.length) { log(slot.name + ' 命中 ' + ads.length + ' 条'); success(container, ads, phase); }
              else miss(container, '无填充', 'empty', phase);
            });
          }
          function no(e) {
            settle(function () {
              var msg = (e && e.message) || String(e);
              var noAd = /match no ad/i.test(msg);
              miss(container, noAd ? '无填充（Match no ad）' : ('请求失败：' + msg), noAd ? 'empty' : 'error', phase);
            });
          }

          try {
            var p = SDK.loadNativeAdData({ placementId: slot.placementId, count: 1 });
            if (p && typeof p.then === 'function') p.then(ok, no);
            else ok(p);
          } catch (e) { no(e); }
        });
      });
    }

    /* 只对首次请求做跨页节流；刷新由 scheduleRefresh 自己控制节奏 */
    if (phase === 'initial') gapGuard(slot, begin);
    else begin();
  }

  function watch(container, cb) {
    var id = container.id;
    /* 默认按可见处理：容器被 CSS 隐藏时 IntersectionObserver 不会触发，
       否则广告链路永远不启动。后续 intersection 会修正这个值。 */
    state.inView[id] = true;
    if (!('IntersectionObserver' in window)) { startOnce(); return; }
    var cs = window.getComputedStyle(container);
    if (cs.display === 'none' || cs.visibility === 'hidden') { startOnce(); return; }

    var started = false;
    var io = new IntersectionObserver(function (entries) {
      for (var i = 0; i < entries.length; i++) {
        state.inView[id] = entries[i].isIntersecting;
        if (entries[i].isIntersecting) startOnce();
      }
    }, { rootMargin: CFG.lazyMargin });
    io.observe(container);

    function startOnce() {
      if (started) return;
      started = true;
      cb();
    }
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
      watch(container, function () { requestSlot(slot, 'initial'); });
    });
  }

  /* 调试用：控制台执行 __shumiAds.reload() 可重跑一次 */
  function restart() {
    /* 手动复验时清掉跨页节流标记，立即重跑 */
    try {
      CFG.slots.forEach(function (s) { sessionStorage.removeItem(REQ_GAP_KEY + s.placementId); });
    } catch (e) { /* 忽略 */ }
    Object.keys(state.refreshTimer).forEach(function (k) { clearTimeout(state.refreshTimer[k]); });
    state.refreshTimer = {};
    state.refreshCount = {};
    state.refreshStart = {};
    state.missStreak = {};
    state.closed = {};
    state.inflight = {};
    state.reported = {};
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
