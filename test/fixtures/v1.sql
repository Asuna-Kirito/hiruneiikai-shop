-- 金额一律为整数“分”；时间一律为 Unix 毫秒。
CREATE TABLE IF NOT EXISTS products (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  name        TEXT    NOT NULL,
  description TEXT    NOT NULL DEFAULT '',
  category    TEXT    NOT NULL DEFAULT '',
  images      TEXT    NOT NULL DEFAULT '[]',               -- JSON 数组
  status      TEXT    NOT NULL DEFAULT 'on' CHECK (status IN ('on','off','deleted')),
  sort        INTEGER NOT NULL DEFAULT 0,                  -- 越大越靠前
  buy_limit   INTEGER NOT NULL DEFAULT 0,                  -- 每单限购，0 = 不限
  listed      INTEGER NOT NULL DEFAULT 0,                  -- 是否上架过；没上架过的草稿对外不可见
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_products_list ON products(status, sort DESC, id DESC);

CREATE TABLE IF NOT EXISTS skus (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id INTEGER NOT NULL REFERENCES products(id),
  spec_name  TEXT    NOT NULL,
  price      INTEGER NOT NULL CHECK (price >= 0),
  stock      INTEGER          CHECK (stock IS NULL OR stock >= 0),  -- NULL = 不限库存
  position   INTEGER NOT NULL DEFAULT 0,
  deleted    INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS ix_skus_product ON skus(product_id, deleted, position);

CREATE TABLE IF NOT EXISTS orders (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  order_no        TEXT    NOT NULL UNIQUE,
  pickup_code     TEXT    NOT NULL CHECK (length(pickup_code) = 4),
  watch_key       TEXT    NOT NULL,                        -- 实时推送用的标识，不能用来查单
  visitor_id      TEXT    NOT NULL DEFAULT '',             -- 浏览器随机 ID，非个人信息
  ip_tag          TEXT    NOT NULL DEFAULT '',             -- 来源 IP 的加盐哈希，只用来归并刷单，还原不出 IP
  customer_label  TEXT    NOT NULL DEFAULT '',
  total_amount    INTEGER NOT NULL CHECK (total_amount >= 0),
  status          TEXT    NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','picked_up','cancelled')),
  version         INTEGER NOT NULL DEFAULT 1,              -- 乐观锁
  idempotency_key TEXT    NOT NULL UNIQUE,
  request_hash    TEXT    NOT NULL,
  created_at      INTEGER NOT NULL,
  updated_at      INTEGER NOT NULL,
  pending_since   INTEGER NOT NULL DEFAULT 0,              -- 撤回取件的时间，保留期从这里重新算
  picked_up_at    INTEGER,
  cancelled_at    INTEGER,
  cancel_by       TEXT    NOT NULL DEFAULT ''              -- customer / admin / expired
);
-- 核心约束：取件码只在“待取件”订单内唯一，取件/取消后自动释放
CREATE UNIQUE INDEX IF NOT EXISTS ux_orders_active_code ON orders(pickup_code) WHERE status = 'pending';
-- 覆盖索引：计数、求和、按天统计只读索引，不回表
CREATE INDEX IF NOT EXISTS ix_orders_state  ON orders(status, id DESC, total_amount);
CREATE INDEX IF NOT EXISTS ix_orders_time   ON orders(created_at, status, total_amount, picked_up_at);
CREATE INDEX IF NOT EXISTS ix_orders_amount ON orders(total_amount, id);
CREATE INDEX IF NOT EXISTS ix_orders_label  ON orders(customer_label, total_amount) WHERE customer_label <> '';
CREATE INDEX IF NOT EXISTS ix_orders_picked ON orders(picked_up_at, total_amount) WHERE picked_up_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS ix_orders_tail ON orders(substr(order_no, 8));         -- 只报订单号后六位也能查
CREATE INDEX IF NOT EXISTS ix_orders_visitor ON orders(visitor_id) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS ix_orders_ip ON orders(ip_tag) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS ix_orders_code   ON orders(pickup_code);

-- 商品名/规格/价格都是下单时的快照，之后改价、改名、软删除都不影响
CREATE TABLE IF NOT EXISTS order_items (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id   INTEGER NOT NULL REFERENCES orders(id),
  sku_id     INTEGER NOT NULL,
  product_id INTEGER NOT NULL,
  name       TEXT    NOT NULL,
  spec       TEXT    NOT NULL,
  image      TEXT    NOT NULL DEFAULT '',
  price      INTEGER NOT NULL,
  qty        INTEGER NOT NULL CHECK (qty > 0),
  held       INTEGER NOT NULL DEFAULT 1                    -- 下单时是否扣了库存；没扣过的取消时不退
);
CREATE INDEX IF NOT EXISTS ix_items_sum ON order_items(order_id, product_id, qty, price);
CREATE INDEX IF NOT EXISTS ix_items_product ON order_items(product_id, order_id);

CREATE TABLE IF NOT EXISTS promo_config (
  id          INTEGER PRIMARY KEY CHECK (id = 1),
  taobao_qr   TEXT    NOT NULL DEFAULT '',
  pdd_qr      TEXT    NOT NULL DEFAULT '',
  qq_qr       TEXT    NOT NULL DEFAULT '',
  qq_group_no TEXT    NOT NULL DEFAULT '',
  promo_text  TEXT    NOT NULL DEFAULT '',
  enabled     INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS site_config (
  id   INTEGER PRIMARY KEY CHECK (id = 1),
  data TEXT NOT NULL                                       -- 主页内容 JSON
);

CREATE TABLE IF NOT EXISTS rules_config (
  id   INTEGER PRIMARY KEY CHECK (id = 1),
  data TEXT NOT NULL                                       -- 下单规则 JSON，不对外公开
);

CREATE TABLE IF NOT EXISTS audit (
  id     INTEGER PRIMARY KEY AUTOINCREMENT,
  at     INTEGER NOT NULL,
  action TEXT    NOT NULL,
  detail TEXT    NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS ix_audit_at ON audit(at);

CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS media (
  name       TEXT    PRIMARY KEY,                          -- 内容哈希.扩展名，同图只存一份
  original   TEXT    NOT NULL DEFAULT '',                  -- 原文件名，仅后台显示
  size       INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_media_time ON media(created_at DESC, name);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT    PRIMARY KEY,
  expires_at INTEGER NOT NULL
);

INSERT INTO products(id,name,images,status,listed,created_at,updated_at) VALUES(1,'徽章','[]','on',1,1,1),(2,'删掉的','[]','deleted',1,1,1);
INSERT INTO skus(id,product_id,spec_name,price,stock,deleted) VALUES(1,1,'A',1000,NULL,0),(2,1,'B',1500,3,0),(3,1,'旧',1,9,1),(4,2,'x',1,9,0);
INSERT INTO orders(id,order_no,pickup_code,watch_key,total_amount,status,idempotency_key,request_hash,created_at,updated_at) VALUES(1,'260101-AAAAAA','0001','w1',1500,'pending','k1','h',1,1),(2,'260101-BBBBBB','0002','w2',1000,'picked_up','k2','h',1,1);
INSERT INTO order_items(order_id,sku_id,product_id,name,spec,price,qty) VALUES(1,2,1,'徽章','B',1500,1),(2,1,1,'徽章','A',1000,1);
INSERT INTO promo_config(id,taobao_qr,qq_group_no) VALUES(1,'/uploads/t.png','123456');
INSERT INTO rules_config(id,data) VALUES(1,'{"boothOn":false,"boothKey":"keepme"}');
INSERT INTO site_config(id,data) VALUES(1,'{"circleName":"X","slides":[{"image":"/uploads/a.png"}],"heroImage":"/uploads/hero.png","blocks":[{"id":"t","type":"text","on":true,"title":"","body":"","image":""},{"id":"goods","type":"goods","on":true,"title":"制品"},{"id":"ev","type":"events","on":true,"title":"日程","items":[]}]}');
