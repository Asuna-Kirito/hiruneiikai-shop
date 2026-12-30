#!/usr/bin/env bash
# 一键清空：把整个网站的数据清掉，回到刚装好的样子。在服务器上运行：
#
#   sudo bash /opt/shop/tools/clean.sh           清空，会先问一遍
#   sudo bash /opt/shop/tools/clean.sh --purge   连清空前留的那份、以前的备份一起彻底删掉
#
# 清掉：商品、展会、订单、公告、主页内容、图片、账号、设置、操作记录。
# 不动：网站程序、域名、HTTPS 证书、.env 里除密码以外的配置。
# 清空前的数据会挪到 /opt/shop/cleared-时间，后悔了还能放回来。
set -Eeuo pipefail
umask 027
DIR="${SHOP_DIR:-/opt/shop}" APP=shop RUN_USER=shop PURGE=0 YES=0
say() { printf '\033[1;36m==>\033[0m %s\n' "$*"; }
die() { printf '\033[1;31m[x]\033[0m %s\n' "$*" >&2; exit 1; }
trap 'die "第 $LINENO 行出错，已停下。数据没有删，看看 $DIR 里的 data 或 cleared-* 文件夹"' ERR
for a in "$@"; do case "$a" in --purge) PURGE=1 ;; --yes) YES=1 ;; -h|--help) sed -n '2,11p' "$0"; exit 0 ;; *) die "不认识的参数：$a" ;; esac; done
[ "$(id -u)" = 0 ] || die "要用 root 运行：sudo bash $0"
[ -f "$DIR/server.js" ] && [ -d "$DIR/data" ] || die "$DIR 里没有装好的网站"
command -v systemctl >/dev/null || die "没有 systemd。手动用 Docker 的话，看 docs/DEPLOY.md「用 Docker」里的清空办法"
BOX=0; if [ "$(cat "$DIR/.mode" 2>/dev/null || true)" = docker ]; then BOX=1; fi
up()   { if [ "$BOX" = 1 ]; then (cd "$DIR" && docker compose up -d --no-build --force-recreate shop); else systemctl start "$APP"; fi; }
down() { if [ "$BOX" = 1 ]; then (cd "$DIR" && docker compose stop shop); else systemctl stop "$APP"; fi; }

echo; echo "要清空的网站：$DIR"; du -sh "$DIR/data" | awk '{print "现在的数据：" $1}'
[ "$PURGE" = 0 ] && echo "清空前的数据会挪到 $DIR/cleared-…，可以放回来" || echo "这次会彻底删除，备份也一起删，找不回来"
if [ "$YES" = 0 ]; then read -r -p "输入 CLEAR 确认，别的都算取消：" x; [ "$x" = CLEAR ] || { echo "已取消，什么都没动"; exit 0; }; fi

say "停掉网站"
systemctl stop "$APP-health.timer" 2>/dev/null || true
down
# MariaDB 里的数据先搬成一个文件，和图片放在一起，才放得回来
if [ "$BOX" = 1 ]; then (cd "$DIR" && docker compose run --rm -T shop node tools/db.js to-sqlite) || { up; die "MariaDB 的数据没搬出来，什么都没清"; }
elif grep -q "^DB_URL=." "$DIR/.env" 2>/dev/null; then (cd "$DIR" && setpriv --reuid="$RUN_USER" --regid="$RUN_USER" --clear-groups /opt/node/bin/node tools/db.js to-sqlite) || { up; die "MariaDB 的数据没搬出来，什么都没清"; }; fi
TO="$DIR/cleared-$(date +%Y%m%d-%H%M%S)"
mv "$DIR/data" "$TO"
OWN="$RUN_USER"; if [ "$BOX" = 1 ]; then OWN=1000; fi
install -d -m 750 -o "$OWN" -g "$OWN" "$DIR/data"
PW="$(head -c 24 /dev/urandom | base64 | tr -d '/+=' | cut -c1-18)"
touch "$DIR/.env"; sed -i -e '/^ADMIN_PASSWORD=/d' -e '$a\' "$DIR/.env"; printf 'ADMIN_PASSWORD=%s\n' "$PW" >> "$DIR/.env"
if command -v restorecon >/dev/null; then restorecon -RF "$DIR/data" "$DIR/.env" >/dev/null 2>&1 || true; fi
PORT="$(sed -n 's/^PORT=//p' "$DIR/.env" | tail -n 1)"; PORT="${PORT:-3000}"
say "重新启动"
up
ok=0; for _ in $(seq 1 30); do if curl -sS -m 5 "http://127.0.0.1:$PORT/healthz" 2>/dev/null | grep -qE '"ok":true|"code":"(disk_low|db_corrupt)"'; then ok=1; break; fi; sleep 1; done
if [ "$ok" = 0 ]; then
  down || true; rm -rf "$DIR/data"; mv "$TO" "$DIR/data"; up || true
  die "清空后没启动起来，已经把原来的数据放回去。看日志：sudo bash deploy.sh logs"
fi
systemctl start "$APP-health.timer" 2>/dev/null || true
if [ "$PURGE" = 1 ]; then rm -rf "$DIR"/cleared-* "$DIR"/backups/*; fi
USER_NAME="$(sed -n 's/^ADMIN_USER=//p' "$DIR/.env" | tail -n 1)"
echo; say "已清空，网站是新的了"
echo "  后台账号 ${USER_NAME:-admin}"
echo "  初始密码 $PW   （第一次登录会要求改掉）"
[ "$PURGE" = 1 ] || { echo "  原来的数据在 $TO"; if [ "$BOX" = 1 ]; then echo "  放回来：cd $DIR && sudo docker compose stop shop && sudo rm -rf data && sudo mv $TO data && sudo docker compose start shop"; else echo "  放回来：sudo systemctl stop $APP && sudo rm -rf $DIR/data && sudo mv $TO $DIR/data && sudo systemctl start $APP"; fi; echo "  确定不要了：sudo rm -rf $TO"; }
