/* 首页动态：实时拉取后端共享的算力天梯与动态，所有玩家可见 */
(function () {
  const feedEl = document.getElementById('feed-list');
  const miniEl = document.getElementById('mini-rank');
  const lbEl = document.getElementById('lb-list');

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

  async function load() {
    try {
      const [f, b] = await Promise.all([
        fetch('/api/feed'),
        fetch('/api/board?period=day'),
      ]);
      const feed = f.ok ? await f.json() : null;
      const board = b.ok ? await b.json() : null;
      if (feed && feed.feed) renderFeed(feed.feed);
      if (board && board.board) { renderMini(board.board); renderLb(board.board); }
    } catch (e) { /* 接口不可用时保留静态兜底内容 */ }
  }

  function renderFeed(items) {
    if (!feedEl || !items.length) return;
    feedEl.innerHTML = items.map(it => `
      <div class="feed-item">
        <div class="feed-avatar">${esc((it.name || '?').slice(0, 1))}</div>
        <div class="feed-body">
          <div class="feed-line">${esc(it.text)}</div>
          <div class="feed-time">${ago(it.ts)}</div>
        </div>
      </div>`).join('');
  }
  function renderMini(list) {
    if (!miniEl) return;
    const top = list.slice(0, 5);
    if (!top.length) return;
    miniEl.innerHTML = top.map((r, i) =>
      `<div class="mr-row ${i === 0 ? 'mr-top' : ''}"><span class="mr-name">#${i + 1} ${esc(r.name)}</span><span class="mr-val">${fmt(r.time)} · ${r.score}分</span></div>`
    ).join('');
  }
  function renderLb(list) {
    if (!lbEl) return;
    const top = list.slice(0, 5);
    if (!top.length) return;
    lbEl.innerHTML = top.map((r, i) =>
      `<div class="lb-row ${i === 0 ? 'top' : ''}"><span class="name">#${i + 1} ${esc(r.name)}</span><span class="time">用时 ${fmt(r.time)}</span><span class="score">${r.score} 分</span></div>`
    ).join('');
  }

  load();
  setInterval(load, 30000);
})();
