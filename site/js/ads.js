/* ============================================================
   ads.js —— 优量汇（腾讯广告联盟）PC 网页端 · 自渲染广告接入
   ------------------------------------------------------------
   全站唯一广告配置入口：换广告位只改下面 CFG 一处，别处不用动。

   接入约定（对照官方 SDK ylh-pc-ad-sdk.v1.61.61.js）：
     window.GDTAdSDK.init({ appId })
     window.GDTAdSDK.loadNativeAdData({ placementId, count })
       → 返回数组，每条素材提供 getTitle/getDescription/getBtnText/
         getImageUrl/getImageUrls/hasVideo/bindAdToView/bindMediaView/destroy
   曝光与点击由 SDK 自己上报，我们只负责排版与绑定可点击元素。

   守卫策略：
     1) 只跑 https（本机 localhost 例外，便于调试）
     2) 只跑桌面端，移动端不请求，省请求、不拖慢首屏
     3) 容器滚到视口附近才拉广告（提高曝光有效率）
     4) 拉不到就隐藏容器，绝不留空框
     5) 容器宽度由 CSS 定死，高度随素材比例自适应
   调试：URL 加 ?adtest=1 打开右下角日志面板
   ============================================================ */
(function () {
  'use strict';

  var CFG = {
    appId: '1219890013',
    sdkUrl: 'https://qzs.gdtimg.com/union/res/pc/ylh-pc-ad-sdk.v1.61.61.js',
    /* 一个位置一个广告位；新位置在这里加一条即可 */
    slots: [
      { el: 'ad-d', placementId: '9453774406591697', name: '首页侧栏' }
    ],
    lazyMargin: '300px',
    initTimeoutMs: 3000,
    initRetry: 3,
    requestTimeoutMs: 10000,
    debug: /[?&]adtest=1(?:&|$)/.test(location.search)
  };

  var state = { sdk: null, sdkPromise: null, initPromise: null, loaded: {}, logs: [] };

  /* 调试入口：控制台执行 __shumiAds.log 可查看状态 */
  window.__shumiAds = { cfg: CFG, state: state };

  /* ---------------- 调试面板 ---------------- */
  var panel = null;
  function debugLine(msg) {
    if (!CFG.debug) return;
    if (!panel) {
      panel = document.createElement('div');
      panel.style.cssText = 'position:fixed;left:12px;bottom:12px;z-index:99999;max-width:340px;max-height:40vh;overflow:auto;' +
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
    if (CFG.debug) console.log.apply(console, ['[ads]'].concat(args));
    debugLine('· ' + line);
  }

  /* ---------------- 环境判断 ---------------- */
  function envBlock() {
    var https = location.protocol === 'https:';
    var local = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
    if (!https && !local) return 'non-https';
    if (/Android|iPhone|iPad|iPod|HarmonyOS|Mobile/i.test(navigator.userAgent)) return 'mobile';
    return null;
  }

  /* ---------------- SDK 加载 / 初始化 ---------------- */
  function loadSdk() {
    if (state.sdkPromise) return state.sdkPromise;
    state.sdkPromise = new Promise(function (resolve, reject) {
      if (window.GDTAdSDK) { state.sdk = window.GDTAdSDK; return resolve(window.GDTAdSDK); }
      var s = document.createElement('script');
      s.src = CFG.sdkUrl;
      s.async = true;
      s.onload = function () {
        if (window.GDTAdSDK) { state.sdk = window.GDTAdSDK; log('SDK 加载完成'); resolve(window.GDTAdSDK); }
        else reject(new Error('SDK 未挂载到 window'));
      };
      s.onerror = function () { reject(new Error('SDK 脚本加载失败')); };
      (document.head || document.documentElement).appendChild(s);
    });
    return state.sdkPromise;
  }

  /* 官方 SDK 有个时序坑：脚本 onload 的瞬间调用 init() 会永久挂起
     （实测同一页面隔 2 秒后再次 init 约 2.2s 就能返回）。
     所以这里给 init 加看门狗 + 重试，最多 initRetry 次。 */
  function ensureInit(SDK) {
    if (state.initPromise) return state.initPromise;

    var run = function () {
      var attempt = 0;

      var tryOnce = function () {
        attempt++;
        return Promise.race([
          Promise.resolve()
            .then(function () { return SDK.init({ appId: CFG.appId }); })
            .then(function () { return 'ok'; })
            .catch(function (e) { log('init 异常：' + ((e && e.message) || e)); return 'fail'; }),
          new Promise(function (r) { setTimeout(function () { r('hang'); }, CFG.initTimeoutMs); })
        ]).then(function (r) {
          if (r === 'ok') { log('init 完成（第 ' + attempt + ' 次）'); return null; }
          if (attempt >= CFG.initRetry) throw new Error('SDK 初始化失败');
          log('init 第 ' + attempt + ' 次未返回，重试');
          return new Promise(function (res) { setTimeout(res, 400); }).then(tryOnce);
        });
      };

      return tryOnce();
    };

    state.initPromise = run().catch(function (e) {
      state.initPromise = null;
      throw e;
    });
    return state.initPromise;
  }

  /* ---------------- 渲染 ---------------- */
  function fail(container, reason) {
    if (!container) return;
    container.classList.remove('is-live');
    container.classList.add('is-empty');
    container.innerHTML = '';
    log('放弃展示：' + reason);
  }

  function teardown(container, ad) {
    try { if (ad && typeof ad.destroy === 'function') ad.destroy(); } catch (e) { /* 忽略 */ }
    fail(container, '用户关闭');
  }

  function setRatio(container, w, h) {
    if (!w || !h) return;
    container.style.setProperty('--ad-ratio', w + ' / ' + h);
  }

  function buildAd(container, ad) {
    var urls = [];
    try { urls = (typeof ad.getImageUrls === 'function' && ad.getImageUrls()) || []; } catch (e) { urls = []; }
    var single = '';
    try { single = (typeof ad.getImageUrl === 'function' && ad.getImageUrl()) || ''; } catch (e) { single = ''; }
    if (!urls.length && single) urls = [single];

    if (!urls.length && !(typeof ad.hasVideo === 'function' && ad.hasVideo())) {
      fail(container, '素材为空');
      return;
    }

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
    close.addEventListener('click', function (e) {
      e.stopPropagation();
      teardown(container, ad);
    });
    media.appendChild(close);

    var clickable = [];

    if (typeof ad.hasVideo === 'function' && ad.hasVideo()) {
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
      } catch (e) {
        log('视频绑定失败：' + (e && e.message));
      }
      video.addEventListener('loadedmetadata', function () {
        setRatio(container, video.videoWidth, video.videoHeight);
      });
    } else {
      urls.forEach(function (u, i) {
        var img = document.createElement('img');
        img.className = 'ad-native-img';
        img.alt = '';
        img.src = u;
        media.appendChild(img);
        clickable.push(img);
        if (i === 0) {
          img.addEventListener('load', function () { setRatio(container, img.naturalWidth, img.naturalHeight); });
        }
      });
    }

    var text = document.createElement('div');
    text.className = 'ad-native-text';

    var title = '';
    try { title = (typeof ad.getTitle === 'function' && ad.getTitle()) || ''; } catch (e) { title = ''; }
    if (title) {
      var h = document.createElement('div');
      h.className = 'ad-native-title';
      h.textContent = title;
      text.appendChild(h);
      clickable.push(h);
    }

    var desc = '';
    try { desc = (typeof ad.getDescription === 'function' && ad.getDescription()) || ''; } catch (e) { desc = ''; }
    if (desc && desc !== title) {
      var p = document.createElement('div');
      p.className = 'ad-native-desc';
      p.textContent = desc;
      text.appendChild(p);
      clickable.push(p);
    }

    var btn = '';
    try { btn = (typeof ad.getBtnText === 'function' && ad.getBtnText()) || ''; } catch (e) { btn = ''; }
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
          onError: function (err) { log('渲染错误：' + (err && err.message ? err.message : err)); }
        }
      });
      log('渲染完成');
    } catch (e) {
      log('绑定失败：' + (e && e.message));
      fail(container, '绑定失败');
    }
  }

  /* ---------------- 单个广告位 ---------------- */
  function requestSlot(slot) {
    if (state.loaded[slot.el]) return;
    state.loaded[slot.el] = true;

    var container = document.getElementById(slot.el);
    if (!container) return;

    var settled = false;
    var guard = null;
    var arm = function () {
      guard = setTimeout(function () {
        if (settled) return;
        settled = true;
        fail(container, '超时：广告请求 ' + CFG.requestTimeoutMs + 'ms 未返回');
      }, CFG.requestTimeoutMs);
    };

    log(slot.name + ' 开始请求 ' + slot.placementId);

    loadSdk()
      .then(function (SDK) {
        return ensureInit(SDK).then(function () { return SDK; });
      })
      .then(function (SDK) {
        arm();
        return SDK.loadNativeAdData({ placementId: slot.placementId, count: 1 });
      })
      .then(function (ads) {
        clearTimeout(guard);
        if (settled) return;
        settled = true;
        if (ads && ads.length) {
          log(slot.name + ' 填充成功');
          buildAd(container, ads[0]);
        } else {
          fail(container, '无填充');
        }
      })
      .catch(function (err) {
        clearTimeout(guard);
        if (settled) return;
        settled = true;
        fail(container, (err && err.message) || '拉取失败');
      });
  }

  function watch(container, cb) {
    if (!('IntersectionObserver' in window)) { cb(); return; }
    var io = new IntersectionObserver(function (entries) {
      for (var i = 0; i < entries.length; i++) {
        if (entries[i].isIntersecting) { io.disconnect(); cb(); return; }
      }
    }, { rootMargin: CFG.lazyMargin });
    io.observe(container);
  }

  /* ---------------- 启动 ---------------- */
  function start() {
    window.__shumiAds.log = log;
    window.__shumiAds.requestSlot = requestSlot;
    var blocked = envBlock();
    if (blocked) { log('跳过：' + blocked); return; }
    if (!CFG.slots.length) return;
    log('启动，共 ' + CFG.slots.length + ' 个位置');

    /* 预热：页面一打开就加载并初始化 SDK，等用户滚到广告位时 init 已就绪，
       避免「滚到才 init + init 挂起」把广告请求拖到超时。 */
    loadSdk().then(ensureInit).catch(function (e) {
      log('预热失败：' + ((e && e.message) || e));
    });

    CFG.slots.forEach(function (slot) {
      var container = document.getElementById(slot.el);
      if (!container) { log('未找到容器 #' + slot.el); return; }
      watch(container, function () { requestSlot(slot); });
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }
})();
