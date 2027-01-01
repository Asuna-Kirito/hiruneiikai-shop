#!/usr/bin/env bash
# 已经用着 MariaDB 的线上网站更新到这一版：新表自动建好、数据一条不少；新版起不来（连新表都建完了才倒）能退回；更新后再装回旧版也能用。在真的 Debian 13 里跑
# 用法：maria-up.sh host|docker 旧版的标签      host = 直接安装后 shop-update --to-mariadb，docker = deploy.sh --docker
set -Eeuo pipefail
HOW="${1:?host 或 docker}" OLD="${2:?旧版的标签}" W=$(mktemp -d); trap 'echo "✗ 第 $LINENO 行：$BASH_COMMAND"' ERR
sudo apt-get update -qq; sudo apt-get install -y -qq qemu-system-x86 qemu-utils cloud-image-utils >/dev/null
curl -fsSL --connect-timeout 20 --speed-limit 100000 --speed-time 30 --retry 5 --retry-all-errors -o "$W/d.qcow2" https://cloud.debian.org/images/cloud/trixie/latest/debian-13-genericcloud-amd64.qcow2; qemu-img resize -q "$W/d.qcow2" 24G
ssh-keygen -q -t ed25519 -N '' -f "$W/key"; printf '#cloud-config\nusers:\n  - name: me\n    sudo: ALL=(ALL) NOPASSWD:ALL\n    shell: /bin/bash\n    ssh_authorized_keys: ["%s"]\n' "$(cat "$W/key.pub")" > "$W/user"; cloud-localds "$W/seed.img" "$W/user"
sudo qemu-system-x86_64 -enable-kvm -cpu host -m 2G -smp 2 -drive "file=$W/d.qcow2,if=virtio" -drive "file=$W/seed.img,if=virtio,format=raw" -nic user,model=virtio-net-pci,hostfwd=tcp:127.0.0.1:2222-:22 -display none -serial "file:$W/serial" -daemonize
o=(-i "$W/key" -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o LogLevel=ERROR -o ConnectTimeout=5 -o ServerAliveInterval=15 -o ServerAliveCountMax=20); for _ in $(seq 60); do ssh "${o[@]}" -p 2222 me@127.0.0.1 true 2>/dev/null && break; sleep 3; done
cat > "$W/in.sh" <<'I'
set -Eeuo pipefail; trap 'echo "✗ 虚拟机里第 $LINENO 行：$BASH_COMMAND"; tail -25 last.txt 2>/dev/null || true' ERR; sudo cloud-init status --wait >/dev/null || true
HOW="$1" OLD="$2" B=http://127.0.0.1 J=$HOME/jar; V1="${OLD#v}"
req() { curl -sS -b "$J" -c "$J" -X "$1" -H 'Content-Type: application/json' ${3:+-d "$3"} "$B$2"; }
login() { rm -f "$J"; req POST /api/admin/login '{"user":"admin","password":"maria-pass-1"}' | grep >/dev/null super; }
sql() { if [ "$HOW" = host ]; then sudo mariadb -N -B "$(sudo sed 's/.*"db":"\([^"]*\)".*/\1/' /opt/shop/data/db.json)" -e "$1"; else sudo docker exec shop-db-1 sh -c 'exec mariadb -ushop -p"$(cat /secrets/db_password)" -N -B "$(mariadb -ushop -p"$(cat /secrets/db_password)" -N -B -e "SELECT table_schema FROM information_schema.tables WHERE table_name='"'orders'"' ORDER BY create_time DESC LIMIT 1")" -e "$0"' "$1"; fi; }
tables() { sql 'SHOW TABLES' | sort; }; fresh() { tables | grep -cE '^(ops|wh_|pj_|fin_|ch_|st_|af_|att_|erp_)' || true; }
# 更新前后要一个字不差的内容
all() { local u; for u in products events 'orders?shelf=0' 'orders?shelf=1' posts templates folders media mail; do echo "## $u"; req GET "/api/admin/$u" | sed -E 's/"offAt":0,?//g; s/"(online|seenAt|now)":[^,}]*//g'; echo; done; curl -fsS $B/api/catalog; }
same() { login; all > "now-$1"; diff was "now-$1" || { echo "✗ $1：内容变了"; return 1; }; req GET /api/admin/system | grep >/dev/null '"db":"mariadb"'; curl -fsS $B/healthz | grep >/dev/null '"ok":true'; echo "✓ $1：还是 MariaDB，商品、订单、设置 $(wc -c < was) 字节一个字不差"; }
# 邮箱密码：旧版存的是原文，668eb1c 起是加密的。没更新成时必须和原来一字不差
mail() { sql "SELECT data FROM config WHERE k='mail'"; }; mailpass() { [ -n "$M0" ]; [ "$(mail)" = "$M0" ]; }
unpack() { mkdir "$2"; tar -xzf "$1" -C "$2"; }

echo "### 装 $OLD（$HOW），换成 MariaDB"; curl -fsSL "https://github.com/Asuna-Kirito/hiruneiikai-shop/releases/download/$OLD/shop.tar.gz" -o old.tar.gz; unpack old.tar.gz old
if [ "$HOW" = host ]; then (cd old && sudo bash deploy.sh --no-upgrade) >last.txt 2>&1; else (cd old && sudo bash deploy.sh --docker --no-upgrade) >last.txt 2>&1; fi
P="$(sudo sed -n 's/^ADMIN_PASSWORD=//p' /opt/shop/.env)"; req POST /api/admin/login "{\"user\":\"admin\",\"password\":\"$P\"}" >/dev/null; req PUT /api/admin/me/password "{\"old\":\"$P\",\"password\":\"maria-pass-1\"}" >/dev/null; login
D0=$(TZ=Asia/Shanghai date +%F); E1=$(req POST /api/admin/events "{\"name\":\"老场\",\"status\":\"on\",\"accepting\":true,\"startsOn\":\"$D0\",\"endsOn\":\"$D0\"}" | grep -o '"id":[0-9]*' | sed -n 1p | cut -d: -f2)
K=$(req POST /api/admin/products "{\"name\":\"老商品\",\"description\":\"\",\"images\":[],\"status\":\"on\",\"sort\":0,\"events\":[$E1],\"links\":{},\"skus\":[{\"specName\":\"A\",\"price\":1000,\"stock\":{\"$E1\":500}}]}" | grep -o '"skus":\[{"id":[0-9]*' | grep -o '[0-9]*$')
for i in $(seq 30); do req POST /api/admin/booth "{\"eventId\":$E1,\"idempotencyKey\":\"old-booth-$(printf %06d "$i")\",\"pay\":\"cash\",\"items\":[{\"skuId\":$K,\"qty\":1,\"price\":1000}]}" | grep >/dev/null orderNo; done
req POST /api/orders "{\"eventId\":$E1,\"idempotencyKey\":\"old-order-000001\",\"items\":[{\"skuId\":$K,\"qty\":2,\"price\":1000}]}" | grep >/dev/null pickupCode
req PUT /api/admin/mail '{"on":false,"host":"127.0.0.1","port":465,"user":"u","pass":"mail-secret-9","from":"noreply@example.com","siteUrl":"https://shop.example.com"}' | grep >/dev/null hasPass
if [ "$HOW" = host ]; then sudo shop-update --to-mariadb >last.txt 2>&1; fi; login; req GET /api/admin/system | grep >/dev/null '"db":"mariadb"'; [ "$(cat /opt/shop/VERSION)" = "$V1" ]; all > was; [ "$(wc -c < was)" -gt 3000 ]; N0="$(fresh)"; echo "旧版已经有经营后台的表 $N0 张"; M0="$(mail)"; mailpass; if [ "$HOW" = host ]; then mariadb --version; else sudo docker exec shop-db-1 mariadb --version; fi

echo "### 新版一启动就倒：退回"; unpack new.tar.gz bad1; echo 'process.exit(1)' > bad1/server.js; tar -czf bad1.tar.gz -C bad1 .
if sudo shop-update --file bad1.tar.gz >last.txt 2>&1; then echo 居然成功了; exit 1; fi; grep 已退回 last.txt; [ "$(cat /opt/shop/VERSION)" = "$V1" ]; [ "$(fresh)" = "$N0" ]; same 启动就倒退回后
echo "### 新版把新表都建好了才倒：退回，旧版在多了表的库上照常用"; unpack new.tar.gz bad2; echo 'process.exit(1);' >> bad2/server.js; tar -czf bad2.tar.gz -C bad2 .
if sudo shop-update --file bad2.tar.gz >last.txt 2>&1; then echo 居然成功了; exit 1; fi; grep 已退回 last.txt; [ "$(cat /opt/shop/VERSION)" = "$V1" ]; n="$(fresh)"; echo "库里已经有新表 $n 张"; [ "$n" -ge 30 ]; mailpass; same 建完表才倒退回后
req POST /api/orders "{\"eventId\":$E1,\"idempotencyKey\":\"old-order-000002\",\"items\":[{\"skuId\":$K,\"qty\":1,\"price\":1000}]}" | grep >/dev/null pickupCode; all > was; echo "✓ 退回后还能下单"

echo "### 正常更新"; sudo shop-update --file new.tar.gz >last.txt 2>&1; ! grep 没通过 last.txt; V2="$(tar -xzOf new.tar.gz VERSION 2>/dev/null || tar -xzOf new.tar.gz ./VERSION)"; [ "$(cat /opt/shop/VERSION)" = "$V2" ]; [ "$(fresh)" -ge 30 ]; same 更新后; [ "$(sql "SELECT COUNT(*) FROM ops")" = 0 ]; tail -1 /dev/null; sudo grep '=====' /var/log/shop-update.log | tail -2
echo "### 没填过数：卖货照旧，什么都不记；填了数自动开始"; req POST /api/admin/booth "{\"eventId\":$E1,\"idempotencyKey\":\"zero-booth-00001\",\"pay\":\"cash\",\"items\":[{\"skuId\":$K,\"qty\":1,\"price\":1000}]}" | grep >/dev/null orderNo; [ "$(sql "SELECT COUNT(*) FROM ops")" = 0 ]
I=$(req GET /api/admin/erp/begin | grep -o '"items":\[{"id":[0-9]*' | grep -o '[0-9]*$'); req POST /api/admin/erp/begin "{\"k\":\"begin-0000000001\",\"lines\":[{\"item\":$I,\"seen\":300,\"base\":0,\"cost\":300}]}" | tee last.txt | grep >/dev/null -v '"error"'; req GET /api/admin/erp/conf | grep >/dev/null '"started":true'
for i in 1 2 3; do req POST /api/admin/booth "{\"eventId\":$E1,\"idempotencyKey\":\"new-booth-00000$i\",\"pay\":\"cash\",\"items\":[{\"skuId\":$K,\"qty\":1,\"price\":1000}]}" | grep >/dev/null orderNo; done; req POST /api/admin/erp/check '{}' | tee last.txt | grep >/dev/null '"ok":true'; [ "$(sql "SELECT COUNT(*) FROM ops WHERE kind='sale'")" = 3 ]; req GET /api/admin/erp/home | grep -o '"show":{[^}]*"income":[0-9]*' ; curl -fsS $B/api/catalog | grep >/dev/null -v cost; echo "✓ 卖 3 件都记上了，对账全对"
req POST /api/admin/backup '{}' | grep >/dev/null '"ok":true'; all > was
echo "### 自己装回旧版：照常用；再更新上来，那阵子卖的补上"; sudo shop-update --file old.tar.gz >last.txt 2>&1; [ "$(cat /opt/shop/VERSION)" = "$V1" ]; login; req GET '/api/admin/orders?shelf=0' | grep >/dev/null '"total":'; req POST /api/admin/booth "{\"eventId\":$E1,\"idempotencyKey\":\"back-booth-000001\",\"pay\":\"cash\",\"items\":[{\"skuId\":$K,\"qty\":1,\"price\":1000}]}" | grep >/dev/null orderNo
sudo shop-update --file new.tar.gz >last.txt 2>&1; [ "$(cat /opt/shop/VERSION)" = "$V2" ]; login; echo '等它自己补，十分钟一次'; for _ in $(seq 240); do [ "$(sql "SELECT COUNT(*) FROM ops WHERE kind='sale'")" = 4 ] && break; sleep 3; done; [ "$(sql "SELECT COUNT(*) FROM ops WHERE kind='sale'")" = 4 ]; req POST /api/admin/erp/check '{}' | grep >/dev/null '"ok":true'
free -m | sed -n 2p; echo "✓ $HOW + MariaDB：从 $V1 更新到 $V2 全部通过"
I
scp "${o[@]}" -q -P 2222 dist/shop.tar.gz me@127.0.0.1:new.tar.gz; scp "${o[@]}" -q -P 2222 "$W/in.sh" me@127.0.0.1:; ssh "${o[@]}" -p 2222 me@127.0.0.1 "bash in.sh $HOW $OLD"
