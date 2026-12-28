# 部署方案

价格和规则查于 2026-12-28，下单前以官网为准。标“推算”的数字是按带宽算的，没有在真服务器上压过。

## 结论

| | 低成本、够快（先用这套） | 扛大流量 |
|---|---|---|
| 主站 | 香港轻量服务器 2 核 2G，约 38 元/月 | 香港 4 核 8G，CN2 GIA 或三网优化线路，带宽 100 Mbps 起 |
| 图片、动画库、字体 | 单独一个域名，走 EdgeOne 免费版（国内节点） | 同左，换成 EdgeOne 基础版（399 元/月，含 500 GB） |
| 网页和下单接口 | 直连服务器 | 平时直连；被攻击时把主域名切进 Cloudflare |
| 每月 | 约 40 到 70 元，域名另算 | 约 600 元起，主要看服务器线路 |
| 画质、动画 | 不变 | 不变 |

两套用的是**同一个安装包、同一种结构**。先上第一套，不够了换大服务器、升 CDN 套餐，网站不用改。

## 为什么这样分

打开一次网站要下载的东西，实测（不含你上传的商品图）：

| | 必须从主站拿 | 可以走 CDN | 再次打开 |
|---|---|---|---|
| 手机打开主页 | 62 KB | 285 KB | 约 1 KB |
| 电脑打开主页 | 62 KB | 377 KB | 约 1 KB |
| 打开商店 | 65 KB | 85 到 131 KB，另加商品图 | 约 1 KB |

- 大的都是图片、字体、动画库，内容固定，放 CDN 最合适，八成流量不再占服务器带宽。
- 小的是网页、价格、库存、下单，必须实时，直连最快。套一层 CDN 反而多绕一圈。
- CDN 挂了，图片会自动改从主站取，网站照常能用。

**能撑多少人（推算）**：30 Mbps 每秒能传约 3.7 MB。

| | 每秒新访客 | 每分钟 |
|---|---|---|
| 全走服务器 | 约 8 人 | 约 500 人 |
| 图片走 CDN | 约 60 人 | 约 3600 人 |

程序本身不是瓶颈：在开发用的电脑上，单机每秒能出约 7700 个页面。先到顶的永远是带宽。

## 第一步：域名

1. 买一个域名，实名认证。下面用 `a.com` 代替。
2. 解析放在 DNSPod 或阿里云 DNS，加三条 A 记录，都指向服务器 IP：`@`、`www`、`img`。
3. 域名有备案，才能用国内的 CDN 节点。

**备案要留意**：域名长期不指向境内的服务商，备案可能被取消接入甚至注销。主站放香港之前，先问一下给你办备案的那家：“主站在境外，只有图片域名用你们的国内 CDN，备案能不能保留？”备案没了，国内 CDN 节点也就用不了。

## 第二步：服务器

- **系统**：Debian 12 或 Ubuntu 22.04 / 24.04，64 位，干净的，不要装宝塔。
- **地区**：香港，免备案就能开，大陆、台湾、日本都不慢。
- **线路**：比配置重要。晚上 8 点到 11 点，用移动、联通、电信各测一次再决定买不买长期。
- **安全组**：放行 22、80、443。

如果顾客几乎都在大陆，域名又有备案，主站直接放**大陆的轻量服务器**会更快，也没有上面的备案问题；代价是必须先完成接入备案，海外访客会慢一些。

## 第三步：安装

把 `shop.tar.gz` 传上去，运行：

```bash
mkdir shop && tar -xzf shop.tar.gz -C shop && cd shop
sudo bash deploy.sh --domain a.com --www --img img.a.com --email 你的邮箱
```

安装包有两个：`shop.tar.gz` 是空的，正式上线用；`shop-demo.tar.gz` 第一次安装时会放入示例商品、展会、订单和公告，看效果用。更新时用哪个都一样，不会动数据。

它会装好 Node.js 26（低于 26.15.1 会自动升级，补上已知漏洞）、Nginx、HTTPS 证书、开机自启、崩溃自动拉起、每日备份、BBR 加速。最后打印后台地址和密码，密码只显示一次。

- 证书没下来：多半是解析还没生效，或安全组没放行 80。等几分钟，再运行同一条命令。
- 更新网站：传新包，再运行同一条命令。数据保留，新版起不来会自动退回旧版。

**一定要先这样直连装好、确认网站正常，再做第四步。** 顺序反了证书可能申请不下来。

装好后是空的，没有示例商品。先进后台改密码，再建展会、加商品。

### 以后更新网站，数据会不会没

不会。代码和数据是分开的：

| 在服务器上 | 内容 | 更新时 |
|---|---|---|
| `/opt/shop/data` | 数据库、上传的图片 | **不动** |
| `/opt/shop/.env` | 密码、端口 | **不动** |
| `/opt/shop/backups` | 每日备份 | 更新前自动多备一份 |
| 其余（`src` `public` `private` `build` 等） | 代码 | 整个换成新的 |

更新就两步：本机 `npm run pack` 打包，传上去再运行一次第三步那条命令。后台传的商品、图片、订单全都在。

- **GitHub** 用来存代码和历史，不放数据。别在服务器上 `git pull` 到 `/opt/shop`：仓库里没有打包好的前端，也没有自动退回。
- **Docker** 可以用，见下面，但没有必要：网站只有一个程序，没有要装的依赖。
- 本机的 `data` 和服务器的 `data` 各是各的。上线后以服务器为准，**不要再拿本机的覆盖上去**。

### 一键清空，回到刚装好的样子

```bash
sudo bash /opt/shop/tools/clean.sh
```

会先问一遍，输入 `CLEAR` 才动手。商品、展会、订单、公告、图片、账号、设置全部清掉，域名和证书不动，最后给出新的初始密码。原来的数据挪到 `/opt/shop/cleared-时间`，后悔了按屏幕上的命令放回来。加 `--purge` 会连备份一起彻底删掉，找不回来。

### 用 Docker

和上面的脚本二选一，不要两个都装。

```bash
mkdir -p data backups && sudo chown 1000:1000 data backups
docker compose up -d --build
docker compose exec shop cat /data/.env
```

最后一条看初始密码。网站只开在本机 `127.0.0.1:3000`，前面自己配 Nginx 或 Caddy 加 HTTPS。

- **更新**：换上新代码，再运行 `docker compose up -d --build`。数据在 `data` 文件夹，不会动。
- **备份**：每天一份，在 `backups` 文件夹。
- **清空**：`docker compose down && sudo mv data data.old && mkdir data && sudo chown 1000:1000 data && docker compose up -d`。
- **从脚本安装的搬过来**：停掉原来的 `sudo systemctl disable --now shop shop-health.timer shop-backup.timer`，把 `/opt/shop/data` 里的文件复制到 `data`，再 `chown`、启动。登录还是用原来的账号密码；忘了的话，把 `ADMIN_PASSWORD=新密码` 写进 `data/.env` 再重启。

## 第四步：给图片域名套 CDN

只动 `img.a.com`，不要动 `a.com`。三选一：

| | 国内速度 | 费用 | 条件 |
|---|---|---|---|
| **A. 腾讯云 EdgeOne** | 最快，国内节点 | 免费版 0 元；个人版 29.9 元/月含 50 GB | 要备案；免费版限量内测，要在活动页领 |
| B. 阿里云 ESA | 最快，国内节点 | 基础版 9.9 元/月；免费版是否含国内节点说法不一，看控制台 | 要备案 |
| C. Cloudflare + 优选 IP | 中等，看优选结果 | 0 元，另要一个便宜域名 | 不用备案；要定期维护 |

我的选择是 A。领不到免费版就买个人版：按每人 1 MB 算，50 GB 够约 5 万人次。

### A. EdgeOne（B 的做法基本一样）

1. 添加站点 `a.com`，接入方式选 **CNAME 接入**，加速区域选包含中国大陆的。
2. 添加加速域名 `img.a.com`：源站填服务器 IP，回源协议 HTTPS、端口 443，**回源 Host 填 `img.a.com`**。
3. 缓存规则选“遵循源站”。网站已经给每个文件写好了缓存时间，不用再设。
4. 查询字符串保留，不要忽略。
5. 给 `img.a.com` 申请免费证书，打开 HTTP/2，有 HTTP/3 也打开。
6. **不要**开图片压缩、格式转换、JS 优化：图片已经压好，再压只会糊。
7. 在 DNS 里把 `img` 的 A 记录删掉，换成 EdgeOne 给的 CNAME。
8. 设一个用量封顶或告警，免得被人刷流量。

EdgeOne 免费版不承诺可用率，也不允许拿来做视频和大文件分发。这个网站全是小图，但正式大促建议用付费版。

### C. Cloudflare + 优选 IP

普通套餐用不到 Cloudflare 的国内节点（那是企业版另外订的），默认线路在国内时快时慢，所以才要“优选”：挑一个你这边连得最快的 Cloudflare IP 来用。

需要第二个便宜域名，下面用 `b.com` 代替。

1. `b.com` 加进 Cloudflare 免费版。`a.com` 的解析留在 DNSPod。
2. 在 `b.com` 里加 A 记录 `origin`，指向服务器 IP，打开小黄云。
3. SSL/TLS 模式选“完全（严格）”。
4. SSL/TLS → 自定义主机名：回退源填 `origin.b.com`，再添加自定义主机名 `img.a.com`，按提示去 DNSPod 加验证用的 TXT 记录，等状态变成有效。免费额度 100 个主机名，开通时可能要绑支付方式。
5. 在自己电脑上用 CloudflareSpeedTest（GitHub 上 XIU2 的项目）测速，记下最快的两三个 IP。
6. 在 `b.com` 里加 A 记录 `cdn`，填这些 IP，**小黄云关掉**。
7. DNSPod 里把 `img` 改成 CNAME：境内线路指向 `cdn.b.com`，默认线路指向 `origin.b.com`。TTL 设 600。
8. 一两周测一次，变慢了就换 `cdn` 里的 IP。

- 不要直接用别人公开的“优选域名”：对方一改，你的图就断，还可能报 1014 错误。
- 优选不是 Cloudflare 官方支持的用法，哪天失效也正常。所以只用在图片域名上，失效了网站会自动从主站取图。
- Cloudflare 的条款限制非企业用户大量分发视频和大文件，图片占比过高也可能被限制。

### 检查有没有生效

同一条命令运行两次，第二次应该看到命中（`HIT`）：

```bash
curl -sI https://img.a.com/img/scene/hoshino-2.webp | grep -i cache
```

再打开网站，按 F12 → 网络，大图的地址应该是 `img.a.com`。

## 第五步：扛大流量

按顺序做，前一步不够再做下一步：

1. **图片走 CDN**，就是第四步。效果最大，几乎不花钱。
2. **加带宽**：换 100 Mbps 以上的线路。推算每秒约 200 个新访客。
3. **加 CPU**：4 核以上。人多时主要是 Nginx 在忙，它会用上全部核心。
4. **换 CDN 付费版**：有可用率承诺，也不会被限速。

**同时在线**：每个正在看的页面会保持一条很细的长连接来推送库存，切到后台几秒就断开。默认配置下每个 CPU 核心约能保持 4000 条（推算）。连不上时页面自动改成每 20 秒问一次，不影响下单。

**多台服务器**：不需要。库存、取件码只有一份才不会超卖，数据库就在本机，单机最快也最稳。要防的是机器坏掉，看下面的“备份”。

### 被攻击时

平时不开，因为普通线路在国内会变慢。真被打了再切：

1. 主域名也按上面 C 的办法接进 Cloudflare（自定义主机名再加一个 `a.com`；根域名不能用 CNAME 的话，改用 `www.a.com`，或把整个域名的 DNS 搬到 Cloudflare 开小黄云）。
2. 服务器上运行 `sudo bash deploy.sh --cdn`。这样才能认出访客的真实 IP，**不运行的话，所有人会被当成同一个人限流**。
3. Cloudflare 里打开“Under Attack”模式。
4. 源站 IP 已经暴露，要让云服务商换一个新 IP，并在安全组里只放行 Cloudflare 的 IP 段。

主域名**不要**接 EdgeOne 或 ESA：部署脚本只会还原 Cloudflare 的访客 IP。图片域名不受影响。

## 已经做好的加速，不用再弄

- 文件打包压缩，带指纹永久缓存；第二次打开先出本机的，再后台更新。
- 首屏大图只下载一次，手机、电脑、慢网各有一档尺寸。
- 商品图三档，列表只下小图，点开放大才下大图。
- 真的网慢时自动关特效、换小图；网速正常的人看到的是完整效果。
- 服务器开 BBR，信号差、丢包时不会骤降。

不要再装缓存插件、Redis、MySQL，也不要开 CDN 的“自动优化”，只会变慢或出错。

## 把本机的内容搬上服务器

只在刚装好、服务器上还没有订单时做。本机只有示例内容的话，不用做这步，直接在服务器后台新建。

1. 本机后台删掉不要的商品，停掉网站，清掉示例，再备份：

```bash
node tools/demo.js --remove
npm run backup
```

2. 把 `backups` 里最新那个文件夹传到服务器，比如 `/root/mydata`。
3. 服务器上运行（会覆盖服务器上现有的数据）：

```bash
sudo systemctl stop shop
sudo mv /opt/shop/data /opt/shop/data.old
sudo cp -r /root/mydata /opt/shop/data
sudo chown -R shop:shop /opt/shop/data && sudo chmod 750 /opt/shop/data
sudo systemctl start shop
```

后台密码以服务器上的为准，不是本机那个。

## 备份

服务器每天自动备份到 `/opt/shop/backups`，留 14 份，但和网站在同一台机器上。开展前后，在自己电脑上拉一份：

```bash
scp -r root@服务器IP:/opt/shop/backups ./
```

机器坏了：新开一台，跑第三步，再用上面的办法把备份放进去，改一下解析。

## 上线前过一遍

- [ ] 后台“主页”里填了备案号，页脚看得到
- [ ] 初始密码改掉了
- [ ] iPhone、安卓、微信里各打开一次，从加购到出票走一遍
- [ ] 后台用手机点一次取货，再撤回
- [ ] 晚上 8 点到 11 点用三家手机网络各打开一次
- [ ] `sudo bash deploy.sh status` 显示正常
- [ ] 云服务商控制台里设了流量告警

## 出问题

| 现象 | 先看 |
|---|---|
| 打不开 | 安全组放行 80、443 了吗；`sudo bash deploy.sh status` |
| 502 | `sudo bash deploy.sh logs` |
| 图片慢或不显示 | 运行上面的检查命令；CDN 的回源 Host 是不是 `img.a.com` |
| 所有人都提示“太频繁” | 主域名套了 Cloudflare，但没运行 `deploy.sh --cdn` |
| 忘了密码 | `sudo bash deploy.sh password`，登录后会要求再改一次 |
| 要临时关站 | 后台菜单最下面「一键维护」 |

## 资料来源

- [EdgeOne 免费版说明](https://cloud.tencent.com/document/product/1552/118985)、[EdgeOne 套餐价格](https://cloud.tencent.com/document/product/1552/94158)
- [阿里云 ESA 套餐](https://help.aliyun.com/zh/edge-security-acceleration/esa/product-overview/package-function-comparison)
- [Cloudflare 自定义主机名额度](https://developers.cloudflare.com/cloudflare-for-platforms/cloudflare-for-saas/plans/)、[默认缓存规则](https://developers.cloudflare.com/cache/concepts/default-cache-behavior/)、[国内网络](https://developers.cloudflare.com/china-network/)、[CDN 条款](https://www.cloudflare.com/service-specific-terms-application-services/)
- [腾讯云：取消接入与备案](https://cloud.tencent.com/document/product/243/19143)
- 香港轻量服务器约 38 元/月来自[第三方对比](https://www.vpscompass.com/lighthouse-server-comparison/)，以官网购买页为准
