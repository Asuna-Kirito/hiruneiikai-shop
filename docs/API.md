# 接口清单

- 请求和响应都是 JSON（上传除外）。金额单位是**分**，时间是 Unix 毫秒，日期是北京时间 `YYYY-MM-DD`。
- 错误统一为 `{"error":{"code":"PRICE_CHANGED","message":"给人看的中文","...":"附加字段"}}`。被限流时带 `retryAfter`（秒）和 `Retry-After` 头。

## 访客

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/site` | 站点内容、规则、关注链接。群号和答案不在里面 |
| GET | `/api/catalog` | `{events, products}`。商品的 `at` 是 `{展会ID: {规格ID: 剩余，null 不限}}`，`links` 是网购链接 |
| GET | `/api/sync?lang=&c=&s=` | 核对有没有变。`c` `s` 是页面里 `tag` 的两个版本号，只返回变了的 `catalog`、`site`、`tr` |
| GET | `/api/posts/:id?lang=` | 一篇公告的正文、更新记录 `log` 和译文 `{post, tr}`。目录在 `/api/site` 的公告板块里 |
| GET | `/api/pages/:id?lang=` | 一张说明页的正文 `{body}`，例如隐私政策 |
| GET | `/api/tr/:lang` | 站点内容的译文 `{中文原文: 译文}`，`lang` 为 `zh-TW` `en` `ja` |
| GET | `/api/products/:id` | 单个商品，下架的也返回（`off: true`） |
| GET | `/api/stream` | SSE：`catalog` 商品或展会有改动 / `stock` `{"展会ID:规格ID": 剩余}` / `site` / `order` `{keys}` |
| POST | `/api/quote` | `{eventId, items}` 按最新价试算；改单时传 `{orderNo, pickupCode, items}`。带 `code` 就按优惠码试算，返回里多一个 `coupon`：`state` 是 ok 用上了、short 不够格、other 自动优惠更便宜、bad 用不了 |
| POST | `/api/coupon` | `{code, eventId}` 优惠码能不能用、便宜多少 |
| POST | `/api/orders` | 下单，见下 |
| POST | `/api/orders/recover` | `{idempotencyKey}`，提交后没收到回应时核对 |
| POST | `/api/orders/lookup` | `{orderNo}` |
| PUT | `/api/orders/:orderNo` | 改单：`{pickupCode, version, items, customerLabel, email?}`，不能换展会 |
| POST | `/api/orders/:orderNo/cancel` | `{pickupCode}` |
| POST | `/api/orders/find` | `{orderNo?, email?}` 至少一个。两个都填会核对，对不上返回 `ORDER_NOT_FOUND`。返回 `kind`：`order` 直接给订单；`code` 已发验证码；`hints` 没开邮箱服务，只给线索 |
| POST | `/api/orders/find/code` | `{email, code}` → `{orders}` |
| POST | `/api/orders/find/pickup` | `{email, pickupCode}` → `{order}` |
| POST | `/api/follow/qq` | `{answer}`，答对返回 `{no, url, qr}` |
| POST | `/api/feedback` | `{kind: bug/idea/other, body, contact?, page?, errors?}` |
| POST | `/api/oops` `{text, page}` | 页面脚本报错，记进异常。同一来源每小时 20 条 |
| | 维护期间，除 `/healthz` 外的访客接口都返回 `503 MAINTENANCE` | |
| GET | `/healthz` | `{ok, code, maint, checks:{db, disk, mail}}`。正常、维护中 200；`db_write`、`db_corrupt`、`disk_low` 503，另带 `reason`。不缓存，每分钟 60 次以内不计入限流 |

```json
POST /api/orders        请求头 X-Visitor-Id：浏览器生成的随机 ID（可选）。email 选填
{
  "eventId": 1,
  "idempotencyKey": "9f1c2ab04d5e6f708192a3b4c5d6e7f8",
  "email": "",
  "boothKey": "",
  "items": [{ "skuId": 1, "qty": 2, "price": 1500 }]
}
```

`201` 新订单，`200` 重复提交时返回原订单。`409 PRICE_CHANGED` 带 `changes` 和 `total`，`409 ITEM_UNAVAILABLE` 带 `problems`（`OFF_SHELF` / `OUT_OF_STOCK` / `LIMIT`），`409 EVENT_CLOSED`，`403 NOT_ACCEPTING`，`403 BOOTH_ONLY`，`429 TOO_MANY_PENDING`。

## 后台

用 `sid` Cookie 登录，没登录返回 `401`，权限不够返回 `403 FORBIDDEN`，还没改初始密码返回 `403 MUST_CHANGE_PASSWORD`。没标的都是管理员以上；取消、拿掉缺货、导出、数据、`events/:id/goods`、`events/:id/accepting` 场次负责人也能用。

保存商品、展会、`site`、`follow`、`rules`、`tr` 时可以带 `seen`（打开编辑时的 `updatedAt`，或 `settings` 里 `seen` 的对应值）。这期间别人改过就返回 `409 EDIT_CONFLICT`，带 `who`、`at`；去掉 `seen` 再发就是强制覆盖。

| 方法 | 路径 | 权限 |
|---|---|---|
| POST | `/api/admin/login` `/forgot` `/reset` `/reset/check`，`/reset/email` `{token, email}` 给找回邮箱发验证码；`/reset` 可以带 `email` `code` 顺手绑上 | 不用登录 |
| POST | `/api/admin/logout` | 取货员 |
| GET PUT | `/api/admin/me`，PUT `/me/password` `/me/email`，POST `/me/email/code` `/me/kick` | 取货员 |
| | 取货员和场次负责人（`lead`）只返回、只能操作自己的展会，别场一律 `404`。`orders` 每笔带 `log`：`{at, who, action, detail}` | |
| GET | `/api/admin/orders?q=&status=&event=&product=&from=&to=&sort=&page=` | 取货员（只返回自己的展会） |
| POST | `/api/admin/orders/:id/pickup` `{version, at?}`，`/undo-pickup`。`at` 是断网时记下的取货时间。已经不是待取状态时，错误里带 `now` | 取货员 |
| GET | `/api/admin/orders/pending` 全部待取，给断网取货用，不含邮箱 | 取货员 |
| GET | `/api/admin/events`、`/api/admin/stream` | 取货员 |
| PUT | `/api/admin/bans/conf` `{scan, other, lists}` 自动封多久（分钟）、要不要参考公开名单 | 管理员 |
| GET | `/api/admin/events/:id/code` 摊位码要用的钥匙和海报排版 | 场次负责人，限自己那几场 |
| GET | `/api/admin/booth/:event` 这场在卖的规格和库存 | 取货员，限自己那几场 |
| POST | `/api/admin/booth` `{eventId, items, pay, idempotencyKey, total?, late?, at?}` 现场开单。`pay`：wechat、alipay、cash、other。`late` 是断网时开的、后来补交 | 取货员；改 `total` 要负责人 |
| GET | `/api/diag` | 只读钥匙，放在请求头 `Authorization: Bearer 钥匙`。返回一页纯文字的诊断报告 |
| GET | `/api/admin/diag`；POST、DELETE `/api/admin/diag/key` | 超级管理员。看报告；生成、作废钥匙 |
| GET POST DELETE | `/api/admin/push`，POST `/api/admin/push/test` | 取货员。这台设备的息屏提醒 |
| POST | `/api/admin/orders/:id/cancel` `{note?}`，`/orders/bulk-cancel` `{ids, note?}` | |
| POST | `/api/admin/orders/:id/remove-item` `{skuId, note, soldOut, version}`，拿掉一件；拿光等于取消 | |
| GET PUT | `/api/admin/tr` 内容译文 `{en: {原文: 译文}, ja, zh-TW}` | |
| GET | `/api/admin/orders.csv`、`/stats?from=&to=&event=`、`/system` | |
| GET POST | `/api/admin/products`，PUT DELETE `/products/:id`，PATCH `/products/:id/status`，PUT `/products/order`，POST `/products/drafts` | |
| POST | `/api/admin/events`，PUT DELETE `/events/:id`，GET PUT `/events/:id/goods`，POST `/events/:id/copy`，PUT `/events/:id/accepting` | |
| GET | `/api/admin/update`，POST `/update/check` 看新版、POST `/update` `{password}` 开始更新 | 只有超级管理员。网站只放标记，由系统服务跑 `deploy/web-update.sh` |
| GET | `/api/admin/settings`，PUT `/site` `/accepting` `/follow` `/rules` `/poster` | `/poster` 是摊位海报的背景和位置，横版 `wide`、竖版 `tall` 分开 |
| POST | `/api/admin/upload`，`/upload/:name/thumb?size=s`（或 `xs`），GET `/media?folder=&q=&before=`（`folder` 0 是没分类的，不写是全部；`before` 是上一页最后一张的 `时间_名字`），PATCH `/media/:name` `{original}`，DELETE `/media/:name`，POST `/media/move` `{names, folder}`。上传时 `?folder=` 直接放进文件夹 | |
| GET POST | `/api/admin/folders` `{name, parent}`，PATCH DELETE `/folders/:id`。删文件夹时里面的东西挪到上一层 | |
| GET | `/api/admin/feedback?done=1`，PATCH DELETE `/feedback/:id`，POST `/feedback/:id/reply` `{body, mail?, done?}` 发回信，对方没留邮箱时用 `mail` 指定。没开邮箱服务返回 `409 MAIL_OFF` | |
| POST | `/api/admin/products/bulk` `{ids, do, …}` | 一次改一批，全成或全不成。`do` 是 `status` `category` `online` `limit` `join` `leave` `price` `offAt` `delete` |
| GET | `/api/admin/users/:id/devices`，POST `/users/:id/kick`，PATCH `/users/:id` `{disabled}` | 登录着的设备、让人下线、停用 |
| POST | `/api/admin/users/bulk` `{ids, do, value}` | 一次改几个人。`do` 是 `team` `events` `expires` `disabled` `kick` |
| POST | `/api/admin/me/password/code` | 忘了现在的密码：往自己绑定的邮箱发验证码，再用 `PUT /me/password` `{code, password}` 改。所有人都能用 |
| GET POST | `/api/admin/users`，PUT DELETE `/users/:id`，POST `/users/:id/link` | 超级管理员 |
| POST | `/api/admin/orders/archive` `{ids, on}` 或 `{all: true, event?}` | 场次负责人 |
| POST | `/api/admin/orders/delete` `{ids}`，待取的返回 `409 STILL_PENDING` | |
| GET | `/api/admin/sold-out`，PUT `/events/:id/sold-out` `{skuId, on}` | 场次负责人 |
| GET POST | `/api/admin/posts`，GET PUT PATCH DELETE `/posts/:id` | `eventId` 是对应的展会，一场只有一条，已经有了返回 `409 EVENT_HAS_POST`。`state` 是进度标签：空、`soon` `on` `done` `changed` `delayed` `off`。`flash` 是不是快讯。PATCH 能单独改 `status` `pin` `state` `flash` |
| POST | `/api/admin/posts/:id/log` `{text, state?}`，DELETE `/posts/:id/log/:at` | 加一条、删一条更新 |
| GET PUT | `/api/admin/templates` `{templates}` | |
| PUT | `/api/admin/maintenance` `{on, text?}` | 超级管理员 |
| PUT | `/api/admin/image-options` `{keep}` | |
| PATCH | `/api/admin/tr` 只改几条；GET POST `/tr/auto` 自动翻译的进度、开始 | |
| POST | `/api/admin/users/:id/password` 重置成随机密码，只返回这一次 | |
| GET | `/api/admin/books?day=&event=` 一天的账，不写日期是前一天；`/books/shows` 每场总账；`/books.docx?day=&event=` 详细报告，`/books.xlsx?from=&to=` 表格 | 超级管理员 |
| GET PUT | `/api/admin/costs` 每款的成本 `{items: [{skuId, unit, ship, extras: [{name, amount}]}]}`，`unit` 为 null 是没填 | 超级管理员 |
| GET POST | `/api/admin/spends`，DELETE `/spends/:id` 费用 `{name, amount, income, event, from, to, note}`，平摊到 from 到 to 的每天 | 超级管理员 |
| GET POST | `/api/admin/post-templates`，PUT DELETE `/post-templates/:id` 公告模板 | |
| POST | `/api/admin/orders/:id/forget-mail` 删掉这笔订单的邮箱 | |
| GET | `/api/admin/audit?before=&who=` 操作记录，一次 10 条；`/audit.xlsx?who=` 导出三个月 | 超级管理员 |
| GET | `/api/admin/faults?before=` 异常，一次 10 条 | |
| GET PUT POST | `/api/admin/backup` 看列表、改 `{every, keep, at, dow, dom}`（几天一次、留几份、几点、星期几、几号）、马上备份；DELETE `/backup/:name` | 超级管理员 |
| GET | `/api/admin/export?name=` 全部数据打成 tar.gz，边打包边下载。不写 `name` 是现在的数据 | 超级管理员 |
| POST PUT GET DELETE | `/api/admin/restore` 导入：POST `{id, size}` 开始，PUT `?at=` 一块块传（最大 4MB，返回 `{have}`），GET 看进度 | 超级管理员 |
| POST | `/api/admin/restore/from` `{name}` 用某一份备份；`/restore/apply` `{password, undo?}` 换上 | 超级管理员 |
| GET PUT | `/api/admin/translator` | 超级管理员 |
| GET PUT | `/api/admin/mail`，POST `/mail/test`；GET `/audit` | 超级管理员 |

### 经营后台

都在 `/api/admin/erp/` 下面。不用先打开：第一次交会动货动钱的数，就从那一刻开始自动记。暂停自动记账时，这些接口返回 `409 ERP_PAUSED`，查看的照常。货还没数过又不够减时返回 `409 NOT_FILLED`。带 `k` 的是防重号，同一个 `k` 交几次只算一次。金额单位是分。

| 方法 | 路径 | 谁能用 |
|---|---|---|
| GET | `me` 我是谁、开始记了没有、是不是暂停着 | 取货员 |
| GET | `onsite` 自己那几场现在的情况（给网站后台的订单页用） | 场次负责人 |
| GET | `field/:event` 这场每款剩几件；负责人以上多一份收款 `till` | 取货员 |
| POST DELETE | `field/:event/gift` `{k, at?, lines: [{sku, qty}]}` 送出、撤回 | 取货员 |
| GET PUT | `field/:event/count` 数好的件数交给负责人 | 取货员 |
| POST | `field/:event/float` 备用零钱；`/paid` 从现金盒付；`/preview` 先算差多少；`/close` 收摊，差得多又没带 `sure` 返回 `409 NEED_CHOICE`；`field/close/:id/undo` 撤销 | 场次负责人 |
| GET POST | `pack/:event` 装箱清单、出发；PUT `pack/:event/check/:id` 打勾 | 看和打勾取货员，出发负责人 |
| GET | `home` 总览；`templates` 模板 | 场次负责人 |
| GET POST DELETE | `after` 售后，GET `after/:kind/:id` 看那一单还能退多少 | 场次负责人，只有自己那场 |
| GET | `stock?q=&place=&kind=` 库存，`items/:id` 一件货的来去，`places` `docs` `projects` `buys` `people` `calendar` `shop` `search` `status` | 管理员，成本和金额只给超级管理员 |
| POST PUT | `items` `places` `projects` `todos`，`docs/:kind`（in move out count sale）；DELETE `docs/:id` 作废 | 管理员；带金额的只有超级管理员 |
| POST | `buys/:id/receive` 到货 `{k, lines: [{i, good, bad, over}]}`；`projects/:id/publish` 变成商品 | 管理员 |
| POST | `import?kind=order或bill&channel=` 传表格，返回列名；`import/:id` `{cols, dry?}` 导入；DELETE `shop/batches/:id` 整批撤回；PUT `shop/maps/:id` 对应商品；`shop/ship` 发货 | 管理员；账单只有超级管理员 |
| GET POST DELETE | `files` 不公开的文件，`files/:id` 看 | 管理员只有设计稿、打样照 |
| GET POST PUT | `accounts` `ledger` `transfer` `dues` `dues/:id/pay` `spends` `budgets` `bills` `payout` `terms` `terms/:id/draft` `terms/:id/sheet` `sheets/:id`，`ops/:id/undo` 撤销转账付款这类 | 超级管理员 |
| GET | `report?from=&to=&by=day,month,year,event,project,channel`，`report/items`，`report.xlsx`；PUT `lock` `{month}` 锁账 | 超级管理员 |
| GET POST DELETE | `begin` 期初数 `{k, lines: [{item, seen, base, cost?, place?}], accounts: [{id, real, base}], dues}`，`begin/now` 什么都不填先开始，`begin/:id` 撤掉那一次 | 超级管理员 |
| GET | `remind` 铃铛里的提醒，金额只给超级管理员 | 管理员 |
| GET PUT | `paper` 哪些没票、标「不用票」 | 超级管理员 |
| GET PUT POST | `conf` 暂停和参数，`open` 一次填完的老办法，`check` 对账，`database`，`keys`，`far` 异地备份（`far/run` `far/try` `far/list` `far/code` `far/restore` `far/pull.ps1`） | 超级管理员 |

现场忙时开单走原来的 `POST /api/admin/booth`，多带 `quick: true, late: true`，`pay` 可以空着。

**给 AI 用的只读接口**：`GET /api/ai/stock`、`items`、`days?from=&to=`、`months`，请求头带 `Authorization: Bearer 钥匙`。钥匙在经营后台生成，只显示一次。没有写的接口，也没有顾客信息。

保存展会：`days` 是和整场不一样的那几天 `[{date, booth, place, hours}]`，空着的字段和整场一样，不传表示不改。`tell` 为 `true` 时，日期、摊位、时间的变动会记进这场的公告。

保存商品：规格的 `image` 是这个规格的图，不传表示不改。`status` 为 `off` 时可以带 `onAt`（毫秒），到点自动上架。`events` 是在卖的展会 ID 列表，不传表示不改；规格的 `stock` 是 `{展会ID: 数量或 null}`，没写到的展会保持原样，避免把刚卖掉的数量写回去。

```json
PUT /api/admin/products/3
{
  "name": "亚克力立牌", "category": "周边", "description": "", "images": ["/uploads/….webp"], "status": "on", "limit": 0, "sort": 5,
  "events": [1, 2],
  "links": { "taobao": "https://m.tb.cn/…", "pdd": "", "booth": "", "amazon": "" },
  "skus": [{ "id": 7, "specName": "A 款", "price": 3800, "stock": { "1": 20, "2": null } }]
}
```
