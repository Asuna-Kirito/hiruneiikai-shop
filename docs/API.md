# 接口清单

- 请求和响应都是 JSON（上传除外）。金额单位是**分**，时间是 Unix 毫秒。
- 错误统一为 `{"error":{"code":"PRICE_CHANGED","message":"给人看的中文","...":"附加字段"}}`。
- `/api/admin/*` 除登录外全部需要 `sid` Cookie，未登录返回 `401 UNAUTHORIZED`。

## 访客接口（无需登录）

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/site` | 主页内容 + 宣传模块；模块关闭时 `promo` 只有 `{"enabled":false}` |
| GET | `/api/catalog` | 上架商品（含全部规格），带 ETag |
| GET | `/api/products/:id` | 单个商品，已下架也返回（`status:"off"`）；软删除返回 404 |
| POST | `/api/quote` | 按最新价试算，购物车页使用 |
| POST | `/api/orders` | 下单（幂等） |
| POST | `/api/orders/recover` | `{"idempotencyKey"}` → `{"order":{…}}` 或 `{"order":null}`，提交后没收到回应时核对 |
| POST | `/api/orders/lookup` | 订单号 + 取件码查单 |
| PUT | `/api/orders/:orderNo` | 修改待取件订单 |
| POST | `/api/orders/:orderNo/cancel` | 取消待取件订单 |
| GET | `/api/events` | SSE：`catalog` 商品有改动 / `stock` 库存变化 `{skuId: 剩余}` / `site` 主页或设置有改动 / `order` 某单状态变化 |
| GET | `/healthz` | 正常 200，数据库写不进去 503 |

### POST /api/orders

请求头 `X-Visitor-Id`：浏览器生成的随机 ID（可选）。

```json
{
  "idempotencyKey": "9f1c2ab04d5e6f708192a3b4c5d6e7f8",
  "customerLabel": "小林",
  "items": [{ "skuId": 3, "qty": 2, "price": 1200 }]
}
```

开启摊位码后还要带 `"boothKey"`。`price` 是顾客加购时看到的单价，只用来比对，不参与计价。

`201`（重复提交时为 `200` 且 `replayed:true`，内容是同一张订单）：

```json
{
  "replayed": false,
  "order": {
    "id": 1, "orderNo": "261228-3E472W", "pickupCode": "6181", "watchKey": "K7…", "customerLabel": "小林",
    "items": [{ "skuId": 3, "productId": 6, "name": "马口铁徽章", "spec": "黄猫", "image": "/img/goods-badges.svg", "price": 1200, "qty": 2 }],
    "totalAmount": 2400, "status": "pending", "version": 1,
    "createdAt": 1798388140000, "updatedAt": 1798388140000, "pickedUpAt": null, "cancelledAt": null
  }
}
```

`409 PRICE_CHANGED`（没有生成订单，确认后用新价和**同一个** `idempotencyKey` 重发）：

```json
{ "error": { "code": "PRICE_CHANGED", "message": "价格有变动，请确认后再提交",
  "changes": [{ "skuId": 3, "name": "马口铁徽章", "spec": "黄猫", "oldPrice": 1200, "newPrice": 1350 }], "total": 2700 } }
```

其他错误：`409 ITEM_UNAVAILABLE`（带 `problems`，`problem` 为 `OFF_SHELF`、`OUT_OF_STOCK` 或 `LIMIT`）、`403 BOOTH_ONLY`、`429 TOO_MANY_PENDING`、`404 SKU_NOT_FOUND`、`400 BAD_REQUEST`、`403 NOT_ACCEPTING`、`422 IDEMPOTENCY_MISMATCH`、`429 RATE_LIMITED`、`503 CODE_EXHAUSTED`。

### POST /api/orders/lookup

`{"orderNo":"261228-3E472W","pickupCode":"6181"}` → `{"order":{…}}`；任意一个不对都是 `404 ORDER_NOT_FOUND`。

### PUT /api/orders/:orderNo

`{"pickupCode":"6181","version":1,"customerLabel":"小林","items":[{"skuId":3,"qty":3,"price":1350}]}` → `{"order":{…}}`

`409 ORDER_CHANGED`（version 过期）、`409 ORDER_CLOSED`（已取件或已取消），以及下单时的价格、库存错误。

## 管理接口（需要登录）

| 方法 | 路径 | 请求 | 响应 |
|---|---|---|---|
| POST | `/api/admin/login` | `{"user","password"}` | `{"ok":true}` + HttpOnly Cookie（本接口免登录） |
| POST | `/api/admin/logout` | – | `{"ok":true}` |
| GET | `/api/admin/products` | – | `{"products":[…]}`，含已下架 |
| POST | `/api/admin/products` | 商品对象 | `{"product":{…}}` |
| PUT | `/api/admin/products/:id` | 商品对象 | `{"product":{…}}` |
| POST | `/api/admin/products/drafts` | `{"items":[{"name","image"}]}`，最多 100 | `{"products":[…]}`，下架状态的草稿 |
| PUT | `/api/admin/products/order` | `{"ids":[3,1,2]}` | `{"ok":true}` |
| PATCH | `/api/admin/products/:id/status` | `{"status":"on"}` 或 `"off"` | `{"ok":true}` |
| DELETE | `/api/admin/products/:id` | – | `{"ok":true}`，软删除 |
| GET | `/api/admin/orders?q=&status=&from=&to=&product=&sort=&page=` | `sort`：`new` `old` `high` `low`；时间为毫秒 | `{"orders":[…],"total":9,"sum":63400,"page":1,"pages":1,"stats":{…}}` |
| GET | `/api/admin/orders.csv` | 同上的筛选参数 | 流式 CSV，Excel 可直接打开 |
| POST | `/api/admin/orders/bulk-cancel` | `{"ids":[1,2]}`，最多 200 | `{"cancelled":2}` |
| GET | `/api/admin/stats?from=&to=` | 默认近 7 天 | 汇总、走势 `series`、排行 `top`、低库存 `low`、操作记录 `audit` |
| GET | `/api/admin/system` | – | 运行时长、内存、延迟、数据库大小、磁盘、最近备份 |
| POST | `/api/admin/orders/:id/pickup` | `{"version":1}` | `{"order":{…}}` |
| POST | `/api/admin/orders/:id/undo-pickup` | – | `{"order":{…},"codeChanged":false}` |
| POST | `/api/admin/orders/:id/cancel` | – | `{"order":{…}}` |
| GET | `/api/admin/settings` | – | `{"site":{…},"promo":{…}}` |
| PUT | `/api/admin/site` | 主页内容 | `{"site":{…}}` |
| PUT | `/api/admin/rules` | `{"boothOn","expireHours","maxPending","maxPerIp","maxQty","keepDays","lowStock","renewKey"}` | `{"rules":{…}}` |
| PUT | `/api/admin/accepting` | `{"on":true}`，接单开关 | `{"ok":true}` |
| PUT | `/api/admin/promo` | `{"enabled","taobaoQr","pddQr","qqQr","qqGroupNo","promoText"}` | `{"promo":{…}}` |
| GET | `/api/admin/media?before=` | – | `{"media":[…],"hasMore":false}` |
| DELETE | `/api/admin/media/:name` | – | `{"ok":true}`；使用中返回 `409 IN_USE` |
| POST | `/api/admin/upload/:name/thumb` | 缩略图二进制，≤1MB | `{"ok":true}` |
| POST | `/api/admin/upload?name=原文件名` | 图片二进制作为请求体，≤8MB | `{"url":"/uploads/….png"}` |
| GET | `/api/admin/events` | – | SSE：`order` / `catalog` |

商品对象：

```json
{
  "name": "马口铁徽章", "description": "直径 58mm", "category": "周边", "images": ["/uploads/….jpg"], "status": "on", "sort": 0, "limit": 2,
  "skus": [{ "id": 3, "specName": "黄猫", "price": 1350 }, { "specName": "新款", "price": 1200, "stock": 20 }]
}
```

`skus` 里有 `id` 是修改，没有是新增，缺少的旧规格会软删除。`stock`：不传保持现状，`null` 不限库存，数字为当前剩余。

主页内容（`PUT /api/admin/site`）：

```json
{
  "circleName": "HIRUNEIIKAI", "tagline": "小鸟游星野 同人制品", "slides": [{ "image": "/uploads/….png" }], "heroImage": "", "notice": "", "acceptingOrders": true, "icp": "", "police": "",
  "blocks": [
    { "id": "news", "type": "news", "on": true, "title": "动态", "items": [{ "date": "12.28", "tag": "新品", "text": "…", "url": "" }] },
    { "id": "goods", "type": "goods", "on": true, "title": "制品" },
    { "id": "gallery", "type": "gallery", "on": true, "title": "图集", "images": [{ "image": "/uploads/….png", "title": "" }] },
    { "id": "events", "type": "events", "on": true, "title": "日程", "items": [{ "date": "5.1", "name": "活动", "booth": "A12" }] },
    { "id": "about", "type": "text", "on": true, "title": "关于", "body": "…", "image": "" },
    { "id": "b1", "type": "banner", "on": false, "title": "", "image": "/uploads/….png" }
  ]
}
```

图片小图：把 `/uploads/x.png` 换成 `/uploads/s/x.png`。
