# SteamSB

SteamSB 是一个面向 `steamsb.com` 的 Steam 便民工具站。项目采用零依赖 Node.js 后端和静态前端，适合直接上传到 Ubuntu 云服务器运行。

## 已实现功能

- Steam 商店游戏搜索：支持游戏名和 AppID。
- 折扣/免费筛选：展示价格、折扣、平台和商店入口。
- AppID 数据聚合：当前在线人数、评价概览、热门成就、最近新闻。
- SteamID 转换：支持 SteamID64、Steam2、Steam3、个人主页链接。
- 自定义 ID 解析：配置 `STEAM_WEB_API_KEY` 后可解析 `/id/name` 并展示公开资料摘要。
- 内存缓存：减少 Steam 上游请求压力，无需数据库。

## 本地运行

```bash
cp .env.example .env
node server.mjs
```

访问 `http://localhost:3000`。

要求 Node.js 18 或更高版本。

## Ubuntu 服务器部署

1. 上传项目到服务器，例如 `/var/www/steamsb`。

```bash
cd /var/www/steamsb
cp .env.example .env
```

2. 编辑 `.env`。

```bash
PORT=3000
HOST=127.0.0.1
SITE_ORIGIN=https://steamsb.com
STEAM_WEB_API_KEY=
```

3. 启动测试。

```bash
node server.mjs
```

4. 建议用 systemd 常驻运行，可参考 `deploy/steamsb.service.example`。

5. 建议用 Nginx 反向代理域名，可参考 `deploy/nginx-steamsb.conf.example`。

## 后续用 Git 更新

首次部署可以在服务器执行：

```bash
cd /www/wwwroot
git clone https://github.com/你的用户名/你的仓库名.git steamsb.com
cd steamsb.com
cp .env.example .env
node server.mjs
```

之后更新项目：

```bash
cd /www/wwwroot/steamsb.com
git pull
systemctl restart steamsb
```

如果暂时没有配置 systemd，则重启正在运行的 `node server.mjs` 进程。

## Steam Web API Key

Steam 自定义 ID 解析和公开个人资料摘要需要 Web API Key。获取地址：

https://steamcommunity.com/dev/apikey

不配置 API Key 时，游戏搜索、折扣、AppID 详情、SteamID 数字格式转换仍可正常使用。

## 设计原则

- KISS：无构建流程、无数据库、无第三方依赖。
- YAGNI：只实现实用查询工具，不预留未使用的会员、后台、支付等模块。
- DRY：Steam 请求、缓存、价格和 ID 规范化集中处理。
- SOLID：服务端按路由、数据获取、规范化、静态资源职责拆分。
