-- MariaDB 的表。和 schema.sql 一一对应，改表时两边一起改（有一项测试会核对列名）。
-- 不分大小写的列用 general_nopad_ci，其余全部按字节比较，和 SQLite 一致。
-- SQLite 的“只对部分行唯一”在这里用隐藏的计算列实现：不满足条件时是 NULL，NULL 之间不算重复。
CREATE TABLE products (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, name TEXT NOT NULL, description MEDIUMTEXT NOT NULL DEFAULT '', category VARCHAR(190) NOT NULL DEFAULT '', images MEDIUMTEXT NOT NULL DEFAULT '[]', links MEDIUMTEXT NOT NULL DEFAULT '{}',
  status VARCHAR(16) NOT NULL DEFAULT 'on' CHECK (status IN ('on','off','deleted')), sort BIGINT NOT NULL DEFAULT 0, buy_limit BIGINT NOT NULL DEFAULT 0, listed BIGINT NOT NULL DEFAULT 0, online BIGINT NOT NULL DEFAULT 0, on_at BIGINT NOT NULL DEFAULT 0, off_at BIGINT NOT NULL DEFAULT 0, created_at BIGINT NOT NULL, updated_at BIGINT NOT NULL,
  KEY ix_products_list (status, sort DESC, id DESC)
);
CREATE TABLE skus (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, product_id BIGINT NOT NULL, spec_name TEXT NOT NULL, price BIGINT NOT NULL CHECK (price >= 0), position BIGINT NOT NULL DEFAULT 0, image TEXT NOT NULL DEFAULT '', deleted BIGINT NOT NULL DEFAULT 0,
  KEY ix_skus_product (product_id, deleted, position), CONSTRAINT fk_skus_product FOREIGN KEY (product_id) REFERENCES products(id)
);
CREATE TABLE events (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, name TEXT NOT NULL, city TEXT NOT NULL DEFAULT '', place TEXT NOT NULL DEFAULT '', booth TEXT NOT NULL DEFAULT '', hours TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '', starts_on VARCHAR(16) NOT NULL DEFAULT '', ends_on VARCHAR(16) NOT NULL DEFAULT '', days TEXT NOT NULL DEFAULT '',
  status VARCHAR(16) NOT NULL DEFAULT 'on' CHECK (status IN ('on','off','deleted')), accepting BIGINT NOT NULL DEFAULT 1, created_at BIGINT NOT NULL, updated_at BIGINT NOT NULL
);
CREATE TABLE event_skus (
  event_id BIGINT NOT NULL, sku_id BIGINT NOT NULL, stock BIGINT CHECK (stock IS NULL OR stock >= 0), out_at BIGINT NOT NULL DEFAULT 0, was BIGINT,
  PRIMARY KEY (event_id, sku_id), KEY ix_event_skus_sku (sku_id), CONSTRAINT fk_es_event FOREIGN KEY (event_id) REFERENCES events(id), CONSTRAINT fk_es_sku FOREIGN KEY (sku_id) REFERENCES skus(id)
);
CREATE TABLE orders (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, order_no VARCHAR(32) NOT NULL, event_id BIGINT NOT NULL DEFAULT 0, pickup_code VARCHAR(8) NOT NULL CHECK (CHAR_LENGTH(pickup_code) = 4), watch_key VARCHAR(64) NOT NULL, visitor_id VARCHAR(64) NOT NULL DEFAULT '', ip_tag VARCHAR(64) NOT NULL DEFAULT '', customer_label VARCHAR(190) NOT NULL DEFAULT '', email VARCHAR(254) NOT NULL DEFAULT '',
  total_amount BIGINT NOT NULL CHECK (total_amount >= 0), status VARCHAR(16) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','picked_up','cancelled')), version BIGINT NOT NULL DEFAULT 1, idempotency_key VARCHAR(190) NOT NULL, request_hash VARCHAR(128) NOT NULL, created_at BIGINT NOT NULL, updated_at BIGINT NOT NULL, pending_since BIGINT NOT NULL DEFAULT 0,
  picked_up_at BIGINT, cancelled_at BIGINT, cancel_by VARCHAR(16) NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '', lang VARCHAR(16) NOT NULL DEFAULT 'zh-CN', archived_at BIGINT NOT NULL DEFAULT 0, via VARCHAR(16) NOT NULL DEFAULT '', pay VARCHAR(16) NOT NULL DEFAULT '',
  live_code VARCHAR(40) AS (IF(status = 'pending', CONCAT(event_id, '-', pickup_code), NULL)) PERSISTENT INVISIBLE, tail VARCHAR(32) AS (SUBSTR(order_no, 8)) PERSISTENT INVISIBLE,
  UNIQUE KEY ux_order_no (order_no), UNIQUE KEY ux_idempotency (idempotency_key), UNIQUE KEY ux_orders_event_code (live_code),
  KEY ix_orders_state (status, id DESC, total_amount), KEY ix_orders_event (event_id, status, id DESC, total_amount), KEY ix_orders_time (created_at, status, total_amount, picked_up_at, event_id), KEY ix_orders_amount (total_amount, id), KEY ix_orders_label (customer_label), KEY ix_orders_email (email, id DESC), KEY ix_orders_picked (picked_up_at, total_amount, event_id),
  KEY ix_orders_tail (tail), KEY ix_orders_visitor (visitor_id, status), KEY ix_orders_ip (ip_tag, status), KEY ix_orders_code (pickup_code), KEY ix_orders_shelf (archived_at, status, id DESC, total_amount, event_id)
);
CREATE TABLE order_items (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, order_id BIGINT NOT NULL, sku_id BIGINT NOT NULL, product_id BIGINT NOT NULL, name TEXT NOT NULL, spec TEXT NOT NULL, image TEXT NOT NULL DEFAULT '', price BIGINT NOT NULL, qty BIGINT NOT NULL CHECK (qty > 0), held BIGINT NOT NULL DEFAULT 1,
  KEY ix_items_sum (order_id, product_id, qty, price), KEY ix_items_product (product_id, order_id), CONSTRAINT fk_items_order FOREIGN KEY (order_id) REFERENCES orders(id)
);
CREATE TABLE order_log (id BIGINT AUTO_INCREMENT PRIMARY KEY, order_id BIGINT NOT NULL, at BIGINT NOT NULL, who VARCHAR(190) NOT NULL DEFAULT '', action TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '', KEY ix_order_log (order_id, id));
CREATE TABLE coupon_uses (order_id BIGINT PRIMARY KEY, coupon VARCHAR(16) NOT NULL, code VARCHAR(64) NOT NULL, visitor VARCHAR(64) NOT NULL DEFAULT '', cut BIGINT NOT NULL DEFAULT 0, at BIGINT NOT NULL, KEY ix_coupon_uses (coupon, visitor));
CREATE TABLE round_offs (order_id BIGINT PRIMARY KEY, amount BIGINT NOT NULL);
CREATE TABLE costs (sku_id BIGINT PRIMARY KEY, unit BIGINT, ship BIGINT NOT NULL DEFAULT 0, extras TEXT NOT NULL DEFAULT '[]', updated_at BIGINT NOT NULL);
CREATE TABLE spends (id BIGINT AUTO_INCREMENT PRIMARY KEY, name VARCHAR(80) NOT NULL, amount BIGINT NOT NULL, income BIGINT NOT NULL DEFAULT 0, event_id BIGINT NOT NULL DEFAULT 0, from_day VARCHAR(10) NOT NULL, to_day VARCHAR(10) NOT NULL, note VARCHAR(255) NOT NULL DEFAULT '', updated_at BIGINT NOT NULL);
CREATE TABLE day_books (day VARCHAR(10) PRIMARY KEY, data LONGTEXT NOT NULL, made_at BIGINT NOT NULL);
CREATE TABLE posts (
  id VARCHAR(16) PRIMARY KEY, title TEXT NOT NULL, tag VARCHAR(64) NOT NULL DEFAULT '', date VARCHAR(16) NOT NULL DEFAULT '', cover TEXT NOT NULL DEFAULT '', url TEXT NOT NULL DEFAULT '', body LONGTEXT NOT NULL DEFAULT '', pin BIGINT NOT NULL DEFAULT 0, status VARCHAR(16) NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','on')), event_id BIGINT NOT NULL DEFAULT 0, state VARCHAR(16) NOT NULL DEFAULT '', log MEDIUMTEXT NOT NULL DEFAULT '', flash BIGINT NOT NULL DEFAULT 0, bumped BIGINT NOT NULL DEFAULT 0, created_at BIGINT NOT NULL, updated_at BIGINT NOT NULL,
  KEY ix_posts (status, pin DESC, date DESC)
);
CREATE TABLE config (k VARCHAR(64) PRIMARY KEY, data LONGTEXT NOT NULL);
CREATE TABLE meta (k VARCHAR(64) PRIMARY KEY, v TEXT NOT NULL);
CREATE TABLE users (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, username VARCHAR(190) COLLATE utf8mb4_general_nopad_ci NOT NULL, name TEXT NOT NULL DEFAULT '', email VARCHAR(254) COLLATE utf8mb4_general_nopad_ci NOT NULL DEFAULT '', role VARCHAR(16) NOT NULL CHECK (role IN ('super','admin','staff')), password TEXT NOT NULL DEFAULT '', disabled BIGINT NOT NULL DEFAULT 0, `lead` BIGINT NOT NULL DEFAULT 0, expires_at BIGINT NOT NULL DEFAULT 0, must_change BIGINT NOT NULL DEFAULT 0, nudge BIGINT NOT NULL DEFAULT 0, team VARCHAR(64) NOT NULL DEFAULT '', created_at BIGINT NOT NULL, login_at BIGINT NOT NULL DEFAULT 0,
  mail_key VARCHAR(254) COLLATE utf8mb4_general_nopad_ci AS (NULLIF(email, '')) PERSISTENT INVISIBLE, UNIQUE KEY ux_users_name (username), UNIQUE KEY ux_users_email (mail_key)
);
CREATE TABLE user_events (user_id BIGINT NOT NULL, event_id BIGINT NOT NULL, PRIMARY KEY (user_id, event_id), CONSTRAINT fk_ue_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE, CONSTRAINT fk_ue_event FOREIGN KEY (event_id) REFERENCES events(id));
CREATE TABLE sessions (token_hash VARCHAR(128) PRIMARY KEY, user_id BIGINT NOT NULL, agent TEXT NOT NULL DEFAULT '', created_at BIGINT NOT NULL, seen_at BIGINT NOT NULL, expires_at BIGINT NOT NULL, KEY ix_sessions_user (user_id), CONSTRAINT fk_sessions_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE);
CREATE TABLE pushes (id VARCHAR(128) PRIMARY KEY, session VARCHAR(128) NOT NULL, endpoint TEXT NOT NULL, p256dh TEXT NOT NULL, auth TEXT NOT NULL, created_at BIGINT NOT NULL, KEY ix_pushes_session (session), CONSTRAINT fk_pushes_session FOREIGN KEY (session) REFERENCES sessions(token_hash) ON DELETE CASCADE);
CREATE TABLE tokens (hash VARCHAR(128) PRIMARY KEY, kind VARCHAR(16) NOT NULL, subject VARCHAR(254) NOT NULL, data TEXT NOT NULL DEFAULT '', tries BIGINT NOT NULL DEFAULT 0, expires_at BIGINT NOT NULL, KEY ix_tokens_subject (kind, subject));
CREATE TABLE outbox (id BIGINT AUTO_INCREMENT PRIMARY KEY, mail_to TEXT NOT NULL, subject TEXT NOT NULL, body MEDIUMTEXT NOT NULL, tries BIGINT NOT NULL DEFAULT 0, next_at BIGINT NOT NULL, sender TEXT NOT NULL DEFAULT '', reply_to TEXT NOT NULL DEFAULT '', ref BIGINT NOT NULL DEFAULT 0, pri BIGINT NOT NULL DEFAULT 2, expires_at BIGINT NOT NULL);
CREATE TABLE feedback (id BIGINT AUTO_INCREMENT PRIMARY KEY, at BIGINT NOT NULL, kind VARCHAR(16) NOT NULL, body TEXT NOT NULL, contact TEXT NOT NULL DEFAULT '', page TEXT NOT NULL DEFAULT '', agent TEXT NOT NULL DEFAULT '', errors TEXT NOT NULL DEFAULT '', done BIGINT NOT NULL DEFAULT 0, KEY ix_feedback (done, id DESC));
CREATE TABLE replies (id BIGINT AUTO_INCREMENT PRIMARY KEY, feedback_id BIGINT NOT NULL, at BIGINT NOT NULL, who VARCHAR(190) NOT NULL DEFAULT '', mail_to TEXT NOT NULL, body TEXT NOT NULL, state VARCHAR(16) NOT NULL DEFAULT 'wait', KEY ix_replies (feedback_id, id));
CREATE TABLE audit (id BIGINT AUTO_INCREMENT PRIMARY KEY, at BIGINT NOT NULL, who VARCHAR(190) NOT NULL DEFAULT '', action VARCHAR(190) NOT NULL, detail TEXT NOT NULL DEFAULT '', times BIGINT NOT NULL DEFAULT 1, KEY ix_audit_at (at));
CREATE TABLE faults (id BIGINT AUTO_INCREMENT PRIMARY KEY, at BIGINT NOT NULL, kind VARCHAR(190) NOT NULL, detail TEXT NOT NULL DEFAULT '', times BIGINT NOT NULL DEFAULT 1);
CREATE TABLE bans (id BIGINT AUTO_INCREMENT PRIMARY KEY, at BIGINT NOT NULL, ip VARCHAR(64) NOT NULL, until BIGINT NOT NULL, reason TEXT NOT NULL DEFAULT '', who VARCHAR(190) NOT NULL DEFAULT '', hits BIGINT NOT NULL DEFAULT 0, lifted_at BIGINT NOT NULL DEFAULT 0, lifted_by VARCHAR(190) NOT NULL DEFAULT '', KEY ix_bans_ip (ip, at));
CREATE TABLE vitals (at BIGINT PRIMARY KEY, rss BIGINT NOT NULL, cpu DOUBLE NOT NULL, lag DOUBLE NOT NULL, online BIGINT NOT NULL);
CREATE TABLE media (name VARCHAR(190) PRIMARY KEY, original TEXT NOT NULL DEFAULT '', size BIGINT NOT NULL, folder BIGINT NOT NULL DEFAULT 0, created_at BIGINT NOT NULL, KEY ix_media_time (created_at DESC, name), KEY ix_media_folder (folder, created_at DESC, name));
CREATE TABLE folders (id BIGINT AUTO_INCREMENT PRIMARY KEY, parent BIGINT NOT NULL DEFAULT 0, name TEXT NOT NULL, created_at BIGINT NOT NULL);
-- 经营后台的 29 张表，含义写在 schema.sql 里
CREATE TABLE ops (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, k VARCHAR(96) NOT NULL, kind VARCHAR(24) NOT NULL, ref_kind VARCHAR(16) NOT NULL DEFAULT '', ref_id BIGINT NOT NULL DEFAULT 0, event_id BIGINT NOT NULL DEFAULT 0,
  project_id BIGINT NOT NULL DEFAULT 0, channel VARCHAR(16) NOT NULL DEFAULT '', day VARCHAR(10) NOT NULL, at BIGINT NOT NULL, made_at BIGINT NOT NULL, who VARCHAR(64) NOT NULL DEFAULT '', undo_of BIGINT,
  note VARCHAR(255) NOT NULL DEFAULT '', data MEDIUMTEXT NOT NULL DEFAULT '{}', UNIQUE KEY ux_ops_k (k), UNIQUE KEY ux_ops_undo (undo_of), KEY ix_ops_ref (ref_kind, ref_id, id), KEY ix_ops_day (day, kind),
  CONSTRAINT fk_ops_undo_of FOREIGN KEY (undo_of) REFERENCES ops(id)
);
CREATE TABLE wh_items (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, code VARCHAR(40) NOT NULL, name VARCHAR(160) NOT NULL, spec VARCHAR(120) NOT NULL DEFAULT '', sku_id BIGINT, kind VARCHAR(12) NOT NULL DEFAULT 'goods', image VARCHAR(120) NOT NULL DEFAULT '',
  owner_id BIGINT NOT NULL DEFAULT 0, term_id BIGINT NOT NULL DEFAULT 0, project_id BIGINT NOT NULL DEFAULT 0, work_id BIGINT NOT NULL DEFAULT 0, low BIGINT, box VARCHAR(60) NOT NULL DEFAULT '', legacy BIGINT NOT NULL DEFAULT 0,
  off BIGINT NOT NULL DEFAULT 0, note VARCHAR(255) NOT NULL DEFAULT '', version BIGINT NOT NULL DEFAULT 1, created_at BIGINT NOT NULL, updated_at BIGINT NOT NULL, UNIQUE KEY ux_items_code (code), UNIQUE KEY ux_items_sku (sku_id),
  KEY ix_items_owner (owner_id)
);
CREATE TABLE wh_kits (
  kit_id BIGINT NOT NULL, item_id BIGINT NOT NULL, qty BIGINT NOT NULL, PRIMARY KEY (kit_id, item_id), CONSTRAINT fk_wh_kits_kit_id FOREIGN KEY (kit_id) REFERENCES wh_items(id),
  CONSTRAINT fk_wh_kits_item_id FOREIGN KEY (item_id) REFERENCES wh_items(id)
);
CREATE TABLE wh_places (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, name VARCHAR(80) NOT NULL, kind VARCHAR(12) NOT NULL, event_id BIGINT, person_id BIGINT NOT NULL DEFAULT 0, term_id BIGINT NOT NULL DEFAULT 0, off BIGINT NOT NULL DEFAULT 0,
  note VARCHAR(255) NOT NULL DEFAULT '', created_at BIGINT NOT NULL, UNIQUE KEY ux_places_event (event_id)
);
CREATE TABLE wh_lots (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, item_id BIGINT NOT NULL, op_id BIGINT NOT NULL, buy_id BIGINT NOT NULL DEFAULT 0, no VARCHAR(40) NOT NULL DEFAULT '', qty BIGINT NOT NULL, total BIGINT, day VARCHAR(10) NOT NULL,
  created_at BIGINT NOT NULL, KEY ix_lots_item (item_id, id), KEY ix_lots_buy (buy_id), CONSTRAINT fk_wh_lots_item_id FOREIGN KEY (item_id) REFERENCES wh_items(id), CONSTRAINT fk_wh_lots_op_id FOREIGN KEY (op_id) REFERENCES ops(id)
);
CREATE TABLE wh_docs (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, no VARCHAR(32) NOT NULL, kind VARCHAR(12) NOT NULL, state VARCHAR(12) NOT NULL DEFAULT 'draft', from_id BIGINT NOT NULL DEFAULT 0, to_id BIGINT NOT NULL DEFAULT 0,
  person_id BIGINT NOT NULL DEFAULT 0, event_id BIGINT NOT NULL DEFAULT 0, project_id BIGINT NOT NULL DEFAULT 0, op_id BIGINT NOT NULL DEFAULT 0, day VARCHAR(10) NOT NULL, note VARCHAR(255) NOT NULL DEFAULT '',
  data MEDIUMTEXT NOT NULL DEFAULT '{}', who VARCHAR(64) NOT NULL DEFAULT '', version BIGINT NOT NULL DEFAULT 1, created_at BIGINT NOT NULL, updated_at BIGINT NOT NULL, UNIQUE KEY ux_docs_no (no), KEY ix_docs_kind (kind, id),
  KEY ix_docs_event (event_id, kind)
);
CREATE TABLE wh_doc_lines (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, doc_id BIGINT NOT NULL, item_id BIGINT NOT NULL, qty BIGINT NOT NULL, amount BIGINT, seen BIGINT, reason VARCHAR(24) NOT NULL DEFAULT '', note VARCHAR(120) NOT NULL DEFAULT '',
  KEY ix_doc_lines (doc_id, id), CONSTRAINT fk_wh_doc_lines_doc_id FOREIGN KEY (doc_id) REFERENCES wh_docs(id), CONSTRAINT fk_wh_doc_lines_item_id FOREIGN KEY (item_id) REFERENCES wh_items(id)
);
CREATE TABLE wh_moves (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, op_id BIGINT NOT NULL, item_id BIGINT NOT NULL, lot_id BIGINT, place_id BIGINT NOT NULL, qty BIGINT NOT NULL, cost BIGINT NOT NULL DEFAULT 0, sales BIGINT NOT NULL DEFAULT 0,
  reason VARCHAR(16) NOT NULL, event_id BIGINT NOT NULL DEFAULT 0, channel VARCHAR(16) NOT NULL DEFAULT '', day VARCHAR(10) NOT NULL, KEY ix_moves_sum (item_id, place_id, lot_id, qty, cost), KEY ix_moves_op (op_id),
  KEY ix_moves_day (day, reason), KEY ix_moves_lot (lot_id, qty, cost), KEY ix_moves_event (event_id, item_id), CONSTRAINT fk_wh_moves_op_id FOREIGN KEY (op_id) REFERENCES ops(id),
  CONSTRAINT fk_wh_moves_item_id FOREIGN KEY (item_id) REFERENCES wh_items(id), CONSTRAINT fk_wh_moves_lot_id FOREIGN KEY (lot_id) REFERENCES wh_lots(id), CONSTRAINT fk_wh_moves_place_id FOREIGN KEY (place_id) REFERENCES wh_places(id)
);
CREATE TABLE wh_prices (
  item_id BIGINT NOT NULL, tier VARCHAR(16) NOT NULL, price BIGINT NOT NULL, PRIMARY KEY (item_id, tier), CONSTRAINT fk_wh_prices_item_id FOREIGN KEY (item_id) REFERENCES wh_items(id)
);
CREATE TABLE pj_people (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, name VARCHAR(80) NOT NULL, kinds VARCHAR(120) NOT NULL DEFAULT '', contact VARCHAR(255) NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '', off BIGINT NOT NULL DEFAULT 0,
  version BIGINT NOT NULL DEFAULT 1, created_at BIGINT NOT NULL, updated_at BIGINT NOT NULL
);
CREATE TABLE pj_projects (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, name VARCHAR(80) NOT NULL, state VARCHAR(12) NOT NULL DEFAULT 'idea', cover VARCHAR(120) NOT NULL DEFAULT '', starts_on VARCHAR(10) NOT NULL DEFAULT '', due_on VARCHAR(10) NOT NULL DEFAULT '',
  event_id BIGINT NOT NULL DEFAULT 0, days BIGINT NOT NULL DEFAULT 0, note TEXT NOT NULL DEFAULT '', data MEDIUMTEXT NOT NULL DEFAULT '{}', version BIGINT NOT NULL DEFAULT 1, created_at BIGINT NOT NULL, updated_at BIGINT NOT NULL,
  KEY ix_projects_state (state, id)
);
CREATE TABLE pj_works (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, project_id BIGINT NOT NULL, name VARCHAR(80) NOT NULL, spec VARCHAR(120) NOT NULL DEFAULT '', plan BIGINT NOT NULL DEFAULT 0, price BIGINT NOT NULL DEFAULT 0,
  image VARCHAR(120) NOT NULL DEFAULT '', item_id BIGINT NOT NULL DEFAULT 0, product_id BIGINT NOT NULL DEFAULT 0, state VARCHAR(12) NOT NULL DEFAULT '', note VARCHAR(255) NOT NULL DEFAULT '', sort BIGINT NOT NULL DEFAULT 0,
  created_at BIGINT NOT NULL, KEY ix_works_project (project_id, sort, id), CONSTRAINT fk_pj_works_project_id FOREIGN KEY (project_id) REFERENCES pj_projects(id)
);
CREATE TABLE pj_buys (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, no VARCHAR(32) NOT NULL, kind VARCHAR(12) NOT NULL, state VARCHAR(12) NOT NULL DEFAULT 'quote', project_id BIGINT NOT NULL DEFAULT 0, person_id BIGINT NOT NULL DEFAULT 0,
  title VARCHAR(120) NOT NULL DEFAULT '', total BIGINT NOT NULL DEFAULT 0, ship BIGINT NOT NULL DEFAULT 0, due_on VARCHAR(10) NOT NULL DEFAULT '', until_on VARCHAR(10) NOT NULL DEFAULT '', op_id BIGINT NOT NULL DEFAULT 0,
  note TEXT NOT NULL DEFAULT '', data MEDIUMTEXT NOT NULL DEFAULT '{}', version BIGINT NOT NULL DEFAULT 1, created_at BIGINT NOT NULL, updated_at BIGINT NOT NULL, UNIQUE KEY ux_buys_no (no), KEY ix_buys_project (project_id, id),
  KEY ix_buys_state (state, kind)
);
CREATE TABLE pj_todos (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, title VARCHAR(160) NOT NULL, due_on VARCHAR(10) NOT NULL DEFAULT '', done_at BIGINT NOT NULL DEFAULT 0, project_id BIGINT NOT NULL DEFAULT 0, event_id BIGINT NOT NULL DEFAULT 0,
  who VARCHAR(64) NOT NULL DEFAULT '', note VARCHAR(255) NOT NULL DEFAULT '', created_at BIGINT NOT NULL, KEY ix_todos (done_at, due_on)
);
CREATE TABLE fin_accounts (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, name VARCHAR(60) NOT NULL, kind VARCHAR(12) NOT NULL, event_id BIGINT, off BIGINT NOT NULL DEFAULT 0, sort BIGINT NOT NULL DEFAULT 0, note VARCHAR(255) NOT NULL DEFAULT '',
  created_at BIGINT NOT NULL, UNIQUE KEY ux_accounts_event (event_id)
);
CREATE TABLE fin_dues (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, dir VARCHAR(4) NOT NULL, kind VARCHAR(16) NOT NULL, person_id BIGINT NOT NULL DEFAULT 0, title VARCHAR(120) NOT NULL DEFAULT '', ref_kind VARCHAR(16) NOT NULL DEFAULT '',
  ref_id BIGINT NOT NULL DEFAULT 0, event_id BIGINT NOT NULL DEFAULT 0, project_id BIGINT NOT NULL DEFAULT 0, due_on VARCHAR(10) NOT NULL DEFAULT '', closed BIGINT NOT NULL DEFAULT 0, op_id BIGINT NOT NULL DEFAULT 0,
  note VARCHAR(255) NOT NULL DEFAULT '', created_at BIGINT NOT NULL, KEY ix_dues_ref (ref_kind, ref_id, closed), KEY ix_dues_person (person_id, closed), KEY ix_dues_on (closed, due_on)
);
CREATE TABLE fin_moves (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, op_id BIGINT NOT NULL, account_id BIGINT, due_id BIGINT, amount BIGINT NOT NULL, cat VARCHAR(16) NOT NULL, event_id BIGINT NOT NULL DEFAULT 0, project_id BIGINT NOT NULL DEFAULT 0,
  channel VARCHAR(16) NOT NULL DEFAULT '', day VARCHAR(10) NOT NULL, note VARCHAR(120) NOT NULL DEFAULT '', KEY ix_fin_account (account_id, amount), KEY ix_fin_due (due_id, amount), KEY ix_fin_op (op_id),
  KEY ix_fin_day (day, cat, amount), KEY ix_fin_event (event_id, cat, amount), KEY ix_fin_project (project_id, cat, amount), CONSTRAINT fk_fin_moves_op_id FOREIGN KEY (op_id) REFERENCES ops(id),
  CONSTRAINT fk_fin_moves_account_id FOREIGN KEY (account_id) REFERENCES fin_accounts(id), CONSTRAINT fk_fin_moves_due_id FOREIGN KEY (due_id) REFERENCES fin_dues(id)
);
CREATE TABLE fin_bills (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, batch_id BIGINT NOT NULL, source VARCHAR(12) NOT NULL, no VARCHAR(96) NOT NULL, at BIGINT NOT NULL, amount BIGINT NOT NULL, kind VARCHAR(40) NOT NULL DEFAULT '',
  state VARCHAR(12) NOT NULL DEFAULT '', ref_kind VARCHAR(16) NOT NULL DEFAULT '', ref_id BIGINT NOT NULL DEFAULT 0, event_id BIGINT NOT NULL DEFAULT 0, note VARCHAR(120) NOT NULL DEFAULT '', UNIQUE KEY ux_bills (source, no),
  KEY ix_bills_at (source, at), KEY ix_bills_batch (batch_id)
);
CREATE TABLE fin_budgets (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, ref_kind VARCHAR(12) NOT NULL, ref_id BIGINT NOT NULL, cat VARCHAR(16) NOT NULL, amount BIGINT NOT NULL, updated_at BIGINT NOT NULL, UNIQUE KEY ux_budgets (ref_kind, ref_id, cat)
);
CREATE TABLE ch_maps (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, channel VARCHAR(16) NOT NULL, k VARCHAR(64) NOT NULL, name VARCHAR(200) NOT NULL, spec VARCHAR(200) NOT NULL DEFAULT '', item_id BIGINT NOT NULL DEFAULT 0, qty BIGINT NOT NULL DEFAULT 1,
  skip BIGINT NOT NULL DEFAULT 0, updated_at BIGINT NOT NULL, UNIQUE KEY ux_maps (channel, k)
);
CREATE TABLE ch_batches (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, channel VARCHAR(16) NOT NULL, kind VARCHAR(12) NOT NULL DEFAULT 'order', name VARCHAR(160) NOT NULL DEFAULT '', rows_n BIGINT NOT NULL DEFAULT 0, added BIGINT NOT NULL DEFAULT 0,
  changed BIGINT NOT NULL DEFAULT 0, state VARCHAR(12) NOT NULL DEFAULT 'done', who VARCHAR(64) NOT NULL DEFAULT '', created_at BIGINT NOT NULL, KEY ix_batches (channel, id)
);
CREATE TABLE ch_orders (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, channel VARCHAR(16) NOT NULL, no VARCHAR(64) NOT NULL, state VARCHAR(12) NOT NULL, paid BIGINT NOT NULL DEFAULT 0, refund BIGINT NOT NULL DEFAULT 0, ship BIGINT NOT NULL DEFAULT 0,
  fee BIGINT NOT NULL DEFAULT 0, day VARCHAR(10) NOT NULL, at BIGINT NOT NULL, batch_id BIGINT NOT NULL DEFAULT 0, op_id BIGINT NOT NULL DEFAULT 0, track VARCHAR(64) NOT NULL DEFAULT '', sent_at BIGINT NOT NULL DEFAULT 0,
  hash VARCHAR(64) NOT NULL DEFAULT '', note VARCHAR(255) NOT NULL DEFAULT '', updated_at BIGINT NOT NULL, UNIQUE KEY ux_ch_orders (channel, no), KEY ix_ch_state (state, sent_at, id), KEY ix_ch_batch (batch_id)
);
CREATE TABLE ch_lines (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, order_id BIGINT NOT NULL, line_no BIGINT NOT NULL, map_id BIGINT NOT NULL DEFAULT 0, name VARCHAR(200) NOT NULL, spec VARCHAR(200) NOT NULL DEFAULT '', qty BIGINT NOT NULL,
  amount BIGINT NOT NULL, UNIQUE KEY ux_ch_lines (order_id, line_no), KEY ix_ch_map (map_id), CONSTRAINT fk_ch_lines_order_id FOREIGN KEY (order_id) REFERENCES ch_orders(id)
);
CREATE TABLE st_terms (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, person_id BIGINT NOT NULL, kind VARCHAR(12) NOT NULL, title VARCHAR(80) NOT NULL DEFAULT '', mode VARCHAR(8) NOT NULL DEFAULT 'rate', value BIGINT NOT NULL DEFAULT 0,
  base BIGINT NOT NULL DEFAULT 0, event_id BIGINT NOT NULL DEFAULT 0, project_id BIGINT NOT NULL DEFAULT 0, item_id BIGINT NOT NULL DEFAULT 0, cycle BIGINT NOT NULL DEFAULT 0, data MEDIUMTEXT NOT NULL DEFAULT '{}',
  off BIGINT NOT NULL DEFAULT 0, note VARCHAR(255) NOT NULL DEFAULT '', version BIGINT NOT NULL DEFAULT 1, created_at BIGINT NOT NULL, updated_at BIGINT NOT NULL, KEY ix_terms (kind, off), KEY ix_terms_event (event_id),
  CONSTRAINT fk_st_terms_person_id FOREIGN KEY (person_id) REFERENCES pj_people(id)
);
CREATE TABLE st_sheets (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, no VARCHAR(32) NOT NULL, person_id BIGINT NOT NULL, term_id BIGINT NOT NULL DEFAULT 0, kind VARCHAR(12) NOT NULL, due_id BIGINT NOT NULL DEFAULT 0, event_id BIGINT NOT NULL DEFAULT 0,
  project_id BIGINT NOT NULL DEFAULT 0, from_day VARCHAR(10) NOT NULL DEFAULT '', to_day VARCHAR(10) NOT NULL DEFAULT '', state VARCHAR(12) NOT NULL DEFAULT 'open', total BIGINT NOT NULL DEFAULT 0, op_id BIGINT NOT NULL DEFAULT 0,
  data MEDIUMTEXT NOT NULL DEFAULT '{}', who VARCHAR(64) NOT NULL DEFAULT '', version BIGINT NOT NULL DEFAULT 1, created_at BIGINT NOT NULL, updated_at BIGINT NOT NULL, UNIQUE KEY ux_sheets_no (no), KEY ix_sheets (state, id),
  CONSTRAINT fk_st_sheets_person_id FOREIGN KEY (person_id) REFERENCES pj_people(id)
);
CREATE TABLE st_lines (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, sheet_id BIGINT NOT NULL, item_id BIGINT NOT NULL DEFAULT 0, name VARCHAR(200) NOT NULL, brought BIGINT NOT NULL DEFAULT 0, sold BIGINT NOT NULL DEFAULT 0, back BIGINT NOT NULL DEFAULT 0,
  gross BIGINT NOT NULL DEFAULT 0, fee BIGINT NOT NULL DEFAULT 0, amount BIGINT NOT NULL DEFAULT 0, note VARCHAR(120) NOT NULL DEFAULT '', KEY ix_st_lines (sheet_id, id),
  CONSTRAINT fk_st_lines_sheet_id FOREIGN KEY (sheet_id) REFERENCES st_sheets(id)
);
CREATE TABLE af_refunds (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, no VARCHAR(32) NOT NULL, kind VARCHAR(12) NOT NULL, ref_kind VARCHAR(16) NOT NULL DEFAULT '', ref_id BIGINT NOT NULL DEFAULT 0, ref_no VARCHAR(64) NOT NULL DEFAULT '',
  event_id BIGINT NOT NULL DEFAULT 0, channel VARCHAR(16) NOT NULL DEFAULT '', amount BIGINT NOT NULL DEFAULT 0, account_id BIGINT NOT NULL DEFAULT 0, op_id BIGINT NOT NULL DEFAULT 0, state VARCHAR(12) NOT NULL DEFAULT 'done',
  day VARCHAR(10) NOT NULL, note VARCHAR(255) NOT NULL DEFAULT '', who VARCHAR(64) NOT NULL DEFAULT '', created_at BIGINT NOT NULL, updated_at BIGINT NOT NULL, UNIQUE KEY ux_refunds_no (no), KEY ix_refunds_ref (ref_kind, ref_id)
);
CREATE TABLE af_lines (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, refund_id BIGINT NOT NULL, item_id BIGINT NOT NULL, qty BIGINT NOT NULL, place_id BIGINT NOT NULL DEFAULT 0, amount BIGINT NOT NULL DEFAULT 0, note VARCHAR(120) NOT NULL DEFAULT '',
  KEY ix_af_lines (refund_id, id), CONSTRAINT fk_af_lines_refund_id FOREIGN KEY (refund_id) REFERENCES af_refunds(id), CONSTRAINT fk_af_lines_item_id FOREIGN KEY (item_id) REFERENCES wh_items(id)
);
CREATE TABLE att_files (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, ref_kind VARCHAR(16) NOT NULL, ref_id BIGINT NOT NULL, file VARCHAR(80) NOT NULL, original VARCHAR(200) NOT NULL DEFAULT '', size BIGINT NOT NULL, tag VARCHAR(16) NOT NULL DEFAULT '',
  who VARCHAR(64) NOT NULL DEFAULT '', created_at BIGINT NOT NULL, KEY ix_files_ref (ref_kind, ref_id), KEY ix_files_file (file)
);
CREATE TABLE erp_marks (
  kind VARCHAR(24) NOT NULL, ref_id BIGINT NOT NULL, v VARCHAR(64) NOT NULL DEFAULT '', who VARCHAR(64) NOT NULL DEFAULT '', at BIGINT NOT NULL, PRIMARY KEY (kind, ref_id)
);
-- 后来加的列、索引写在这里：老库启动时会补上
ALTER TABLE products ADD COLUMN IF NOT EXISTS off_at BIGINT NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS ix_orders_updated ON orders (updated_at);
CREATE INDEX IF NOT EXISTS ix_audit_who ON audit (who, id);
