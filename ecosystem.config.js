// PM2 进程管理配置 —— 在服务器上用 `pm2 start ecosystem.config.js` 启动数谜站
module.exports = {
  apps: [{
    name: 'shumi',            // 进程名（自动部署接口靠这个名字重启）
    cwd: './site',            // 工作目录
    script: 'server.js',      // 入口
    instances: 1,             // 单实例即可（零依赖、单端口）
    autorestart: true,        // 崩溃自动拉起
    watch: false,             // 不自动监听文件变化（部署用 git pull + 重启）
    max_memory_restart: '400M',
    env: {
      PORT: 4000,             // 监听端口（宝塔反代会指向它）
      NODE_ENV: 'production',
      // 自动部署令牌：二选一
      //   1) 直接写在这里（不入库，注意 .gitignore 已排除本文件的私密信息请改用 deploy.secret）
      //   2) 写到 site/deploy.secret 文件，或宝塔「Node项目 > 环境变量」里设 DEPLOY_TOKEN
      // DEPLOY_TOKEN: '请改成你自己的随机长字符串'
    }
  }]
};
