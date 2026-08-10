# 数谜 ShuMi · 多人共享排行榜数独

零依赖 Node.js 后端 + 原生前端的数独网站。不同玩家通关后成绩写入服务器，
所有人可在「算力天梯」日/周/月榜互相看到彼此成绩。

## 技术构成
- `site/server.js`：零依赖后端（`http`/`fs`/`crypto`/`url`），同时托管静态资源 + 提供 REST API + JSON 持久化。
- `site/js/`：游戏引擎 `sudoku.js`、主逻辑 `game.js`、首页动态 `home.js`。
- 积分：每局按难度给基础算力值（入门5/简单10/中等15/困难20/每日25/每周30/每月40）+ 每日名次奖励。
- 账号：昵称 + 密码（scrypt 加盐哈希），首次登录后本地记住，可切换账号或游客试玩。

## 本地运行
```bash
node site/server.js          # 默认 http://localhost:4000
PORT=8080 node site/server.js   # 自定义端口
```

## 部署到 Render（免费、无需信用卡）
本仓库已包含 `render.yaml`（Render Blueprint），连接仓库后自动按配置创建免费 Web 服务。

### 方式 A：一键部署按钮（仓库设为 Public 后）
把下面链接里的 `USER/REPO` 换成你的 GitHub 仓库地址，浏览器打开即可：
```
https://render.com/deploy?repo=https://github.com/USER/REPO
```

### 方式 B：手动 3 步
1. 把本仓库推送到你的 GitHub（Public 或 Private 均可）。
2. 打开 https://dashboard.render.com → `New +` → `Blueprint` → 连接 GitHub → 选本仓库 → `Apply`。
3. 等待约 2 分钟构建完成，Render 会给你一个 `https://shumi-sudoku.onrender.com` 这样的公网地址。

### 免费额度与注意
- 免费套餐：512MB RAM / 0.1 CPU / 每月 750 小时（单服务基本常驻）。
- **空闲 15 分钟后会休眠**，首次访问有约 30 秒冷启动；访问即唤醒。
- 数据写在服务磁盘的 `site/data/scores.json`，**休眠/重启不丢；只有重新部署（git push）会重置**。
  若需永久持久化，可改用 Fly.io 挂载卷，或把存储迁移到免费数据库（Neon/Supabase/Turso）。

## 环境变量
| 变量 | 说明 | 默认 |
|------|------|------|
| `PORT` | 监听端口（云平台注入） | 4000 |
| `DATA_DIR` | 排行榜数据目录（可指向持久卷） | `site/data` |
| `NODE_ENV` | 运行环境 | — |
