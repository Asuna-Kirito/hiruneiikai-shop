# 从两个“外网 IP”真的来：一个狂刷，一个是正常顾客。要先登录好（用到 req、B）
# 参数是用哪个网段。手动解封过的 IP 一天内不再自动封，所以同一台机器上再测要换一个
guard_test() {
  local net="${1:-203.0.113}" n=/opt/node/bin/node here; local bad="$net.2" ok="$net.6"; here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; [ -x "$n" ] || n="$(command -v node)"
  for i in 1 2; do sudo ip netns del "g$i" 2>/dev/null || true; sudo ip netns add "g$i"; sudo ip link add "v$i" type veth peer name "e$i"; sudo ip link set "e$i" netns "g$i"; sudo ip addr add "$net.$((i * 4 - 3))/30" dev "v$i"; sudo ip link set "v$i" up; sudo ip netns exec "g$i" ip addr add "$net.$((i * 4 - 2))/30" dev "e$i"; sudo ip netns exec "g$i" ip link set "e$i" up; done
  as() { sudo ip netns exec "$1" curl -s -m 4 -o /dev/null -w '%{http_code} %{time_total}\n' "$2" || true; }
  as g1 http://$net.1/ | grep ^200; as g2 http://$net.5/ | grep ^200
  sudo ip netns exec g1 "$n" "$here/flood.mjs" http://$net.1/api/catalog 60 80 > /tmp/flood.txt &
  local pid=$! worst=0 miss=0; for _ in $(seq 25); do r="$(as g2 http://$net.5/shop)"; echo "$r" | grep >/dev/null ^200 || miss=$((miss + 1)); worst="$(printf '%s\n%s\n' "$worst" "${r#* }" | sort -g | tail -1)"; sleep 1; done; wait $pid
  echo "狂刷的结果：$(cat /tmp/flood.txt)；同时正常顾客 25 次里失败 $miss 次，最慢 $worst 秒"; [ "$miss" = 0 ]
  req GET "/api/admin/bans?ip=$bad" | tee /dev/stderr | grep >/dev/null '"on":true'; sudo nft list table inet shop_guard | tee /dev/stderr | grep >/dev/null "$bad"
  as g1 http://$net.1/ | grep ^000; echo "✓ 防火墙已经丢掉它的连接"
  # 规则反复重载，被封的一次都钻不进来
  (for _ in $(seq 60); do sudo systemctl restart shop-guard.service; done) & pid=$!; n="$(sudo ip netns exec g1 bash -c "seq 1200 | xargs -P 60 -I{} curl -s -m 0.4 -o /dev/null -w '%{http_code}\n' http://$net.1/ | grep -c ^200" || true)"; wait $pid; echo "重载 60 次，钻进来 $n 次"; [ "$n" = 0 ]; sudo journalctl -t shop-guard -n 1 --no-pager -o cat | tee /dev/stderr | grep >/dev/null '生效的封禁 [1-9]'
  id="$(req GET "/api/admin/bans?ip=$bad" | grep -o '"id":[0-9]*' | head -1 | cut -d: -f2)"; req DELETE "/api/admin/bans/$id" >/dev/null; sleep 4; as g1 http://$net.1/ | grep ^200; echo "✓ 后台解封，马上恢复"
  req POST /api/admin/bans "{\"ip\":\"$ok\",\"hours\":1}" | grep >/dev/null ok; sleep 4; as g2 http://$net.5/ | grep ^000; req POST /api/admin/bans/allow "{\"ip\":\"$ok\"}" >/dev/null; sleep 4; as g2 http://$net.5/ | grep ^200; echo "✓ 手动封、白名单都有效"
  for i in 1 2; do sudo ip link del "v$i" 2>/dev/null || true; sudo ip netns del "g$i"; done
}
