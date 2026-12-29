#!/usr/bin/env bash
# 容器起来之后的检查
set -Eeuo pipefail
trap 'echo "✗ 第 $LINENO 行：$BASH_COMMAND"' ERR
B=http://127.0.0.1:3000
curl -fsS $B/healthz; echo
curl -fsS $B/ | grep -q '午睡委员会'
[ "$(curl -s $B/api/catalog)" = '{"events":[],"products":[]}' ]                    # 正式环境从空的开始
PW="$(docker compose exec -T shop sed -n 's/^ADMIN_PASSWORD=//p' /data/.env)"; [ -n "$PW" ]
J=$(mktemp); post() { curl -sS -b "$J" -c "$J" -X "$1" -H 'Content-Type: application/json' -d "$3" "$B$2"; }
post POST /api/admin/login "{\"user\":\"admin\",\"password\":\"$PW\"}" | grep -q '"mustChange":true'
post GET /api/admin/orders '' 2>/dev/null | grep -q MUST_CHANGE_PASSWORD
post PUT /api/admin/me/password "{\"old\":\"$PW\",\"password\":\"linux-pass-1\"}" | grep -q '"again":true'
post POST /api/admin/login '{"user":"admin","password":"linux-pass-1"}' | grep -q '"role":"super"'
post POST /api/admin/events '{"name":"容器场","status":"on","accepting":true}' | grep -q 容器场
docker compose exec -T shop sh -c 'id -u; touch /app/x 2>/dev/null && exit 1 || true; [ ! -e /usr/local/bin/npm ]' # 不是 root，代码只读
docker compose restart shop; for _ in $(seq 30); do curl -fsS $B/healthz >/dev/null 2>&1 && break; sleep 1; done
curl -fsS $B/api/catalog | grep -q 容器场                                          # 重启后数据还在
post POST /api/admin/login '{"user":"admin","password":"linux-pass-1"}' >/dev/null; post POST /api/admin/backup '{}' | grep -q '"ok":true'; curl -fsS -b "$J" $B/api/admin/export | tar -tz | grep -q manifest.json; sudo ls backups; sudo ls backups | grep -q '^20'
docker image ls hiruneiikai-shop; echo "✓ Docker 通过"
