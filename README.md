# SteamSB

SteamSB 是面向 `steamsb.com` 的 Steam 便民工具站。第二版改为静态 HTML 页面 + PHP 接口，不需要 Node.js 常驻进程，普通 Nginx/PHP 站点即可访问。

## 已实现功能

- Steam 游戏搜索：支持游戏名和 AppID。
- 折扣/免费筛选：展示价格、折扣、平台和封面。
- 游戏详情：封面点击后由服务器请求 Steam，再把详情返回给用户。
- AppID 数据聚合：当前在线人数、好评率、史低价格、截图和视频媒体。
- 新史低列表：从 Steam 促销搜索中获取高折扣游戏，按 5 页展示，每页 20 个。
- Epic 喜加一：通过 Epic 官方公开限免接口获取当前限免游戏。
- 价格历史：记录本站访问后的价格变化，用于展示可用的史低价格。
- 可选外部历史低价：配置 `ITAD_API_KEY` 后，优先使用 IsThereAnyDeal 历史低价数据。
- 图片代理：Steam 封面图通过服务器白名单代理返回，减少用户直连 Steam CDN 的失败概率。

## 第二版变化

- 移除 Node.js 运行依赖。
- 移除 SteamID 转换器。
- 根目录新增 `index.html`、`styles.css`、`app.js`，域名可直接访问。
- 新增 `api.php`，所有 Steam 数据请求由服务器完成。
- 新增 `data/price-history/`，用于记录本地价格历史。

## 服务器要求

- Nginx 或 Apache。
- PHP 7.4 或更高版本。
- PHP cURL 扩展。
- `data/price-history/` 需要 PHP 运行用户可写。

宝塔面板站点请选择 PHP 版本，不要使用纯静态站点。

## Ubuntu / 宝塔部署

首次部署：

```bash
cd /www/wwwroot
git clone https://github.com/WKSXS/steamsb.git steamsb.com
cd steamsb.com
cp .env.example .env
mkdir -p data/price-history
chown -R www:www data
```

如果你的 PHP 运行用户不是 `www`，请改成实际用户。

宝塔面板中：

- 网站目录指向 `/www/wwwroot/steamsb.com`
- 默认文档包含 `index.html`
- PHP 版本选择 7.4/8.x

Nginx 可参考：

```nginx
server {
    listen 80;
    server_name steamsb.com www.steamsb.com;
    root /www/wwwroot/steamsb.com;
    index index.html index.php;

    location / {
        try_files $uri $uri/ /index.html;
    }

    location ~ \.php$ {
        include fastcgi_params;
        fastcgi_param SCRIPT_FILENAME $document_root$fastcgi_script_name;
        fastcgi_pass unix:/tmp/php-cgi-80.sock;
    }

    location ^~ /data/ {
        deny all;
    }
}
```

宝塔不同 PHP 版本的 `fastcgi_pass` 路径可能不同，通常面板会自动生成 PHP 配置。

## 后续更新

```bash
cd /www/wwwroot/steamsb.com
git pull
chown -R www:www data
```

第二版不需要 `node server.mjs`，也不需要 `systemctl restart steamsb`。

## 故障排查

如果页面没有任何 Steam 数据，优先检查接口：

```bash
cd /www/wwwroot/steamsb.com
php -l api.php
curl -i "https://steamsb.com/api.php?action=health"
curl -i "https://steamsb.com/api.php?action=diagnose"
```

重点看：

- `phpVersion` 是否为 7.4 或更高。
- `curlLoaded` 是否为 `true`。
- `dataWritable` 是否为 `true`。
- `upstream.steamStoreSearch.ok` 是否为 `true`。

如果 `curlLoaded=false`，需要安装或启用 PHP cURL。宝塔面板可在 PHP 管理里安装 `curl` 扩展。

如果 Steam 上游检测失败，说明服务器本身无法访问 Steam 接口。需要更换可访问 Steam 的服务器网络，或给服务器配置可访问 Steam 的代理出口。

## 可选历史低价数据

`.env` 中可以填写：

```env
SITE_ORIGIN=https://steamsb.com
DEBUG=0
ITAD_API_KEY=
```

不填写 `ITAD_API_KEY` 时，历史低价来自本站本地记录：每次用户查看游戏详情时，如果价格发生变化，会写入 `data/price-history/{appid}.json`。首次上线时只有当前价格，后续会逐步积累可用于判断史低的本地价格记录。

## 设计原则

- KISS：静态页面 + 单个 PHP 接口，无构建流程。
- YAGNI：移除账号工具和 Node 常驻进程，只保留当前明确需要的查询能力。
- DRY：Steam 请求、价格规范化、图片代理和历史记录集中在 `api.php`。
- SOLID：前端只负责展示与交互，服务器接口负责外部请求与数据整理。
