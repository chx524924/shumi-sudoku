/* 等级系统（零依赖，前端共享）
 * 等级：Lv.0 ~ Lv.500（封顶 500），只显示 Lv + 进度条，不设称号（站长 2026-12-26 定）。
 * 单局经验：每日谜题 6 / 每周谜题 45 / 每月谜题 199 / 其他难度 3（由服务端按难度发放，客户端只消费 xp）。
 * 升级曲线：Lv0→Lv1 需 100；Lv1 起每级所需经验 +10%；Lv50 起每级需 10000 + 5×L。
 */
window.Level = (function () {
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
    return { level: L, xp: x, cur, next, pct, max: isMax };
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

  return { info, fromProfile, fromGame, renderInto, ensureMount, xpForLevel, levelFromXp, MAX_LEVEL };
})();

/* 精通星级（前端共享助手；权威计数在服务端台账，见 server.js mastery 一节）
 * 每款游戏、每个难度：通关不同题目 10/25/50/100/200 道升 1~5 星，永久保留；
 * 同一道题只计 1 次——开局时各引擎用 puzzleKeyOf(题面) 上报题面哈希去重。
 * 数据来源：/api/me 的 profile.mastery = { game: { 难度键: {count, stars, next} } }。
 */
window.Mastery = (function () {
  var THRESHOLDS = [10, 25, 50, 100, 200];
  function starsFor(count) {
    var s = 0;
    for (var i = 0; i < THRESHOLDS.length; i++) if (count >= THRESHOLDS[i]) s++;
    return s;
  }
  // 与服务端 masteryLevelKey 一致：「每日数独/每日谜题/每日」同一档，空格抹平
  function normLevel(lv) {
    return String(lv || '').trim().replace(/\s+/g, ' ')
      .replace(/谜题$/, '').replace(/数独$/, '');
  }
  // 题面内容哈希（FNV-1a 双路，够去重用；不含玩家填写，只认题目本身）
  function puzzleKeyOf(puzzle) {
    if (puzzle == null) return '';
    var s;
    try { s = typeof puzzle === 'string' ? puzzle : JSON.stringify(puzzle); }
    catch (e) { return ''; }
    if (!s || s === '[]' || s === '{}') return '';
    var h1 = 0x811c9dc5, h2 = 0x01000193;
    for (var i = 0; i < s.length; i++) {
      var c = s.charCodeAt(i);
      h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
      h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b) >>> 0;
    }
    return 'h' + h1.toString(16) + '-' + h2.toString(16) + '-' + s.length.toString(16);
  }
  // 星级短文案：满星 ★★★★★；未满星显示已得星 + 距下一星进度（如 ★★ 43/50）
  function label(cell) {
    if (!cell || !cell.count) return '';
    var stars = cell.stars != null ? cell.stars : starsFor(cell.count);
    if (stars >= THRESHOLDS.length) return '★★★★★';
    var filled = '';
    for (var i = 0; i < stars; i++) filled += '★';
    return (filled || '☆') + ' ' + cell.count + '/' + THRESHOLDS[stars];
  }
  function title(cell) {
    if (!cell || !cell.count) return '';
    var stars = cell.stars != null ? cell.stars : starsFor(cell.count);
    var t = '精通 ' + stars + ' 星 · 已通关不同题目 ' + cell.count + ' 道';
    if (stars < THRESHOLDS.length) t += '，再通关 ' + (THRESHOLDS[stars] - cell.count) + ' 道升 ' + (stars + 1) + ' 星';
    return t;
  }
  // 从 profile.mastery 取某游戏某难度格（难度名自动归一）
  function cellOf(mastery, game, level) {
    if (!mastery || !mastery[game]) return null;
    return mastery[game][normLevel(level)] || null;
  }
  // 从单游戏 mastery 表 { 难度键: cell } 取格
  function cellIn(gameMastery, level) {
    if (!gameMastery) return null;
    return gameMastery[normLevel(level)] || null;
  }
  return { THRESHOLDS: THRESHOLDS, starsFor: starsFor, normLevel: normLevel,
           puzzleKeyOf: puzzleKeyOf, label: label, title: title, cellOf: cellOf, cellIn: cellIn };
})();
