/* ============================================================
   mobile-ads.js —— 优量汇 H5 媒体 · 手机吸底横幅（独立模块）
   ------------------------------------------------------------
   与 PC 广告完全互斥：PC ads.js / #ad-top / #ad-d 不动；
   只在 m.51congming.com + https + ≤860px 运行，经 adgate
   加载（赞助去广告同样生效）。
   规则与 PC ads.js / sponsor-card.js 对齐（站长 2026-12-30 定）：
     - 可见时每 2 分钟刷新一条；单页最多刷新 60 分钟
     - 无填充等 2 分钟再试；连续 5 次停 30 分钟后重新计数
     - 后台标签页暂停，回来再继续；跨页首次请求间隔 ≥3 秒
     - 无填充不留空条；刷新未命中保留当前广告
     - × 真实关闭 → 原位（吸底条内）出本站赞助卡；
       「继续看广告」立即复活（守 3 秒间隔），或 30 分钟后
       自动复活；点赞助卡 ×/不用了本周期不再出卡、计时照常
     - 每次请求结果上报 /api/ad-beacon（与 PC 同口径，
       slot=手机吸底横幅），/api/adstatus 可查填充情况
   接入按优量汇 H5 SDK 官方代码：push 配置 → renderAd；
   刷新/重试走 TencentGDT.NATIVE.loadAd（远低于每分钟上限）。
   调试：?adtest=1 日志面板；localhost ?madtest=1 占位条。
   ============================================================ */
(function () {
  'use strict';

  var APP_ID = '1219967893';
  var PLACEMENT_ID = '8475931991531190';
  var CONTAINER_ID = 'ad-m-bottom';
  var SLOT_NAME = '手机吸底横幅';
  var CFG = {
    intervalMs: 120000,       /* 有填充：2 分钟换一条 */
    maxPerPage: 60,
    maxDurationMs: 3600000,   /* 单页 60 分钟总闸 */
    missBackoffMs: 120000,    /* 无填充：2 分钟再试 */
    maxMisses: 5,             /* 连续 5 次停 30 分钟 */
    missPauseMs: 1800000,
    reviveMs: 1800000,        /* 关广告后 30 分钟复活 */
    pageGapMs: 3000,          /* 跨页首次请求最小间隔 */
    requestTimeoutMs: 12000,
    reportCap: 40
  };

  var host = location.hostname.toLowerCase();
  var isLocal = host === 'localhost' || host === '127.0.0.1';
  var testMode = isLocal && /[?&]madtest=1(?:&|$)/.test(location.search);
  var debug = /[?&]adtest=1(?:&|$)/.test(location.search);

  if (!testMode) {
    if (host !== 'm.51congming.com') return;
    if (location.protocol !== 'https:') return;
  }
  if (!window.matchMedia || !window.matchMedia('(max-width:860px)').matches) return;
  if (document.getElementById(CONTAINER_ID)) return;

  var els = null;
  var state = {
    closed: false, inflight: false, hasLive: false, pushed: false,
    missStreak: 0, refreshCount: 0, refreshStart: 0,
    timer: null, reviveTimer: null, gen: 0, reported: {}, logs: []
  };
  window.__shumiMobileAds = { state: state, cfg: CFG, reload: restart };

  var panel = null;
  function log() {
    var line = Array.prototype.slice.call(arguments).join(' ');
    state.logs.push(line);
    if (state.logs.length > 200) state.logs.shift();
    if (!debug) return;
    console.log('[mobile-ads]', line);
    if (!panel) {
      panel = document.createElement('div');
      panel.style.cssText = 'position:fixed;left:8px;bottom:8px;z-index:99999;max-width:80vw;max-height:40vh;overflow:auto;' +
        'background:rgba(10,14,20,.92);color:#9fe0b0;border-radius:8px;padding:8px;font:11px/1.6 monospace;white-space:pre-wrap';
      (document.body || document.documentElement).appendChild(panel);
    }
    panel.textContent += '· ' + line + '\n';
  }

  /* 结果上报：与 PC ads.js 同口径，只报请求结果不报身份 */
  function report(result, detail, phase) {
    var key = result + ':' + (phase || 'initial');
    var n = state.reported[key] || 0;
    if (n >= CFG.reportCap) return;
    state.reported[key] = n + 1;
    var payload = JSON.stringify({
      slot: SLOT_NAME, placementId: PLACEMENT_ID, result: result,
      detail: String(detail || '').slice(0, 120), host: location.hostname,
      page: location.pathname, phase: phase || 'initial', ts: Date.now()
    });
    try {
      if (navigator.sendBeacon) navigator.sendBeacon('/api/ad-beacon', payload);
      else fetch('/api/ad-beacon', { method: 'POST', body: payload, keepalive: true }).catch(function () {});
    } catch (e) {}
    log('上报 ' + result + (detail ? '（' + detail + '）' : '') + ' [' + (phase || 'initial') + ']');
  }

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
      'position:absolute;top:2px;right:6px;z-index:2;width:28px;height:28px;' +
      'border:0;background:transparent;color:#888;font-size:20px;line-height:1;cursor:pointer;';
    close.addEventListener('click', onCloseAd);
    bar.appendChild(slot);
    bar.appendChild(close);
    document.body.appendChild(bar);
    return { bar: bar, slot: slot, close: close };
  }

  /* 数独数字键盘吸底在广告上方：把广告实际高度写进 --ad-m-h，
     键盘 bottom 跟随；页脚留白 = 广告高 + 键盘高（无键盘的游戏为 0） */
  function padHeight() {
    var pad = document.querySelector('.num-pad');
    if (!pad || !pad.children.length) return 0;
    var h = pad.offsetHeight;
    return h > 0 && getComputedStyle(pad).position === 'fixed' ? h : 0;
  }
  function syncPadding() {
    var adH = els.bar.style.display === 'none' ? 0 : els.bar.offsetHeight;
    document.documentElement.style.setProperty('--ad-m-h', adH + 'px');
    var total = adH + padHeight();
    document.body.style.paddingBottom = total ? total + 'px' : '';
  }
  function showBar() {
    els.bar.style.visibility = 'visible';
    els.bar.style.display = 'block';
    setTimeout(syncPadding, 300);
    setTimeout(syncPadding, 1200);
  }
  function hideBar() {
    els.bar.style.display = 'none';
    syncPadding();
  }

  /* ---------- 关闭 → 赞助卡（与 PC sponsor-card.js 同规则） ---------- */
  function removeCard() {
    var card = els.bar.querySelector('.sponsor-card');
    if (card) card.parentNode.removeChild(card);
  }
  function onCloseAd() {
    if (state.closed) return;
    state.closed = true;
    state.hasLive = false;
    state.gen++; /* 丢弃在途请求回来的素材 */
    state.inflight = false;
    clearTimeout(state.timer);
    els.slot.innerHTML = '';
    els.close.style.display = 'none';
    log('用户关闭，出赞助卡，30 分钟后复活');
    if (!window.__SHUMI_ADFREE__) showCard();
    scheduleRevive();
  }
  function showCard() {
    removeCard();
    var card = document.createElement('aside');
    card.className = 'sponsor-card';
    card.setAttribute('aria-label', '赞助本站');
    card.style.cssText = 'border:0;border-radius:0;max-height:46vh;overflow:auto;';
    card.innerHTML =
      '<button type="button" class="sponsor-card-x" aria-label="关闭赞助卡">×</button>' +
      '<div class="sponsor-card-body">' +
        '<h3>不想看广告？</h3>' +
        '<p>这是我的心声！您<b class="sp-hl-blue">不关闭广告</b>或每一次<b class="sp-hl-orange">爱心赞助</b>，都能收获一份<b class="sp-hl-blue">智慧的成长</b>，以及我的<b class="sp-hl-orange">倾力开发</b>——把<b class="sp-hl-blue">新玩法一直做下去</b>，惠及更多玩家。</p>' +
        '<a class="sponsor-card-go" href="sponsor.html">去赞助本站</a>' +
        '<button type="button" class="sponsor-card-ads">继续看广告</button>' +
        '<button type="button" class="sponsor-card-no">不用了，谢谢</button>' +
      '</div>';
    card.querySelector('.sponsor-card-x').addEventListener('click', dismissCard);
    card.querySelector('.sponsor-card-no').addEventListener('click', dismissCard);
    card.querySelector('.sponsor-card-ads').addEventListener('click', function () {
      clearTimeout(state.reviveTimer);
      revive();
    });
    els.bar.appendChild(card);
    showBar();
  }
  function dismissCard() { /* 本周期不再出卡；30 分钟复活计时照常 */
    removeCard();
    hideBar();
  }
  function scheduleRevive() {
    clearTimeout(state.reviveTimer);
    state.reviveTimer = setTimeout(function fire() {
      if (document.visibilityState !== 'visible') {
        state.reviveTimer = setTimeout(fire, 5000);
        return;
      }
      revive();
    }, CFG.reviveMs);
  }
  function revive() {
    removeCard();
    hideBar();
    state.closed = false;
    els.close.style.display = '';
    log('复活广告栏');
    request('revive');
  }

  /* ---------- 刷新调度（与 PC ads.js 同参数） ---------- */
  function scheduleRefresh() {
    if (state.closed) return;
    var now = Date.now();
    if (!state.refreshStart) state.refreshStart = now;
    var elapsed = now - state.refreshStart;
    if (elapsed >= CFG.maxDurationMs) { log('达 60 分钟总闸，停止刷新'); return; }
    if (state.refreshCount >= CFG.maxPerPage) { log('达刷新次数上限'); return; }
    var delay;
    if (state.missStreak >= CFG.maxMisses) {
      delay = CFG.missPauseMs;
      state.missStreak = 0;
      log('连续无填充，暂停 30 分钟后重试');
    } else {
      delay = state.missStreak > 0 ? CFG.missBackoffMs : CFG.intervalMs;
      log('下次' + (state.missStreak ? '重试' : '刷新') + '：' + Math.round(delay / 1000) + 's 后');
    }
    clearTimeout(state.timer);
    state.timer = setTimeout(function check() {
      if (state.closed) return;
      if (document.visibilityState !== 'visible') {
        state.timer = setTimeout(check, 5000);
        return;
      }
      if (state.refreshStart && Date.now() - state.refreshStart >= CFG.maxDurationMs) {
        log('排队时达 60 分钟总闸，停止');
        return;
      }
      state.refreshCount++;
      log('第 ' + state.refreshCount + ' 次刷新触发');
      request('refresh');
    }, delay);
  }

  function miss(reason, outcome, phase) {
    state.inflight = false;
    report(outcome, reason, phase);
    if (phase === 'refresh' && state.hasLive) {
      log('保留当前广告：' + reason);
    } else {
      state.hasLive = false;
      hideBar();
      log('不展示：' + reason);
    }
    state.missStreak++;
    scheduleRefresh();
  }

  function onAd(res, phase, gen) {
    if (gen !== state.gen || state.closed) return;
    if (res && res.constructor === Array && res[0]) {
      /* 先让容器占位可见再渲染：display:none 里渲染模板
         可能量不到宽度、渲成 0 高（无填充嫌疑之一） */
      removeCard();
      els.slot.innerHTML = '';
      els.bar.style.display = 'block';
      els.bar.style.visibility = 'hidden';
      try {
        window.TencentGDT.NATIVE.renderAd(res[0], CONTAINER_ID + '-slot');
      } catch (e) {
        miss('渲染失败：' + ((e && e.message) || e), 'error', phase);
        return;
      }
      setTimeout(function () {
        if (gen !== state.gen || state.closed) return;
        if (!els.slot.childNodes.length && !els.slot.offsetHeight) {
          miss('渲染为空', 'error', phase);
          return;
        }
        state.inflight = false;
        state.hasLive = true;
        state.missStreak = 0;
        showBar();
        report('fill', 'h=' + els.bar.offsetHeight, phase);
        log('渲染完成，高 ' + els.bar.offsetHeight + 'px');
        scheduleRefresh();
      }, 400);
    } else {
      miss('无填充', 'empty', phase);
    }
  }

  /* 跨页节流：与 PC 同 key 前缀，首次/复活请求间隔 ≥3 秒 */
  var GAP_KEY = 'shumi_ad_req_gap_' + PLACEMENT_ID;
  function gapGuard(cb) {
    var last = 0;
    try { last = parseInt(sessionStorage.getItem(GAP_KEY), 10) || 0; } catch (e) {}
    var wait = CFG.pageGapMs - (Date.now() - last);
    function fire() {
      try { sessionStorage.setItem(GAP_KEY, String(Date.now())); } catch (e) {}
      cb();
    }
    if (wait <= 0) return fire();
    log('跨页节流：' + Math.round(wait) + 'ms 后发起');
    setTimeout(fire, wait);
  }

  function request(phase) {
    if (state.closed || state.inflight) return;
    if (testMode) return;
    state.inflight = true;
    var gen = ++state.gen;
    log('请求广告 [' + phase + '] ' + PLACEMENT_ID);

    var watchdog = setTimeout(function () {
      if (gen !== state.gen || !state.inflight) return;
      state.gen++;
      miss('超时：' + CFG.requestTimeoutMs + 'ms 无响应', 'timeout', phase);
    }, CFG.requestTimeoutMs);

    function begin() {
      if (gen !== state.gen || state.closed) { state.inflight = false; clearTimeout(watchdog); return; }
      if (!state.pushed) {
        state.pushed = true;
        window.TencentGDT = window.TencentGDT || [];
        window.TencentGDT.push({
          app_id: APP_ID,
          placement_id: PLACEMENT_ID,
          type: 'native',
          count: 1,
          onComplete: function (res) {
            /* SDK 每次 loadAd 都回调这里；用当前 gen/phase 归属 */
            clearTimeout(state._watchdog);
            onAd(res, state._phase || 'initial', state.gen);
          }
        });
        state._phase = phase;
        state._watchdog = watchdog;
        if (!document.querySelector('script[src*="h5_sdk/i.js"]')) {
          var s = document.createElement('script');
          s.async = true;
          s.src = '//qzs.gdtimg.com/union/res/union_sdk/page/h5_sdk/i.js';
          s.onerror = function () {
            if (gen === state.gen && state.inflight) {
              clearTimeout(watchdog);
              state.gen++;
              miss('SDK 脚本加载失败', 'error', phase);
            }
          };
          var head = document.getElementsByTagName('head')[0];
          if (head) head.insertBefore(s, head.firstChild);
        }
      } else {
        state._phase = phase;
        state._watchdog = watchdog;
        try {
          if (!window.TencentGDT || !window.TencentGDT.NATIVE || !window.TencentGDT.NATIVE.loadAd) {
            throw new Error('SDK 未就绪');
          }
          window.TencentGDT.NATIVE.loadAd(PLACEMENT_ID);
        } catch (e) {
          clearTimeout(watchdog);
          miss('loadAd 失败：' + ((e && e.message) || e), 'error', phase);
        }
      }
    }

    if (phase === 'initial' || phase === 'revive') gapGuard(begin);
    else begin();
  }

  function restart() {
    try { sessionStorage.removeItem(GAP_KEY); } catch (e) {}
    clearTimeout(state.timer);
    clearTimeout(state.reviveTimer);
    state.closed = false;
    state.inflight = false;
    state.refreshCount = 0;
    state.refreshStart = 0;
    state.missStreak = 0;
    state.reported = {};
    removeCard();
    els.close.style.display = '';
    request('initial');
  }

  function init() {
    if (!document.body) { setTimeout(init, 100); return; }
    els = buildBar();
    if (window.ResizeObserver) {
      try { new ResizeObserver(function () { syncPadding(); }).observe(els.bar); } catch (e) {}
    }
    if (testMode) {
      els.slot.innerHTML =
        '<div style="height:60px;display:flex;align-items:center;justify-content:center;' +
        'background:#fff7ed;color:#9a3412;font-size:13px">手机吸底横幅占位（本地模拟，未请求真广告）</div>';
      state.hasLive = true;
      showBar();
      return;
    }
    request('initial');
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
