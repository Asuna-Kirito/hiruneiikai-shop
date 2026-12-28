-- MariaDB 10.6+ 等价结构。默认部署用 SQLite，不需要这个文件；
-- 只有要多机部署时才迁移，届时需把 src/db.js 换成 MariaDB 驱动（异步）。
SET NAMES utf8mb4;

CREATE TABLE products (
  id          BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
  name        VARCHAR(80)  NOT NULL,
  description TEXT         NOT NULL,
  category    VARCHAR(12)  NOT NULL DEFAULT '',
  images      JSON         NOT NULL,
  status      ENUM('on','off','deleted') NOT NULL DEFAULT 'on',
  sort        INT          NOT NULL DEFAULT 0,
  buy_limit   INT UNSIGNED NOT NULL DEFAULT 0,
  listed      TINYINT(1)   NOT NULL DEFAULT 0,
  created_at  BIGINT       NOT NULL,
  updated_at  BIGINT       NOT NULL,
  KEY ix_products_list (status, sort, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE skus (
  id         BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
  product_id BIGINT UNSIGNED NOT NULL,
  spec_name  VARCHAR(60)  NOT NULL,
  price      INT UNSIGNED NOT NULL,
  stock      INT UNSIGNED NULL,
  position   INT          NOT NULL DEFAULT 0,
  deleted    TINYINT(1)   NOT NULL DEFAULT 0,
  KEY ix_skus_product (product_id, deleted, position),
  CONSTRAINT fk_skus_product FOREIGN KEY (product_id) REFERENCES products(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE orders (
  id              BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
  order_no        VARCHAR(20)  NOT NULL,
  pickup_code     CHAR(4)      NOT NULL,
  watch_key       VARCHAR(32)  NOT NULL,
  visitor_id      VARCHAR(64)  NOT NULL DEFAULT '',
  ip_tag          CHAR(12)     NOT NULL DEFAULT '',
  customer_label  VARCHAR(20)  NOT NULL DEFAULT '',
  total_amount    INT UNSIGNED NOT NULL,
  status          ENUM('pending','picked_up','cancelled') NOT NULL DEFAULT 'pending',
  version         INT          NOT NULL DEFAULT 1,
  idempotency_key VARCHAR(64)  NOT NULL,
  request_hash    CHAR(64)     NOT NULL,
  created_at      BIGINT       NOT NULL,
  updated_at      BIGINT       NOT NULL,
  pending_since   BIGINT       NOT NULL DEFAULT 0,
  picked_up_at    BIGINT       NULL,
  cancelled_at    BIGINT       NULL,
  cancel_by       VARCHAR(10)  NOT NULL DEFAULT '',
  -- MariaDB 没有部分索引：用生成列模拟，非待取件时为 NULL，唯一索引允许多个 NULL
  active_code     CHAR(4) AS (IF(status = 'pending', pickup_code, NULL)) STORED,
  UNIQUE KEY ux_orders_no (order_no),
  UNIQUE KEY ux_orders_idem (idempotency_key),
  UNIQUE KEY ux_orders_active_code (active_code),
  KEY ix_orders_status (status, id),
  KEY ix_orders_code (pickup_code),
  KEY ix_orders_created (created_at),
  KEY ix_orders_picked (picked_up_at),
  KEY ix_orders_visitor (visitor_id, status),
  KEY ix_orders_ip (ip_tag, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE order_items (
  id         BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
  order_id   BIGINT UNSIGNED NOT NULL,
  sku_id     BIGINT UNSIGNED NOT NULL,
  product_id BIGINT UNSIGNED NOT NULL,
  name       VARCHAR(80)  NOT NULL,
  spec       VARCHAR(60)  NOT NULL,
  image      VARCHAR(255) NOT NULL DEFAULT '',
  price      INT UNSIGNED NOT NULL,
  qty        INT UNSIGNED NOT NULL,
  held       TINYINT(1)   NOT NULL DEFAULT 1,
  KEY ix_items_order (order_id),
  KEY ix_items_product (product_id, order_id),
  CONSTRAINT fk_items_order FOREIGN KEY (order_id) REFERENCES orders(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE promo_config (
  id TINYINT PRIMARY KEY, taobao_qr VARCHAR(255) NOT NULL DEFAULT '', pdd_qr VARCHAR(255) NOT NULL DEFAULT '',
  qq_qr VARCHAR(255) NOT NULL DEFAULT '', qq_group_no VARCHAR(20) NOT NULL DEFAULT '',
  promo_text TEXT NOT NULL, enabled TINYINT(1) NOT NULL DEFAULT 1
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE site_config (id TINYINT PRIMARY KEY, data JSON NOT NULL) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE rules_config (id TINYINT PRIMARY KEY, data JSON NOT NULL) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE audit (id BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT, at BIGINT NOT NULL, action VARCHAR(40) NOT NULL, detail VARCHAR(300) NOT NULL DEFAULT '', KEY ix_audit_at (at)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE meta (k VARCHAR(40) PRIMARY KEY, v VARCHAR(300) NOT NULL) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE media (name VARCHAR(40) PRIMARY KEY, original VARCHAR(200) NOT NULL DEFAULT '', size INT UNSIGNED NOT NULL, created_at BIGINT NOT NULL, KEY ix_media_time (created_at, name)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE sessions (token_hash CHAR(64) PRIMARY KEY, expires_at BIGINT NOT NULL) ENGINE=InnoDB;
