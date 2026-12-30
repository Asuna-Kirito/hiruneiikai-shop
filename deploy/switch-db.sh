#!/usr/bin/env bash
# 换数据库，直接安装的网站用。由 shop-update 调用：
#   sudo shop-update --to-mariadb    装好 MariaDB，把数据搬进去
#   sudo shop-update --to-sqlite     搬回一个文件
# 搬之前先备份，搬的时候逐表核对行数。哪一步不成，都回到原来的数据库，数据不动
set -Eeuo pipefail
export LC_ALL=C PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"
umask 022
DIR="${SHOP_DIR:-/opt/shop}" APP=shop RUN_USER=shop TO="${1:-}" UNDO="" D=/etc/systemd/system/shop.service.d
say()  { printf '\033[1;36m==>\033[0m %s\n' "$*"; }
die()  { trap - ERR; printf '\033[1;31m[x]\033[0m %s\n' "$*" >&2; if [ -n "$UNDO" ]; then local u="$UNDO"; UNDO=""; "$u"; fi; exit 1; }
trap 'die "第 $LINENO 行出错：$BASH_COMMAND"' ERR
env_get() { sed -n "s/^$1=//p" "$DIR/.env" | tail -n 1; }
env_del() { sed -i -e "/^$1=/d" -e '$a\' "$DIR/.env"; }
app_node() { (cd "$DIR" && setpriv --reuid="$RUN_USER" --regid="$RUN_USER" --clear-groups /opt/node/bin/node "$@"); }
health() { curl -sS -m 5 "http://127.0.0.1:$PORT/healthz" 2>/dev/null | grep -qE '"ok":true|"code":"(disk_low|db_corrupt)"'; }
up() { local i; for i in $(seq "$1"); do if health; then return 0; fi; sleep 1; done; return 1; }

[ "$(id -u)" = 0 ] || die "要用 root 运行"
[ -f "$DIR/server.js" ] && [ -f "$DIR/.env" ] || die "$DIR 里没有装好的网站"
if [ "$(cat "$DIR/.mode" 2>/dev/null || true)" = docker ]; then say "Docker 方式本来就用 MariaDB，不用换"; exit 0; fi
PORT="$(env_get PORT)"; PORT="${PORT:-3000}"; URL="$(env_get DB_URL)"

back_to_sqlite() {
  say "回到原来的数据库"; systemctl stop "$APP" || true; env_del DB_URL; rm -rf "$D"; systemctl daemon-reload
  if [ -f "$DIR/data/shop.db.moved" ] && [ ! -f "$DIR/data/shop.db" ]; then mv "$DIR/data/shop.db.moved" "$DIR/data/shop.db"; fi; rm -f "$DIR/data/db.json"
  systemctl start "$APP" "$APP-health.timer" || true
  if up 60; then say "网站恢复了，还是用 SQLite，数据没动"; else say "网站没起来，看 sudo journalctl -u $APP -n 30"; fi
}
back_to_maria() {
  say "回到原来的数据库"; systemctl stop "$APP" || true
  if [ -f "$DIR/data/db.json.moved" ] && [ ! -f "$DIR/data/db.json" ]; then rm -f "$DIR/data/shop.db" "$DIR/data/shop.db-wal" "$DIR/data/shop.db-shm"; mv "$DIR/data/db.json.moved" "$DIR/data/db.json"; fi
  env_del DB_URL; printf 'DB_URL=%s\n' "$URL" >> "$DIR/.env"; systemctl start "$APP" "$APP-health.timer" || true
  if up 60; then say "网站恢复了，还是用 MariaDB，数据没动"; else say "网站没起来，看 sudo journalctl -u $APP -n 30"; fi
}

case "$TO" in
mariadb)
  if [ -n "$URL" ]; then say "已经在用 MariaDB，不用换"; exit 0; fi
  mem=$(($(sed -n 's/^MemTotal: *\([0-9]*\).*/\1/p' /proc/meminfo) / 1024)); [ "$mem" -ge 900 ] || die "内存只有 ${mem}MB，跑不动 MariaDB，至少要 1GB。什么都没改"
  free=$(($(df -Pk /var | awk 'NR==2{print $4}') / 1024)); [ "$free" -ge 1500 ] || die "磁盘只剩 ${free}MB，至少要空出 1.5GB。什么都没改"
  FRESH=0
  if ! command -v mariadbd >/dev/null 2>&1; then
    if command -v mysqld >/dev/null 2>&1; then die "这台机器上已经装了 MySQL，再装 MariaDB 会冲突。什么都没改"; fi
    say "安装 MariaDB"; FRESH=1
    if command -v apt-get >/dev/null; then
      apt-get -o DPkg::Lock::Timeout=300 update -qq || true
      DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=l apt-get -o DPkg::Lock::Timeout=300 install -y -qq mariadb-server >/tmp/$APP-mariadb.log 2>&1 || { tail -n 20 /tmp/$APP-mariadb.log; die "MariaDB 没装上，网站没动"; }
    elif command -v dnf >/dev/null; then dnf -y -q install mariadb-server >/tmp/$APP-mariadb.log 2>&1 || { tail -n 20 /tmp/$APP-mariadb.log; die "MariaDB 没装上，网站没动"; }
    else die "这个系统要自己先装 mariadb-server，装好再运行一次"; fi
  fi
  if [ "$FRESH" = 1 ]; then # 是我们装的才改它的配置；本来就有的，可能别的网站也在用，不碰
    C=/etc/mysql/mariadb.conf.d; [ -d "$C" ] || C=/etc/my.cnf.d; pool=$((mem / 6)); [ "$pool" -ge 128 ] || pool=128; [ "$pool" -le 2048 ] || pool=2048
    printf '# 午睡委员会网站：只给本机用，每一笔都落盘才算成功\n[mysqld]\nbind-address=127.0.0.1\ninnodb_flush_log_at_trx_commit=1\ninnodb_buffer_pool_size=%sM\nmax_connections=40\nmax_allowed_packet=64M\nperformance_schema=OFF\nskip_log_bin\n' "$pool" > "$C/99-$APP.cnf"
  fi
  systemctl enable -q mariadb; if [ "$FRESH" = 1 ]; then systemctl restart mariadb; else systemctl start mariadb; fi
  sql() { mariadb --protocol=socket -N -B "$@"; }
  for _ in $(seq 30); do if sql -e 'SELECT 1' >/dev/null 2>&1; then break; fi; sleep 1; done
  sql -e 'SELECT 1' >/dev/null 2>&1 || die "root 进不去 MariaDB（可能设过密码）。网站没动"
  VER="$(sql -e "SELECT SUBSTRING_INDEX(VERSION(),'-',1)")"; [ "$(printf '10.11\n%s\n' "$VER" | sort -V | head -n 1)" = 10.11 ] || die "MariaDB $VER 太旧，要 10.11 以上。网站没动"
  PW="$(head -c 24 /dev/urandom | base64 | tr -d '/+=\n')"
  # 只能碰 shop_ 开头的库
  for h in 127.0.0.1 localhost; do printf "CREATE USER IF NOT EXISTS 'shop_web'@'%s'; ALTER USER 'shop_web'@'%s' IDENTIFIED BY '%s'; GRANT ALL PRIVILEGES ON \`shop\\\\_%%\`.* TO 'shop_web'@'%s';\n" "$h" "$h" "$PW" "$h"; done | sql
  NEW="mariadb://shop_web:$PW@127.0.0.1:3306/shop"
  TRY_URL="$NEW" app_node --input-type=module -e "const { connect } = await import('$DIR/src/db/transfer.js'); const c = await connect(process.env.TRY_URL); await c.end();" || die "装好了但连不上 MariaDB，网站没动"
  say "先备份一份"; app_node tools/backup.js --before-update || die "备份没成功，没有换"
  say "停下网站，搬数据"; UNDO=back_to_sqlite
  systemctl stop "$APP-health.timer" "$APP"
  mkdir -p "$D"; printf '[Unit]\nAfter=mariadb.service\nWants=mariadb.service\n' > "$D/db.conf"; systemctl daemon-reload
  env_del DB_URL; printf 'DB_URL=%s\n' "$NEW" >> "$DIR/.env"
  systemctl start "$APP"; up "${SHOP_WAIT:-600}" && [ -f "$DIR/data/db.json" ] || { journalctl -u "$APP" -n 15 --no-pager || true; die "没搬成"; }
  UNDO=""; systemctl start "$APP-health.timer"
  say "换好了：现在用 MariaDB $VER，密码随机生成，只有本机连得上"
  echo "    想换回来：sudo shop-update --to-sqlite" ;;
sqlite)
  if [ -z "$URL" ]; then say "已经在用 SQLite，不用换"; exit 0; fi
  say "先备份一份"; app_node tools/backup.js --before-update || die "备份没成功，没有换"
  say "停下网站，搬数据"; UNDO=back_to_maria
  systemctl stop "$APP-health.timer" "$APP"; app_node tools/db.js to-sqlite || die "没搬成"
  env_del DB_URL; systemctl start "$APP"; up 120 || { journalctl -u "$APP" -n 15 --no-pager || true; die "换了以后没起来"; }
  UNDO=""; rm -rf "$D"; systemctl daemon-reload; systemctl start "$APP-health.timer"
  say "换好了：现在用 SQLite。MariaDB 还装着，里面的旧数据没删" ;;
*) die "用法：sudo shop-update --to-mariadb，或者 --to-sqlite" ;;
esac
