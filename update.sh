#!/usr/bin/env bash
# 手动更新脚本（在服务器上运行）：拉取 GitHub 最新代码并重启服务
# 用法：  bash update.sh
set -e
cd "$(dirname "$0")"          # 切到仓库根目录
echo "==> 拉取 GitHub 最新代码"
git pull --ff-only
echo "==> 重启服务 (PM2)"
if command -v pm2 >/dev/null 2>&1; then
  pm2 restart shumi || pm2 restart all
else
  echo "⚠️ 未检测到 PM2，请在宝塔面板手动重启 Node 服务"
fi
echo "==> 更新完成 ✅"
