#!/usr/bin/env bash
# 在一台真的 Debian 13 虚拟机里（自己的内核、自己的 nftables）：直接装、换 Docker、刷它、重启
set -Eeuo pipefail
W=$(mktemp -d); trap 'echo "✗ 第 $LINENO 行：$BASH_COMMAND"; tail -5 "$W/serial" 2>/dev/null || true' ERR
sudo apt-get update -qq; sudo apt-get install -y -qq qemu-system-x86 qemu-utils cloud-image-utils >/dev/null
curl -fsSL -o "$W/d.qcow2" https://cloud.debian.org/images/cloud/trixie/latest/debian-13-genericcloud-amd64.qcow2; qemu-img resize -q "$W/d.qcow2" 24G
ssh-keygen -q -t ed25519 -N '' -f "$W/key"; printf '#cloud-config\nusers:\n  - name: me\n    sudo: ALL=(ALL) NOPASSWD:ALL\n    shell: /bin/bash\n    ssh_authorized_keys: ["%s"]\n' "$(cat "$W/key.pub")" > "$W/user"; cloud-localds "$W/seed.img" "$W/user"
sudo qemu-system-x86_64 -enable-kvm -cpu host -m 5G -smp 4 -drive "file=$W/d.qcow2,if=virtio" -drive "file=$W/seed.img,if=virtio,format=raw" -nic user,model=virtio-net-pci,hostfwd=tcp:127.0.0.1:2222-:22 -display none -serial "file:$W/serial" -daemonize
o=(-i "$W/key" -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o LogLevel=ERROR -o ConnectTimeout=5 -o ServerAliveInterval=15); vm() { ssh "${o[@]}" -p 2222 me@127.0.0.1 "$@"; }
up() { for _ in $(seq 60); do vm true 2>/dev/null && return; sleep 3; done; return 1; }
up; vm 'cat /etc/debian_version; uname -r; sudo cloud-init status --wait >/dev/null || true'
scp "${o[@]}" -q -P 2222 dist/shop.tar.gz test/linux/guard.sh test/linux/flood.mjs me@127.0.0.1:
cat > "$W/in.sh" <<'I'
set -Eeuo pipefail; trap 'echo "✗ 虚拟机里第 $LINENO 行：$BASH_COMMAND"' ERR
B=http://127.0.0.1 J=$HOME/jar; req() { curl -sS -b "$J" -c "$J" -X "$1" -H 'Content-Type: application/json' ${3:+-d "$3"} "$B$2"; }; . ./guard.sh
login() { req POST /api/admin/login "{\"user\":\"admin\",\"password\":\"$1\"}"; }
if [ "$1" = first ]; then
  mkdir app && tar -xzf shop.tar.gz -C app; (cd app && sudo bash deploy.sh) >a.txt || { tail -40 a.txt; exit 1; }; grep 自动封 a.txt; ! grep 没通过 a.txt; /opt/node/bin/node -v
  P="$(sudo sed -n 's/^ADMIN_PASSWORD=//p' /opt/shop/.env)"; login "$P" >/dev/null; req PUT /api/admin/me/password "{\"old\":\"$P\",\"password\":\"debian-pass-1\"}" >/dev/null; login debian-pass-1 | grep >/dev/null super; guard_test
elif [ "$1" = docker ]; then
  (cd app && sudo bash deploy.sh --docker) >b.txt || { tail -40 b.txt; exit 1; }; grep 自动封 b.txt; ! grep 没通过 b.txt; login debian-pass-1 | grep >/dev/null super; req GET '/api/admin/bans?ip=203' | grep >/dev/null 203.0.113.2; req POST /api/admin/bans/allow/drop '{"ip":"203.0.113.6"}' >/dev/null; guard_test
else
  for _ in $(seq 60); do curl -fsS -m 3 $B/healthz && break; sleep 2; done; login debian-pass-1 | grep >/dev/null super; systemctl is-active shop-guard.path shop-health.timer; req POST /api/admin/bans '{"ip":"203.0.113.99","hours":0}' >/dev/null; sleep 4; sudo nft list table inet shop_guard | grep >/dev/null 203.0.113.99; echo "✓ 重启后网站和防火墙联动都自己起来了"
fi
I
scp "${o[@]}" -q -P 2222 "$W/in.sh" me@127.0.0.1:
echo "### Debian 13：直接装"; vm 'bash in.sh first'; vm 'sudo reboot' || true; sleep 8; up; vm 'bash in.sh again'
echo "### Debian 13：换成 Docker"; vm 'bash in.sh docker'; vm 'sudo reboot' || true; sleep 8; up; vm 'bash in.sh again'
echo "✓ Debian 13 全部通过"
