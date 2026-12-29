#!/usr/bin/env bash
# 容器起来之后的检查
set -Eeuo pipefail
trap 'echo "✗ 第 $LINENO 行：$BASH_COMMAND"' ERR
B=http://127.0.0.1:3000
curl -fsS $B/healthz; echo
curl -fsS $B/ | grep >/dev/null '午睡委员会'
[ "$(curl -s $B/api/catalog)" = '{"events":[],"products":[]}' ]                    # 正式环境从空的开始
PW="$(docker compose exec -T shop sed -n 's/^ADMIN_PASSWORD=//p' /data/.env)"; [ -n "$PW" ]
J=$(mktemp); post() { curl -sS -b "$J" -c "$J" -X "$1" -H 'Content-Type: application/json' -d "$3" "$B$2"; }
post POST /api/admin/login "{\"user\":\"admin\",\"password\":\"$PW\"}" | grep >/dev/null '"mustChange":true'
post GET /api/admin/orders '' 2>/dev/null | grep >/dev/null MUST_CHANGE_PASSWORD
post PUT /api/admin/me/password "{\"old\":\"$PW\",\"password\":\"linux-pass-1\"}" | grep >/dev/null '"again":true'
post POST /api/admin/login '{"user":"admin","password":"linux-pass-1"}' | grep >/dev/null '"role":"super"'
post POST /api/admin/events '{"name":"容器场","status":"on","accepting":true}' | grep >/dev/null 容器场
docker compose exec -T db sh -c 'mariadb -ushop -p"$MARIADB_PASSWORD" -e "SHOW DATABASES"' | grep >/dev/null shop_   # 数据真的在 MariaDB 里
post GET /api/admin/system '' | grep >/dev/null '"db":"mariadb"'; [ -z "$(sudo ls data | grep 'shop.db$')" ]
! docker compose port db 3306 2>/dev/null | grep .                                          # 数据库不对外
docker compose exec -T shop sh -c 'id -u; touch /app/x 2>/dev/null && exit 1 || true; [ ! -e /usr/local/bin/npm ]' # 不是 root，代码只读
docker compose restart db; sleep 4; for _ in $(seq 30); do curl -fsS $B/api/catalog 2>/dev/null | grep >/dev/null 容器场 && break; sleep 1; done; curl -fsS $B/api/catalog | grep >/dev/null 容器场      # 数据库重启，网站自己接上
docker compose restart shop; for _ in $(seq 30); do curl -fsS $B/healthz >/dev/null 2>&1 && break; sleep 1; done
curl -fsS $B/api/catalog | grep >/dev/null 容器场                                          # 重启后数据还在
post POST /api/admin/login '{"user":"admin","password":"linux-pass-1"}' >/dev/null; post POST /api/admin/backup '{}' | grep >/dev/null '"ok":true'; curl -fsS -b "$J" $B/api/admin/export | tar -tz | grep >/dev/null manifest.json; sudo ls backups; sudo ls backups | grep >/dev/null '^20'
docker image ls hiruneiikai-shop; echo "✓ Docker 通过"
