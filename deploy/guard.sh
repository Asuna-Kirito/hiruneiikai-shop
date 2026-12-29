#!/usr/bin/env bash
# 把网站封掉的 IP 交给系统防火墙：连接直接丢掉，不再占网站的力气。
# 网站把名单写在 data/ban.txt，名单一变 systemd 就跑一次这里。只管网站的端口，不碰 SSH，也不动你自己的防火墙规则。
# 用法：guard.sh 名单文件 名字 端口,端口    名字后面跟 off 就是撤掉
set -eu
f="$1" t="${2}_guard" ports="${3:-80,443}" now="$(date +%s)" v4="" v6="" n4=0 n6=0
if [ "$ports" = off ]; then nft delete table inet "$t" 2>/dev/null || true; exit 0; fi
[[ "$t" =~ ^[a-z0-9_]+$ && "$ports" =~ ^[0-9]+(,[0-9]+)*$ ]]
if [ -f "$f" ]; then
  while read -r ip until _; do   # 名单来自网站，一行一行按格式挑，不认识的不要
    [[ "${until:-}" =~ ^[0-9]{9,12}$ ]] || continue
    left=$((until - now)); [ "$left" -gt 0 ] || continue; [ "$left" -le 2592000 ] || left=2592000
    if [[ "$ip" =~ ^([0-9]{1,3})\.([0-9]{1,3})\.([0-9]{1,3})\.([0-9]{1,3})$ ]] && [ "${BASH_REMATCH[1]}" -le 255 ] && [ "${BASH_REMATCH[2]}" -le 255 ] && [ "${BASH_REMATCH[3]}" -le 255 ] && [ "${BASH_REMATCH[4]}" -le 255 ]; then v4+="$ip timeout ${left}s, "; n4=$((n4 + 1))
    elif [[ "$ip" =~ ^[0-9a-f]{1,4}(:[0-9a-f]{1,4}){3}::/64$ ]]; then v6+="$ip timeout ${left}s, "; n6=$((n6 + 1)); fi
  done < <(head -n 20000 "$f" | sort -u -k1,1)
fi
# 一次 nft -f 就是一个事务：下面这些要么一起生效，要么都不生效，新旧规则之间没有空窗。先 add 再 delete，是为了第一次还没有这张表时不报错
nft -f - <<N
add table inet $t
delete table inet $t
table inet $t {
  set ban4 { type ipv4_addr; flags timeout; ${v4:+elements = { ${v4%, } \}} }
  set ban6 { type ipv6_addr; flags interval, timeout; ${v6:+elements = { ${v6%, } \}} }
  chain in {
    type filter hook prerouting priority -300; policy accept;
    ip saddr @ban4 tcp dport { $ports } drop
    ip6 saddr @ban6 tcp dport { $ports } drop
  }
}
N
# 看记录：journalctl -t shop-guard
if command -v logger >/dev/null 2>&1; then logger -t "${2}-guard" "生效的封禁 $((n4 + n6)) 个（IPv4 $n4，IPv6 $n6），端口 $ports" || true; fi
