# 数谜 ShuMi 部署手册（小白手把手版）

> 目标：把你本机的数谜网站，部署到「腾讯轻量应用服务器 + 宝塔面板」上，绑定域名 `51congming.com`，
> 并且做到「推 Gitee → 网站自动更新」，以后让 AI 改完内容立刻就能在线上看到。
>
> 你已经具备：① 腾讯轻量服务器 + 宝塔；② Gitee 私有仓库 `chx924/puzzle`；③ 域名 `51congming.com`（已实名，待备案）。

---

## 一、整体架构（先看明白，再动手）

```
你的电脑(本机)  ──git push──▶  Gitee 私有仓库
                                  │  Gitee WebHook（推送时自动发请求）
                                  ▼
                       腾讯轻量服务器(宝塔)
                         ├─ Node 跑 server.js  (端口 4000，本地)
                         └─ 宝塔 Nginx 反代：51congming.com ──▶ 127.0.0.1:4000
                                  │
                         访客浏览器 ──https://51congming.com──▶ 看到网站
```

要点：
- **代码只在 Gitee**，服务器只 `git pull`，不依赖 GitHub / Render。
- **宝塔只做「门面」**（域名 + HTTPS + 反代），真正跑网站的是 Node。
- **改内容流程**：你告诉 AI → AI 改本地文件 → `git push` 到 Gitee → Gitee 自动通知服务器 → 服务器拉代码 → 网站更新（纯前端改动秒级生效；改了后端才需重启，已自动处理）。

---

## 二、第 0 步：确认前置

| 项目 | 怎么确认 |
|---|---|
| 服务器已装宝塔 | 浏览器打开 `http://服务器公网IP:8888` 能进宝塔 |
| 能 SSH 进服务器 | 腾讯云控制台「登录」或用 Xshell/PuTTY |
| Gitee 仓库存在 | 打开 `https://gitee.com/chx924/puzzle` 看得到代码 |
| 域名已实名 | Gitee 或腾讯云域名控制台显示「已实名」 |

> 备案 3 天后做即可。备案完成前，可用 `http://服务器公网IP:4000` 直接测试，不影响后续步骤。

---

## 三、第 1 步：服务器装 Node + PM2 + Git

1. 进**宝塔面板** → 左侧「软件商店」→ 搜 **Node.js 版本管理器** → 安装。
2. 打开它 → 安装一个 **Node 18 或 20 LTS** 版本 → 点「设置」→ 勾选 **npm / pm2** 一起装好。
3. SSH 进服务器，验证：
   ```bash
   node -v      # 应显示 v18.x 或 v20.x
   pm2 -v       # 应显示版本号
   git --version # 一般系统自带
   ```
   若 `node`/`pm2` 命令找不到，在「Node.js 版本管理器」里点「命令行」按钮进入带环境变量的终端再试。

---

## 四、第 2 步：把 Gitee 代码拉到服务器

推荐用 **SSH 部署公钥**（最干净，不用把令牌写死在服务器上）。

### 2.1 在服务器生成 SSH 密钥
SSH 进服务器后执行：
```bash
ssh-keygen -t ed25519 -C "shumi-deploy" -f ~/.ssh/shumi_deploy -N ""
cat ~/.ssh/shumi_deploy.pub
```
把 `cat` 出来的**那一长串公钥**复制下来。

### 2.2 把公钥加到 Gitee
1. 打开 `https://gitee.com/chx924/puzzle` → 右上「管理」→「部署公钥」→「添加公钥」。
2. 标题随便写（如 `腾讯服务器`），粘贴公钥，勾选「允许推送」，保存。

### 2.3 在服务器克隆仓库
```bash
cd /www/wwwroot
git clone git@gitee.com:chx924/puzzle.git
cd puzzle
ls            # 应看到 site/ 目录
```

> 若克隆报权限错误，确认 2.2 公钥已添加，且用的是 `git@gitee.com:...`（SSH 地址，不是 https）。

---

## 五、第 3 步：用 PM2 把网站跑起来

在服务器 `puzzle/` 目录下：
```bash
pm2 start ecosystem.config.js
pm2 save                      # 开机自启（宝塔重启后自动拉起）
pm2 status                    # 看到 shumi 状态 online 即成功
```

此时网站已在服务器本地 `4000` 端口运行，可用 `http://服务器公网IP:4000` 临时访问测试。

> 想手动更新时，在 `puzzle/` 目录跑 `bash update.sh` 即可（拉代码+重启）。

---

## 六、第 4 步：宝塔建站 + 反代 + HTTPS

1. 宝塔左侧「网站」→「添加站点」：
   - 域名填 `51congming.com`（和 `www.51congming.com` 一起填也行）。
   - 根目录随便（反代用不到真实文件，填 `/www/wwwroot/puzzle` 即可）。
   - 不创建 FTP / 数据库。提交。
2. 点该站点「设置」→「反向代理」→「添加反代」：
   - 代理名称：`shumi`
   - 目标 URL：`http://127.0.0.1:4000`
   - 提交。
3. （备案完成后做）「SSL」→「Let's Encrypt」→ 勾选域名 →「申请」→ 开启「强制 HTTPS」。
4. 宝塔「安全」里确认 **80、443 端口已放行**（腾讯云控制台「防火墙」也要放行 80/443）。

访问 `https://51congming.com` 应能看到数谜网站。

> 不用在防火墙开 4000 端口——对外只走 80/443，经宝塔反代进 4000，更安全。

---

## 七、第 5 步：配置 Gitee 自动部署（核心）

目的：你/AI 每次 `git push` 后，网站自动更新，无需手动登服务器。

### 7.1 设一个部署令牌（密码）
在服务器 `puzzle/` 目录：
```bash
openssl rand -hex 24 > site/deploy.secret
cat site/deploy.secret      # 复制这串字符
```
（这个文件已被 `.gitignore` 排除，不会进仓库，安全。也可以改在宝塔 Node 项目环境变量里设 `DEPLOY_TOKEN=同上`。）

### 7.2 在 Gitee 加 WebHook
1. 打开 `https://gitee.com/chx924/puzzle` →「管理」→「WebHooks」→「添加」。
2. 填写：
   - **URL**：`https://51congming.com/api/deploy`
     （备案没好之前先用 `http://服务器公网IP:4000/api/deploy` 测试）
   - **密码**：粘贴 7.1 那串字符
   - **事件**：勾选「Push 事件」
   - **激活**：勾选
3. 保存后点「测试」，返回 `ok:true` 即成功。

> 此后：本机 `git push` → Gitee 通知服务器 `/api/deploy` → 服务器 `git pull` 拉新代码 → 若改了后端则 PM2 自动重启。
> 纯前端改动（HTML/JS/CSS）拉完即时生效，无需重启。

---

## 八、第 6 步：日常「AI 改 → 线上更新」流程

以后要改网站内容，流程固定为：

1. 你告诉 AI 要改什么（文字 / 样式 / 新增广告位等）。
2. AI 改本地文件，并在本机执行：
   ```bash
   git add -A
   git commit -m "改了XXX"
   git push
   ```
3. 几秒后 Gitee WebHook 触发，服务器自动拉取更新。
4. 你刷新 `https://51congming.com`（Ctrl+F5 强刷一次清缓存）即看到新内容。

**你完全不用碰服务器命令。** 只有一种例外：若 AI 改了 `server.js` 后端逻辑且 WebHook 重启失败，才需你进宝塔点一下「重启」——这种情况极少。

---

## 九、第 7 步（后续）：加百青藤广告位

代码里已预留广告位容器（`.ad-slot`），后续接入百度百青藤时：
1. 百青藤后台创建广告位，拿到「广告位代码 / 联盟 JS」。
2. 把脚本放进对应 `.ad-slot` 所在页面，或告诉我具体位置，我来嵌入。
3. `git push` → 自动上线。

---

## 十、常见问题

| 现象 | 排查 |
|---|---|
| 访问域名打不开 | 宝塔站点是否建好、反代目标 `127.0.0.1:4000`、`pm2 status` 是否 online、服务器防火墙 80/443 是否放行 |
| 改了内容没生效 | 浏览器强刷 Ctrl+F5；确认 Gitee WebHook 测试返回 ok；`pm2 logs shumi` 看有无报错 |
| WebHook 测试报错 403 | 密码填错，或服务器 `site/deploy.secret` / `DEPLOY_TOKEN` 不一致 |
| `git pull` 失败 | 服务器端别手动改文件；部署公钥权限是否勾选「允许推送」 |
| 备案前想测试 | 直接用 `http://服务器公网IP:4000`，等备案通过再绑域名+HTTPS |

---

## 附：本仓库与部署相关的文件

| 文件 | 作用 |
|---|---|
| `site/server.js` | 网站后端，含 `/api/deploy` 自动部署接口 |
| `ecosystem.config.js` | PM2 启动配置（进程名 `shumi`，端口 4000） |
| `update.sh` | 手动更新脚本（拉代码+重启） |
| `site/deploy.secret` | 部署令牌（本地生成，不入库） |
| `.gitignore` | 已排除 `site/data/`（线上成绩不丢失）与 `site/deploy.secret` |

---

## 十一、切换到 GitHub 自动部署（2026-12-14 起）

代码主仓库改为 GitHub `chx524924/shumi-sudoku`，Gitee 保留为备用。`/api/deploy` 已同时支持 GitHub 签名校验（只部署 `main` 分支）与旧 Gitee 令牌。

### 11.1 服务器切换拉取来源（宝塔终端执行一次）
```bash
cd /www/wwwroot/puzzle
git remote -v
git remote rename origin gitee
git remote add origin https://github.com/chx524924/shumi-sudoku.git
git fetch origin
git branch --set-upstream-to=origin/main main
git pull --ff-only
pm2 restart shumi
cat site/deploy.secret   # 复制这串，下一步填 WebHook Secret；不要发给任何人
```
仓库目前公开，服务器 HTTPS 拉取无需登录。改私有前需先给服务器配 GitHub 只读部署公钥，另行操作，不要直接改私有。

### 11.2 在 GitHub 加 WebHook
1. 打开仓库 → Settings → Webhooks → Add webhook。
2. 填写：
   - **Payload URL**：`https://51congming.com/api/deploy`
   - **Content type**：`application/json`
   - **Secret**：粘贴 11.1 里 `site/deploy.secret` 的内容
   - **事件**：Just the push event
   - **Active**：勾选
3. 保存后 GitHub 会发 ping，Recent Deliveries 里返回 200 `{"ok":true,"ping":true}` 即通。

### 11.3 验证与回滚
- 验证：向 GitHub `main` 推一个小提交，几秒后线上应自动更新；`pm2 logs shumi` 能看到 `[deploy] GitHub main 推送校验通过`。
- 验证通过后停用 Gitee 的 WebHook，避免双触发。
- 回滚到 Gitee：服务器执行 `git remote rename origin github && git remote rename gitee origin && git pull --ff-only && pm2 restart shumi`，并重新启用 Gitee WebHook。
