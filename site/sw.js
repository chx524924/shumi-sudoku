/* 数谜 ShuMi — service worker：离线缓存，支持「添加到主屏幕」当 APP 用 */
const CACHE = 'shumi-v140';
const CORE = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icon.svg',
  './icon-maskable.svg',
  './css/style.css',
  './js/common.js',
  './js/ads.js',
  './js/adgate.js',
  './js/mobile-ads.js',
  './js/level.js',
  './js/sponsor-card.js',
  './js/track.js',
  './js/game.js',
  './js/genius-controller.js',
  './js/honeycomb.js',
  './js/puzzle-core.js',
  './js/period.js',
  './js/seed.js',
  './js/bank.js',
  './js/kakuro.js',
  './js/score.js',
  './js/checklimit.js',
  './js/hint-engine.js',
  './js/hint-ui.js',
  './js/assist-quota.js',
  './js/profile.js',
  './js/game-shell.js',
  './js/resume.js',
  './css/profile.css',
  './profile.html',
  './sponsor.html'
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE).then((c) => c.addAll(CORE).catch(() => {})).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // 广告（优量汇）：SDK 脚本、广告素材与曝光/点击上报一律直达网络，绝不进缓存。
  // 若被缓存，会重复投放同一条素材、曝光数据失真，且上报请求可能被缓存响应顶掉。
  if (/(^|\.)(gdtimg\.com|gtimg\.com|gdt\.qq\.com|qq\.com)$/.test(url.hostname)) return;

  // 管理后台：页面与管理员数据一律直达网络，绝不写入共享 CacheStorage。
  // 含账号与经营数据的响应如果被缓存，同一浏览器其他页面/用户可能读到。
  if (url.origin === location.origin &&
      (url.pathname === '/admin.html' || url.pathname.startsWith('/api/admin/'))) return;

  // 内测游戏页面：完全交给网络，由服务端按登录态放行/拦截，绝不进离线缓存。
  // 否则旧缓存里存着的页面会让门禁形同虚设（离线回退也可能绕过）。
  const LIMITED_PAGE = /^\/(thermometers|slant|lightup|slitherlink|bridges)\.html$/;
  if (url.origin === location.origin &&
      (LIMITED_PAGE.test(url.pathname) ||
       (url.pathname === '/puzzle.html' &&
        /^(thermometers|slant|lightup|slitherlink|bridges)$/.test(url.searchParams.get('g') || '')))) return;

  // API 请求（榜单/成绩/登录）永不缓存：榜单必须实时反映最新成绩，
  // 否则会出现「打了 18 秒上榜记录却一直显示旧数据」的问题
  if (url.origin === location.origin && url.pathname.startsWith('/api/')) return;

  // 内测游戏题库：与受限页面一样完全交给网络，绝不写入共享 CacheStorage。
  // 否则白名单玩家访问过的题目会留在同一浏览器的缓存里，退出登录后离线仍可能被读到。
  if (url.origin === location.origin &&
      /^\/bank\/(thermometers|slant|lightup|slitherlink|bridges)\//.test(url.pathname)) return;

  // 题库（/bank/...）：网络优先。题库是会整体替换的数据文件，
  // 若走「缓存优先」会出现「题库已更新但玩家仍抽到旧题」的假象；
  // 离线时回退缓存，保留 PWA 可用性。
  if (url.origin === location.origin && url.pathname.startsWith('/bank/')) {
    e.respondWith(
      fetch(req)
        .then((r) => {
          if (r && r.ok) { const cp = r.clone(); caches.open(CACHE).then((c) => c.put(req, cp)); }
          return r;
        })
        .catch(() => caches.match(req))
    );
    return;
  }

  // 同站导航：网络优先，失败回退缓存
  if (url.origin === location.origin) {
    if (req.mode === 'navigate') {
      e.respondWith(
        fetch(req)
          .then((r) => { const cp = r.clone(); caches.open(CACHE).then((c) => c.put(req, cp)); return r; })
          .catch(() => caches.match(req).then((m) => m || caches.match('./index.html')))
      );
      return;
    }
    // 静态资源：缓存优先（stale-while-revalidate）
    e.respondWith(
      caches.match(req).then((cached) => {
        const net = fetch(req).then((r) => {
          if (r && (r.ok || r.type === 'opaque')) {
            const cp = r.clone();
            caches.open(CACHE).then((c) => c.put(req, cp));
          }
          return r;
        }).catch(() => cached);
        return cached || net;
      })
    );
    return;
  }

  // 跨域（如 Google Fonts）：能抓就缓存，失败用缓存
  e.respondWith(
    fetch(req).then((r) => {
      const cp = r.clone();
      caches.open(CACHE).then((c) => c.put(req, cp));
      return r;
    }).catch(() => caches.match(req))
  );
});
