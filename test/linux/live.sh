#!/usr/bin/env bash
# 和线上一样的环境：真的 Debian 13、绑了域名和图片域名、HTTPS、Cloudflare。先装 GitHub 上的旧版，再走公网 sudo shop-update 更新到最新发布的那一版
# 用法：live.sh 旧版的标签
set -Eeuo pipefail
OLD="${1:?旧版的标签}" W=$(mktemp -d); trap 'echo "✗ 第 $LINENO 行：$BASH_COMMAND"' ERR
sudo apt-get update -qq; sudo apt-get install -y -qq qemu-system-x86 qemu-utils cloud-image-utils >/dev/null
curl -fsSL --connect-timeout 20 --speed-limit 100000 --speed-time 30 --retry 5 --retry-all-errors -o "$W/d.qcow2" https://cloud.debian.org/images/cloud/trixie/latest/debian-13-genericcloud-amd64.qcow2; qemu-img resize -q "$W/d.qcow2" 24G
ssh-keygen -q -t ed25519 -N '' -f "$W/key"; printf '#cloud-config\nusers:\n  - name: me\n    sudo: ALL=(ALL) NOPASSWD:ALL\n    shell: /bin/bash\n    ssh_authorized_keys: ["%s"]\n' "$(cat "$W/key.pub")" > "$W/user"; cloud-localds "$W/seed.img" "$W/user"
sudo qemu-system-x86_64 -enable-kvm -cpu host -m 3G -smp 2 -drive "file=$W/d.qcow2,if=virtio" -drive "file=$W/seed.img,if=virtio,format=raw" -nic user,model=virtio-net-pci,hostfwd=tcp:127.0.0.1:2222-:22 -display none -serial "file:$W/serial" -daemonize
o=(-i "$W/key" -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o LogLevel=ERROR -o ConnectTimeout=5 -o ServerAliveInterval=15); for _ in $(seq 60); do ssh "${o[@]}" -p 2222 me@127.0.0.1 true 2>/dev/null && break; sleep 3; done
cat > "$W/in.sh" <<'I'
set -Eeuo pipefail; trap 'echo "✗ 虚拟机里第 $LINENO 行：$BASH_COMMAND"' ERR; sudo cloud-init status --wait >/dev/null || true
D=shop.example.com I=img.example.com J=$HOME/jar; r=(--resolve $D:443:127.0.0.1 --resolve $I:443:127.0.0.1 --resolve $D:80:127.0.0.1 -k); B=https://$D
req() { curl -sS "${r[@]}" -b "$J" -c "$J" -X "$1" -H 'Content-Type: application/json' ${3:+-d "$3"} "$B$2"; }
sudo mkdir -p /etc/letsencrypt/live/$D; sudo openssl req -x509 -newkey rsa:2048 -nodes -days 60 -subj /CN=$D -addext "subjectAltName=DNS:$D,DNS:$I" -keyout /etc/letsencrypt/live/$D/privkey.pem -out /etc/letsencrypt/live/$D/fullchain.pem 2>/dev/null
echo "### 装旧版 $1"; mkdir old; curl -fsSL "https://github.com/Asuna-Kirito/hiruneiikai-shop/releases/download/$1/shop.tar.gz" | tar -xz -C old
sed -i "s/^glibc=.*/glibc=2.41/" old/deploy.sh   # 旧版在 Debian 13 上会误报系统太旧，先绕过去
(cd old && sudo bash deploy.sh --domain $D --img $I --cdn --no-upgrade) >1.txt 2>&1 || { tail -40 1.txt; exit 1; }; nginx -v 2>&1 || sudo nginx -v 2>&1; sudo grep -n 'listen 443' /etc/nginx/conf.d/shop.conf; sudo grep -c set_real_ip_from /etc/nginx/conf.d/shop.conf
for _ in $(seq 40); do curl -fsS "${r[@]}" $B/healthz >/dev/null 2>&1 && break; sleep .5; done   # 旧版设好图片域名后会重启一次，没等
P="$(sudo sed -n 's/^ADMIN_PASSWORD=//p' /opt/shop/.env)"; req POST /api/admin/login "{\"user\":\"admin\",\"password\":\"$P\"}" >/dev/null; req PUT /api/admin/me/password "{\"old\":\"$P\",\"password\":\"live-pass-55\"}" >/dev/null; login() { rm -f "$J"; req POST /api/admin/login '{"user":"admin","password":"live-pass-55"}' | grep >/dev/null super; }; login
E1=$(req POST /api/admin/events '{"name":"老场","status":"on","accepting":true}' | grep -o '"id":[0-9]*' | sed -n 1p | cut -d: -f2); K=$(req POST /api/admin/products "{\"name\":\"老商品\",\"description\":\"\",\"images\":[],\"status\":\"on\",\"sort\":0,\"events\":[$E1],\"links\":{},\"skus\":[{\"specName\":\"A\",\"price\":1000,\"stock\":{\"$E1\":5}}]}" | grep -o '"skus":\[{"id":[0-9]*' | grep -o '[0-9]*$')
req POST /api/orders "{\"eventId\":$E1,\"idempotencyKey\":\"live-order-000001\",\"items\":[{\"skuId\":$K,\"qty\":2,\"price\":1000}]}" | grep >/dev/null pickupCode; req PUT /api/admin/mail '{"on":true,"host":"127.0.0.1","port":465,"user":"u","pass":"x","from":"noreply@example.com","siteUrl":"https://shop.example.com"}' | grep >/dev/null hasPass
sudo sort /opt/shop/.env > env.was
echo "### sudo shop-update，走公网"; (while :; do c=$(curl -s "${r[@]}" -m 3 -o /dev/null -w '%{http_code}' $B/shop || true); [ "$c" = 200 ] || echo "$(date +%s.%N) $c"; sleep .1; done) >down.txt 2>/dev/null & Q=$!
sudo shop-update 2>&1 | tee 2.txt; sleep 1; kill $Q; echo "更新期间打不开的次数（每 0.1 秒一次）：$(wc -l < down.txt)"; sort -k2 down.txt | awk '{n[$2]++} END{for(k in n) print "  " k, n[k]}'
! grep 没通过 2.txt; V="$(curl -fsSL https://github.com/Asuna-Kirito/hiruneiikai-shop/releases/latest/download/VERSION)"; [ "$(cat /opt/shop/VERSION)" = "$V" ]
echo "### 更新后"; sudo sort /opt/shop/.env | diff env.was - >/dev/null; echo "密码和设置一行没变"; login; req GET /api/admin/orders | grep >/dev/null '"total":1'; req GET /api/admin/mail | grep >/dev/null '"hasPass":true'; curl -fsS "${r[@]}" $B/api/catalog | grep >/dev/null "\"$K\":3"; req GET /api/admin/system | grep -o '"version":.*"schema":[0-9]*'
sudo nginx -t 2>&1 | tee ng.txt; ! grep -i warn ng.txt; sudo grep -nE 'listen .*443|http2' /etc/nginx/conf.d/shop.conf; [ "$(curl -s "${r[@]}" --http2 -o /dev/null -w '%{http_version} %{http_code}' $B/)" = "2 200" ]
curl -sSI "${r[@]}" $B/ | grep -i strict-transport; [ "$(curl -s "${r[@]}" -o /dev/null -w '%{http_code} %{redirect_url}' http://$D/shop)" = "301 https://$D/shop" ]
curl -fsS "${r[@]}" $B/healthz; echo; [ "$(curl -s "${r[@]}" -o /dev/null -w '%{http_code} %{content_type}' https://$I/img/health.webp)" = "200 image/webp" ]; [ "$(curl -s "${r[@]}" -o /dev/null -w '%{http_code}' https://$I/)" = 404 ]
sudo systemctl is-active shop nginx shop-guard.path shop-health.timer shop-backup.timer; sudo journalctl -u shop --since -3min --no-pager -o cat | grep -iE 'error|错' && exit 1 || true
echo "### 再跑一次：已经最新；强制重装：Nginx 不动"; sudo shop-update | grep 已经是最新版; N="$(pgrep -f 'nginx: worker' | sort | tr '\n' ' ')"; sudo shop-update --force >3.txt 2>&1; grep 不用重载 3.txt; [ "$N" = "$(pgrep -f 'nginx: worker' | sort | tr '\n' ' ')" ]; login; sudo grep '=====' /var/log/shop-update.log
echo "### 在后台点更新"; . ./web.sh; web_update_test live-pass-55 "$V"
echo "✓ 和线上一样的环境，更新没问题"
I
scp "${o[@]}" -q -P 2222 "$W/in.sh" test/linux/web.sh me@127.0.0.1:; ssh "${o[@]}" -p 2222 me@127.0.0.1 "bash in.sh $OLD"
