/* 首页动态：实时动态 + 用户等级卡（大脑） */
(function () {
  const feedEl = document.getElementById('feed-list');

  function esc(s) {
    return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  function fmt(t) {
    if (t == null) return '--:--';
    const m = String(Math.floor(t / 60)).padStart(2, '0');
    const s = String(t % 60).padStart(2, '0');
    return m + ':' + s;
  }
  function ago(ts) {
    if (!ts) return '刚刚';
    const d = Math.floor((Date.now() - ts) / 1000);
    if (d < 60) return '刚刚';
    if (d < 3600) return Math.floor(d / 60) + ' 分钟前';
    if (d < 86400) return Math.floor(d / 3600) + ' 小时前';
    return Math.floor(d / 86400) + ' 天前';
  }

  // 只展示 /api/feed 返回的真实对局记录；没有记录时显示空状态，绝不使用演示假数据
  const EMPTY_FEED = '<div class="feed-item"><div class="feed-body">' +
    '<div class="feed-line dim">暂无动态，完成一局后这里会实时更新。</div></div></div>';

  async function load() {
    try {
      const f = await fetch('/api/feed');
      const feed = f.ok ? await f.json() : null;
      renderFeed(feed && Array.isArray(feed.feed) ? feed.feed : []);
    } catch (e) { renderFeed([]); }
  }

  function renderFeed(items) {
    if (!feedEl) return;
    if (!items || !items.length) { feedEl.innerHTML = EMPTY_FEED; return; }
    feedEl.innerHTML = items.map(it => `
      <div class="feed-item">
        <div class="feed-body">
          <div class="feed-line"><span class="feed-mark">•</span>${esc(it.text)}</div>
          <div class="feed-time">${ago(it.ts)}</div>
        </div>
      </div>`).join('');
  }
  // 用户等级卡（首页显示总等级；由 Level 模块渲染大脑 + 等级）
  function refreshUserCard() {
    const el = document.getElementById('user-card');
    if (el && window.Level) Level.renderInto(el);
  }

  load();
  setInterval(load, 30000);
  refreshUserCard();
  setInterval(refreshUserCard, 20000);   // 登录态/等级变化后自动同步

  // 导航栏身份徽标（游客 / 已登录 + 登录按钮），由 Auth 统一维护
  try { if (window.Auth) Auth.renderBadge(document.getElementById('auth-badge')); } catch (e) {}
})();
