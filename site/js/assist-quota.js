/* ===== 数谜 ShuMi — 检查/提示统一额度模块（新游戏必接，见 AGENTS.md ⑪）=====
 * 口径（站长 2026-12-26/27 定版，服务端 server.js quotaOf 为唯一权威）：
 *   检查：免费每局 2 + 精通星数（最高 7）；9.9 / 19.9 赞助不限次。
 *   提示：仅 19.9，每日及以下每局 2 次、每周/每月 1 次，5 星 +1；
 *         免费 / 9.9 为 0 次（按钮旁写 0 次）。
 *   用过任一次检查或提示 → 本局进辅助版；纯净版零提示零检查。
 *
 * 接入方式（统一拦截，各引擎零改动）：
 *   1) 页面在 game-shell.js 之前引入本文件；
 *   2) 提示/检查按钮用 id="btn-hint" / id="btn-check"（数和自建栏已补 id）；
 *   3) 引擎本地计数不得低于服务端额度（检查本地计数已放开，提示本地 3 次
 *      恰为服务端上限 2+1；CheckLimit 由本模块接管为只显示不拦截）。
 * 工作方式：捕获 /api/playlog/start 响应拿到本局 id + quota 画徽标；
 *   点提示/检查时先拦下点击 → POST /api/playlog/assist 服务端扣次并逐次记录
 *   → ok 才放行原点击，额度用完/网络异常则不执行（fail-closed，
 *   防止断网绕过记录把辅助局伪装成纯净局）。
 * 注意：点击即扣次。数和提示需先选格（未选格不扣）；已填对的格点提示
 *   会得到「已经填对」的确认信息，同样计一次。
 */
(function (global) {
  'use strict';
  if (global.AssistQuota) return;

  var sessionId = null;
  var quota = null;
  var finished = false;
  var bypass = false;   // 放行原点击时置位，避免递归拦截
  var pending = false;  // 扣次请求在途，防连点重复扣

  function clientId() {
    try {
      if (global.Auth && global.Auth.clientId) return global.Auth.clientId();
      return localStorage.getItem('shumi_client_id') || '';
    } catch (e) { return ''; }
  }

  function toast(msg) {
    var t = document.getElementById('pa-toast');
    if (!t) {
      t = document.createElement('div');
      t.id = 'pa-toast';
      t.className = 'pa-toast';
      if (!document.body) return;
      document.body.appendChild(t);
    }
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { t.classList.remove('show'); }, 2200);
  }

  function badge(btn, cls, text) {
    if (!btn) return;
    var s = btn.querySelector('.' + cls) || btn.querySelector('.kk-left');
    if (!s) {
      s = document.createElement('small');
      s.className = cls;
      btn.appendChild(s);
    }
    s.textContent = text;
  }

  // 按服务端 quota 画徽标与禁用态；quota 未到（开局响应未回）时不动引擎原样
  function paint() {
    if (!quota) return;
    var hb = document.getElementById('btn-hint');
    var cb = document.getElementById('btn-check');
    if (hb) {
      badge(hb, 'hint-left', '(' + quota.hint.left + ')');
      hb.disabled = finished || quota.hint.left <= 0;
      hb.title = quota.hint.limit > 0
        ? '提示：本局还剩 ' + quota.hint.left + ' 次（用过进辅助版）'
        : '提示为全力赞助（¥19.9）权益，本局 0 次';
    }
    if (cb) {
      badge(cb, 'check-left', quota.check.unlimited ? '(不限)' : '(' + quota.check.left + ')');
      cb.disabled = finished || (!quota.check.unlimited && quota.check.left <= 0);
      cb.title = quota.check.unlimited
        ? '检查不限次（用过进辅助版）'
        : '检查：本局还剩 ' + quota.check.left + ' 次（用过进辅助版）';
    }
  }

  // CheckLimit（逻辑谜题/九联/蜂巢/数和共用）只保留徽标显示，拦截权归服务端
  if (global.CheckLimit) {
    global.CheckLimit.use = function () { return true; };
    global.CheckLimit.reset = function () { paint(); };
  }

  // 捕获开局/通关响应：拿到 sessionId 与 quota（不改动引擎原有逻辑）
  var origFetch = global.fetch;
  if (origFetch) {
    global.fetch = function (input, init) {
      var url = typeof input === 'string' ? input : (input && input.url) || '';
      var p = origFetch.apply(this, arguments);
      if (url.indexOf('/api/playlog/start') >= 0 || url.indexOf('/api/playlog/complete') >= 0) {
        p.then(function (r) {
          if (!r || !r.clone) return;
          r.clone().json().then(function (j) {
            if (!j || !j.ok) return;
            if (url.indexOf('/api/playlog/start') >= 0 && j.id) {
              sessionId = j.id;
              finished = false;
              if (j.quota) quota = j.quota;
              paint();
              setTimeout(paint, 50); // 引擎新局重置徽标可能晚于响应，再盖一次
            } else if (url.indexOf('/api/playlog/complete') >= 0) {
              finished = true;
              if (j.quota) quota = j.quota;
              paint();
            }
          }).catch(function () {});
        }).catch(function () {});
      }
      return p;
    };
  }

  function denyMsg(kind) {
    if (kind === 'hint') {
      if (quota && quota.tier !== 'sponsor199') {
        return '提示是全力赞助（¥19.9）权益，当前 0 次';
      }
      return '本局提示次数已用完';
    }
    return '本局检查次数已用完';
  }

  // 捕获阶段拦截提示/检查点击：服务端扣次成功才放行
  document.addEventListener('click', function (e) {
    if (bypass) return;
    var btn = e.target && e.target.closest
      ? e.target.closest('#btn-hint, #btn-check') : null;
    if (!btn || btn.disabled) return;
    var kind = btn.id === 'btn-hint' ? 'hint' : 'check';
    // 数和提示未选格时引擎只会提示先选格，不扣次
    if (kind === 'hint' && document.querySelector('.kk-white') &&
        !document.querySelector('.kk-white.selected')) return;
    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();
    if (finished) return;
    if (pending) return;
    if (!sessionId) {
      toast('本局记录尚未建立，稍等一下再点');
      return;
    }
    // 本地已知额度为 0 时直接提示，不发请求（服务端仍是最终裁决）
    if (quota) {
      var slot = quota[kind];
      if (slot && !slot.unlimited && slot.left <= 0) { toast(denyMsg(kind)); paint(); return; }
    }
    pending = true;
    origFetch('/api/playlog/assist', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: sessionId, clientId: clientId(), kind: kind }),
    }).then(function (r) { return r.json(); }).then(function (j) {
      pending = false;
      if (j && j.quota) quota = j.quota;
      if (j && j.ok) {
        // 先放行再画徽标：这是最后一次时 paint 会禁用按钮，
        // 若先 paint，btn.click() 在 disabled 按钮上不会触发引擎逻辑
        bypass = true;
        try { btn.click(); } finally { bypass = false; }
        paint();
        // 引擎点击后会用本地计数重写徽标/禁用态，盖回服务端口径
        setTimeout(paint, 0);
      } else if (j && j.error === 'too_fast') {
        paint(); // 连点被服务端合并，不重复执行也不报错
      } else {
        toast(denyMsg(kind));
        paint();
      }
    }).catch(function () {
      pending = false;
      toast('网络异常，次数未扣，请重试');
    });
  }, true);

  // 引擎新局/点击后会用本地计数重写徽标（提示 (3) / 检查 (2)），
  // 周期性盖回服务端口径；quota 未到时 paint 不动任何东西
  setInterval(paint, 500);

  global.AssistQuota = {
    paint: paint,
    // hint-ui 预检后自行扣次时回写服务端 quota，保持徽标口径一致
    setQuota: function (q) { if (q) { quota = q; paint(); } },
    // 断点续玩：续接原开局会话（额度/辅助判定以服务端原记录为准，不重置）
    setSession: function (id, q) { if (id) { sessionId = id; finished = false; } if (q) quota = q; paint(); },
    get quota() { return quota; },
    get sessionId() { return sessionId; },
  };
})(window);
