/*
 * puzzle-core.js — 数谜 ShuMi 通用逻辑谜题控制器
 * 负责：难度大厅、计时、登录（昵称+密码，复用后端 /api/login）、
 *       通关计分与提交、按游戏隔离的排行榜、通关浮层。
 * 每个谜题页面只需提供 buildGame(diff, boardEl, hooks) 即可接入。
 */
(function (global) {
  'use strict';

  const LS_CLIENT = 'shumi_client_id';
  const LS_NAME = 'shumi_player_name';
  const LS_LOGIN = 'shumi_logged_in';

  function getClientId() {
    let id = localStorage.getItem(LS_CLIENT);
    if (!id) {
      id = 'c_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
      localStorage.setItem(LS_CLIENT, id);
    }
    return id;
  }
  function getPlayerName() { return localStorage.getItem(LS_NAME) || ''; }
  function isLoggedIn() { return localStorage.getItem(LS_LOGIN) === '1'; }

  async function api(path, opts) {
    try {
      const r = await fetch(path, opts);
      return await r.json();
    } catch (e) {
      return { ok: false, error: String(e) };
    }
  }

  const PC = {
    cfg: null,
    diff: null,
    startTs: 0,
    timerId: null,
    mistakes: 0,
    controller: null,
    rankTab: 'day',   // 最快榜单：日榜 / 周榜 / 月榜

    init(config) {
      this.cfg = config;
      // 预热「每日/每周/每月」题库（练习题按需加载，避免一次拉取全部大文件）
      if (window.Bank && config.difficulties) {
        Bank.preload(config.gameId, config.difficulties
          .map(function (d) { return d.name; })
          .filter(function (n) { return /每日|每周|每月/.test(n); }));
      }
      this.cacheDom();
      this.renderLobby();
      this.bindUI();
      this.refreshIdentity();
      this.loadRank();
      this.renderPlaylog();
      // 点击难度即开局：页面载入后用默认难度自动开一局（棋盘完整显示即开始计时）
      setTimeout(() => {
        if (this.el.lobby && this.el.lobby.style.display !== 'none') this.startGame();
      }, 200);
      // 暴露给游戏模块
      global.__PC__ = this;
      // 「重来一遍」：同一道题重新开始（数织：沿用本局 rowClues/colClues/solution）
      global.__SHUMI_RESTART__ = () => {
        if (!this._lastPuzzle) { this.startGame(false, { forceNew: true }); return; }
        this.startGame(true, { forceNew: true, restart: true });
      };
      // 日期选择框切换期号后：该期有未完成存档直接续，无则开该期新题
      global.__SHUMI_NEW_LEVEL__ = () => this.startGame(false, { explicitPeriod: true });
      // 断点续玩：新游戏 = 清本难度/本期存档开新局
      global.__SHUMI_NEW_GAME__ = () => this.startGame(false, { forceNew: true });
    },

    cacheDom() {
      this.el = {
        lobby: document.getElementById('lobby'),
        pills: document.getElementById('lobby-pills'),
        startBtn: document.getElementById('start-btn'),
        boardWrap: document.getElementById('board-wrap'),
        board: document.getElementById('board'),
        timer: document.getElementById('timer'),
        mistakesEl: document.getElementById('mistakes'),
        rankList: document.getElementById('rank-list'),
        overlay: document.getElementById('overlay'),
        playerTag: document.getElementById('player-tag'),
        switchAcc: document.getElementById('switch-acc'),
        backBtn: document.getElementById('back-btn'),
      };
    },

    renderLobby() {
      const pills = this.el.pills;
      pills.innerHTML = '';
      this.cfg.difficulties.forEach((d, i) => {
        const b = document.createElement('button');
        b.className = 'pill' + (i === 0 ? ' active' : '');
        b.textContent = d.name;
        b.dataset.key = d.key;
        b.onclick = () => {
          pills.querySelectorAll('.pill').forEach(p => p.classList.remove('active'));
          b.classList.add('active');
          this.diff = d;
          // 点击难度即开局：立即生成新棋盘并开始计时
          this.startGame();
        };
        pills.appendChild(b);
      });
      this.diff = this.cfg.difficulties[0];
    },

    bindUI() {
      if (this.el.startBtn) this.el.startBtn.style.display = 'none'; // 开始按钮取消：点难度即开局
      if (this.el.backBtn) this.el.backBtn.onclick = () => location.href = 'index.html#games';
      const quit = document.getElementById('quit-btn');
      if (quit) quit.onclick = () => this.backToLobby();
      // 最快榜单：日榜 / 周榜 / 月榜 切换（与数独家族一致）
      const tabs = document.getElementById('rank-tabs');
      if (tabs) {
        Array.prototype.forEach.call(tabs.querySelectorAll('.rank-tab'), (b) => {
          b.onclick = () => {
            const t = b.dataset.tab || 'day';
            if (this.rankTab === t) return;
            this.rankTab = t;
            Array.prototype.forEach.call(tabs.querySelectorAll('.rank-tab'), (x) => x.classList.toggle('active', x === b));
            this.loadRank();
          };
        });
      }
      this.refreshIdentity();
    },

    refreshIdentity() {
      const name = getPlayerName();
      const logged = isLoggedIn() && name;
      if (this.el.playerTag) this.el.playerTag.textContent = logged ? ('欢迎你，' + name) : '游客（未登录）';
      if (this.el.switchAcc) {
        this.el.switchAcc.style.display = '';
        this.el.switchAcc.textContent = logged ? '切换账号' : '登录 / 注册';
        this.el.switchAcc.onclick = () => {
          if (logged) Auth.logout();
          Auth.open().then(() => this.refreshIdentity()).catch(() => {});
        };
      }
    },

    // 登录 / 注册统一走 Auth 全局模块（游客可直接游玩，通关时再弹登录）

    // keepPuzzle=true：「重来一遍」——沿用同一道题，只清空涂色 / 计时 / 错误
    // resumeOpts: {forceNew 新游戏/重来清档 | explicitPeriod 日期下拉选期直接续}
    async startGame(keepPuzzle, resumeOpts) {
      resumeOpts = resumeOpts || {};
      const lvName0 = (this.diff && this.diff.name) || '';
      const curPk = (window.Period && Period.key(lvName0)) || '';
      // 断点续玩决策：普通难度有存档直接恢复；周期弹继续旧期/本期新题选择
      let decision = { action: 'fresh', periodKey: curPk };
      if (window.ResumePlay) {
        decision = await ResumePlay.decide({
          game: this.cfg.gameId, level: lvName0, periodKey: curPk,
          forceNew: !!resumeOpts.forceNew, explicitPeriod: !!resumeOpts.explicitPeriod,
          freshOnly: !!resumeOpts.freshOnly, restart: !!resumeOpts.restart,
        });
      }
      const restoreRec = decision.action === 'restore' ? decision.record : null;
      if (decision.periodKey && decision.periodKey !== curPk &&
          window.Period && Period.setKey) {
        Period.setKey(decision.periodKey); // 继续旧期/新游戏回本期：期号归题目所属期
      }
      this.mistakes = restoreRec ? (restoreRec.mistakes || 0) : 0;
      this.updateMistakes();
      this.clearWinBar();          // 移除上一局的通关按钮条
      this._pending = null;
      this._uploaded = false;
      this.el.lobby.style.display = 'none';
      this.el.boardWrap.style.display = '';
      // 墙钟：恢复局开局戳不变（含离线），新局从现在计
      this.startTs = restoreRec ? restoreRec.startTs : Date.now();
      this.tickTimer();
      this.el.board.innerHTML = '';
      if (this.controller && this.controller.destroy) this.controller.destroy();
      // 每日/每周/每月：按期号从题库取固定题（同一天/周/月对所有玩家一致）
      const lvName = lvName0;
      const pk = decision.periodKey || '';
      this._periodKey = pk;
      let opts = undefined;
      if (restoreRec && restoreRec.puzzle) {
        opts = { puzzle: restoreRec.puzzle };
      } else if (keepPuzzle && this._lastPuzzle) {
        opts = { puzzle: this._lastPuzzle };
      } else if (pk) {
        let fixed = window.Period.pick(this.cfg.gameId, lvName);
        // 题库还没加载完：先等它（保证所有玩家拿到同一道固定题，而不是随机兜底）
        if (!fixed && window.Bank && !Period.isReady(this.cfg.gameId, lvName)) {
          await Bank.ensure(this.cfg.gameId, lvName);
          fixed = window.Period.pick(this.cfg.gameId, lvName);
        }
        if (fixed) opts = { puzzle: fixed };
      } else {
        // 自由练习档：从对应题库随机取一题（题库缺失则实时生成）
        let fixed = null;
        if (window.Bank) {
          try { fixed = Bank.pickSync(this.cfg.gameId, lvName); } catch (e) { fixed = null; }
          if (!fixed && window.Period && !Period.isReady(this.cfg.gameId, lvName)) {
            await Bank.ensure(this.cfg.gameId, lvName);
            try { fixed = Bank.pickSync(this.cfg.gameId, lvName); } catch (e) { fixed = null; }
          }
        }
        if (fixed) opts = { puzzle: fixed };
      }
      const build = () => this.cfg.buildGame(this.diff, this.el.board, {
        solved: (mistakes) => this.onSolved(mistakes || 0),
        markMistake: () => { this.mistakes++; this.updateMistakes(); },
      }, opts);
      // 无题库条目时：按「游戏+难度+期号」确定性生成，保证同期所有玩家同一题
      this.controller = (pk && window.Seed && !restoreRec) ? Seed.run(this.cfg.gameId + '|' + lvName + '|' + pk, build) : build();
      if (!keepPuzzle) this._lastPuzzle = (this.controller && this.controller.puzzle) || (restoreRec && restoreRec.puzzle) || null;
      if (restoreRec && this.controller && this.controller.restoreState) {
        try { this.controller.restoreState(restoreRec.state); } catch (e) { console.error('[断点续玩] 恢复状态失败', e); }
        if (window.ResumePlay) ResumePlay.toast('已恢复未完成对局，已用时 ' + ResumePlay.fmtElapsed(ResumePlay.elapsedOf(restoreRec)) + '（含离线）');
      }
      // 断点续玩上下文：落子/笔记自动保存（共享层触发）
      if (window.ResumePlay) {
        const self = this;
        ResumePlay.setContext({
          game: this.cfg.gameId, level: lvName, periodKey: this._periodKey,
          startTs: this.startTs,
          checksUsed: restoreRec ? restoreRec.checksUsed : 0,
          hintsUsed: restoreRec ? restoreRec.hintsUsed : 0,
          serialize: () => (self.controller && self.controller.serialize)
            ? { puzzle: self._lastPuzzle || self.controller.puzzle, state: self.controller.serialize(),
                puzzleKey: (window.Mastery ? Mastery.puzzleKeyOf(self._lastPuzzle || self.controller.puzzle) : '') }
            : null,
          getSessionId: () => self._sessionId || '',
          getMistakes: () => self.mistakes,
          isFinished: () => !!self._pending,
          onAbandon: () => {
            if (window.Period && Period.modeOf(lvName) && Period.restore) Period.restore();
            self.startGame(false, { freshOnly: true });
          },
        });
      }
      // 记录游玩日志：恢复局续接原会话（保额度/辅助判定），新局新开
      this._sessionId = null;
      if (restoreRec && window.ResumePlay) {
        this._sessionId = await ResumePlay.resumeSession(restoreRec) || null;
      }
      if (!this._sessionId) {
        const name = (isLoggedIn() && getPlayerName()) ? getPlayerName() : '';
        const st = await api('/api/playlog/start', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ clientId: getClientId(), name, level: this.diff.name, game: this.cfg.gameId, periodKey: this._periodKey, puzzleKey: (window.Mastery ? Mastery.puzzleKeyOf(this._lastPuzzle || (this.controller && this.controller.puzzle)) : '') }),
        });
        if (st && st.ok) this._sessionId = st.id;
      }
      if (window.ResumePlay) ResumePlay.saveNow(false);
      // 难度切换后立即同步「最快榜单」到当前难度（榜单在游戏页常驻可见，切难度需即时刷新）
      this.loadRank();
    },

    tickTimer() {
      if (this.timerId) clearInterval(this.timerId);
      const paint = () => {
        const s = Math.floor((Date.now() - this.startTs) / 1000);
        if (this.el.timer) this.el.timer.textContent =
          (window.ResumePlay ? ResumePlay.fmtElapsed(s) : fmt(s));
      };
      this.timerId = setInterval(paint, 1000);
      paint();
    },

    stopTimer() { if (this.timerId) { clearInterval(this.timerId); this.timerId = null; } },

    updateMistakes() { if (this.el.mistakesEl) this.el.mistakesEl.textContent = String(this.mistakes); },

    async onSolved(mistakes) {
      this.stopTimer();
      if (window.ResumePlay) ResumePlay.clearCurrent(); // 通关清档
      const time = Math.floor((Date.now() - this.startTs) / 1000);
      // 通关弹出统一祝贺框；成绩自动记录，不在弹窗里显示「上传记录/已记录」按钮
      // （站长 2027-01-01：记录成绩是最基本的，不用显示出来）。
      this._pending = { time, mistakes };
      this._uploaded = false;
      this.showWinBar(time, mistakes);
      // 通关瞬间先刷一次榜单（不等上传/登录返回），保证右侧榜单数据即时更新；
      // 成绩上传成功后再刷一次，把本局新纪录并入榜。
      this.loadRank();
      this.autoUpload();
    },

    // 通关后自动记录成绩（不显示按钮）：已登录静默上榜；
    // 游客与数独家族一致，弹登录/注册，成功后自动记录。
    async autoUpload() {
      if (this._uploaded || !this._pending) return;
      await this.uploadRecord();
    },

    // 共用：确保有会话并提交成绩，返回是否成功
    async _submitScore(identity, time, mistakes) {
      const level = this.diff.name;
      if (!this._sessionId) {
        const st = await api('/api/playlog/start', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ clientId: identity.clientId, name: identity.name, level, game: this.cfg.gameId, periodKey: this._periodKey || '', puzzleKey: (window.Mastery ? Mastery.puzzleKeyOf(this._lastPuzzle || (this.controller && this.controller.puzzle)) : '') }) });
        if (st && st.ok) this._sessionId = st.id;
      }
      if (!this._sessionId) return false;
      const done = await api('/api/playlog/complete', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: this._sessionId, time, mistakes, name: identity.name, clientId: identity.clientId, puzzleKey: (window.Mastery ? Mastery.puzzleKeyOf(this._lastPuzzle || (this.controller && this.controller.puzzle)) : '') }) });
      if (done && done.ok) { this._uploaded = true; return true; }
      return false;
    },

    // 通关：统一祝贺框，按钮只有新游戏（手机另有选难度/其他谜题，见 winbar.js）
    showWinBar(time, mistakes) {
      const wrap = this.el.boardWrap;
      if (!wrap || !window.WinBar) return;
      this._winBar = window.WinBar.show(wrap, {
        time: time,
        mistakes: mistakes,
        onAgain: () => this.startGame(false, { forceNew: true }),
      });
    },

    clearWinBar() {
      if (this.el.boardWrap && window.WinBar) window.WinBar.clear(this.el.boardWrap);
      this._winBar = null;
    },

    // 自动记录成绩：未登录先弹登录/注册，成功后自动继续上传（全程不显示按钮）
    async uploadRecord() {
      if (this._uploaded || !this._pending) return;
      const { time, mistakes } = this._pending;
      let identity = null;
      if (window.Auth && Auth.isLoggedIn() && Auth.getName()) {
        identity = { name: Auth.getName(), clientId: Auth.clientId() };
      } else if (window.Auth) {
        try { identity = await Auth.requireSession(); } catch { identity = null; }
        if (identity) {
          localStorage.setItem(LS_NAME, identity.name);
          localStorage.setItem(LS_LOGIN, '1');
          this.refreshIdentity();
        }
      }
      if (!identity) return; // 游客取消登录：本局不记录
      const ok = await this._submitScore(identity, time, mistakes);
      if (ok) {
        this.loadRank();
        this.renderPlaylog();
      }
    },

    backToLobby() {
      this.el.boardWrap.style.display = 'none';
      this.el.lobby.style.display = '';
      this.el.board.innerHTML = '';
    },

    async renderPlaylog() {
      const mount = document.getElementById('playlog-mount');
      if (mount && window.Playlog) Playlog.render(mount, this.cfg.gameId);
      const lm = window.Level && Level.ensureMount('lobby');
      if (lm) Level.renderInto(lm, this.cfg.gameId);
    },

    async loadRank() {
      const _tk = (this._rankTk = (this._rankTk || 0) + 1);
      // 通关后顺带刷新「已通关 / 荣誉」（成绩上传完成会再次调用本方法）
      if (window.__SHUMI_STATS_REFRESH__) window.__SHUMI_STATS_REFRESH__();
      // 按当前难度过滤（此前所有难度混在一榜）；每日/每周/每月再按期号过滤
      const lvName = (this.diff && this.diff.name) || '';
      const pk = this._periodKey || '';
      const tab = this.rankTab || 'day';
      const qs = 'period=' + encodeURIComponent(tab) + '&game=' + encodeURIComponent(this.cfg.gameId) + '&level=' + encodeURIComponent(lvName) + '&clientId=' + encodeURIComponent(getClientId()) + (pk ? '&periodKey=' + encodeURIComponent(pk) : '');
      let list = [], cheatList = [];
      try {
        const [r1, r2] = await Promise.all([
          api('/api/board?' + qs),
          api('/api/board?mode=cheat&' + qs),
        ]);
        list = (r1.board || []).slice(0, 8);
        cheatList = (r2.board || []).slice(0, 8);
      } catch (e) { return; }
      if (this._rankTk !== _tk) return; // 已有更新的榜单请求，丢弃过期结果
      if (!this.el.rankList) return;
      if (!list.length && !cheatList.length) {
        this.el.rankList.innerHTML = '<div class="rank-empty">「' + escapeHtml(lvName) + '」还没有人上榜，快来抢首杀！</div>';
        return;
      }
      const row = (e) =>
        '<div class="rank-row' + (e.isMe ? ' me' : '') + '">' +
        '<span class="rk">' + e.rank + '</span>' +
        '<span class="rn">' + escapeHtml(e.name) + '</span>' +
        '<span class="rs">' + fmt(e.time) + '</span></div>';
      let html = list.map(row).join('');
      // 「外挂程序」榜：<2 秒的异常完成局（疑似外挂工具），不与正常成绩混榜，但保留展示
      if (cheatList.length) {
        html += '<div class="rank-sub">🧌 外挂程序榜（异常快成绩，仅供围观）</div>' + cheatList.map(row).join('');
      }
      this.el.rankList.innerHTML = html;
    },
  };

  function fmt(s) { const m = Math.floor(s / 60); const x = s % 60; return String(m).padStart(2, '0') + ':' + String(x).padStart(2, '0'); }
  function escapeHtml(s) { return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

  global.PuzzleCore = PC;
})(window);
