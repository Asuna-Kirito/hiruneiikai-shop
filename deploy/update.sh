#!/usr/bin/env bash
# 一键更新：到 GitHub 取最新版，核对没下坏，换上。订单、商品、图片、设置、密码都不动；新版起不来自动退回。
#
#   sudo shop-update              更新到最新版（已经是最新就什么都不做）
#   sudo shop-update --check      只看有没有新版
#   sudo shop-update --force      是最新版也重装一遍
#   sudo shop-update --to-mariadb  换成 MariaDB 数据库（--to-sqlite 换回来），见 switch-db.sh
#   sudo shop-update --file 包    用自己传上来的 shop.tar.gz 更新
#
# 还没有 shop-update 这个命令时（第一次），运行：
#   curl -fsSL https://raw.githubusercontent.com/Asuna-Kirito/hiruneiikai-shop/main/deploy/update.sh | sudo bash
#
# 全程记在 /var/log/shop-update.log；SSH 断线不影响，重连后看它就知道成没成功
# 不用 git：程序和数据本来就分开放，程序整个换新，不会有“冲突”要处理
set -Eeuo pipefail
trap 'printf "\033[1;31m[x]\033[0m 第 %s 行出错：%s。把上面的输出发给我\n" "$LINENO" "$BASH_COMMAND" >&2' ERR
LOG=/var/log/shop-update.log
T="" OLDV="" RESULT=""
say()  { printf '\033[1;36m==>\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33m[!]\033[0m %s\n' "$*"; }
die()  { printf '\033[1;31m[x]\033[0m %s\n' "$*" >&2; exit 1; }
main() {
  umask 022; export LC_ALL=C PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"
  local REPO="${SHOP_REPO:-Asuna-Kirito/hiruneiikai-shop}" BASE KIND="" AT="" CHECK=0 FORCE=0 FILE="" RESET=0 SWITCH="" new="" x from W rc; local pass=()
  BASE="${SHOP_BASE:-https://github.com/$REPO/releases/latest/download}"
  while [ $# -gt 0 ]; do
    case "$1" in
      --check) CHECK=1 ;; --force) FORCE=1 ;; --file) FILE="${2:?--file 后面要写安装包的位置}"; shift ;;
      --reset-password) RESET=1 ;;
      --to-mariadb|--to-sqlite) SWITCH="${1#--to-}" ;;
      -h|--help) echo "sudo shop-update [--check 只看有没有新版] [--force 重装] [--file shop.tar.gz 用本地的包] [--reset-password 忘了后台密码，换一个新的] [--to-mariadb 换成 MariaDB] [--to-sqlite 换回 SQLite]。日志在 $LOG"; exit 0 ;;
      *) pass+=("$1") ;; # 其余的原样交给 deploy.sh，例如 --cdn
    esac; shift
  done
  [ "$(id -u)" = 0 ] || die "要用 root 运行：sudo shop-update"
  if [ "$RESET" = 1 ]; then reset_password; return; fi
  for x in curl tar sha256sum flock; do command -v "$x" >/dev/null 2>&1 || die "缺少 $x，先安装它"; done
  mkdir -p /run/lock; exec 9>/run/lock/shop-update.lock; flock -n 9 || die "已经有一个更新在进行，等它做完。看进度：sudo tail -f $LOG"
  [ -z "$FILE" ] || [ -f "$FILE" ] || die "找不到 $FILE"

  # ---------- 网站装在哪 ----------
  if [ -f /opt/shop/server.js ]; then KIND=deploy AT=/opt/shop
  elif command -v docker >/dev/null 2>&1; then # 自己 docker compose up 起来的：问 Docker 是从哪个目录起的
    while IFS= read -r x; do if [ -n "$x" ] && [ -f "$x/server.js" ] && [ -f "$x/docker-compose.yml" ] && grep -qs 'hiruneiikai-shop\|circle-stall-shop' "$x/docker-compose.yml" "$x/package.json"; then KIND=compose AT="$x"; break; fi; done < <(docker ps -a --filter label=com.docker.compose.service=shop --format '{{.Label "com.docker.compose.project.working_dir"}}' 2>/dev/null | sort -u)
  fi
  if [ -n "$AT" ]; then OLDV="$(cat "$AT/VERSION" 2>/dev/null || true)"; fi
  find /var/tmp -maxdepth 1 -user root -type d \( -name 'shop-update.??????' -o -name 'shop-stage.??????' \) -mmin +1440 -exec rm -rf {} + 2>/dev/null || true   # 早先的更新命令被硬断开时留下的
  if [ -n "$SWITCH" ]; then
    if [ "$KIND" = compose ]; then say "Docker 方式本来就用 MariaDB，不用换"; return; fi
    [ -n "$AT" ] || die "这台机器上还没装网站"
    [ -f "$AT/deploy/switch-db.sh" ] || die "先更新到最新版：sudo shop-update"
  fi
  T="$(mktemp -d /var/tmp/shop-update.XXXXXX)"; mkdir "$T/new"

  # 只是看看，或者第一次安装（要问几个问题，得守着）：就在眼前做。安装的日志由 deploy.sh 记
  if [ "$CHECK" = 1 ] || [ -z "$AT" ]; then trap 'rm -rf "${T:-/nonexistent}"' EXIT; job; return; fi

  # ---------- 更新放到后台做，眼前只是跟着看日志：SSH 断了、窗口关了，更新照样做完 ----------
  mkdir -p "${LOG%/*}"; if [ "$(stat -c %s "$LOG" 2>/dev/null || echo 0)" -gt 1048576 ]; then mv -f "$LOG" "$LOG.1"; fi   # 超过 1 MB 换一个，旧的留一份
  (umask 077; : >> "$LOG"); chmod 600 "$LOG"; from="$(stat -c %s "$LOG")"
  set -m   # 自成一组进程，断线时的信号发不到它
  ( set +m; trap '' HUP; trap 'exit 143' TERM; trap finish EXIT; SECONDS=0
    printf '\n===== %s 开始更新，现在是 %s =====\n' "$(date '+%F %T %z')" "${OLDV:-更早的版本}"
    say "SSH 断线不会中断更新。重连后看进度：sudo tail -f $LOG"
    job ) </dev/null >>"$LOG" 2>&1 &
  W=$!; set +m
  trap 'if ! kill -0 "$W" 2>/dev/null; then :; elif [ -e "$T/go" ]; then echo; warn "已经开始换了，会在后台做完。看进度：sudo tail -f $LOG"; else kill -TERM -- "-$W" 2>/dev/null || true; wait "$W" || true; echo; warn "已取消，没有动网站"; fi; exit 130' INT
  tail -c "+$((from + 1))" -s 0.3 -f --pid="$W" "$LOG" 9>&- || true
  rc=0; wait "$W" || rc=$?; exit "$rc"
}
# 忘了后台密码：换一个随机的，写进 .env 再重启，网站看到变了就给超级管理员换上。只适合用部署脚本装的
reset_password() {
  local d=/opt/shop pw port ok=0
  [ -f "$d/.env" ] || die "没找到 $d/.env。自己用 docker compose 起的：改 ADMIN_PASSWORD 那个密码文件，再重新启动"
  pw="$(head -c 24 /dev/urandom | base64 | tr -d '/+=' | cut -c1-18)"
  sed -i -e '/^ADMIN_PASSWORD=/d' -e '$a\' "$d/.env"; printf 'ADMIN_PASSWORD=%s\n' "$pw" >> "$d/.env"
  if [ "$(cat "$d/.mode" 2>/dev/null)" = docker ]; then (cd "$d" && docker compose up -d --no-build --force-recreate shop >/dev/null 2>&1) || die "重启失败"; else systemctl restart shop || die "重启失败"; fi
  port="$(sed -n 's/^PORT=//p' "$d/.env" | tail -n 1)"; for _ in $(seq 30); do sleep 1; if curl -sS -m 5 "http://127.0.0.1:${port:-3000}/healthz" 2>/dev/null | grep -q '"ok":true'; then ok=1; break; fi; done
  [ "$ok" = 1 ] || die "网站没起来，看 sudo journalctl -u shop -n 30"
  say "新密码：$pw"; echo "登录名不变，原来的登录全部失效。用它登录后会要求换成自己的"
}
# 后台那份收尾：不管怎么结束，日志最后一行都说清楚结果
finish() {
  local rc=$? now; trap - EXIT ERR; set +e
  now="$(cat "$AT/VERSION" 2>/dev/null || echo 更早的版本)"
  if [ "$rc" != 0 ] && [ -n "$SWITCH" ]; then RESULT="数据库没换成"; elif [ "$rc" != 0 ]; then RESULT="没更新成，网站现在是 $now"; elif [ -z "$RESULT" ]; then RESULT="成功：${OLDV:-更早的版本} → $now"; fi
  printf '===== %s %s（用时 %s 秒）=====\n' "$(date '+%F %T %z')" "$RESULT" "$SECONDS"
  rm -rf "${T:-/nonexistent}"; exit "$rc"
}
# 取新版、核对、换上。用到 main 里的变量
job() {
  local ok
  if [ -n "$SWITCH" ]; then : > "$T/go"; bash "$AT/deploy/switch-db.sh" "$SWITCH" 9>&-; RESULT="数据库换好了"; return 0; fi
  if [ -n "$AT" ]; then say "网站在 $AT，现在是 ${OLDV:-更早的版本}"; else say "这台机器上还没装过，当作第一次安装"; fi
  # ---------- 取新版 ----------
  get() { curl -fsSL --retry 3 --retry-delay 2 --connect-timeout 15 --max-time 600 -o "$2" "$1"; }
  if [ -n "$FILE" ]; then
    cp "$FILE" "$T/shop.tar.gz"; new="$(tar -xzOf "$T/shop.tar.gz" VERSION 2>/dev/null || echo 本地的包)"
  else
    get "$BASE/VERSION" "$T/VERSION" || die "连不上 GitHub。过几分钟再试；一直不行就在自己电脑上下载安装包传上来，运行 sudo shop-update --file shop.tar.gz"
    new="$(head -c 60 "$T/VERSION" | tr -cd 'A-Za-z0-9.+-')"; [ -n "$new" ] || die "版本号读不出来，过几分钟再试"
  fi
  if [ "$CHECK" = 1 ]; then if [ "$new" = "$OLDV" ]; then say "已经是最新版 $new"; else say "有新版 $new，运行 sudo shop-update 更新"; fi; return 0; fi
  if [ "$new" = "$OLDV" ] && [ "$FORCE" = 0 ] && [ -z "$FILE" ]; then say "已经是最新版 $new，什么都没动。想重装一遍加 --force"; RESULT="已经是最新版，没有动"; return 0; fi
  if [ -z "$FILE" ]; then
    say "下载 $new"; ok=0
    for _ in 1 2 3; do # 刚好赶上发布新版时，包和校验值可能对不上，重取一次就好
      if get "$BASE/shop.tar.gz" "$T/shop.tar.gz" && get "$BASE/shop.tar.gz.sha256" "$T/sum" && [ "$(sha256sum "$T/shop.tar.gz" | cut -d' ' -f1)" = "$(cut -d' ' -f1 "$T/sum")" ]; then ok=1; break; fi; sleep 3
    done; [ "$ok" = 1 ] || die "下载不完整，没有动网站。过几分钟再试"
  fi
  tar -xzf "$T/shop.tar.gz" -C "$T/new" 2>/dev/null || die "安装包打不开，没有动网站"
  [ -f "$T/new/server.js" ] && [ -f "$T/new/deploy.sh" ] && [ -f "$T/new/build/manifest.json" ] || die "这不是网站的安装包，没有动网站"

  # ---------- 换上 ----------
  : > "$T/go"   # 从这里起，按 Ctrl+C 也不停
  if [ "$KIND" = compose ]; then compose_update "$AT" "$T/new"; echo; say "更新完成：${OLDV:-更早的版本} → $new"
  elif [ -n "$AT" ]; then SHOP_LOG=1 bash "$T/new/deploy.sh" --no-upgrade ${pass[@]+"${pass[@]}"} </dev/null 9>&- || die "没更新成。上面写着原因；网站仍是原来的版本，数据没动"
  elif [ -r /dev/tty ] && [ -t 1 ]; then bash "$T/new/deploy.sh" ${pass[@]+"${pass[@]}"} </dev/tty 9>&-; else bash "$T/new/deploy.sh" ${pass[@]+"${pass[@]}"} </dev/null 9>&-; fi
  if [ -n "$AT" ] && [ -f "$T/new/docs/CHANGES.md" ]; then echo; awk '/^## /{n++} n==1' "$T/new/docs/CHANGES.md" | sed 's/^## /这一版：/; s/\*\*//g'; fi
}
# 自己 docker compose up 的那种：换程序文件，重新构建。data、mariadb、secrets、backups、.env、nginx 都不碰
compose_update() {
  local at="$1" from="$2" code="server.js package.json package-lock.json src build public private tools Dockerfile .dockerignore deploy docs deploy.sh art VERSION README.md LICENSE NOTICE.md" x port
  cd "$at"; port="$({ sed -n 's/^PORT=//p' .env 2>/dev/null || true; } | tail -n 1)"; port="${port:-3000}"
  up() { for _ in $(seq 60); do curl -sS -m 5 "http://127.0.0.1:$port/healthz" 2>/dev/null | grep -qE '"ok":true|"code":"(disk_low|db_corrupt)"' && return 0; sleep 2; done; return 1; }
  put() { for x in $code; do [ -e "$1/$x" ] || continue; rm -rf "${at:?}/$x"; cp -a "$1/$x" "$at/"; done; }
  say "先备份数据"; docker compose exec -T shop node tools/backup.js --before-update >/dev/null 2>&1 || warn "备份没成功，继续更新"
  rm -rf .old; mkdir .old; for x in $code; do if [ -e "$x" ]; then cp -a "$x" .old/; fi; done; if [ -f data/db.json ]; then cp -a data/db.json .old/db.json; fi
  docker tag hiruneiikai-shop hiruneiikai-shop:old 2>/dev/null || true
  put "$from"
  if ! cmp -s "$from/docker-compose.yml" docker-compose.yml; then cp "$from/docker-compose.yml" docker-compose.yml.new; warn "docker-compose.yml 和新版不一样，留着你的没动，新版的存成 docker-compose.yml.new"; fi
  say "重新构建"
  if docker compose build shop && docker compose up -d shop && up; then docker image prune -f >/dev/null 2>&1 || true; else
    warn "新版没起来，退回旧版"; docker compose logs --tail 30 shop || true; docker compose stop shop >/dev/null 2>&1 || true
    put "$at/.old"; if [ -f .old/db.json ]; then rm -f data/shop.db data/shop.db-wal data/shop.db-shm; cp -a .old/db.json data/db.json; fi; [ -e .old/VERSION ] || rm -f VERSION
    if docker image inspect hiruneiikai-shop:old >/dev/null 2>&1; then docker tag hiruneiikai-shop:old hiruneiikai-shop; else docker compose build shop; fi
    docker compose up -d --no-build --force-recreate shop; if up; then die "已退回旧版本，数据没动。把上面的日志发给我"; else die "旧版也没起来，把上面的日志发给我"; fi
  fi
  printf '#!/bin/sh\nexec bash "%s/deploy/update.sh" "$@"\n' "$at" > /usr/local/bin/shop-update; chmod 755 /usr/local/bin/shop-update
}
main "$@"
