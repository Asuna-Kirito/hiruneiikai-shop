#!/usr/bin/env bash
# 一键部署的全过程，在一台干净的 Ubuntu 上真跑
set -Eeuo pipefail
trap 'echo "✗ 第 $LINENO 行：$BASH_COMMAND"' ERR
say() { printf '\n\033[1;35m### %s\033[0m\n' "$*"; }
W=$(mktemp -d) OLD=1b6dfdc   # 2026-12-29 上线的那一版
sudo systemctl stop nginx apache2 2>/dev/null || true
B=http://127.0.0.1; J=$(mktemp)
req() { curl -sS -b "$J" -c "$J" -X "$1" -H 'Content-Type: application/json' ${3:+-d "$3"} "$B$2"; }
envpw() { sudo sed -n 's/^ADMIN_PASSWORD=//p' /opt/shop/.env; }
login() { req POST /api/admin/login "{\"user\":\"admin\",\"password\":\"$1\"}"; }
dbv() { sudo /opt/node/bin/node -e "const{DatabaseSync}=require('node:sqlite');console.log(new DatabaseSync('/opt/shop/data/shop.db',{readOnly:true}).prepare('PRAGMA user_version').get().user_version)"; }
unpack() { mkdir -p "$W/$2"; tar -xzf "$1" -C "$W/$2"; }

say "环境检查：只看不改"
unpack dist/shop.tar.gz chk; sudo bash "$W/chk/deploy.sh" check | tee "$W/chk.txt"; grep >/dev/null 可以部署 "$W/chk.txt"; [ ! -e /opt/shop ]

say "先装上一版"
git worktree add "$W/oldsrc" "$OLD"; (cd "$W/oldsrc"; mkdir -p public/img/scene; for f in band depth hoshino-2 hoshino-2-m hoshino-2-s hoshino-2-w; do cp "$OLDPWD/public/img/lost/night.webp" public/img/scene/$f.webp; done; npm ci --silent && npm run -s pack >/dev/null); unpack "$W/oldsrc/dist/shop.tar.gz" old
(cd "$W/old" && sudo bash deploy.sh)
curl -fsS $B/ | grep >/dev/null 午睡委员会; /opt/node/bin/node -v; [ "$(dbv)" = 4 ]
PW="$(envpw)"; login "$PW" | grep >/dev/null super
E1=$(req POST /api/admin/events '{"name":"升级前的场","status":"on","accepting":true}' | grep -o '"id":[0-9]*' | head -1 | cut -d: -f2)
P=$(req POST /api/admin/products "{\"name\":\"老商品\",\"description\":\"\",\"images\":[],\"status\":\"on\",\"sort\":0,\"events\":[$E1],\"links\":{\"taobao\":\"https://item.taobao.com/1\"},\"skus\":[{\"specName\":\"A\",\"price\":1000,\"stock\":{\"$E1\":5}}]}"); K=$(echo "$P" | grep -o '"skus":\[{"id":[0-9]*' | grep -o '[0-9]*$')
curl -sS -X POST -H 'Content-Type: application/json' -d "{\"eventId\":$E1,\"idempotencyKey\":\"linux-check-000001\",\"items\":[{\"skuId\":$K,\"qty\":2,\"price\":1000}]}" $B/api/orders | grep >/dev/null pickupCode

say "一个起不来的新版：要能退回旧版，数据库也一起退"
unpack dist/shop.tar.gz bad; cat > "$W/bad/server.js" <<'J'
import { openDb } from './src/db/index.js';
openDb('./data/shop.db').close(); // 先把数据库升级掉，再装死
process.exit(1);
J
if (cd "$W/bad" && sudo bash deploy.sh); then echo "坏的版本居然装上了"; exit 1; fi
curl -fsS $B/healthz; [ "$(dbv)" = 4 ]; curl -fsS $B/api/catalog | grep >/dev/null 老商品; echo; echo "✓ 已退回"

say "正常升级：数据一样不少，Node 换成 26"
unpack dist/shop.tar.gz new; (cd "$W/new" && sudo bash deploy.sh)
[ "$(dbv)" = "$(sed -n 's/^export const VERSION = \([0-9]*\).*/\1/p' src/db/migrate.js)" ]; /opt/node/bin/node -v | tee /dev/stderr | grep >/dev/null '^v26\.'; curl -fsS $B/api/catalog | grep >/dev/null '"online":true'
login "$PW" | grep >/dev/null '"mustChange":true'; req PUT /api/admin/me/password "{\"old\":\"$PW\",\"password\":\"linux-pass-1\"}" | grep >/dev/null again; login linux-pass-1 | grep >/dev/null super; req GET '/api/admin/orders?shelf=0' | grep >/dev/null '"total":1'
curl -s -o /dev/null -w '%{http_code}\n' -H 'Accept: text/html' $B/nope | grep >/dev/null 404
head -c 12000000 /dev/zero > "$W/big"; curl -sS -b "$J" -X POST --data-binary @"$W/big" -H 'Content-Type: application/octet-stream' "$B/api/admin/upload?name=x" | grep >/dev/null '只支持' # 过得了 Nginx 的大小限制，由程序自己拒绝
(cd "$W/new" && sudo bash deploy.sh) | tee "$W/again.txt" >/dev/null; grep >/dev/null 已就绪 "$W/again.txt"; grep >/dev/null '每分钟自检、定期备份' "$W/again.txt"; ! grep >/dev/null '没通过' "$W/again.txt"; login linux-pass-1 | grep >/dev/null super   # 重复运行：不重下 Node，密码不变
sudo bash "$W/new/deploy.sh" status; sudo bash "$W/new/deploy.sh" backup; sudo nginx -t

say "真的来刷：自动封、防火墙丢掉、别人不受影响"
. test/linux/guard.sh; guard_test

say "一键维护：Nginx 后面也对"
req PUT /api/admin/maintenance '{"on":true,"text":""}' | grep >/dev/null '"on":true'; [ "$(curl -s -o /dev/null -w '%{http_code}' $B/)" = 503 ]; curl -s $B/ | grep >/dev/null 网站升级中; req PUT /api/admin/maintenance '{"on":false}' >/dev/null; curl -fsS $B/ >/dev/null

say "备份、导出：经过 Nginx"
req POST /api/admin/backup '{}' | grep >/dev/null '"ok":true'; [ "$(sudo ls /opt/shop/backups | wc -l)" -le 9 ]; curl -fsS -b "$J" $B/api/admin/export -o "$W/data.tgz"; tar -tzf "$W/data.tgz" | grep >/dev/null shop.db; tar -tzf "$W/data.tgz" | tail -1 | grep >/dev/null manifest.json; ls -la "$W/data.tgz"

say "清空：回到刚装好的样子，还能放回来"
sudo bash /opt/shop/tools/clean.sh </dev/null && { echo "没确认也清了"; exit 1; } || true
printf 'no\n' | sudo bash /opt/shop/tools/clean.sh; curl -fsS $B/api/catalog | grep >/dev/null 老商品
printf 'CLEAR\n' | sudo bash /opt/shop/tools/clean.sh; [ "$(curl -fsS $B/api/catalog)" = '{"events":[],"products":[],"shelf":{"low":10,"newFirst":true,"hotFirst":true,"lines":{}},"deals":[]}' ]; login "$(envpw)" | grep >/dev/null '"mustChange":true'
C=$(sudo ls -d /opt/shop/cleared-*); sudo systemctl stop shop; sudo rm -rf /opt/shop/data; sudo mv "$C" /opt/shop/data; sudo systemctl start shop; sleep 3; curl -fsS $B/api/catalog | grep >/dev/null 老商品

say "搬家：清空以后，从网页导入刚才的包"
printf 'CLEAR\n' | sudo bash /opt/shop/tools/clean.sh >/dev/null; N="$(envpw)"; login "$N" | grep >/dev/null mustChange; req PUT /api/admin/me/password "{\"old\":\"$N\",\"password\":\"linux-pass-2\"}" >/dev/null; login linux-pass-2 | grep >/dev/null super
S=$(stat -c %s "$W/data.tgz"); req POST /api/admin/restore "{\"id\":\"ci\",\"size\":$S}" | grep >/dev/null '"have":0'; at=0; while [ "$at" -lt "$S" ]; do dd if="$W/data.tgz" of="$W/piece" bs=1M skip=$((at / 1048576)) count=4 status=none; at=$(curl -fsS -b "$J" -X PUT --data-binary @"$W/piece" -H 'Content-Type: application/octet-stream' "$B/api/admin/restore?at=$at" | grep -oE '[0-9]+'); done
for _ in $(seq 40); do R=$(req GET /api/admin/restore); echo "$R" | grep >/dev/null ready && break; sleep .5; done; echo "$R" | grep >/dev/null '"orders":1'; req POST /api/admin/restore/apply '{"password":"linux-pass-2"}' | grep >/dev/null ok; sleep 4; curl -fsS $B/api/catalog | grep >/dev/null 老商品; login linux-pass-1 | grep >/dev/null super; req GET '/api/admin/orders?shelf=0' | grep >/dev/null '"total":1'; sudo systemctl show shop -p NRestarts | grep >/dev/null '=0'; sudo ls /opt/shop/data | grep >/dev/null before-
sudo systemctl restart shop; sleep 3; curl -fsS $B/api/catalog | grep >/dev/null 老商品; login linux-pass-1 | grep >/dev/null super

say "换成 MariaDB，再换回来"
login linux-pass-1 >/dev/null; . test/linux/db.sh; db_test "$W/new"

say "卸载，再装带示例的包"
printf 'yes\n' | sudo bash "$W/new/deploy.sh" uninstall; sudo rm -rf /opt/shop; unpack dist/shop-demo.tar.gz demo; (cd "$W/demo" && sudo bash deploy.sh)
curl -fsS $B/api/catalog | grep >/dev/null 示例; login "$(envpw)" | grep >/dev/null super; sudo systemctl is-active shop shop-backup.timer shop-health.timer nginx
sudo systemd-analyze security shop --no-pager | tail -1
echo; echo "✓ 部署全部通过"
