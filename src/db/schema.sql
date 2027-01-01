-- 金额一律为整数“分”；时间一律为 Unix 毫秒；日期为北京时间 YYYY-MM-DD。
CREATE TABLE IF NOT EXISTS products (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  name        TEXT    NOT NULL,
  description TEXT    NOT NULL DEFAULT '',
  category    TEXT    NOT NULL DEFAULT '',
  images      TEXT    NOT NULL DEFAULT '[]',               -- JSON 数组
  links       TEXT    NOT NULL DEFAULT '{}',               -- 网购链接 JSON：{taobao,pdd,booth,amazon,other,otherName}
  status      TEXT    NOT NULL DEFAULT 'on' CHECK (status IN ('on','off','deleted')),
  sort        INTEGER NOT NULL DEFAULT 0,                  -- 越大越靠前
  buy_limit   INTEGER NOT NULL DEFAULT 0,                  -- 每单限购，0 = 不限
  listed      INTEGER NOT NULL DEFAULT 0,                  -- 是否上架过；没上架过的草稿对外不可见
  online      INTEGER NOT NULL DEFAULT 0,                  -- 网上也卖。链接可以晚点再补
  on_at       INTEGER NOT NULL DEFAULT 0,                  -- 定时上架的时间，0 = 没定
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_products_list ON products(status, sort DESC, id DESC);

CREATE TABLE IF NOT EXISTS skus (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id INTEGER NOT NULL REFERENCES products(id),
  spec_name  TEXT    NOT NULL,
  price      INTEGER NOT NULL CHECK (price >= 0),
  position   INTEGER NOT NULL DEFAULT 0,
  image      TEXT    NOT NULL DEFAULT '',                  -- 选中这个规格时显示的图，空的就用商品封面
  deleted    INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS ix_skus_product ON skus(product_id, deleted, position);

-- 展会（取货点）。同一天可以有好几场，各卖各的
CREATE TABLE IF NOT EXISTS events (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT    NOT NULL,
  city       TEXT    NOT NULL DEFAULT '',
  place      TEXT    NOT NULL DEFAULT '',                  -- 取货地点
  booth      TEXT    NOT NULL DEFAULT '',                  -- 摊位号
  hours      TEXT    NOT NULL DEFAULT '',                  -- 取货时间
  note       TEXT    NOT NULL DEFAULT '',
  starts_on  TEXT    NOT NULL DEFAULT '',
  ends_on    TEXT    NOT NULL DEFAULT '',                  -- 过了这天自动从前台消失
  days       TEXT    NOT NULL DEFAULT '',                  -- 好几天的展，和上面不一样的那几天：[{date,booth,place,hours}]
  status     TEXT    NOT NULL DEFAULT 'on' CHECK (status IN ('on','off','deleted')),
  accepting  INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

-- 有这一行 = 这个规格在这场有卖；库存每场各算各的，NULL = 不限
CREATE TABLE IF NOT EXISTS event_skus (
  event_id INTEGER NOT NULL REFERENCES events(id),
  sku_id   INTEGER NOT NULL REFERENCES skus(id),
  stock    INTEGER CHECK (stock IS NULL OR stock >= 0),
  out_at   INTEGER NOT NULL DEFAULT 0,                     -- 手动标成售罄的时间；was 是标之前的库存，恢复时用
  was      INTEGER,
  PRIMARY KEY (event_id, sku_id)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS ix_event_skus_sku ON event_skus(sku_id);

CREATE TABLE IF NOT EXISTS orders (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  order_no        TEXT    NOT NULL UNIQUE,
  event_id        INTEGER NOT NULL DEFAULT 0,
  pickup_code     TEXT    NOT NULL CHECK (length(pickup_code) = 4),
  watch_key       TEXT    NOT NULL,                        -- 实时推送用的标识，不能用来查单
  visitor_id      TEXT    NOT NULL DEFAULT '',             -- 浏览器随机 ID，非个人信息
  ip_tag          TEXT    NOT NULL DEFAULT '',             -- 来源 IP 的加盐哈希，只用来归并刷单，还原不出 IP
  customer_label  TEXT    NOT NULL DEFAULT '',
  email           TEXT    NOT NULL DEFAULT '',             -- 一个邮箱可以有很多笔订单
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
  cancel_by       TEXT    NOT NULL DEFAULT '',             -- customer / admin / expired
  note            TEXT    NOT NULL DEFAULT '',             -- 摊主取消或拿掉商品时写给顾客的话
  lang            TEXT    NOT NULL DEFAULT 'zh-CN',        -- 下单时用的语言，发邮件用
  archived_at     INTEGER NOT NULL DEFAULT 0,              -- 归档时间，0 = 没归档。归档的不出现在平时的列表里
  via             TEXT    NOT NULL DEFAULT '',             -- booth = 摊位上现场开的单，空的是网上预订
  pay             TEXT    NOT NULL DEFAULT ''              -- 怎么付的：wechat / alipay / cash / other，空的没记
);
-- 核心约束：同一场展会里，待取件订单的取件码不重复；取件或取消后自动释放
CREATE UNIQUE INDEX IF NOT EXISTS ux_orders_event_code ON orders(event_id, pickup_code) WHERE status = 'pending';
-- 覆盖索引：计数、求和、按天统计只读索引，不回表
CREATE INDEX IF NOT EXISTS ix_orders_state  ON orders(status, id DESC, total_amount);
CREATE INDEX IF NOT EXISTS ix_orders_event  ON orders(event_id, status, id DESC, total_amount);
CREATE INDEX IF NOT EXISTS ix_orders_time   ON orders(created_at, status, total_amount, picked_up_at, event_id);
CREATE INDEX IF NOT EXISTS ix_orders_amount ON orders(total_amount, id);
CREATE INDEX IF NOT EXISTS ix_orders_label  ON orders(customer_label, total_amount) WHERE customer_label <> '';
CREATE INDEX IF NOT EXISTS ix_orders_email  ON orders(email, id DESC) WHERE email <> '';
CREATE INDEX IF NOT EXISTS ix_orders_picked ON orders(picked_up_at, total_amount, event_id) WHERE picked_up_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS ix_orders_tail ON orders(substr(order_no, 8));         -- 只报订单号后六位也能查
CREATE INDEX IF NOT EXISTS ix_orders_visitor ON orders(visitor_id) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS ix_orders_ip ON orders(ip_tag) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS ix_orders_code   ON orders(pickup_code);
CREATE INDEX IF NOT EXISTS ix_orders_updated ON orders(updated_at);               -- 定时整理只看新结束的
CREATE INDEX IF NOT EXISTS ix_orders_shelf  ON orders(archived_at, status, id DESC, total_amount, event_id);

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

-- 每笔订单从下单到取货的全过程：谁、什么时候、做了什么。只增不改
CREATE TABLE IF NOT EXISTS order_log (
  id       INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL,
  at       INTEGER NOT NULL,
  who      TEXT    NOT NULL DEFAULT '',
  action   TEXT    NOT NULL,
  detail   TEXT    NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS ix_order_log ON order_log(order_id, id);

-- 公告。正文是编辑器的结构化内容（JSON），不存 HTML
-- 哪笔订单用了哪个优惠码。启动时没有就自动建，不用升版本号，退回旧版也不碍事。取消订单就删掉这一行，名额让出来
CREATE TABLE IF NOT EXISTS coupon_uses (
  order_id INTEGER PRIMARY KEY,
  coupon   TEXT    NOT NULL,                               -- 优惠码的编号，改了码的字也还是它
  code     TEXT    NOT NULL,                               -- 当时用的码
  visitor  TEXT    NOT NULL DEFAULT '',                    -- 每人限用几次靠它，订单过了保存期就抹掉
  cut      INTEGER NOT NULL DEFAULT 0,
  at       INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_coupon_uses ON coupon_uses(coupon, visitor);

-- 取货时抹零、少收了多少。撤回取货时靠它把原价加回来
CREATE TABLE IF NOT EXISTS round_offs (order_id INTEGER PRIMARY KEY, amount INTEGER NOT NULL);

-- 账本，只有超级管理员看得到。每款的成本：unit 空 = 没填；extras 是自己起名目的附加费用 [{name, amount}]
CREATE TABLE IF NOT EXISTS costs (sku_id INTEGER PRIMARY KEY, unit INTEGER, ship INTEGER NOT NULL DEFAULT 0, extras TEXT NOT NULL DEFAULT '[]', updated_at INTEGER NOT NULL);
-- 酒店、车票、摊位费……amount 是总额，平摊到 from_day 到 to_day。event_id 0 = 不分场，income 1 = 别处来的收入
CREATE TABLE IF NOT EXISTS spends (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT    NOT NULL,
  amount     INTEGER NOT NULL,
  income     INTEGER NOT NULL DEFAULT 0,
  event_id   INTEGER NOT NULL DEFAULT 0,
  from_day   TEXT    NOT NULL,
  to_day     TEXT    NOT NULL,
  note       TEXT    NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL
);
-- 每天的日报：那天下单了什么、取走了什么、收了多少。订单清掉了它还在
CREATE TABLE IF NOT EXISTS day_books (day TEXT PRIMARY KEY, data TEXT NOT NULL, made_at INTEGER NOT NULL);

CREATE TABLE IF NOT EXISTS posts (
  id         TEXT    PRIMARY KEY,
  title      TEXT    NOT NULL,
  tag        TEXT    NOT NULL DEFAULT '',
  date       TEXT    NOT NULL DEFAULT '',
  cover      TEXT    NOT NULL DEFAULT '',
  url        TEXT    NOT NULL DEFAULT '',
  body       TEXT    NOT NULL DEFAULT '',
  pin        INTEGER NOT NULL DEFAULT 0,
  status     TEXT    NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','on')),
  event_id   INTEGER NOT NULL DEFAULT 0,                   -- 哪一场展会的公告，0 = 普通公告。一场只有一条
  state      TEXT    NOT NULL DEFAULT '',                  -- 标题后面的进度标签，空 = 展会按日期自动算，别的不标
  log        TEXT    NOT NULL DEFAULT '',                  -- 更新记录：[{at, text} 或 {at, state} 或 {at, k, d, from, to}]
  flash      INTEGER NOT NULL DEFAULT 0,                   -- 什么时候标成快讯的，0 = 不是。挂七天自己下来
  bumped     INTEGER NOT NULL DEFAULT 0,                   -- 最近一次值得再看一眼的更新，排序用
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_posts ON posts(status, pin DESC, date DESC);

-- 主页、规则、关注链接、邮箱等单份配置，都是一段 JSON
CREATE TABLE IF NOT EXISTS config (k TEXT PRIMARY KEY, data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL);

-- 后台账号。super 超级管理员 / admin 管理员 / staff 只管指定的几场：lead=1 是场次负责人，否则是取货员
CREATE TABLE IF NOT EXISTS users (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  username   TEXT    NOT NULL UNIQUE COLLATE NOCASE,
  name       TEXT    NOT NULL DEFAULT '',
  email      TEXT    NOT NULL DEFAULT '' COLLATE NOCASE,
  role       TEXT    NOT NULL CHECK (role IN ('super','admin','staff')),
  password   TEXT    NOT NULL DEFAULT '',                  -- scrypt；空 = 还没设密码，不能登录
  disabled   INTEGER NOT NULL DEFAULT 0,
  lead       INTEGER NOT NULL DEFAULT 0,
  expires_at INTEGER NOT NULL DEFAULT 0,                   -- 临时账号到期时间，0 = 长期
  must_change INTEGER NOT NULL DEFAULT 0,                  -- 还在用装好时的初始密码：改掉之前什么都不能做
  nudge      INTEGER NOT NULL DEFAULT 0,                   -- 用的是别人给的随机密码：提醒一次改掉，可以不改
  team       TEXT    NOT NULL DEFAULT '',                  -- 分在哪一组，只是方便管理，和权限无关
  created_at INTEGER NOT NULL,
  login_at   INTEGER NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_users_email ON users(email) WHERE email <> '';
CREATE TABLE IF NOT EXISTS user_events (
  user_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  event_id INTEGER NOT NULL REFERENCES events(id),
  PRIMARY KEY (user_id, event_id)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT    PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  agent      TEXT    NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  seen_at    INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_sessions_user ON sessions(user_id);
-- 开了息屏提醒的设备。跟着登录走：退出、被下线、改密码，这里一起没
CREATE TABLE IF NOT EXISTS pushes (
  id         TEXT    PRIMARY KEY,                          -- 推送地址的哈希，同一台设备只有一条
  session    TEXT    NOT NULL REFERENCES sessions(token_hash) ON DELETE CASCADE,
  endpoint   TEXT    NOT NULL,
  p256dh     TEXT    NOT NULL,                             -- 这台设备的公钥，内容用它加密
  auth       TEXT    NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_pushes_session ON pushes(session);
-- 一次性的设密码链接和邮箱验证码，只存哈希
CREATE TABLE IF NOT EXISTS tokens (
  hash       TEXT    PRIMARY KEY,
  kind       TEXT    NOT NULL,                             -- password / email / find
  subject    TEXT    NOT NULL,                             -- 用户 ID 或邮箱
  data       TEXT    NOT NULL DEFAULT '',
  tries      INTEGER NOT NULL DEFAULT 0,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_tokens_subject ON tokens(kind, subject);

CREATE TABLE IF NOT EXISTS outbox (
  id       INTEGER PRIMARY KEY AUTOINCREMENT,
  mail_to  TEXT    NOT NULL,
  subject  TEXT    NOT NULL,
  body     TEXT    NOT NULL,
  tries    INTEGER NOT NULL DEFAULT 0,
  next_at  INTEGER NOT NULL,
  sender   TEXT    NOT NULL DEFAULT '',                    -- 用哪个地址发，空的用设置里的发件地址
  reply_to TEXT    NOT NULL DEFAULT '',                    -- 收件人点“回复”时回到哪
  ref      INTEGER NOT NULL DEFAULT 0,                     -- 对应 replies 的哪一条，发完回去改状态
  pri      INTEGER NOT NULL DEFAULT 2,                     -- 越小越先发，见 mail/mailer.js 的 PRI
  expires_at INTEGER NOT NULL                              -- 过了这个时间就不必再发
);

CREATE TABLE IF NOT EXISTS feedback (
  id      INTEGER PRIMARY KEY AUTOINCREMENT,
  at      INTEGER NOT NULL,
  kind    TEXT    NOT NULL,                                -- bug / idea / other
  body    TEXT    NOT NULL,
  contact TEXT    NOT NULL DEFAULT '',
  page    TEXT    NOT NULL DEFAULT '',
  agent   TEXT    NOT NULL DEFAULT '',
  errors  TEXT    NOT NULL DEFAULT '',
  done    INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS ix_feedback ON feedback(done, id DESC);
-- 在后台写给顾客的回信
CREATE TABLE IF NOT EXISTS replies (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  feedback_id INTEGER NOT NULL,
  at          INTEGER NOT NULL,
  who         TEXT    NOT NULL DEFAULT '',
  mail_to     TEXT    NOT NULL,
  body        TEXT    NOT NULL,
  state       TEXT    NOT NULL DEFAULT 'wait'               -- wait 在发 / sent 发出去了 / fail 没发出去
);
CREATE INDEX IF NOT EXISTS ix_replies ON replies(feedback_id, id);

CREATE TABLE IF NOT EXISTS audit (
  id     INTEGER PRIMARY KEY AUTOINCREMENT,
  at     INTEGER NOT NULL,
  who    TEXT    NOT NULL DEFAULT '',
  action TEXT    NOT NULL,
  detail TEXT    NOT NULL DEFAULT '',
  times  INTEGER NOT NULL DEFAULT 1                        -- 短时间内重复的同一件事合并成一条
);
CREATE INDEX IF NOT EXISTS ix_audit_at ON audit(at);
CREATE INDEX IF NOT EXISTS ix_audit_who ON audit(who, id);

-- 异常：程序报错、写库失败、有人猜密码……一样的合成一条
CREATE TABLE IF NOT EXISTS faults (
  id     INTEGER PRIMARY KEY AUTOINCREMENT,
  at     INTEGER NOT NULL,
  kind   TEXT    NOT NULL,
  detail TEXT    NOT NULL DEFAULT '',
  times  INTEGER NOT NULL DEFAULT 1
);
-- 封过的 IP。IPv6 只记前四段（一户人家、一台机器一个 /64）
CREATE TABLE IF NOT EXISTS bans (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  at        INTEGER NOT NULL,
  ip        TEXT    NOT NULL,
  until     INTEGER NOT NULL,
  reason    TEXT    NOT NULL DEFAULT '',
  who       TEXT    NOT NULL DEFAULT '',                    -- 谁封的，空的是自动
  hits      INTEGER NOT NULL DEFAULT 0,                     -- 封着的时候又挡了多少次
  lifted_at INTEGER NOT NULL DEFAULT 0,
  lifted_by TEXT    NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS ix_bans_ip ON bans(ip, at);
-- 服务器体征，十分钟一条，留 30 天
CREATE TABLE IF NOT EXISTS vitals (
  at     INTEGER PRIMARY KEY,
  rss    INTEGER NOT NULL,
  cpu    REAL    NOT NULL,
  lag    REAL    NOT NULL,
  online INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS media (
  name       TEXT    PRIMARY KEY,                          -- 内容哈希.扩展名，同图只存一份
  original   TEXT    NOT NULL DEFAULT '',                  -- 原文件名，仅后台显示
  size       INTEGER NOT NULL,
  folder     INTEGER NOT NULL DEFAULT 0,                   -- 在哪个文件夹，0 = 没分类
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_media_time ON media(created_at DESC, name);
CREATE INDEX IF NOT EXISTS ix_media_folder ON media(folder, created_at DESC, name);
-- 图片的文件夹，可以一层套一层。parent 0 = 最外层
CREATE TABLE IF NOT EXISTS folders (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  parent     INTEGER NOT NULL DEFAULT 0,
  name       TEXT    NOT NULL,
  created_at INTEGER NOT NULL
);
