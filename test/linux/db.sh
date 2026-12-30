# 直接安装的网站换成 MariaDB 再换回来：数据都在、备份更新照常、不成能退回。用到外面的 req、B、W
db_test() {
  local new="$1" was sha; kind() { req GET /api/admin/system | grep -o '"db":"[a-z]*"' | cut -d'"' -f4; }; orders() { req GET '/api/admin/orders?shelf=0' | grep -o '"total":[0-9]*' | head -1; }
  was="$(orders)"; [ "$(kind)" = sqlite ]
  if command -v mysqld >/dev/null; then # GitHub 的机器自带 MySQL：正好看看会不会拦住
    if sudo shop-update --to-mariadb >"$W/db0.txt" 2>&1; then echo "有 MySQL 也硬装"; return 1; fi; grep 已经装了 "$W/db0.txt"; [ "$(kind)" = sqlite ]; sudo systemctl stop mysql || true; sudo DEBIAN_FRONTEND=noninteractive apt-get purge -y -qq 'mysql-*' >/dev/null; sudo rm -rf /var/lib/mysql /etc/mysql
  fi
  sudo shop-update --to-mariadb >"$W/db1.txt" 2>&1 || { cat "$W/db1.txt"; return 1; }; cat "$W/db1.txt"; [ "$(kind)" = mariadb ]; [ "$(orders)" = "$was" ]; curl -fsS $B/api/catalog | grep >/dev/null 老商品; sudo stat -c %a /opt/shop/.env | grep -x 640; ! sudo ss -ltnH 'sport = :3306' | grep -v 127.0.0.1; ! sudo grep DB_URL= /var/log/shop-update.log
  sudo shop-update --to-mariadb | grep 已经在用; sudo shop-update --reset-password >/dev/null 2>&1; sudo true
  sudo bash /opt/shop/deploy.sh backup >/dev/null; sudo systemctl start shop-backup.service; sudo systemctl restart mariadb; for _ in $(seq 40); do curl -fsS $B/healthz 2>/dev/null | grep -q '"ok":true' && break; sleep 1; done; curl -fsS $B/healthz | grep '"ok":true'
  P="$(sudo sed -n 's/^ADMIN_PASSWORD=//p' /opt/shop/.env)"; req POST /api/admin/login "{\"user\":\"admin\",\"password\":\"$P\"}" >/dev/null; req PUT /api/admin/me/password "{\"old\":\"$P\",\"password\":\"linux-pass-3\"}" >/dev/null; req POST /api/admin/login '{"user":"admin","password":"linux-pass-3"}' | grep >/dev/null super
  echo "--- 用着 MariaDB 更新；新版起不来能退回"; (cd "$new" && sudo bash deploy.sh --no-upgrade) >"$W/db2.txt" 2>&1 || { tail -30 "$W/db2.txt"; return 1; }; grep "MariaDB 正常" "$W/db2.txt"; [ "$(kind)" = mariadb ]; [ "$(orders)" = "$was" ]
  rm -rf "$W/dbbad"; cp -r "$new" "$W/dbbad"; echo 'process.exit(1)' > "$W/dbbad/server.js"; if (cd "$W/dbbad" && sudo bash deploy.sh --no-upgrade) >"$W/db3.txt" 2>&1; then echo 居然成功了; return 1; fi; grep 已退回 "$W/db3.txt"; [ "$(kind)" = mariadb ]; [ "$(orders)" = "$was" ]
  echo "--- 换回来"; sudo shop-update --to-sqlite; [ "$(kind)" = sqlite ]; [ "$(orders)" = "$was" ]; ! sudo grep '^DB_URL=.' /opt/shop/.env
  echo "--- 换到一半失败：自动退回"; sudo cp /opt/shop/src/db/schema.maria.sql "$W/ddl"; echo 'CREATE TABLE 坏的 (;' | sudo tee -a /opt/shop/src/db/schema.maria.sql >/dev/null; if sudo SHOP_WAIT=12 bash /opt/shop/deploy/switch-db.sh mariadb >"$W/db4.txt" 2>&1; then echo 居然成功了; return 1; fi; grep 网站恢复了 "$W/db4.txt" || { cat "$W/db4.txt"; return 1; }; sudo cp "$W/ddl" /opt/shop/src/db/schema.maria.sql; [ "$(kind)" = sqlite ]; [ "$(orders)" = "$was" ]
  echo "--- 用着 MariaDB 清空，还能放回来"; sudo shop-update --to-mariadb >/dev/null; printf 'CLEAR\n' | sudo bash /opt/shop/tools/clean.sh >/dev/null; [ "$(curl -fsS $B/api/catalog)" = '{"events":[],"products":[]}' ]; C=$(sudo ls -d /opt/shop/cleared-* | tail -1); sudo systemctl stop shop; sudo rm -rf /opt/shop/data; sudo mv "$C" /opt/shop/data; sudo systemctl start shop; for _ in $(seq 30); do curl -fsS $B/api/catalog 2>/dev/null | grep -q 老商品 && break; sleep 1; done; curl -fsS $B/api/catalog | grep >/dev/null 老商品; echo "✓ 换数据库全部通过"
}
