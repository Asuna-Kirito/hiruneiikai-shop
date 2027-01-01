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
  off_at      INTEGER NOT NULL DEFAULT 0,                  -- 预计下架的时间，到点自动下架，0 = 没定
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

-- ---------- 经营后台：29 张表。只加不改，旧版程序能在新库上照常跑；开关没打开时，都是空的 ----------
-- 经营后台的每一次操作。一次点击一条，货和钱的流水都带着它。k 是防重号；撤销是另加一条 undo_of 指着它的，原来的不改不删
CREATE TABLE IF NOT EXISTS ops (
  id INTEGER PRIMARY KEY AUTOINCREMENT, k TEXT NOT NULL, kind TEXT NOT NULL, ref_kind TEXT NOT NULL DEFAULT '', ref_id INTEGER NOT NULL DEFAULT 0,
  event_id INTEGER NOT NULL DEFAULT 0, project_id INTEGER NOT NULL DEFAULT 0, channel TEXT NOT NULL DEFAULT '', day TEXT NOT NULL, at INTEGER NOT NULL,
  made_at INTEGER NOT NULL, who TEXT NOT NULL DEFAULT '', undo_of INTEGER REFERENCES ops(id), note TEXT NOT NULL DEFAULT '', data TEXT NOT NULL DEFAULT '{}'
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_ops_k ON ops(k);
CREATE UNIQUE INDEX IF NOT EXISTS ux_ops_undo ON ops(undo_of);
CREATE INDEX IF NOT EXISTS ix_ops_ref ON ops(ref_kind, ref_id, id);
CREATE INDEX IF NOT EXISTS ix_ops_day ON ops(day, kind);
-- 货品。sku_id 是网站上的哪个规格，0 = 网站上没有（纸袋、展架、没上架的）。owner_id 有值 = 帮别人卖的；legacy = 开账前的老货，成本没追
CREATE TABLE IF NOT EXISTS wh_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT NOT NULL, name TEXT NOT NULL, spec TEXT NOT NULL DEFAULT '', sku_id INTEGER, kind TEXT NOT NULL DEFAULT 'goods',
  image TEXT NOT NULL DEFAULT '', owner_id INTEGER NOT NULL DEFAULT 0, term_id INTEGER NOT NULL DEFAULT 0, project_id INTEGER NOT NULL DEFAULT 0,
  work_id INTEGER NOT NULL DEFAULT 0, low INTEGER, box TEXT NOT NULL DEFAULT '', legacy INTEGER NOT NULL DEFAULT 0, off INTEGER NOT NULL DEFAULT 0,
  note TEXT NOT NULL DEFAULT '', version INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_items_code ON wh_items(code);
CREATE UNIQUE INDEX IF NOT EXISTS ux_items_sku ON wh_items(sku_id);
CREATE INDEX IF NOT EXISTS ix_items_owner ON wh_items(owner_id);
-- 套装、福袋：卖一份，减里面这几件
CREATE TABLE IF NOT EXISTS wh_kits (
  kit_id INTEGER NOT NULL REFERENCES wh_items(id), item_id INTEGER NOT NULL REFERENCES wh_items(id), qty INTEGER NOT NULL, PRIMARY KEY (kit_id, item_id)
) WITHOUT ROWID;
-- 货在哪：main 总仓、event 展会、consign 寄售点、factory 工厂、defect 次品区、lent 借出去、person 别人手里、other
CREATE TABLE IF NOT EXISTS wh_places (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, kind TEXT NOT NULL, event_id INTEGER, person_id INTEGER NOT NULL DEFAULT 0, term_id INTEGER NOT NULL DEFAULT 0,
  off INTEGER NOT NULL DEFAULT 0, note TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_places_event ON wh_places(event_id);
-- 批次：每进一批货一条，成本各算各的。total 空 = 老货，成本不知道
CREATE TABLE IF NOT EXISTS wh_lots (
  id INTEGER PRIMARY KEY AUTOINCREMENT, item_id INTEGER NOT NULL REFERENCES wh_items(id), op_id INTEGER NOT NULL REFERENCES ops(id), buy_id INTEGER NOT NULL DEFAULT 0,
  no TEXT NOT NULL DEFAULT '', qty INTEGER NOT NULL, total INTEGER, day TEXT NOT NULL, created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_lots_item ON wh_lots(item_id, id);
CREATE INDEX IF NOT EXISTS ix_lots_buy ON wh_lots(buy_id);
-- 单据：in 入库，pack 装箱，move 调拨，out 送出报损，count 盘点，sale 手工记的卖出，close 收摊。改单 = 冲掉旧的、按新的再记一次，op_id 指着现在算数的那次
CREATE TABLE IF NOT EXISTS wh_docs (
  id INTEGER PRIMARY KEY AUTOINCREMENT, no TEXT NOT NULL, kind TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'draft', from_id INTEGER NOT NULL DEFAULT 0,
  to_id INTEGER NOT NULL DEFAULT 0, person_id INTEGER NOT NULL DEFAULT 0, event_id INTEGER NOT NULL DEFAULT 0, project_id INTEGER NOT NULL DEFAULT 0,
  op_id INTEGER NOT NULL DEFAULT 0, day TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', data TEXT NOT NULL DEFAULT '{}', who TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_docs_no ON wh_docs(no);
CREATE INDEX IF NOT EXISTS ix_docs_kind ON wh_docs(kind, id);
CREATE INDEX IF NOT EXISTS ix_docs_event ON wh_docs(event_id, kind);
-- 单据里的每一行。盘点的 qty 存的是差几件，不是改成几件
CREATE TABLE IF NOT EXISTS wh_doc_lines (
  id INTEGER PRIMARY KEY AUTOINCREMENT, doc_id INTEGER NOT NULL REFERENCES wh_docs(id), item_id INTEGER NOT NULL REFERENCES wh_items(id), qty INTEGER NOT NULL, amount INTEGER,
  seen INTEGER, reason TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS ix_doc_lines ON wh_doc_lines(doc_id, id);
-- 货的流水，只加不改。cost 是这几件的成本合计（分），sales 是这几件卖了多少；lot_id 空 = 现场先卖了、还没对上是哪一批
CREATE TABLE IF NOT EXISTS wh_moves (
  id INTEGER PRIMARY KEY AUTOINCREMENT, op_id INTEGER NOT NULL REFERENCES ops(id), item_id INTEGER NOT NULL REFERENCES wh_items(id), lot_id INTEGER REFERENCES wh_lots(id),
  place_id INTEGER NOT NULL REFERENCES wh_places(id), qty INTEGER NOT NULL, cost INTEGER NOT NULL DEFAULT 0, sales INTEGER NOT NULL DEFAULT 0, reason TEXT NOT NULL,
  event_id INTEGER NOT NULL DEFAULT 0, channel TEXT NOT NULL DEFAULT '', day TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_moves_sum ON wh_moves(item_id, place_id, lot_id, qty, cost);
CREATE INDEX IF NOT EXISTS ix_moves_op ON wh_moves(op_id);
CREATE INDEX IF NOT EXISTS ix_moves_day ON wh_moves(day, reason);
CREATE INDEX IF NOT EXISTS ix_moves_lot ON wh_moves(lot_id, qty, cost);
CREATE INDEX IF NOT EXISTS ix_moves_event ON wh_moves(event_id, item_id);
-- 不同客户的价：whole 批发，consign 寄售，friend 朋友。零售价就是商品自己的价
CREATE TABLE IF NOT EXISTS wh_prices (
  item_id INTEGER NOT NULL REFERENCES wh_items(id), tier TEXT NOT NULL, price INTEGER NOT NULL, PRIMARY KEY (item_id, tier)
) WITHOUT ROWID;
-- 往来名册：工厂、画师、代卖方、寄售店、代摆的人、批发客户。kinds 用逗号隔开，一个人能有几种身份
CREATE TABLE IF NOT EXISTS pj_people (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, kinds TEXT NOT NULL DEFAULT '', contact TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '',
  off INTEGER NOT NULL DEFAULT 0, version INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
);
-- 企划。state：idea 想法、draft 约稿、sample 打样、mass 大货、done 完成、stop 停了。days 是自己花了几天
CREATE TABLE IF NOT EXISTS pj_projects (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'idea', cover TEXT NOT NULL DEFAULT '', starts_on TEXT NOT NULL DEFAULT '',
  due_on TEXT NOT NULL DEFAULT '', event_id INTEGER NOT NULL DEFAULT 0, days INTEGER NOT NULL DEFAULT 0, note TEXT NOT NULL DEFAULT '', data TEXT NOT NULL DEFAULT '{}',
  version INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_projects_state ON pj_projects(state, id);
-- 企划里的每样制品。上架以后记着变成了哪件商品、哪个货品
CREATE TABLE IF NOT EXISTS pj_works (
  id INTEGER PRIMARY KEY AUTOINCREMENT, project_id INTEGER NOT NULL REFERENCES pj_projects(id), name TEXT NOT NULL, spec TEXT NOT NULL DEFAULT '',
  plan INTEGER NOT NULL DEFAULT 0, price INTEGER NOT NULL DEFAULT 0, image TEXT NOT NULL DEFAULT '', item_id INTEGER NOT NULL DEFAULT 0, product_id INTEGER NOT NULL DEFAULT 0,
  state TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '', sort INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_works_project ON pj_works(project_id, sort, id);
-- 订货单：draft 约稿，sample 打样，mass 大货。state：quote 报价、order 定了、part 到了一部分、done 到齐、void 作废。data 里是每样几件多少钱、付款计划、授权范围
CREATE TABLE IF NOT EXISTS pj_buys (
  id INTEGER PRIMARY KEY AUTOINCREMENT, no TEXT NOT NULL, kind TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'quote', project_id INTEGER NOT NULL DEFAULT 0,
  person_id INTEGER NOT NULL DEFAULT 0, title TEXT NOT NULL DEFAULT '', total INTEGER NOT NULL DEFAULT 0, ship INTEGER NOT NULL DEFAULT 0, due_on TEXT NOT NULL DEFAULT '',
  until_on TEXT NOT NULL DEFAULT '', op_id INTEGER NOT NULL DEFAULT 0, note TEXT NOT NULL DEFAULT '', data TEXT NOT NULL DEFAULT '{}', version INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_buys_no ON pj_buys(no);
CREATE INDEX IF NOT EXISTS ix_buys_project ON pj_buys(project_id, id);
CREATE INDEX IF NOT EXISTS ix_buys_state ON pj_buys(state, kind);
-- 待办
CREATE TABLE IF NOT EXISTS pj_todos (
  id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, due_on TEXT NOT NULL DEFAULT '', done_at INTEGER NOT NULL DEFAULT 0, project_id INTEGER NOT NULL DEFAULT 0,
  event_id INTEGER NOT NULL DEFAULT 0, who TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_todos ON pj_todos(done_at, due_on);
-- 账户：wechat alipay cash bank platform 各有多少钱；box 是某一场的现金盒；unsorted 是还没分收款方式的
CREATE TABLE IF NOT EXISTS fin_accounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, kind TEXT NOT NULL, event_id INTEGER, off INTEGER NOT NULL DEFAULT 0, sort INTEGER NOT NULL DEFAULT 0,
  note TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_accounts_event ON fin_accounts(event_id);
-- 应收应付。in 别人欠我们，out 我们欠别人。欠多少从钱的流水里算，这里记的是和谁、哪天、来自哪张单
CREATE TABLE IF NOT EXISTS fin_dues (
  id INTEGER PRIMARY KEY AUTOINCREMENT, dir TEXT NOT NULL, kind TEXT NOT NULL, person_id INTEGER NOT NULL DEFAULT 0, title TEXT NOT NULL DEFAULT '',
  ref_kind TEXT NOT NULL DEFAULT '', ref_id INTEGER NOT NULL DEFAULT 0, event_id INTEGER NOT NULL DEFAULT 0, project_id INTEGER NOT NULL DEFAULT 0,
  due_on TEXT NOT NULL DEFAULT '', closed INTEGER NOT NULL DEFAULT 0, op_id INTEGER NOT NULL DEFAULT 0, note TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_dues_ref ON fin_dues(ref_kind, ref_id, closed);
CREATE INDEX IF NOT EXISTS ix_dues_person ON fin_dues(person_id, closed);
CREATE INDEX IF NOT EXISTS ix_dues_on ON fin_dues(closed, due_on);
-- 钱的流水，只加不改。account_id 有值 = 账户里真的多了少了；due_id 有值 = 欠款多了少了；cat 是分类
CREATE TABLE IF NOT EXISTS fin_moves (
  id INTEGER PRIMARY KEY AUTOINCREMENT, op_id INTEGER NOT NULL REFERENCES ops(id), account_id INTEGER REFERENCES fin_accounts(id), due_id INTEGER REFERENCES fin_dues(id),
  amount INTEGER NOT NULL, cat TEXT NOT NULL, event_id INTEGER NOT NULL DEFAULT 0, project_id INTEGER NOT NULL DEFAULT 0, channel TEXT NOT NULL DEFAULT '', day TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS ix_fin_account ON fin_moves(account_id, amount);
CREATE INDEX IF NOT EXISTS ix_fin_due ON fin_moves(due_id, amount);
CREATE INDEX IF NOT EXISTS ix_fin_op ON fin_moves(op_id);
CREATE INDEX IF NOT EXISTS ix_fin_day ON fin_moves(day, cat, amount);
CREATE INDEX IF NOT EXISTS ix_fin_event ON fin_moves(event_id, cat, amount);
CREATE INDEX IF NOT EXISTS ix_fin_project ON fin_moves(project_id, cat, amount);
-- 微信、支付宝导出来的账单，一笔一行。不存对方是谁
CREATE TABLE IF NOT EXISTS fin_bills (
  id INTEGER PRIMARY KEY AUTOINCREMENT, batch_id INTEGER NOT NULL, source TEXT NOT NULL, no TEXT NOT NULL, at INTEGER NOT NULL, amount INTEGER NOT NULL,
  kind TEXT NOT NULL DEFAULT '', state TEXT NOT NULL DEFAULT '', ref_kind TEXT NOT NULL DEFAULT '', ref_id INTEGER NOT NULL DEFAULT 0, event_id INTEGER NOT NULL DEFAULT 0,
  note TEXT NOT NULL DEFAULT ''
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_bills ON fin_bills(source, no);
CREATE INDEX IF NOT EXISTS ix_bills_at ON fin_bills(source, at);
CREATE INDEX IF NOT EXISTS ix_bills_batch ON fin_bills(batch_id);
-- 预算：打算花多少
CREATE TABLE IF NOT EXISTS fin_budgets (
  id INTEGER PRIMARY KEY AUTOINCREMENT, ref_kind TEXT NOT NULL, ref_id INTEGER NOT NULL, cat TEXT NOT NULL, amount INTEGER NOT NULL, updated_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_budgets ON fin_budgets(ref_kind, ref_id, cat);
-- 网店里的商品对应我们的哪个货品，对过一次以后记住
CREATE TABLE IF NOT EXISTS ch_maps (
  id INTEGER PRIMARY KEY AUTOINCREMENT, channel TEXT NOT NULL, k TEXT NOT NULL, name TEXT NOT NULL, spec TEXT NOT NULL DEFAULT '', item_id INTEGER NOT NULL DEFAULT 0,
  qty INTEGER NOT NULL DEFAULT 1, skip INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_maps ON ch_maps(channel, k);
-- 导入的每一张表
CREATE TABLE IF NOT EXISTS ch_batches (
  id INTEGER PRIMARY KEY AUTOINCREMENT, channel TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'order', name TEXT NOT NULL DEFAULT '', rows_n INTEGER NOT NULL DEFAULT 0,
  added INTEGER NOT NULL DEFAULT 0, changed INTEGER NOT NULL DEFAULT 0, state TEXT NOT NULL DEFAULT 'done', who TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_batches ON ch_batches(channel, id);
-- 网店的订单。不存买家的名字、电话、地址
CREATE TABLE IF NOT EXISTS ch_orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT, channel TEXT NOT NULL, no TEXT NOT NULL, state TEXT NOT NULL, paid INTEGER NOT NULL DEFAULT 0, refund INTEGER NOT NULL DEFAULT 0,
  ship INTEGER NOT NULL DEFAULT 0, fee INTEGER NOT NULL DEFAULT 0, day TEXT NOT NULL, at INTEGER NOT NULL, batch_id INTEGER NOT NULL DEFAULT 0,
  op_id INTEGER NOT NULL DEFAULT 0, track TEXT NOT NULL DEFAULT '', sent_at INTEGER NOT NULL DEFAULT 0, hash TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_ch_orders ON ch_orders(channel, no);
CREATE INDEX IF NOT EXISTS ix_ch_state ON ch_orders(state, sent_at, id);
CREATE INDEX IF NOT EXISTS ix_ch_batch ON ch_orders(batch_id);
-- 网店订单里的每一行
CREATE TABLE IF NOT EXISTS ch_lines (
  id INTEGER PRIMARY KEY AUTOINCREMENT, order_id INTEGER NOT NULL REFERENCES ch_orders(id), line_no INTEGER NOT NULL, map_id INTEGER NOT NULL DEFAULT 0, name TEXT NOT NULL,
  spec TEXT NOT NULL DEFAULT '', qty INTEGER NOT NULL, amount INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_ch_lines ON ch_lines(order_id, line_no);
CREATE INDEX IF NOT EXISTS ix_ch_map ON ch_lines(map_id);
-- 约定：agent 代卖、consign 寄售、helper 代摆、direct 厂家直发、royalty 按销量分成、joint 合摊、partner 合伙。mode rate = 抽百分之几（万分比），each = 每件几分，day = 按天
CREATE TABLE IF NOT EXISTS st_terms (
  id INTEGER PRIMARY KEY AUTOINCREMENT, person_id INTEGER NOT NULL REFERENCES pj_people(id), kind TEXT NOT NULL, title TEXT NOT NULL DEFAULT '',
  mode TEXT NOT NULL DEFAULT 'rate', value INTEGER NOT NULL DEFAULT 0, base INTEGER NOT NULL DEFAULT 0, event_id INTEGER NOT NULL DEFAULT 0,
  project_id INTEGER NOT NULL DEFAULT 0, item_id INTEGER NOT NULL DEFAULT 0, cycle INTEGER NOT NULL DEFAULT 0, data TEXT NOT NULL DEFAULT '{}', off INTEGER NOT NULL DEFAULT 0,
  note TEXT NOT NULL DEFAULT '', version INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_terms ON st_terms(kind, off);
CREATE INDEX IF NOT EXISTS ix_terms_event ON st_terms(event_id);
-- 结算单。total 正 = 对方该给我们，负 = 我们该给对方
CREATE TABLE IF NOT EXISTS st_sheets (
  id INTEGER PRIMARY KEY AUTOINCREMENT, no TEXT NOT NULL, person_id INTEGER NOT NULL REFERENCES pj_people(id), term_id INTEGER NOT NULL DEFAULT 0, kind TEXT NOT NULL,
  due_id INTEGER NOT NULL DEFAULT 0, event_id INTEGER NOT NULL DEFAULT 0, project_id INTEGER NOT NULL DEFAULT 0, from_day TEXT NOT NULL DEFAULT '',
  to_day TEXT NOT NULL DEFAULT '', state TEXT NOT NULL DEFAULT 'open', total INTEGER NOT NULL DEFAULT 0, op_id INTEGER NOT NULL DEFAULT 0, data TEXT NOT NULL DEFAULT '{}',
  who TEXT NOT NULL DEFAULT '', version INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_sheets_no ON st_sheets(no);
CREATE INDEX IF NOT EXISTS ix_sheets ON st_sheets(state, id);
-- 结算单的每一行
CREATE TABLE IF NOT EXISTS st_lines (
  id INTEGER PRIMARY KEY AUTOINCREMENT, sheet_id INTEGER NOT NULL REFERENCES st_sheets(id), item_id INTEGER NOT NULL DEFAULT 0, name TEXT NOT NULL,
  brought INTEGER NOT NULL DEFAULT 0, sold INTEGER NOT NULL DEFAULT 0, back INTEGER NOT NULL DEFAULT 0, gross INTEGER NOT NULL DEFAULT 0, fee INTEGER NOT NULL DEFAULT 0,
  amount INTEGER NOT NULL DEFAULT 0, note TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS ix_st_lines ON st_lines(sheet_id, id);
-- 售后：refund 退款，back 退货，swap 换货，resend 补寄，claim 快递赔款
CREATE TABLE IF NOT EXISTS af_refunds (
  id INTEGER PRIMARY KEY AUTOINCREMENT, no TEXT NOT NULL, kind TEXT NOT NULL, ref_kind TEXT NOT NULL DEFAULT '', ref_id INTEGER NOT NULL DEFAULT 0,
  ref_no TEXT NOT NULL DEFAULT '', event_id INTEGER NOT NULL DEFAULT 0, channel TEXT NOT NULL DEFAULT '', amount INTEGER NOT NULL DEFAULT 0,
  account_id INTEGER NOT NULL DEFAULT 0, op_id INTEGER NOT NULL DEFAULT 0, state TEXT NOT NULL DEFAULT 'done', day TEXT NOT NULL, note TEXT NOT NULL DEFAULT '',
  who TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_refunds_no ON af_refunds(no);
CREATE INDEX IF NOT EXISTS ix_refunds_ref ON af_refunds(ref_kind, ref_id);
-- 售后里的每一行。qty 正 = 顾客还回来，负 = 又寄出去
CREATE TABLE IF NOT EXISTS af_lines (
  id INTEGER PRIMARY KEY AUTOINCREMENT, refund_id INTEGER NOT NULL REFERENCES af_refunds(id), item_id INTEGER NOT NULL REFERENCES wh_items(id), qty INTEGER NOT NULL,
  place_id INTEGER NOT NULL DEFAULT 0, amount INTEGER NOT NULL DEFAULT 0, note TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS ix_af_lines ON af_lines(refund_id, id);
-- 零散的标记：item 这款数过了，account 这个账户填过余额，paper.* 这一笔不用票
CREATE TABLE IF NOT EXISTS erp_marks (
  kind TEXT NOT NULL, ref_id INTEGER NOT NULL, v TEXT NOT NULL DEFAULT '', who TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL, PRIMARY KEY (kind, ref_id)
) WITHOUT ROWID;
-- 合同、报价、付款截图挂在哪张单上。文件在 data/files，登录才能看
CREATE TABLE IF NOT EXISTS att_files (
  id INTEGER PRIMARY KEY AUTOINCREMENT, ref_kind TEXT NOT NULL, ref_id INTEGER NOT NULL, file TEXT NOT NULL, original TEXT NOT NULL DEFAULT '', size INTEGER NOT NULL,
  tag TEXT NOT NULL DEFAULT '', who TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_files_ref ON att_files(ref_kind, ref_id);
CREATE INDEX IF NOT EXISTS ix_files_file ON att_files(file);
