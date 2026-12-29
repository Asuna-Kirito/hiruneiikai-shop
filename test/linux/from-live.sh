#!/usr/bin/env bash
# 线上现在的样子（早先版本、直接装、有数据）一步换成 Docker + MariaDB；再试一次换不成的情况
set -Eeuo pipefail
trap 'echo "✗ 第 $LINENO 行：$BASH_COMMAND"' ERR
W=$(mktemp -d); B=http://127.0.0.1; J=$(mktemp); sudo systemctl stop nginx apache2 2>/dev/null || true
req() { curl -sS -b "$J" -c "$J" -X "$1" -H 'Content-Type: application/json' ${3:+-d "$3"} "$B$2"; }
login() { req POST /api/admin/login "{\"user\":\"admin\",\"password\":\"$1\"}"; }
ok() { for _ in $(seq 20); do curl -fsS $B/api/catalog 2>/dev/null | grep >/dev/null 线上商品 && return 0; sleep 1; done; return 1; }
for V in 36ffc81 1b6dfdc; do
  echo "### 从 $V 直接换 Docker"
  git worktree add "$W/src-$V" "$V" >/dev/null; (cd "$W/src-$V"; mkdir -p public/img/scene; for f in band depth hoshino-2 hoshino-2-m hoshino-2-s hoshino-2-w; do cp "$OLDPWD/public/img/lost/night.webp" public/img/scene/$f.webp; done; npm ci --silent && npm run -s pack >/dev/null); mkdir "$W/$V" "$W/new-$V"; tar -xzf "$W/src-$V/dist/shop.tar.gz" -C "$W/$V"; tar -xzf dist/shop.tar.gz -C "$W/new-$V"
  (cd "$W/$V" && sudo bash deploy.sh) >"$W/1.txt" 2>&1 || { tail -30 "$W/1.txt"; exit 1; }
  PW="$(sudo sed -n 's/^ADMIN_PASSWORD=//p' /opt/shop/.env)"; login "$PW" >/dev/null; if [ "$V" = 36ffc81 ]; then req PUT /api/admin/me/password "{\"old\":\"$PW\",\"password\":\"live-pass-77\"}" >/dev/null; PW=live-pass-77; login "$PW" | grep >/dev/null super; fi
  E1=$(req POST /api/admin/events '{"name":"线上场","status":"on","accepting":true}' | grep -o '"id":[0-9]*' | head -1 | cut -d: -f2); K=$(req POST /api/admin/products "{\"name\":\"线上商品\",\"description\":\"\",\"images\":[],\"status\":\"on\",\"sort\":0,\"events\":[$E1],\"links\":{},\"skus\":[{\"specName\":\"A\",\"price\":1000,\"stock\":{\"$E1\":5}}]}" | grep -o '"skus":\[{"id":[0-9]*' | grep -o '[0-9]*$')
  curl -sS -X POST -H 'Content-Type: application/json' -d "{\"eventId\":$E1,\"idempotencyKey\":\"live-order-000001\",\"items\":[{\"skuId\":$K,\"qty\":2,\"price\":1000}]}" $B/api/orders | grep >/dev/null pickupCode
  if [ "$V" = 36ffc81 ]; then echo "--- 先试一个换不成的：要回到原来的直接安装"; cp -r "$W/new-$V" "$W/bad"; echo 'process.exit(1)' > "$W/bad/server.js"; if (cd "$W/bad" && sudo bash deploy.sh --docker --no-upgrade) >"$W/2.txt" 2>&1; then echo 居然成功了; exit 1; fi; grep 已退回 "$W/2.txt" || { tail -40 "$W/2.txt"; exit 1; }; ok; systemctl is-active shop; login "$PW" | grep >/dev/null super; req GET /api/admin/orders | grep >/dev/null '"total":1'; fi
  (cd "$W/new-$V" && sudo bash deploy.sh --docker) >"$W/3.txt" 2>&1 || { tail -40 "$W/3.txt"; exit 1; }; ok
  sudo docker ps --format '{{.Names}}' | sort | tr '\n' ' '; login "$PW" | grep >/dev/null super; if [ "$V" = 1b6dfdc ]; then req PUT /api/admin/me/password "{\"old\":\"$PW\",\"password\":\"live-pass-88\"}" >/dev/null; login live-pass-88 >/dev/null; fi
  req GET /api/admin/orders | grep >/dev/null '"total":1'; req GET /api/admin/system | grep >/dev/null '"db":"mariadb"'; curl -fsS $B/api/catalog | grep -o "\"$K\":3" ; curl -fsS $B/api/site | grep -o '"slides":\[{"image":"/uploads/[a-f0-9]*.webp' ; echo "✓ $V 换好了，订单、库存、密码、首屏图都在"
  printf 'yes\n' | sudo bash "$W/new-$V/deploy.sh" uninstall >/dev/null 2>&1; sudo rm -rf /opt/shop
done
