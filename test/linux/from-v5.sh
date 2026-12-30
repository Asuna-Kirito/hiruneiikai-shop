#!/usr/bin/env bash
# 线上现在的版本（第 5 版的库）更新到这一版：两种装法都试。填过的设置、图片、订单都在；新版起不来能退回
set -Eeuo pipefail
bad() { set +e; trap - ERR; echo "✗ 第 $1 行：$2"; sudo journalctl -u shop -n 30 --no-pager 2>/dev/null; sudo docker logs shop-shop-1 --tail 30 2>&1; sudo ls -la /opt/shop/data; exit 1; }
trap 'bad $LINENO "$BASH_COMMAND"' ERR
W=$(mktemp -d); B=http://127.0.0.1; J=$(mktemp); OLD=aea5a7c; sudo systemctl stop nginx apache2 2>/dev/null || true
req() { curl -sS -b "$J" -c "$J" -X "$1" -H 'Content-Type: application/json' ${3:+-d "$3"} "$B$2"; }
login() { req POST /api/admin/login "{\"user\":\"admin\",\"password\":\"$1\"}"; }
up() { for _ in $(seq 25); do curl -fsS $B/api/catalog 2>/dev/null | grep >/dev/null 老商品 && return 0; sleep 1; done; return 1; }
git worktree add "$W/src" "$OLD" >/dev/null; (cd "$W/src" && mkdir -p art && cp public/img/icon-180.png art/home.webp && npm ci --silent && npm run -s pack >/dev/null); mkdir "$W/old" "$W/new"; tar -xzf "$W/src/dist/shop.tar.gz" -C "$W/old"; tar -xzf dist/shop.tar.gz -C "$W/new"; cp -r "$W/new" "$W/bad"; cat > "$W/bad/server.js" <<'J'
// 最坏的情况：数据库已经升级完了，网站却起不来
import path from 'node:path'; import { existsSync } from 'node:fs'; import { openDb } from './src/db/index.js'; import { dbUrl } from './src/db/url.js';
const e = process.env.ENV_FILE || '.env'; if (existsSync(e)) process.loadEnvFile(e);
openDb(path.join(process.env.DATA_DIR || './data', 'shop.db'), dbUrl()).close(); console.log('升级完就退出'); process.exit(1);
J
for MODE in host docker; do
  echo "### $MODE：先装旧版，把能填的都填上"
  (cd "$W/old" && sudo bash deploy.sh --$MODE --no-upgrade) >"$W/1.txt" 2>&1 || { tail -40 "$W/1.txt"; exit 1; }
  P0="$(sudo sed -n 's/^ADMIN_PASSWORD=//p' /opt/shop/.env)"; login "$P0" >/dev/null; req PUT /api/admin/me/password "{\"old\":\"$P0\",\"password\":\"live-pass-77\"}" >/dev/null; login live-pass-77 | grep >/dev/null super
  IMG=$(curl -sS -b "$J" -X POST --data-binary @public/img/icon-64.png "$B/api/admin/upload?name=mine.png" | grep -o '/uploads/[a-z0-9.]*'); E1=$(req POST /api/admin/events '{"name":"老场","status":"on","accepting":true}' | grep -o '"id":[0-9]*' | head -1 | cut -d: -f2)
  K=$(req POST /api/admin/products "{\"name\":\"老商品\",\"description\":\"\",\"images\":[\"$IMG\"],\"status\":\"on\",\"sort\":0,\"events\":[$E1],\"links\":{},\"skus\":[{\"specName\":\"A\",\"price\":1000,\"stock\":{\"$E1\":5}}]}" | grep -o '"skus":\[{"id":[0-9]*' | grep -o '[0-9]*$')
  curl -sS -X POST -H 'Content-Type: application/json' -d "{\"eventId\":$E1,\"idempotencyKey\":\"live-order-000001\",\"items\":[{\"skuId\":$K,\"qty\":2,\"price\":1000}]}" $B/api/orders | grep >/dev/null pickupCode
  req PUT /api/admin/follow '{"taobao":{"url":"","qr":""},"pdd":{"url":"","qr":""},"qq":{"no":"123456","url":"","qr":"","kind":"","question":"口令是什么","answers":["午睡"]}}' | grep >/dev/null 口令; req PUT /api/admin/mail '{"on":true,"host":"127.0.0.1","port":465,"user":"u","pass":"秘密","from":"noreply@example.com","siteUrl":"https://shop.example.com"}' | grep >/dev/null hasPass
  echo "--- 新版起不来：退回旧版，数据照旧"
  if (cd "$W/bad" && sudo bash deploy.sh --no-upgrade) >"$W/2.txt" 2>&1; then echo 居然成功了; exit 1; fi; grep 已退回 "$W/2.txt" || { tail -40 "$W/2.txt"; exit 1; }; up; login live-pass-77 | grep >/dev/null super
  echo "--- 一键更新"
  export SHOP_BASE="file://$PWD/dist/github"; UP="sudo --preserve-env=SHOP_BASE bash deploy/update.sh"; $UP --check | grep >/dev/null 有新版
  cat deploy/update.sh | sudo --preserve-env=SHOP_BASE bash >"$W/3.txt" 2>&1 || { tail -40 "$W/3.txt"; exit 1; }; tail -14 "$W/3.txt"; [ "$(cat /opt/shop/.mode)" = $MODE ]; [ "$(cat /opt/shop/VERSION)" = "$(cat dist/github/VERSION)" ]; up; login live-pass-77 | grep >/dev/null super
  L=/var/log/shop-update.log; sudo tail -3 $L | grep "成功：更早的版本 → $(cat dist/github/VERSION)"; grep "更新完成：更早的版本 → " "$W/3.txt"; grep '已装在 /usr/local/bin/shop-update' "$W/3.txt"; [ "$(sudo stat -c %a $L)" = 600 ]; ! sudo grep >/dev/null -F "$P0" $L; A=$(req GET /api/admin/system); echo "$A" | grep -o '"version":.*"schema":[0-9]*'; echo "$A" | grep >/dev/null "\"version\":\"$(cat dist/github/VERSION)\""; echo "$A" | grep >/dev/null "\"schema\":$(sed -n 's/^export const VERSION = \([0-9]*\).*/\1/p' src/db/migrate.js)"; echo "$A" | grep >/dev/null "\"mode\":\"$MODE\""; [ "$(curl -s -o /dev/null -w '%{http_code}' $B/api/admin/system)" = 401 ]
  sudo --preserve-env=SHOP_BASE shop-update | grep 已经是最新版; sudo tail -1 $L | grep 没有动; mkdir -p "$W/broken"; head -c 900000 dist/github/shop.tar.gz > "$W/broken/shop.tar.gz"; cp dist/github/shop.tar.gz.sha256 "$W/broken/"; echo 9999 > "$W/broken/VERSION"; if SHOP_BASE="file://$W/broken" $UP >"$W/5.txt" 2>&1; then echo 坏包也装上了; exit 1; fi; sudo tail -1 $L | grep 没更新成; grep 下载不完整 "$W/5.txt" || { echo "--- 5.txt"; cat "$W/5.txt"; exit 1; }; up
  S=$(req GET /api/admin/settings); echo "$S" | grep >/dev/null '口令是什么'; echo "$S" | grep >/dev/null '"answers":\["午睡"\]'; req GET /api/admin/mail | grep >/dev/null '"hasPass":true'; req GET /api/admin/orders | grep >/dev/null '"total":1'; curl -fsS $B/api/catalog | grep >/dev/null "\"$K\":3"; curl -fsS "$B$IMG" | cmp - public/img/icon-64.png
  echo "--- 新功能能用：建文件夹、把老图放进去、给老商品的规格配图"
  F=$(req POST /api/admin/folders '{"name":"夏日"}' | grep -o '"id":[0-9]*' | head -1 | cut -d: -f2); req POST /api/admin/media/move "{\"names\":[\"${IMG##*/}\"],\"folder\":$F}" | grep >/dev/null '"n":1'; req GET "/api/admin/media?folder=$F" | grep >/dev/null mine.png; req GET /api/admin/system | grep -o '"db":"[a-z]*"'
  PIDS="$(pgrep -f 'nginx: worker' | sort | tr '\n' ' ')"; [ -n "$PIDS" ]; sudo --preserve-env=SHOP_BASE shop-update --force >"$W/4.txt" 2>&1 || { tail -40 "$W/4.txt"; exit 1; }; up; grep 不用重载 "$W/4.txt"; [ "$PIDS" = "$(pgrep -f 'nginx: worker' | sort | tr '\n' ' ')" ]; echo "✓ Nginx 没被碰，用时$(sudo tail -1 $L | grep -o '用时.*秒')"; req GET /api/admin/folders | grep >/dev/null 夏日; echo "✓ $MODE 更新好了"
  if [ $MODE = host ]; then echo "--- 在后台点更新"; . test/linux/web.sh; web_update_test live-pass-77 "$(cat dist/github/VERSION)" "$SHOP_BASE"; else req GET /api/admin/update | grep >/dev/null '"able":false,"docker":true'; ! systemctl is-active shop-web-update.path >/dev/null 2>&1; fi
  echo "--- 忘了密码；更新前的备份有标记"
  sudo sh -c 'cat /opt/shop/backups/*/why' | grep -x update | head -1; [ "$(sudo sh -c 'cat /opt/shop/backups/*/why' | grep -cx update)" -le 2 ]
  NEWP="$(sudo shop-update --reset-password | tee "$W/9.txt" | grep 新密码 | sed 's/.*新密码：//')"; [ ${#NEWP} -ge 12 ]; sudo stat -c '%a' /opt/shop/.env | grep -x 640; rm -f "$J"; login "$NEWP" | grep >/dev/null '"mustChange":true'; login live-pass-77 | grep >/dev/null BAD_LOGIN; echo "✓ $MODE 重置密码"
  printf 'yes\n' | sudo bash "$W/new/deploy.sh" uninstall >/dev/null 2>&1; sudo rm -rf /opt/shop
done

echo "### 自己 docker compose up 起来的：也能一键更新，起不来也能退回"
C=$W/mysite; mkdir "$C"; tar -xzf "$W/src/dist/shop.tar.gz" -C "$C"; (cd "$C" && sudo docker compose up -d) >"$W/6.txt" 2>&1 || { tail -30 "$W/6.txt"; exit 1; }; for _ in $(seq 60); do curl -fsS $B/healthz >/dev/null 2>&1 && break; sleep 2; done
rm -f "$J"; P0="$(sudo sed -n 's/^ADMIN_PASSWORD=//p' "$C/data/.env")"; login "$P0" >/dev/null; req PUT /api/admin/me/password "{\"old\":\"$P0\",\"password\":\"live-pass-99\"}" >/dev/null; login live-pass-99 | grep >/dev/null super
E1=$(req POST /api/admin/events '{"name":"老场","status":"on","accepting":true}' | grep -o '"id":[0-9]*' | head -1 | cut -d: -f2); req POST /api/admin/products "{\"name\":\"老商品\",\"description\":\"\",\"images\":[],\"status\":\"on\",\"sort\":0,\"events\":[$E1],\"links\":{},\"skus\":[{\"specName\":\"A\",\"price\":1000,\"stock\":{}}]}" >/dev/null; up
echo "# 我自己加的一行" | sudo tee -a "$C/docker-compose.yml" >/dev/null; (cd "$W/bad" && tar -czf "$W/bad.tar.gz" ./*  .dockerignore); if sudo bash deploy/update.sh --file "$W/bad.tar.gz" >"$W/7.txt" 2>&1; then echo 居然成功了; exit 1; fi; grep 已退回旧版本 "$W/7.txt" || { tail -40 "$W/7.txt"; exit 1; }; up; login live-pass-99 | grep >/dev/null super
sudo --preserve-env=SHOP_BASE bash deploy/update.sh >"$W/8.txt" 2>&1 || { tail -40 "$W/8.txt"; exit 1; }; grep '留着你的没动' "$W/8.txt"; sudo tail -1 $L | grep 成功：; req GET /api/admin/system | grep >/dev/null '"mode":"docker"'; tail -1 "$C/docker-compose.yml" | grep 我自己加的; up; login live-pass-99 | grep >/dev/null super; req POST /api/admin/folders '{"name":"夏日"}' | grep >/dev/null 夏日; sudo --preserve-env=SHOP_BASE shop-update | grep 已经是最新版; (cd "$C" && sudo docker compose down) >/dev/null 2>&1
echo "✓ 一键更新全部通过"
