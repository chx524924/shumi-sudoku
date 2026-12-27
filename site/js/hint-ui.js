/* hint-ui.js — 19.9 赞助「逻辑提示」操作栏接线 + 可拖拽翻页弹窗
 *
 * 口径（站长 2026-12-26/27 定版，见 AGENTS.md ⑪⑬）：
 *  - 提示仅 19.9（sponsor199）可用；免费/9.9 按钮旁显示 0 次，点击去赞助页；
 *  - 次数：每日及以下每局 2 次、每周/每月每局 1 次；当前难度精通 5 星 +1；
 *  - 技巧+大致区域，不点格不给数；当前盘面实时算，已填出不提示，
 *    填错拦截不扣次，每次不同（excludeKeys）；
 *  - 逐次走服务端 /api/playlog/assist 扣次（assist-quota.js 同一通道，
 *    服务端 quotaOf 为唯一权威，含 5 星 +1 与辅助版记录）；先本地预检
 *    （填错/无技巧/未覆盖不扣次），预检通过才扣次发提示；
 *    本文件须在 assist-quota.js 之前引入，提示点击由本模块先拦截，
 *    检查点击仍归 assist-quota.js，绝不双扣；
 *  - 旧「点提示直接填一格答案」全站停用：本模块在捕获阶段拦截提示按钮，
 *    未覆盖游戏明示「暂未覆盖」且不扣次，绝不回退旧填格提示。
 *
 * 引擎接入：各游戏开新局时调用
 *   HintUI.newRound(gameKey, levelName, provider)
 * provider() 返回 {kind:'sudoku'|'nonogram'|'kakuro', ...当前盘面字段}
 * 或直接返回 HintEngine 的入参（kind 缺省按 gameKey 推断）。
 */
(function (global) {
  'use strict';
  if (global.HintUI) return;

  var state = {
    game: '', level: '', provider: null, roundId: '',
    hints: [], idx: 0, used: 0,
    tier: 'free', benefits: null, mastery: null, meAt: 0, mePromise: null,
  };

  function clientId() {
    try { return localStorage.getItem('shumi_client_id') || ''; } catch (e) { return ''; }
  }
  function isWeekly(level) { return /每周|weekly/i.test(level || ''); }
  function isMonthly(level) { return /每月|monthly/i.test(level || ''); }
  function stars() {
    // /api/me mastery: {game:{levelKey:{count,stars,next}}}，levelKey 已归一
    var m = state.mastery && state.game && state.mastery[state.game];
    if (!m) return 0;
    var key = String(state.level || '').replace(/\s+/g, ' ').replace(/谜题$/, '').replace(/数独$/, '');
    var cell = m[key] || m[state.level];
    if (!cell) return 0;
    return typeof cell === 'number' ? cell : (cell.stars || 0);
  }
  function serverQuota() {
    return (global.AssistQuota && global.AssistQuota.quota) || null;
  }
  function quota() {
    var sq = serverQuota();
    if (sq && sq.hint) return sq.hint.limit; // 服务端权威（含 5 星 +1）
    var base = 0;
    var hp = state.benefits && state.benefits.hintPerGame;
    if (hp) base = isMonthly(state.level) ? (hp.monthly || 0)
      : isWeekly(state.level) ? (hp.weekly || 0) : (hp.dailyOrBelow || 0);
    else if (state.tier === 'sponsor199') base = (isWeekly(state.level) || isMonthly(state.level)) ? 1 : 2;
    if (base > 0 && stars() >= 5) base += 1; // 5 星当前难度提示 +1（仅 19.9）
    return base;
  }
  function remaining() {
    var sq = serverQuota();
    if (sq && sq.hint) return Math.max(0, sq.hint.left);
    return Math.max(0, quota() - state.used);
  }

  function fetchMe(force) {
    if (!force && Date.now() - state.meAt < 30000 && state.meAt) return Promise.resolve();
    if (state.mePromise) return state.mePromise;
    var cid = clientId();
    if (!cid) { state.tier = 'free'; state.benefits = null; syncBadge(); return Promise.resolve(); }
    state.mePromise = fetch('/api/me?clientId=' + encodeURIComponent(cid))
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) {
        state.mePromise = null;
        if (d && d.ok) {
          state.tier = d.tier || 'free';
          state.benefits = d.benefits || null;
          state.mastery = d.mastery || null;
          state.meAt = Date.now();
        }
        syncBadge();
      })
      .catch(function () { state.mePromise = null; syncBadge(); });
    return state.mePromise;
  }

  /* ---------- 按钮徽标：免费/9.9 显示 (0)，19.9 显示剩余 ---------- */
  function hintButtons() {
    var out = [];
    var b = document.getElementById('btn-hint');
    if (b) out.push(b);
    // 数和自建工具栏无 id：按「提示」文字找（只认操作栏内按钮）
    var all = document.querySelectorAll('.ops-bar .action-btn, .kk-tools .action-btn');
    for (var i = 0; i < all.length; i++) {
      if (all[i] !== b && /提示/.test(all[i].textContent || '')) out.push(all[i]);
    }
    return out;
  }
  function syncBadge() {
    if (serverQuota() && global.AssistQuota.paint) { global.AssistQuota.paint(); return; }
    hintButtons().forEach(function (b) {
      var tag = b.querySelector('.hint-left, .kk-left');
      if (!tag) {
        tag = document.createElement('small');
        tag.className = 'hint-left';
        b.appendChild(tag);
      }
      tag.textContent = '(' + remaining() + ')';
      b.disabled = false; // 0 次也要能点：免费/9.9 点了去赞助页，用完点了可翻页
      b.title = quota() > 0
        ? '逻辑提示：技巧+大致区域，不点格不给数（本局剩 ' + remaining() + ' 次）'
        : '提示为 19.9 全力赞助专属';
    });
  }

  /* ---------- 弹窗（可拖拽、翻页，样式对齐预览稿） ---------- */
  var pop = null;
  function ensurePop() {
    if (pop) return pop;
    var style = document.createElement('style');
    style.textContent = [
      '.hint-pop{position:fixed;left:46%;top:24%;width:min(340px,92vw);background:#fff;',
      'border:2px solid #1d4ed8;border-radius:14px;box-shadow:0 18px 44px rgba(20,40,80,.28);',
      'z-index:9990;display:none;color:#1c2733}',
      '.hint-pop.show{display:block}',
      '.hint-pop-head{background:#1d4ed8;color:#fff;padding:10px 14px;border-radius:11px 11px 0 0;',
      'cursor:move;display:flex;justify-content:space-between;align-items:center;user-select:none;touch-action:none}',
      '.hint-pop-head b{font-size:15px}',
      '.hint-pop-x{background:none;border:0;color:#fff;font-size:19px;cursor:pointer;line-height:1}',
      '.hint-pop-body{padding:16px;font-size:16px;line-height:1.75;min-height:104px}',
      '.hint-pop-body .hint-tech{color:#1d4ed8;font-weight:800}',
      '.hint-pop-foot{display:flex;justify-content:space-between;align-items:center;padding:0 14px 13px}',
      '.hint-pop-foot button{border:1px solid #b9c6da;background:#f7faff;border-radius:8px;padding:6px 14px;cursor:pointer}',
      '.hint-pop-foot button:disabled{opacity:.4;cursor:default}',
      '.hint-pop-page{font-size:13px;color:#72849a}',
    ].join('');
    document.head.appendChild(style);
    pop = document.createElement('div');
    pop.className = 'hint-pop';
    pop.id = 'hint-pop';
    pop.innerHTML =
      '<div class="hint-pop-head"><b>💡 逻辑提示</b>' +
      '<button type="button" class="hint-pop-x" aria-label="关闭">×</button></div>' +
      '<div class="hint-pop-body"></div>' +
      '<div class="hint-pop-foot"><button type="button" class="hint-prev">‹ 上一条</button>' +
      '<span class="hint-pop-page"></span>' +
      '<button type="button" class="hint-next">下一条 ›</button></div>';
    document.body.appendChild(pop);
    pop.querySelector('.hint-pop-x').addEventListener('click', function () { pop.classList.remove('show'); });
    pop.querySelector('.hint-prev').addEventListener('click', function () {
      if (state.idx > 0) { state.idx--; showHint(); }
    });
    pop.querySelector('.hint-next').addEventListener('click', function () {
      if (state.idx < state.hints.length - 1) { state.idx++; showHint(); }
    });
    // 拖拽（鼠标+触摸，钳制在视口内）
    var head = pop.querySelector('.hint-pop-head');
    var drag = null;
    head.addEventListener('pointerdown', function (e) {
      if (e.target.closest('.hint-pop-x')) return;
      var rect = pop.getBoundingClientRect();
      drag = { dx: e.clientX - rect.left, dy: e.clientY - rect.top };
      pop.style.left = rect.left + 'px';
      pop.style.top = rect.top + 'px';
      try { head.setPointerCapture(e.pointerId); } catch (err) {}
    });
    head.addEventListener('pointermove', function (e) {
      if (!drag) return;
      var x = Math.max(0, Math.min(innerWidth - pop.offsetWidth, e.clientX - drag.dx));
      var y = Math.max(0, Math.min(innerHeight - 60, e.clientY - drag.dy));
      pop.style.left = x + 'px';
      pop.style.top = y + 'px';
    });
    head.addEventListener('pointerup', function () { drag = null; });
    head.addEventListener('pointercancel', function () { drag = null; });
    return pop;
  }
  function showHint() {
    var h = state.hints[state.idx];
    if (!h) return;
    ensurePop();
    pop.querySelector('.hint-pop-body').innerHTML =
      '<span class="hint-tech"></span><br><span class="hint-text"></span>';
    pop.querySelector('.hint-tech').textContent = h.technique + ' · ' + h.region;
    pop.querySelector('.hint-text').textContent = h.text;
    pop.querySelector('.hint-pop-page').textContent =
      (state.idx + 1) + ' / ' + state.hints.length + '（本局剩 ' + remaining() + ' 次）';
    pop.querySelector('.hint-prev').disabled = state.idx <= 0;
    pop.querySelector('.hint-next').disabled = state.idx >= state.hints.length - 1;
    pop.classList.add('show');
  }
  function toast(msg) {
    var t = document.getElementById('pa-toast');
    if (!t) {
      t = document.createElement('div');
      t.id = 'pa-toast';
      t.className = 'pa-toast';
      document.body.appendChild(t);
    }
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { t.classList.remove('show'); }, 2600);
  }

  function computeHint() {
    if (!state.provider || !global.HintEngine) return { status: 'uncovered' };
    var input;
    try { input = state.provider(); } catch (e) { return { status: 'uncovered' }; }
    if (!input) return { status: 'uncovered' };
    input.excludeKeys = state.hints.map(function (h) { return h.key; });
    var kind = input.kind || (state.game === 'nonogram' ? 'nonogram'
      : state.game === 'kakuro' ? 'kakuro' : 'sudoku');
    if (kind === 'nonogram') return global.HintEngine.nonogramHint(input);
    if (kind === 'kakuro') return global.HintEngine.kakuroHint(input);
    return global.HintEngine.sudokuHint(input);
  }

  var busy = false;
  function onHintClick() {
    if (busy) return;
    fetchMe(false).then(function () {
      if (quota() <= 0) {
        toast('提示为 19.9 全力赞助专属：技巧+大致区域，学到真技巧');
        setTimeout(function () { location.href = 'sponsor.html'; }, 900);
        return;
      }
      if (state.used >= quota()) {
        toast('本局提示已用完，可翻页看已给的提示');
        if (state.hints.length) { state.idx = state.hints.length - 1; showHint(); }
        return;
      }
      var res = computeHint();
      if (res.status === 'uncovered') { toast('本游戏提示暂未覆盖（本次不扣次数）'); return; }
      if (res.status === 'wrong') { toast('盘面有填错，先修正后再要提示（本次不扣次数）'); return; }
      if (res.status === 'done') { toast('已经完成啦，不需要提示'); return; }
      if (res.status !== 'ok' || !res.hint) { toast('当前盘面没有可提示的技巧步（本次不扣次数）'); return; }
      // 服务端逐次扣次并记录（assist-quota 同一通道）：扣次成功才发提示
      var sessionId = global.AssistQuota && global.AssistQuota.sessionId;
      if (!sessionId) { toast('本局记录尚未建立，稍等一下再点（本次不扣次数）'); return; }
      busy = true;
      fetch('/api/playlog/assist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: sessionId, clientId: clientId(), kind: 'hint' }),
      }).then(function (r) { return r.json().then(function (d) { return { ok: r.ok, d: d }; }); })
        .then(function (x) {
          busy = false;
          if (!x.ok || !x.d || !x.d.ok) {
            toast(x.d && x.d.error === 'quota_exhausted' ? '本局提示次数已用完'
              : '提示记录失败，本次未扣次数');
            if (global.AssistQuota && global.AssistQuota.paint) global.AssistQuota.paint();
            return;
          }
          state.used++;
          if (x.d.quota && global.AssistQuota && global.AssistQuota.setQuota) {
            global.AssistQuota.setQuota(x.d.quota);
          }
          state.hints.push(res.hint);
          state.idx = state.hints.length - 1;
          syncBadge();
          showHint();
        })
        .catch(function () {
          busy = false;
          toast('网络异常，提示未发出（本次不扣次数）');
        });
    });
  }

  // 捕获阶段拦截全站提示按钮，停用旧「直接填格」提示
  document.addEventListener('click', function (e) {
    var btn = e.target && e.target.closest ? e.target.closest('button') : null;
    if (!btn) return;
    var isHint = btn.id === 'btn-hint' ||
      (btn.closest('.ops-bar, .kk-tools') && /提示/.test(btn.textContent || ''));
    if (!isHint) return;
    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();
    onHintClick();
  }, true);

  global.HintUI = {
    /** 开新局：重置额度/已给提示，登记当前盘面 provider */
    newRound: function (game, level, provider) {
      state.game = game || state.game;
      state.level = level || '';
      if (provider) state.provider = provider;
      state.roundId = 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
      state.hints = [];
      state.idx = 0;
      state.used = 0;
      if (pop) pop.classList.remove('show');
      fetchMe(false);
      syncBadge();
      // 操作栏可能由 game-shell 稍后组装/重建，补同步徽标
      setTimeout(syncBadge, 350);
      setTimeout(syncBadge, 900);
    },
    /** 只登记 provider（不重置额度），供引擎渲染时调用 */
    setProvider: function (game, level, provider) {
      state.game = game || state.game;
      if (level) state.level = level;
      if (provider) state.provider = provider;
      fetchMe(false);
      syncBadge();
    },
    syncBadge: syncBadge,
    _state: state,
  };

  function boot() { fetchMe(false); syncBadge(); setTimeout(syncBadge, 600); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})(window);
