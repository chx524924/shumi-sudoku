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

## 部署（自托管：腾讯轻量服务器 + 宝塔 + Gitee）

代码托管在 **Gitee 私有仓库** `chx924/puzzle`，部署到自己服务器（不再用 GitHub / Render）。

- 服务器用 **Node + PM2** 跑 `site/server.js`（端口 4000），宝塔做**反向代理 + HTTPS**。
- **推 Gitee 自动上线**：Gitee WebHook 调用 `/api/deploy` → 服务器 `git pull` → 重启，详见 **[DEPLOY.md](./DEPLOY.md)**（纯小白手把手版）。

### 极简流程
```bash
# 服务器上（一次性）
git clone git@gitee.com:chx924/puzzle.git /www/wwwroot/puzzle
cd /www/wwwroot/puzzle && pm2 start ecosystem.config.js && pm2 save

# 以后更新（本机）
git push        # → Gitee WebHook 自动通知服务器拉取并生效
```

### 环境变量
| 变量 | 说明 | 默认 |
|------|------|------|
| `PORT` | 监听端口（宝塔反代指向它） | 4000 |
| `DATA_DIR` | 排行榜数据目录 | `site/data`（已被 .gitignore 排除，线上数据不丢失） |
| `DEPLOY_TOKEN` | 自动部署令牌（也可放 `site/deploy.secret`） | — |
| `NODE_ENV` | 运行环境 | — |

> 旧的 `render.yaml` 仅作历史参考，已不再使用。
