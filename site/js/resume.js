/* ===== 数谜 ShuMi — 断点续玩（共享层，2027-01-02 站长规格）=====
 * 规格：玩到一半关浏览器保存棋盘，下次选该难度继续；计时器墙钟一直走（含离线）；
 * 周期难度永不过期，点周期难度时选继续旧题或开新题；进度存账号（游客本机，登录合并）。
 *
 * 分工：
 *  - 本模块：本地存储、账号同步/合并、周期选择弹窗、放弃入口、自动保存触发、
 *    墙钟格式化、playlog 会话续接（保检查/提示额度与纯净/辅助判定）。
 *  - 各控制器（game.js / common.js / genius-controller.js / honeycomb.js /
 *    puzzle-core.js + 各逻辑引擎）：开局前 await ResumePlay.decide(...)，
 *    开局后 ResumePlay.setContext({serialize,...}) 提供序列化钩子，
 *    通关 ResumePlay.clearCurrent()，新游戏/重来传 forceNew。
 *
 * 记录结构（localStorage 'shumi_resume_v1' 与服务端 /api/progress 同构）：
 *  { v:1, key, game, level, levelKey, periodKey, puzzleKey, puzzle, state,
 *    mistakes, checksUsed, hintsUsed, assisted, sessionId, startTs, updatedAt }
 *  key = game|levelKey|periodKey；普通难度 periodKey='' 每难度一份，
 *  周期难度按期各一份、永不过期，未完成旧期保留至完成/主动放弃。
 */
(function (global) {
  'use strict';
  if (global.ResumePlay) return;

  var LS_KEY = 'shumi_resume_v1';
  var ctx = null;          // 当前对局上下文（控制器 setContext 注入）
  var saveTimer = null;
  var serverTimer = null;
  var syncing = null;

  function normLevel(level) {
    return String(level || '').trim().replace(/\s+/g, ' ')
      .replace(/(每日|每周|每月)(数独|谜题)/g, '$1');
  }
  function keyOf(game, level, periodKey) {
    return game + '|' + normLevel(level) + '|' + (periodKey || '');
  }
  function isPeriodic(level) { return /每日|每周|每月/.test(String(level || '')); }
  /* 当前期号（与 period.js 同口径：北京时间，ISO 周） */
  function currentPeriodKey(level) {
    var lv = String(level || '');
    var mode = lv.indexOf('每日') >= 0 ? 'daily' : lv.indexOf('每周') >= 0 ? 'weekly' : lv.indexOf('每月') >= 0 ? 'monthly' : null;
    if (!mode) return '';
    var d = new Date(Date.now() + 8 * 3600000);
    var y = d.getUTCFullYear(), m = d.getUTCMonth() + 1, day = d.getUTCDate();
    if (mode === 'daily') return y + '-' + m + '-' + day;
    if (mode === 'monthly') return y + '-' + m;
    var t = new Date(Date.UTC(y, m - 1, day));
    var dn = (t.getUTCDay() + 6) % 7;
    t.setUTCDate(t.getUTCDate() - dn + 3);
    var isoYear = t.getUTCFullYear();
    var jan4 = new Date(Date.UTC(isoYear, 0, 4));
    var jdn = (jan4.getUTCDay() + 6) % 7;
    jan4.setUTCDate(jan4.getUTCDate() - jdn + 3);
    return isoYear + '-W' + (1 + Math.round((t - jan4) / 604800000));
  }

  /* 墙钟显示：<1h MM:SS；>=1h H:MM:SS；>=24h 如 2天03:15:20（不撑宽 ops bar） */
  function fmtElapsed(sec) {
    sec = Math.max(0, Math.floor(sec || 0));
    var s = String(sec % 60).padStart(2, '0');
    var m = String(Math.floor(sec % 3600 / 60)).padStart(2, '0');
    if (sec >= 86400) {
      var d = Math.floor(sec / 86400);
      var h = String(Math.floor(sec % 86400 / 3600)).padStart(2, '0');
      return d + '天' + h + ':' + m + ':' + s;
    }
    if (sec >= 3600) return Math.floor(sec / 3600) + ':' + m + ':' + s;
    return String(Math.floor(sec / 60)).padStart(2, '0') + ':' + s;
  }
  function elapsedOf(rec, now) {
    if (!rec || !rec.startTs) return 0;
    return Math.max(0, Math.floor(((now || Date.now()) - rec.startTs) / 1000));
  }

  function clientId() {
    try {
      if (global.Auth && global.Auth.clientId) return global.Auth.clientId();
      return localStorage.getItem('shumi_client_id') || '';
    } catch (e) { return ''; }
  }
  function loggedIn() {
    try { return !!(global.Auth && global.Auth.isLoggedIn && global.Auth.isLoggedIn()); }
    catch (e) { return false; }
  }

  function loadAll() {
    try {
      var o = JSON.parse(localStorage.getItem(LS_KEY) || '{}');
      return (o && typeof o === 'object' && !Array.isArray(o)) ? o : {};
    } catch (e) { return {}; }
  }
  function storeAll(all) {
    try { localStorage.setItem(LS_KEY, JSON.stringify(all)); } catch (e) { /* 隐私模式/超限：本机存不下时账号同步仍可走 */ }
  }
  function getLocal(key) { return loadAll()[key] || null; }
  function putLocal(rec) {
    var all = loadAll();
    all[rec.key] = rec;
    storeAll(all);
  }
  function delLocal(key) {
    var all = loadAll();
    if (all[key]) { delete all[key]; storeAll(all); }
  }
  function listLocal(game, level) {
    var all = loadAll(), out = [], lk = normLevel(level);
    Object.keys(all).forEach(function (k) {
      var r = all[k];
      if (r && r.game === game && r.levelKey === lk) out.push(r);
    });
    out.sort(function (a, b) { return (b.updatedAt || 0) - (a.updatedAt || 0); });
    return out;
  }

  /* ---------- 服务端同步（登录才走；游客纯本机） ---------- */
  function api(path, opts) {
    opts = opts || {};
    opts.headers = Object.assign({ 'Content-Type': 'application/json' }, opts.headers || {});
    return fetch(path, opts).then(function (r) { return r.json().catch(function () { return null; }); })
      .catch(function () { return null; });
  }
  function serverPut(rec, keepalive) {
    if (!loggedIn() || !rec) return Promise.resolve(null);
    return api('/api/progress', {
      method: 'PUT', keepalive: !!keepalive,
      body: JSON.stringify({ clientId: clientId(), record: rec }),
    });
  }
  function serverDelete(key) {
    if (!loggedIn() || !key) return Promise.resolve(null);
    return api('/api/progress', {
      method: 'DELETE', keepalive: true,
      body: JSON.stringify({ clientId: clientId(), key: key }),
    });
  }
  /* 登录合并：同键取 updatedAt 新者；本地新者上推，服务端新者落本机。
   * 只合并当前游戏（本模块只在游戏页加载），其他游戏进页面时各自合并。 */
  function syncGame(game) {
    if (!loggedIn() || !game) return Promise.resolve(false);
    if (syncing) return syncing;
    var cid = clientId();
    syncing = Promise.race([
      api('/api/progress?game=' + encodeURIComponent(game) + '&clientId=' + encodeURIComponent(cid)),
      new Promise(function (res) { setTimeout(function () { res(null); }, 2500); }),
    ]).then(function (j) {
      syncing = null;
      if (!j || !j.ok || !Array.isArray(j.records)) return false;
      var all = loadAll(), changed = false, pushes = [];
      var serverKeys = {};
      j.records.forEach(function (sr) {
        if (!sr || !sr.key) return;
        serverKeys[sr.key] = sr;
        var lr = all[sr.key];
        if (!lr || (sr.updatedAt || 0) > (lr.updatedAt || 0)) { all[sr.key] = sr; changed = true; }
        else if ((lr.updatedAt || 0) > (sr.updatedAt || 0)) pushes.push(lr);
      });
      Object.keys(all).forEach(function (k) {
        var lr = all[k];
        if (lr && lr.game === game && !serverKeys[k]) pushes.push(lr);
      });
      if (changed) storeAll(all);
      pushes.forEach(function (r) { serverPut(r); });
      return true;
    }).catch(function () { syncing = null; return false; });
    return syncing;
  }

  /* ---------- 弹窗（rp- 前缀防冲突） ---------- */
  function ensureCss() {
    if (document.getElementById('style-resume-play')) return;
    var st = document.createElement('style');
    st.id = 'style-resume-play';
    st.textContent = [
      '.rp-pop{position:fixed;inset:0;z-index:9997;display:flex;align-items:center;justify-content:center;background:rgba(6,9,14,.66);backdrop-filter:blur(2px);padding:16px;box-sizing:border-box}',
      '.rp-card{width:400px;max-width:94vw;max-height:88vh;overflow:auto;background:var(--surface,#11151c);color:var(--text,#e8ecf4);border:1px solid var(--line,#222a36);border-radius:18px;padding:22px;box-shadow:0 24px 60px -12px rgba(0,0,0,.6);box-sizing:border-box}',
      '.rp-title{font-size:18px;font-weight:800;margin:0 0 8px}',
      '.rp-desc{font-size:13px;line-height:1.7;color:var(--text-2,#9aa6b6);margin:0 0 14px}',
      '.rp-item{display:flex;align-items:center;gap:8px;border:1px solid var(--line,#222a36);border-radius:12px;padding:10px 12px;margin:0 0 10px}',
      '.rp-item-main{flex:1;min-width:0}',
      '.rp-item-period{font-weight:800;font-size:14px;white-space:nowrap}',
      '.rp-item-meta{font-size:12px;color:var(--text-2,#9aa6b6);margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      '.rp-btn{border:0;border-radius:10px;padding:9px 14px;font-size:13px;font-weight:800;cursor:pointer;font-family:inherit;white-space:nowrap}',
      '.rp-btn-primary{background:#1d4ed8;color:#fff}',
      '.rp-btn-ghost{background:transparent;color:var(--text-2,#9aa6b6);border:1px solid var(--line,#222a36)}',
      '.rp-btn-danger{background:transparent;color:#e11d48;border:1px solid rgba(225,29,72,.45)}',
      '.rp-actions{display:flex;gap:10px;margin-top:14px}',
      '.rp-actions .rp-btn{flex:1;padding:12px 10px}',
      '.rp-toast{position:fixed;left:50%;bottom:84px;transform:translateX(-50%) translateY(8px);z-index:9996;background:rgba(17,21,28,.94);color:#fff;font-size:13px;font-weight:700;border-radius:999px;padding:9px 16px;opacity:0;pointer-events:none;transition:.25s;max-width:92vw;text-align:center;box-sizing:border-box}',
      '.rp-toast.show{opacity:1;transform:translateX(-50%)}',
      '.rp-abandon{color:#e11d48!important}',
      '@media(max-width:860px){.rp-card{padding:18px}.rp-item{flex-wrap:wrap}}',
      /* 超长用时（2天03:15:20）不溢出 ops bar：计时数字不换行、窄屏缩字号 */
      'body.game-page .play-head .stats .stat .v{white-space:nowrap}',
      '@media(max-width:860px){body.game-page .play-head .stats .stat:has(#score,#ph-time) .v{font-size:12px;letter-spacing:0}}',
    ].join('');
    document.head.appendChild(st);
  }
  function toast(msg) {
    ensureCss();
    var t = document.querySelector('.rp-toast');
    if (!t) { t = document.createElement('div'); t.className = 'rp-toast'; document.body.appendChild(t); }
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(t._timer);
    t._timer = setTimeout(function () { t.classList.remove('show'); }, 2600);
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  /* 周期难度选择弹窗：继续某期 / 开始本期新题 / 删除某期存档。
   * resolve: {action:'restore',record} | {action:'fresh'}（fresh=开始本期，旧期保留） */
  function periodDialog(game, level, periodKey, records) {
    ensureCss();
    return new Promise(function (resolve) {
      var pop = document.createElement('div');
      pop.className = 'rp-pop';
      pop.setAttribute('role', 'dialog');
      pop.setAttribute('aria-label', '断点续玩');
      function render() {
        var items = records.map(function (r, i) {
          var isCur = r.periodKey === periodKey;
          return '<div class="rp-item"><div class="rp-item-main">' +
            '<div class="rp-item-period">' + esc(r.periodKey || '') + (isCur ? '（本期）' : '（旧期）') + '</div>' +
            '<div class="rp-item-meta">已用时 ' + fmtElapsed(elapsedOf(r)) + '（含离线）</div></div>' +
            '<button type="button" class="rp-btn rp-btn-primary" data-rp-continue="' + i + '">继续这题</button>' +
            '<button type="button" class="rp-btn rp-btn-danger" data-rp-delete="' + i + '">删除存档</button></div>';
        }).join('');
        pop.innerHTML = '<div class="rp-card">' +
          '<h3 class="rp-title">有未完成的' + esc(normLevel(level)) + '题</h3>' +
          '<p class="rp-desc">周期题永不过期，旧期可以慢慢做完，成绩记在题目所属期。计时含离线时间。</p>' +
          items +
          '<div class="rp-actions">' +
          '<button type="button" class="rp-btn rp-btn-ghost" data-rp-fresh="1">开始本期新题</button>' +
          '</div></div>';
        pop.querySelectorAll('[data-rp-continue]').forEach(function (b) {
          b.addEventListener('click', function () {
            var rec = records[Number(b.getAttribute('data-rp-continue'))];
            pop.remove();
            resolve({ action: 'restore', record: rec, periodKey: rec.periodKey });
          });
        });
        pop.querySelectorAll('[data-rp-delete]').forEach(function (b) {
          b.addEventListener('click', function () {
            var rec = records[Number(b.getAttribute('data-rp-delete'))];
            delLocal(rec.key); serverDelete(rec.key);
            records = records.filter(function (r) { return r.key !== rec.key; });
            if (!records.length) { pop.remove(); resolve({ action: 'fresh', periodKey: periodKey }); }
            else render();
          });
        });
        var freshBtn = pop.querySelector('[data-rp-fresh]');
        if (freshBtn) freshBtn.addEventListener('click', function () {
          pop.remove();
          resolve({ action: 'fresh', periodKey: periodKey });
        });
      }
      render();
      document.body.appendChild(pop);
    });
  }

  function confirmDialog(title, desc, okText) {
    ensureCss();
    return new Promise(function (resolve) {
      var pop = document.createElement('div');
      pop.className = 'rp-pop';
      pop.innerHTML = '<div class="rp-card"><h3 class="rp-title">' + esc(title) + '</h3>' +
        '<p class="rp-desc">' + esc(desc) + '</p>' +
        '<div class="rp-actions"><button type="button" class="rp-btn rp-btn-ghost" data-rp-no="1">取消</button>' +
        '<button type="button" class="rp-btn rp-btn-danger" data-rp-yes="1">' + esc(okText || '确定') + '</button></div></div>';
      pop.addEventListener('click', function (e) {
        if (e.target === pop || e.target.closest('[data-rp-no]')) { pop.remove(); resolve(false); }
        else if (e.target.closest('[data-rp-yes]')) { pop.remove(); resolve(true); }
      });
      document.body.appendChild(pop);
    });
  }

  /* ---------- 开局决策 ----------
   * opts: {game, level, periodKey, forceNew, explicitPeriod}
   *  forceNew（新游戏/重来/通关再来）：清本期/本难度存档，开新局。
   *  explicitPeriod（日期下拉选期）：该期有存档直接续，无则开该期新题。
   *  普通难度：有存档直接恢复。周期难度：有未完成（旧期或本期）弹窗选。
   * 返回 {action:'fresh'|'restore', record?, periodKey} */
  function decide(opts) {
    opts = opts || {};
    var game = opts.game, level = opts.level, periodKey = opts.periodKey || '';
    return syncGame(game).then(function () {
      var key = keyOf(game, level, periodKey);
      if (opts.freshOnly) return { action: 'fresh', periodKey: periodKey };
      if (opts.forceNew) {
        /* 新游戏：周期难度开「本期」新题（旧期存档保留）；重来一遍（restart）
         * 仍同题同期，只清该期存档。 */
        var targetPk = (isPeriodic(level) && !opts.restart) ? currentPeriodKey(level) : periodKey;
        var targetKey = keyOf(game, level, targetPk);
        delLocal(targetKey); serverDelete(targetKey);
        return { action: 'fresh', periodKey: targetPk };
      }
      if (!isPeriodic(level)) {
        var rec = getLocal(key);
        if (rec && rec.state) return { action: 'restore', record: rec, periodKey: '' };
        return { action: 'fresh', periodKey: '' };
      }
      if (opts.explicitPeriod) {
        var r2 = getLocal(key);
        if (r2 && r2.state) return { action: 'restore', record: r2, periodKey: periodKey };
        return { action: 'fresh', periodKey: periodKey };
      }
      var records = listLocal(game, level).filter(function (r) { return r.state; });
      if (!records.length) return { action: 'fresh', periodKey: periodKey };
      return periodDialog(game, level, periodKey, records).then(function (d) {
        if (d.action === 'fresh') {
          /* 开始本期新题：清本期旧存档（若有），旧期保留 */
          var curKey = keyOf(game, level, periodKey);
          if (getLocal(curKey)) { delLocal(curKey); serverDelete(curKey); }
        }
        return d;
      });
    });
  }

  /* ---------- 当前对局上下文与自动保存 ---------- */
  function setContext(c) {
    ctx = c || null;
    ensureAbandonBtn();
  }
  function currentStartTs() { return ctx && ctx.startTs ? ctx.startTs : null; }
  function currentKey() { return ctx ? keyOf(ctx.game, ctx.level, ctx.periodKey || '') : ''; }

  function buildRecord() {
    if (!ctx || typeof ctx.serialize !== 'function') return null;
    if (ctx.isFinished && ctx.isFinished()) return null;
    var data;
    try { data = ctx.serialize(); } catch (e) { return null; }
    if (!data || !data.state) return null;
    var quota = (global.AssistQuota && global.AssistQuota.quota) || null;
    var checksUsed = quota && quota.check ? quota.check.used : (ctx.checksUsed || 0);
    var hintsUsed = quota && quota.hint ? quota.hint.used : (ctx.hintsUsed || 0);
    /* 恢复局 quota 未回时别把已用次数写回 0（取与旧记录的较大者） */
    var old = getLocal(currentKey());
    if (old && old.startTs === ctx.startTs) {
      checksUsed = Math.max(checksUsed || 0, old.checksUsed || 0);
      hintsUsed = Math.max(hintsUsed || 0, old.hintsUsed || 0);
    }
    return {
      v: 1,
      key: currentKey(),
      game: ctx.game,
      level: ctx.level,
      levelKey: normLevel(ctx.level),
      periodKey: ctx.periodKey || '',
      puzzleKey: data.puzzleKey || '',
      puzzle: data.puzzle != null ? data.puzzle : null,
      state: data.state,
      mistakes: ctx.getMistakes ? (ctx.getMistakes() || 0) : (data.mistakes || 0),
      checksUsed: checksUsed || 0,
      hintsUsed: hintsUsed || 0,
      assisted: (checksUsed || 0) > 0 || (hintsUsed || 0) > 0,
      sessionId: ctx.getSessionId ? (ctx.getSessionId() || '') : '',
      startTs: ctx.startTs,
      updatedAt: Date.now(),
    };
  }
  function saveNow(keepalive) {
    var rec = buildRecord();
    if (!rec) return null;
    putLocal(rec);
    if (keepalive) serverPut(rec, true);
    else {
      clearTimeout(serverTimer);
      serverTimer = setTimeout(function () { serverPut(rec); }, 800);
    }
    return rec;
  }
  function scheduleSave() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(function () { saveNow(false); }, 400);
  }
  function clearKey(key) { delLocal(key); serverDelete(key); }
  function clearCurrent() {
    if (!ctx) return;
    clearKey(currentKey());
  }

  /* 续接原 playlog 会话：保检查/提示已用与纯净/辅助判定（服务端为准）。
   * 成功返回 sessionId 并把 quota 交给 assist-quota；失败返回 ''（控制器走新开局记录）。 */
  function resumeSession(rec) {
    if (!rec || !rec.sessionId) return Promise.resolve('');
    return api('/api/playlog/resume', {
      method: 'POST',
      body: JSON.stringify({ id: rec.sessionId, clientId: clientId() }),
    }).then(function (j) {
      if (j && j.ok) {
        if (global.AssistQuota && global.AssistQuota.setSession) {
          global.AssistQuota.setSession(rec.sessionId, j.quota);
        }
        return rec.sessionId;
      }
      return '';
    });
  }

  /* 放弃入口：ops bar 第二行「放弃本局」（数和自建栏同理，轮询补挂） */
  function ensureAbandonBtn() {
    ensureCss();
    var tries = 0;
    (function attempt() {
      var row = document.querySelector('.ops-bar .ops-row-2');
      if (row && !row.querySelector('.rp-abandon')) {
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 'action-btn rp-abandon';
        b.textContent = '放弃本局';
        b.title = '删除本局存档，重新开始';
        b.addEventListener('click', function () {
          if (!ctx) return;
          confirmDialog('放弃本局？', '本局棋盘与计时将被删除，无法恢复。其他难度/旧期的存档不受影响。', '放弃本局')
            .then(function (ok) {
              if (!ok || !ctx) return;
              var cb = ctx.onAbandon;
              clearCurrent();
              ctx = null;
              if (typeof cb === 'function') cb();
            });
        });
        row.appendChild(b);
        return;
      }
      if (++tries < 20) setTimeout(attempt, 400);
    })();
  }

  /* 自动保存触发：落子/笔记（pointerup/keyup/click 防抖）+ 切后台/关页立即存。
   * 难度/游戏切换前当前局已由落子保存兜底；15s 周期存更新 sessionId/额度。 */
  document.addEventListener('pointerup', scheduleSave, true);
  document.addEventListener('mouseup', scheduleSave, true);
  document.addEventListener('touchend', scheduleSave, true);
  document.addEventListener('keyup', scheduleSave, true);
  document.addEventListener('click', scheduleSave, true);
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) saveNow(true);
  });
  global.addEventListener('pagehide', function () { saveNow(true); });
  setInterval(function () { if (ctx) saveNow(false); }, 15000);

  /* 登录后合并当前游戏存档；登出不清（本机与账号都保留） */
  global.addEventListener('shumi:auth', function (e) {
    if (e && e.detail && e.detail.loggedIn && ctx) syncGame(ctx.game);
    else if (e && e.detail && e.detail.loggedIn) {
      var g = '';
      try { g = new URLSearchParams(location.search).get('g') || location.pathname.split('/').pop().replace(/\.html$/, ''); } catch (err) {}
      if (g) syncGame(g);
    }
  });

  global.ResumePlay = {
    normLevel: normLevel,
    keyOf: keyOf,
    isPeriodic: isPeriodic,
    currentPeriodKey: currentPeriodKey,
    fmtElapsed: fmtElapsed,
    elapsedOf: elapsedOf,
    decide: decide,
    setContext: setContext,
    currentStartTs: currentStartTs,
    currentKey: currentKey,
    saveNow: saveNow,
    scheduleSave: scheduleSave,
    clearCurrent: clearCurrent,
    clearKey: clearKey,
    syncGame: syncGame,
    resumeSession: resumeSession,
    toast: toast,
    _loadAll: loadAll,
  };
})(window);
