/* 等级系统（零依赖，前端共享）
 * 等级：Lv.0 ~ Lv.500（封顶 500）。
 * 单局经验：每日谜题 6 / 每周谜题 45 / 每月谜题 199 / 其他难度 3（由服务端按难度发放，客户端只消费 xp）。
 * 升级曲线：Lv0→Lv1 需 100；Lv1 起每级所需经验 +10%；Lv50 起每级需 10000 + 5×L。
 */
window.Level = (function () {
  const TITLES = ['萌新脑', '见习脑', '学徒脑', '巧思脑', '逻辑脑', '推理脑',
    '策略脑', '大师脑', '宗师脑', '传奇脑', '脑王', '脑帝'];
  const MAX_LEVEL = 500;

  // COST[i] = 从 Lv.i 升到 Lv.(i+1) 所需经验
  const COST = (function () {
    const arr = [];
    for (let i = 0; i < MAX_LEVEL; i++) {
      let c;
      if (i === 0) c = 100;                                   // Lv0 -> Lv1
      else if (i < 50) c = Math.round(100 * Math.pow(1.1, i)); // 每级 +10%
      else c = 10000 + 5 * i;                                  // Lv50 起：10000 + 5L
      arr.push(c);
    }
    return arr;
  })();

  function xpForLevel(L) {
    L = Math.max(0, Math.min(MAX_LEVEL, L | 0));
    let sum = 0;
    for (let i = 0; i < L; i++) sum += COST[i];
    return sum;
  }
  function levelFromXp(x) {
    x = Math.max(0, x | 0);
    let L = 0;
    while (L < MAX_LEVEL && xpForLevel(L + 1) <= x) L++;
    return L;
  }
  function info(x) {
    const L = levelFromXp(x);
    const cur = xpForLevel(L);
    const isMax = L >= MAX_LEVEL;
    const next = isMax ? cur : xpForLevel(L + 1);
    const pct = next > cur ? Math.max(0, Math.min(100, Math.round((x - cur) / (next - cur) * 100))) : 100;
    const title = TITLES[Math.min(L, TITLES.length - 1)];
    return { level: L, title, xp: x, cur, next, pct, max: isMax };
  }
  function fromProfile(p) { return info((p && p.xp) || 0); }
  function fromGame(g) { return info((g && g.xp) || 0); }

  function esc(s) {
    return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  /* 极简玩家卡：只保留昵称 + 等级 + 进度条（无图标、无称谓、无 XP 文案）
   * 默认昵称即「我的档案」入口；首页传 linkName:false 时只展示不跳转
   * （首页个人中心入口在顶部「当前：用户名」处）。 */
  function loggedCard(i, linkName) {
    var nameHtml = linkName === false
      ? '<span class="uc-name">' + esc(Auth.getName()) + '</span>'
      : '<a class="uc-name uc-name-link" href="profile.html" title="查看我的档案">' + esc(Auth.getName()) + '</a>';
    return '<div class="uc-logged uc-slim">'
      + '<div class="uc-info">'
      + '<div class="uc-top">' + nameHtml
      + '<span class="uc-lv">Lv.' + i.level + '</span></div>'
      + '<div class="uc-xpbar"><span style="width:' + i.pct + '%"></span></div>'
      + '</div></div>';
  }
  function guestCard() {
    return '<div class="uc-guest">'
      + '<div class="uc-info"><div class="uc-name">游客（未登录）</div><div class="uc-xp">登录后可记录成绩与等级</div></div>'
      + '<button class="uc-login" type="button">登录 / 注册</button>'
      + '</div>';
  }

  /* 渲染到容器：gameId 为空=总等级；有值=该游戏单项等级（展示一致，均极简）
   * 注册过的容器会在登录/退出后自动重绘（见下方 shumi:auth 监听），
   * 保证「上传记录」里注册登录成功后，左上角立刻显示当前玩家。 */
  var mounts = [];
  function paint(el, gameId, linkName) {
    if (!window.Auth || !Auth.isLoggedIn()) {
      el.innerHTML = guestCard();
      const b = el.querySelector('.uc-login');
      if (b) b.onclick = () => Auth.open().then(() => paint(el, gameId, linkName));
      return;
    }
    const cid = Auth.clientId();
    fetch('/api/me?clientId=' + encodeURIComponent(cid)).then(r => r.json()).then(d => {
      const p = (d && d.profile) || {};
      const g = (p.perGame && gameId && p.perGame[gameId]) || null;
      const i = (gameId && g) ? fromGame(g) : fromProfile(p);
      el.innerHTML = loggedCard(i, linkName);
    }).catch(() => {
      el.innerHTML = loggedCard(info(0), linkName);
    });
  }
  function renderInto(el, gameId, opts) {
    if (!el) return;
    var linkName = !(opts && opts.linkName === false);
    var hit = null;
    for (var k = 0; k < mounts.length; k++) if (mounts[k].el === el) { hit = mounts[k]; break; }
    if (hit) { hit.gameId = gameId; hit.linkName = linkName; }
    else mounts.push({ el: el, gameId: gameId, linkName: linkName });
    paint(el, gameId, linkName);
  }
  if (typeof window !== 'undefined') {
    window.addEventListener('shumi:auth', function () {
      for (var k = 0; k < mounts.length; k++) {
        if (mounts[k].el && document.body.contains(mounts[k].el)) paint(mounts[k].el, mounts[k].gameId, mounts[k].linkName);
      }
    });
  }

  /* 在指定容器顶部创建/复用 #level-card 挂载点 */
  function ensureMount(containerId) {
    const c = document.getElementById(containerId);
    if (!c) return null;
    let m = document.getElementById('level-card');
    if (!m) {
      m = document.createElement('div');
      m.id = 'level-card';
      m.className = 'user-card';
      c.insertBefore(m, c.firstChild);
    }
    return m;
  }

  return { info, fromProfile, fromGame, renderInto, ensureMount, TITLES, xpForLevel, levelFromXp, MAX_LEVEL };
})();
