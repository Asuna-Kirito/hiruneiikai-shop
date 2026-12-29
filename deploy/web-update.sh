#!/usr/bin/env bash
# 后台点「更新网站」时，由系统服务（root）跑这里。网站自己没有 root 权限，只能放一个空标记 data/update.req；
# 标记里写什么都不看，跑的永远是下面这一条命令，所以就算后台账号被盗，最多也只能让网站更新到官方最新版。
# 进度写在 /var/lib/shop-update，归 root，网站只能看不能改
set -u
export LC_ALL=C PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"
DIR="${1:-/opt/shop}" S=/var/lib/shop-update
mkdir -p "$S"; chown root:root "$S"; chmod 755 "$S"; umask 022
rm -f "$DIR/data/update.req"
ver() { tr -cd 'A-Za-z0-9.+-' < "$DIR/VERSION" 2>/dev/null | cut -c1-60; }
put() { printf '{"state":"%s","at":%s,"from":"%s","to":"%s"}\n' "$1" "$(date +%s)000" "$2" "$3" > "$S/state.tmp" && mv -f "$S/state.tmp" "$S/state"; }
from="$(ver)"; : > "$S/log"; put running "$from" ""
rc=0; bash "$DIR/deploy/update.sh" >> "$S/log" 2>&1 </dev/null || rc=$?
if [ "$rc" = 0 ]; then put ok "$from" "$(ver)"; else put fail "$from" "$(ver)"; fi
exit 0
