/* ===== 数谜 ShuMi — 统一身份与登录/注册 =====
 * 游客即可游玩；通关时若未登录，弹出登录/注册合一窗口。
 * 注册 = 用户名 + 密码 + 确认密码（后端 /api/login 在昵称不存在时自动建号）。
 * 用法：
 *   Auth.requireSession() -> Promise<{name, clientId}> （已登录立即 resolve；否则弹窗）
 *   Auth.renderBadge(container) -> 渲染首页身份徽标 + 登录按钮
 */
(function (global) {
  'use strict';

  const LS_CLIENT = 'shumi_client_id';
  const LS_NAME = 'shumi_player_name';
  const LS_LOGIN = 'shumi_logged_in';
  const LS_UID = 'shumi_uid';   // 服务端用户库的主键（登录后才有）

  function clientId() {
    let id = localStorage.getItem(LS_CLIENT);
    if (!id) {
      id = (crypto.randomUUID && crypto.randomUUID()) || ('c' + Date.now() + Math.random().toString(16).slice(2));
      localStorage.setItem(LS_CLIENT, id);
    }
    return id;
  }
  function getName() { return localStorage.getItem(LS_NAME) || ''; }
  function uid() { return localStorage.getItem(LS_UID) || ''; }
  function isLoggedIn() { return localStorage.getItem(LS_LOGIN) === '1' && !!getName(); }

  async function apiPost(path, body) {
    try {
      const r = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      return r.ok ? await r.json() : null;
    } catch { return null; }
  }

  function setIdentity(name, userId) {
    localStorage.setItem(LS_NAME, name);
    localStorage.setItem(LS_LOGIN, '1');
    if (userId) localStorage.setItem(LS_UID, userId);
    notifyAuthChange();
  }
  function logout() {
    const cid = clientId();          // 设备号保留，只解绑账号
    // 本地状态先同步清掉并广播，UI 立即变成「游客」；服务端解绑异步进行。
    localStorage.removeItem(LS_NAME);
    localStorage.removeItem(LS_LOGIN);
    localStorage.removeItem(LS_UID);
    notifyAuthChange();
    // 不通知服务端的话，/api/me 仍会把该设备认成已登录（uidOfClient 走内存索引）。
    // 返回 Promise，档案页可 await 后再跳转；首页徽标不 await 也能即时刷新。
    try {
      return fetch('/api/logout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clientId: cid }),
        keepalive: true,
      }).then(function (r) { return r.ok ? r.json() : { ok: false }; })
        .catch(function () { return { ok: false }; });
    } catch (e) { return Promise.resolve({ ok: false }); }
  }
  // 登录/退出后广播，页面各处（左上角玩家卡、身份标签等）即时刷新
  function notifyAuthChange() {
    try {
      window.dispatchEvent(new CustomEvent('shumi:auth', {
        detail: { name: getName(), loggedIn: isLoggedIn(), uid: uid() },
      }));
    } catch (e) {}
  }

  /* ---------- 弹窗 UI（仅注入一次） ---------- */
  let injected = false;
  let els = null;
  function ensureUI() {
    if (injected) return;
    injected = true;

    const style = document.createElement('style');
    style.textContent = `
.auth-pop{position:fixed;inset:0;z-index:9999;display:none;align-items:center;justify-content:center;background:rgba(6,9,14,.66);backdrop-filter:blur(2px)}
.auth-pop.show{display:flex}
.auth-card{width:340px;max-width:92vw;background:var(--surface,#11151c);border:1px solid var(--line,#222a36);border-radius:18px;padding:24px;box-shadow:0 24px 60px -12px rgba(0,0,0,.6)}
.auth-tabs{display:flex;gap:8px;margin-bottom:16px}
.auth-tab{flex:1 1 0;min-width:0;display:flex;align-items:center;justify-content:center;height:40px;padding:0;border-radius:11px;background:var(--surface-2,#1a212c);color:var(--text,#e8ecf4);font-size:14px;font-weight:600;line-height:1;letter-spacing:.5px;text-align:center;white-space:nowrap;cursor:pointer;border:1px solid var(--line,#222a36);transition:background .15s,color .15s,border-color .15s}
.auth-tab:hover{border-color:var(--accent,#3E8BFF);color:#fff}
.auth-tab.active{background:var(--accent,#3E8BFF);color:#fff;border-color:var(--accent,#3E8BFF);font-weight:700}
.auth-input{width:100%;box-sizing:border-box;padding:11px 13px;margin-bottom:10px;border-radius:11px;background:var(--surface-2,#1a212c);border:1px solid var(--line,#222a36);color:var(--text,#e8ecf4);font-size:14px}
.auth-input:focus{outline:none;border-color:var(--accent,#3E8BFF)}
.auth-err{color:#ff6b6b;font-size:13px;min-height:18px;margin-bottom:8px}
.auth-actions{display:flex;gap:10px;margin-top:6px}
.auth-actions .btn{flex:1}
.auth-hint{font-size:12px;color:var(--text-3,#5b6675);margin-top:12px;text-align:center;line-height:1.6}
.auth-badge{display:flex;align-items:center;gap:10px}
.auth-label{font-size:13px;color:var(--text-2,#9aa6b6)}
.auth-label b{color:var(--text,#e8ecf4)}
.auth-name-link{color:inherit;text-decoration:none;cursor:pointer}
.auth-name-link:hover b{color:var(--blue,var(--accent,#3E8BFF));text-decoration:underline}
.btn-sm{padding:8px 14px;font-size:13px}`;
    document.head.appendChild(style);

    const pop = document.createElement('div');
    pop.className = 'auth-pop';
    pop.id = 'auth-pop';
    pop.innerHTML = `
      <div class="auth-card">
        <div class="auth-tabs">
          <div class="auth-tab active" data-tab="login">登录</div>
          <div class="auth-tab" data-tab="register">注册</div>
        </div>
        <input class="auth-input" id="auth-name" placeholder="用户名（最多16字）" maxlength="16" autocomplete="username">
        <input class="auth-input" id="auth-pass" type="password" placeholder="密码" autocomplete="current-password">
        <input class="auth-input" id="auth-pass2" type="password" placeholder="再次输入密码" autocomplete="new-password" style="display:none">
        <div class="auth-err" id="auth-err"></div>
        <div class="auth-actions">
          <button class="btn btn-primary" id="auth-ok">登录</button>
          <button class="btn btn-ghost" id="auth-cancel">取消</button>
        </div>
        <div class="auth-hint" id="auth-hint">游客也能直接玩；通关后想留名上榜再来登录 / 注册即可。</div>
      </div>`;
    document.body.appendChild(pop);

    els = {
      pop,
      tabs: pop.querySelectorAll('.auth-tab'),
      name: pop.querySelector('#auth-name'),
      pass: pop.querySelector('#auth-pass'),
      pass2: pop.querySelector('#auth-pass2'),
      err: pop.querySelector('#auth-err'),
      ok: pop.querySelector('#auth-ok'),
      cancel: pop.querySelector('#auth-cancel'),
      hint: pop.querySelector('#auth-hint'),
    };

    els.tabs.forEach(t => t.addEventListener('click', () => switchTab(t.dataset.tab)));
    els.ok.addEventListener('click', submit);
    els.cancel.addEventListener('click', () => close(false));
    pop.addEventListener('click', e => { if (e.target === pop) close(false); });
    els.pass.addEventListener('keydown', e => { if (e.key === 'Enter') submit(); });
    els.pass2.addEventListener('keydown', e => { if (e.key === 'Enter') submit(); });
    els.name.addEventListener('keydown', e => { if (e.key === 'Enter') (mode === 'login' ? els.pass : els.pass2).focus(); });
  }

  let mode = 'login';
  let pending = null; // {resolve, reject}
  function switchTab(m) {
    mode = m;
    els.tabs.forEach(t => t.classList.toggle('active', t.dataset.tab === m));
    const reg = m === 'register';
    els.pass2.style.display = reg ? '' : 'none';
    els.ok.textContent = reg ? '注册并登录' : '登录';
    els.hint.textContent = reg
      ? '只需用户名 + 密码（两次一致），无需邮箱，立即开玩。'
      : '游客也能直接玩；通关后想留名上榜再来登录 / 注册即可。';
    els.err.textContent = '';
  }
  function showErr(m) { if (els) els.err.textContent = m || ''; }
  function open() {
    ensureUI();
    return new Promise((resolve, reject) => {
      pending = { resolve, reject };
      switchTab(isLoggedIn() ? 'login' : 'login');
      els.name.value = getName() || '';
      els.pass.value = '';
      els.pass2.value = '';
      showErr('');
      els.pop.classList.add('show');
      setTimeout(() => (getName() ? els.pass : els.name).focus(), 50);
    });
  }
  function close(ok) {
    if (els) els.pop.classList.remove('show');
    const p = pending; pending = null;
    if (ok) { if (p) p.resolve({ name: getName(), clientId: clientId(), uid: uid() }); }
    else { if (p) p.reject(new Error('cancelled')); }
  }
  async function submit() {
    const name = (els.name.value || '').trim();
    const pass = els.pass.value || '';
    const pass2 = els.pass2.value || '';
    if (!name) { showErr('请填写用户名'); return; }
    if (!pass) { showErr('请填写密码'); return; }
    if (mode === 'register' && pass !== pass2) { showErr('两次密码不一致'); return; }
    const res = await apiPost('/api/login', { name, password: pass, clientId: clientId() });
    if (!res) { showErr('网络错误，请稍后再试'); return; }
    if (!res.ok) { showErr(res.error || '失败'); return; }
    setIdentity(res.name || name, res.uid);
    close(true);
  }

  function requireSession() {
    if (isLoggedIn()) return Promise.resolve({ name: getName(), clientId: clientId(), uid: uid() });
    return open();
  }

  function renderBadge(container) {
    if (!container) return;
    ensureUI();
    container.innerHTML = '';
    const wrap = document.createElement('div');
    wrap.className = 'auth-badge';
    const label = document.createElement('span');
    label.className = 'auth-label';
    const btn = document.createElement('button');
    btn.className = 'btn btn-ghost btn-sm';
    function update() {
      if (isLoggedIn()) {
        label.innerHTML = '当前：<a class="auth-name-link" href="profile.html" title="进入个人中心"><b>' + escapeHtml(getName()) + '</b></a>';
        btn.textContent = '退出';
        btn.onclick = () => { logout(); update(); };
      } else {
        label.textContent = '游客（未登录）';
        btn.textContent = '登录 / 注册';
        btn.onclick = () => { open().then(update).catch(() => {}); };
      }
    }
    wrap.appendChild(label);
    wrap.appendChild(btn);
    container.appendChild(wrap);
    update();
  }
  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  /* ---------- 内测游戏门禁（仅展示层） ----------
   * 真正的拦截在 server.js 的 serveStatic，前端只负责三件事：
   *   ① 白名单玩家立即显示 5 个内测卡片（同步，避免异步请求期间闪烁）；
   *   ② 每个页面静默换一次 HttpOnly 会话 Cookie，供服务端验身份；
   *   ③ 用服务端返回的 pilot 覆盖本地判定 —— 伪造 localStorage 昵称也没用。
   */
  const PILOT_LOCAL = ['闪电01'];
  function applyPilot(on) {
    try { document.documentElement.classList.toggle('is-pilot', !!on); } catch (e) {}
  }
  function syncPilot() {
    let cid = '';
    let logged = false;
    try {
      cid = clientId();
      logged = localStorage.getItem(LS_LOGIN) === '1' || !!getName();
    } catch (e) { return; }
    // 未登录也发一次：主域/m 站共用 Cookie 时服务端会回身份，本域直接认领（登录互通）
    return fetch('/api/session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ clientId: cid }),
    }).then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) {
        applyPilot(!!(d && d.pilot));
        if (d && !d.ok && isLoggedIn()) {
          // 另一域名已退出（服务端解绑）：本域同步退出，避免假登录态
          try { localStorage.removeItem(LS_NAME); localStorage.removeItem(LS_LOGIN); localStorage.removeItem(LS_UID); } catch (e) {}
          notifyAuthChange();
        }
        if (d && d.ok && d.clientId && d.name && !isLoggedIn()) {
          try { localStorage.setItem(LS_CLIENT, d.clientId); } catch (e) {}
          setIdentity(d.name, d.uid || '');
        }
      })
      .catch(function () {});
  }
  try { applyPilot(PILOT_LOCAL.indexOf(getName()) >= 0); } catch (e) {}
  syncPilot();
  // 登录 / 注册 / 退出后身份变化：退出时立刻收起入口，不再发请求，
  // 避免 /api/logout 解绑完成前 /api/session 又把白名单状态判回来。
  try {
    window.addEventListener('shumi:auth', function (e) {
      if (e && e.detail && !e.detail.loggedIn) applyPilot(false);
      else syncPilot();
    });
  } catch (e) {}

  global.Auth = { clientId, getName, uid, isLoggedIn, requireSession, open, logout, renderBadge };
})(window);
