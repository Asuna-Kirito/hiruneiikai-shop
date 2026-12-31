#!/usr/bin/env bash
# deploy.sh 的 Docker 方式：询问、安装、更新、坏版退回、清空、和直接安装来回换，数据都在
set -Eeuo pipefail
ROOT=$PWD
bad() { set +e; trap - ERR; echo "✗ 第 $1 行：$2"; cd /opt/shop && sudo docker compose --profile web ps -a; for c in shop web db; do echo "--- $c"; sudo docker logs shop-$c-1 --tail 25 2>&1 | grep -v 'Access denied'; done; sudo ls -la /opt/shop/data; bash "$ROOT/test/linux/hc.sh"; exit 1; }
trap 'bad $LINENO "$BASH_COMMAND"' ERR
say() { printf '\n\033[1;35m### %s\033[0m\n' "$*"; }
W=$(mktemp -d); B=http://127.0.0.1; J=$(mktemp); sudo systemctl stop nginx apache2 2>/dev/null || true
req() { curl -sS -b "$J" -c "$J" -X "$1" -H 'Content-Type: application/json' ${3:+-d "$3"} "$B$2"; }
login() { req POST /api/admin/login "{\"user\":\"admin\",\"password\":\"$1\"}"; }
unpack() { mkdir -p "$W/$2"; tar -xzf "$1" -C "$W/$2"; }
have_data() { for _ in $(seq 20); do curl -fsS $B/api/catalog 2>/dev/null | grep >/dev/null 容器商品 && return 0; sleep 1; done; return 1; }

say "第一次装：脚本会问，选 2"
unpack dist/shop.tar.gz a; (cd "$W/a" && printf '2\n' | script -qec "sudo bash deploy.sh --no-upgrade" /dev/null) | tee "$W/a.txt" | tail -n 25; grep >/dev/null '装成哪种' "$W/a.txt"; [ "$(cat /opt/shop/.mode)" = docker ]
sudo docker ps --format '{{.Names}} {{.Status}}'; sudo docker ps --format '{{.Names}}' | sort | tr '\n' ' ' | grep >/dev/null 'shop-db-1 shop-shop-1 shop-web-1'; curl -fsS $B/ | grep >/dev/null 午睡委员会; ! systemctl is-enabled shop 2>/dev/null; systemctl is-active shop-health.timer
PW="$(sudo sed -n 's/^ADMIN_PASSWORD=//p' /opt/shop/.env)"; login "$PW" | grep >/dev/null mustChange; req PUT /api/admin/me/password "{\"old\":\"$PW\",\"password\":\"linux-pass-1\"}" >/dev/null; login linux-pass-1 | grep >/dev/null super
E1=$(req POST /api/admin/events '{"name":"场","status":"on","accepting":true}' | grep -o '"id":[0-9]*' | head -1 | cut -d: -f2); req POST /api/admin/products "{\"name\":\"容器商品\",\"description\":\"\",\"images\":[],\"status\":\"on\",\"sort\":0,\"events\":[$E1],\"skus\":[{\"specName\":\"A\",\"price\":1000,\"stock\":{\"$E1\":5}}]}" >/dev/null; have_data
[ "$(sudo ss -ltnH 'sport = :3000' | grep -c '127.0.0.1')" = 1 ]; ! sudo ss -ltnH 'sport = :3000' | grep -v '127.0.0.1'   # 网站只开给本机，外面走 Nginx
req POST /api/admin/backup '{}' | grep >/dev/null '"ok":true'; sudo ls /opt/shop/backups

say "实时推送不缓冲；一键维护"
(timeout 4 curl -sN $B/api/stream || true) | grep >/dev/null retry; req PUT /api/admin/maintenance '{"on":true}' >/dev/null; [ "$(curl -s -o /dev/null -w '%{http_code}' $B/)" = 503 ]; req PUT /api/admin/maintenance '{"on":false}' >/dev/null

say "再跑一次就是更新：不再问，数据和密码都在"
(cd "$W/a" && sudo bash deploy.sh --no-upgrade </dev/null) >"$W/b.txt"; ! grep '装成哪种\|没通过' "$W/b.txt"; have_data; login linux-pass-1 | grep >/dev/null super

say "坏版本：退回旧镜像"
unpack dist/shop.tar.gz bad; echo 'process.exit(1)' > "$W/bad/server.js"; if (cd "$W/bad" && sudo bash deploy.sh --no-upgrade) >"$W/c.txt" 2>&1; then echo 居然装上了; exit 1; fi; grep 已退回 "$W/c.txt"; have_data; login linux-pass-1 | grep >/dev/null super

say "数据库被强杀：自己起来，数据还在"
sudo docker kill -s KILL shop-db-1; for _ in $(seq 40); do [ "$(sudo docker inspect -f '{{.State.Health.Status}}' shop-db-1)" = healthy ] && break; sudo docker start shop-db-1 >/dev/null 2>&1 || true; sleep 1; done; have_data

say "卡死会自动重启"
sudo docker kill -s STOP shop-shop-1; for _ in 1 2 3; do sudo systemctl start shop-health.service || true; done; have_data

say "换成直接安装，再换回来"
(cd "$W/a" && sudo bash deploy.sh --host --no-upgrade) >"$W/d.txt" || { tail -40 "$W/d.txt"; exit 1; }; [ "$(cat /opt/shop/.mode)" = host ]; systemctl is-active shop nginx; [ -z "$(sudo docker ps -q)" ]; have_data; login linux-pass-1 | grep >/dev/null super; sudo ls /opt/shop/data | grep >/dev/null "^shop.db$"
req POST /api/admin/events '{"name":"直接装时加的","status":"on","accepting":true}' >/dev/null
(cd "$W/a" && sudo bash deploy.sh --docker --no-upgrade) >"$W/e.txt" || { tail -40 "$W/e.txt"; exit 1; }; [ "$(cat /opt/shop/.mode)" = docker ]; ! systemctl is-active shop; have_data; login linux-pass-1 | grep >/dev/null super; curl -fsS $B/api/catalog | grep >/dev/null 直接装时加的; req GET /api/admin/system | grep >/dev/null '"db":"mariadb"'

say "真的来刷：自动封、防火墙丢掉、别人不受影响"
. test/linux/guard.sh; guard_test

say "日常命令、清空、卸载"
sudo bash "$W/a/deploy.sh" status; sudo bash "$W/a/deploy.sh" restart; sudo bash "$W/a/deploy.sh" backup; P2=$(sudo bash "$W/a/deploy.sh" password | sed -n 's/.*新密码：\([A-Za-z0-9]*\).*/\1/p'); login "$P2" | grep >/dev/null mustChange
printf 'CLEAR\n' | sudo bash /opt/shop/tools/clean.sh; [ "$(curl -fsS $B/api/catalog)" = '{"events":[],"products":[],"shelf":{"low":10,"newFirst":true,"hotFirst":true,"lines":{}},"deals":[]}' ]; C=$(sudo ls -d /opt/shop/cleared-*); cd /opt/shop; sudo docker compose stop shop; sudo rm -rf data; sudo mv "$C" data; sudo docker compose start shop; cd - >/dev/null; have_data   # 清空了还能放回来
printf 'yes\n' | sudo bash "$W/a/deploy.sh" uninstall; [ -z "$(sudo docker ps -q)" ]
echo; echo "✓ Docker 部署全部通过"
