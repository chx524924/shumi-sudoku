/* ============================================================
   mobile-ads.js —— 优量汇 H5 媒体 · 手机吸底横幅（独立模块）
   ------------------------------------------------------------
   与 PC 广告完全互斥、互不干扰：
     - PC 侧 ads.js / #ad-top / #ad-d 一律不动，本模块不碰；
     - 本模块只在 H5 媒体注册域名 m.51congming.com 上运行，
       主域名（含手机访问主域名）不请求，避免广告位域名不符；
     - 只在手机宽度（≤860px）展示，桌面打开 m 站也不出；
     - 经 adgate.js 去广告门加载：有效赞助用户根本不进页面，
       「一个月去广告」在手机端同样生效。
   接入方式按优量汇 H5 SDK 官方代码（原生模板渲染）：
     TencentGDT.push({app_id, placement_id, type:'native', onComplete})
     → renderAd(res[0], containerId)，SDK 全局只加载一次。
   无填充时容器保持隐藏，不留空条；重试有上限，不刷请求。
   关闭按钮为真实关闭（本页内隐藏，不再请求），不做假叉。
   本地调试：localhost 加 ?madtest=1 只看占位条，不请求真广告。
   ============================================================ */
(function () {
  'use strict';

  var APP_ID = '1219967893';
  var PLACEMENT_ID = '8475931991531190';
  var CONTAINER_ID = 'ad-m-bottom';
  var MAX_RETRIES = 3;
  var RETRY_MS = 10000;

  var host = location.hostname.toLowerCase();
  var isLocal = host === 'localhost' || host === '127.0.0.1';
  var testMode = isLocal && /[?&]madtest=1(?:&|$)/.test(location.search);

  if (!testMode) {
    if (host !== 'm.51congming.com') return;      // 只跑 H5 注册域名
    if (location.protocol !== 'https:') return;   // 只跑 https
  }
  if (!window.matchMedia || !window.matchMedia('(max-width:860px)').matches) return;
  if (document.getElementById(CONTAINER_ID)) return;

  var retries = 0;
  var closed = false;

  function buildBar() {
    var bar = document.createElement('div');
    bar.id = CONTAINER_ID;
    bar.style.cssText =
      'position:fixed;left:0;right:0;bottom:0;z-index:900;display:none;' +
      'background:var(--surface,#fff);border-top:1px solid var(--border,#e5e7eb);' +
      'padding-bottom:env(safe-area-inset-bottom,0px);text-align:center;';
    var slot = document.createElement('div');
    slot.id = CONTAINER_ID + '-slot';
    slot.style.cssText = 'width:100%;margin:0 auto;overflow:hidden;';
    var close = document.createElement('button');
    close.type = 'button';
    close.textContent = '×';
    close.setAttribute('aria-label', '关闭广告');
    close.style.cssText =
      'position:absolute;top:2px;right:6px;z-index:1;width:28px;height:28px;' +
      'border:0;background:transparent;color:#888;font-size:20px;line-height:1;cursor:pointer;';
    close.addEventListener('click', function () {
      closed = true;
      bar.style.display = 'none';
      document.body.style.paddingBottom = '';
    });
    bar.appendChild(slot);
    bar.appendChild(close);
    document.body.appendChild(bar);
    return { bar: bar, slot: slot };
  }

  function showBar(els) {
    if (closed) return;
    els.bar.style.display = 'block';
    // 给页面底部留出广告高度，页脚/按钮不被吸底条压住
    setTimeout(function () {
      if (!closed && els.bar.style.display !== 'none') {
        document.body.style.paddingBottom = els.bar.offsetHeight + 'px';
      }
    }, 300);
  }

  function hideBar(els) {
    els.bar.style.display = 'none';
    document.body.style.paddingBottom = '';
  }

  function init() {
    if (!document.body) { setTimeout(init, 100); return; }
    var els = buildBar();

    if (testMode) {
      els.slot.innerHTML =
        '<div style="height:60px;display:flex;align-items:center;justify-content:center;' +
        'background:#fff7ed;color:#9a3412;font-size:13px">手机吸底横幅占位（本地模拟，未请求真广告）</div>';
      showBar(els);
      return;
    }

    window.TencentGDT = window.TencentGDT || [];
    window.TencentGDT.push({
      app_id: APP_ID,
      placement_id: PLACEMENT_ID,
      type: 'native',
      count: 1,
      onComplete: function (res) {
        if (closed) return;
        if (res && res.constructor === Array && res[0]) {
          try {
            window.TencentGDT.NATIVE.renderAd(res[0], CONTAINER_ID + '-slot');
            showBar(els);
          } catch (e) {
            hideBar(els);
          }
        } else {
          // 无填充：不留空条；有限次退避重试（远低于 SDK 每分钟上限）
          hideBar(els);
          if (retries < MAX_RETRIES) {
            retries++;
            setTimeout(function () {
              if (closed) return;
              try { window.TencentGDT.NATIVE.loadAd(PLACEMENT_ID); } catch (e) {}
            }, RETRY_MS);
          }
        }
      }
    });

    // H5 SDK 全局只加载一次，且必须在上面 push 之后
    if (!document.querySelector('script[src*="h5_sdk/i.js"]')) {
      var doc = document;
      var head = doc.getElementsByTagName('head')[0];
      var s = doc.createElement('script');
      s.async = true;
      s.src = '//qzs.gdtimg.com/union/res/union_sdk/page/h5_sdk/i.js';
      if (head) head.insertBefore(s, head.firstChild);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
