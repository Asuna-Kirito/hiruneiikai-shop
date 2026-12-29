#!/usr/bin/env bash
# 一键更新：到 GitHub 取最新版，核对没下坏，换上。订单、商品、图片、设置、密码都不动；新版起不来自动退回。
#
#   sudo shop-update              更新到最新版（已经是最新就什么都不做）
#   sudo shop-update --check      只看有没有新版
#   sudo shop-update --force      是最新版也重装一遍
#   sudo shop-update --file 包    用自己传上来的 shop.tar.gz 更新
#
# 还没有 shop-update 这个命令时（第一次），运行：
#   curl -fsSL https://raw.githubusercontent.com/Asuna-Kirito/hiruneiikai-shop/main/deploy/update.sh | sudo bash
#
# 不用 git：程序和数据本来就分开放，程序整个换新，不会有“冲突”要处理
set -Eeuo pipefail
trap 'printf "\033[1;31m[x]\033[0m 第 %s 行出错：%s。把上面的输出发给我\n" "$LINENO" "$BASH_COMMAND" >&2' ERR
main() {
  umask 022; export LC_ALL=C PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"
  local REPO="${SHOP_REPO:-Asuna-Kirito/hiruneiikai-shop}" BASE KIND="" AT="" CHECK=0 FORCE=0 FILE="" have="" new="" x; local pass=()
  BASE="${SHOP_BASE:-https://github.com/$REPO/releases/latest/download}"
  say()  { printf '\033[1;36m==>\033[0m %s\n' "$*"; }
  warn() { printf '\033[1;33m[!]\033[0m %s\n' "$*"; }
  die()  { printf '\033[1;31m[x]\033[0m %s\n' "$*" >&2; exit 1; }
  while [ $# -gt 0 ]; do
    case "$1" in
      --check) CHECK=1 ;; --force) FORCE=1 ;; --file) FILE="${2:?--file 后面要写安装包的位置}"; shift ;;
      -h|--help) echo "sudo shop-update [--check 只看有没有新版] [--force 重装] [--file shop.tar.gz 用本地的包]"; exit 0 ;;
      *) pass+=("$1") ;; # 其余的原样交给 deploy.sh，例如 --cdn
    esac; shift
  done
  [ "$(id -u)" = 0 ] || die "要用 root 运行：sudo shop-update"
  for x in curl tar sha256sum flock; do command -v "$x" >/dev/null 2>&1 || die "缺少 $x，先安装它"; done
  mkdir -p /run/lock; exec 9>/run/lock/shop-update.lock; flock -n 9 || die "已经有一个更新在进行，等它做完"

  # ---------- 网站装在哪 ----------
  if [ -f /opt/shop/server.js ]; then KIND=deploy AT=/opt/shop
  elif command -v docker >/dev/null 2>&1; then # 自己 docker compose up 起来的：问 Docker 是从哪个目录起的
    while IFS= read -r x; do if [ -n "$x" ] && [ -f "$x/server.js" ] && [ -f "$x/docker-compose.yml" ] && grep -qs 'hiruneiikai-shop\|circle-stall-shop' "$x/docker-compose.yml" "$x/package.json"; then KIND=compose AT="$x"; break; fi; done < <(docker ps -a --filter label=com.docker.compose.service=shop --format '{{.Label "com.docker.compose.project.working_dir"}}' 2>/dev/null | sort -u)
  fi
  if [ -n "$AT" ]; then have="$(cat "$AT/VERSION" 2>/dev/null || true)"; say "网站在 $AT，现在是 ${have:-更早的版本}"; else say "这台机器上还没装过，当作第一次安装"; fi

  # ---------- 取新版 ----------
  T="$(mktemp -d /var/tmp/shop-update.XXXXXX)"; trap 'rm -rf "${T:-/nonexistent}"' EXIT; mkdir "$T/new"
  get() { curl -fsSL --retry 3 --retry-delay 2 --connect-timeout 15 --max-time 600 -o "$2" "$1"; }
  if [ -n "$FILE" ]; then
    [ -f "$FILE" ] || die "找不到 $FILE"; cp "$FILE" "$T/shop.tar.gz"; new="$(tar -xzOf "$T/shop.tar.gz" VERSION 2>/dev/null || echo 本地的包)"
  else
    get "$BASE/VERSION" "$T/VERSION" || die "连不上 GitHub。过几分钟再试；一直不行就在自己电脑上下载安装包传上来，运行 sudo shop-update --file shop.tar.gz"
    new="$(head -c 60 "$T/VERSION" | tr -cd 'A-Za-z0-9.+-')"; [ -n "$new" ] || die "版本号读不出来，过几分钟再试"
  fi
  if [ "$CHECK" = 1 ]; then if [ "$new" = "$have" ]; then say "已经是最新版 $new"; else say "有新版 $new，运行 sudo shop-update 更新"; fi; exit 0; fi
  if [ "$new" = "$have" ] && [ "$FORCE" = 0 ] && [ -z "$FILE" ]; then say "已经是最新版 $new，什么都没动。想重装一遍加 --force"; exit 0; fi
  if [ -z "$FILE" ]; then
    say "下载 $new"; ok=0
    for _ in 1 2 3; do # 刚好赶上发布新版时，包和校验值可能对不上，重取一次就好
      if get "$BASE/shop.tar.gz" "$T/shop.tar.gz" && get "$BASE/shop.tar.gz.sha256" "$T/sum" && [ "$(sha256sum "$T/shop.tar.gz" | cut -d' ' -f1)" = "$(cut -d' ' -f1 "$T/sum")" ]; then ok=1; break; fi; sleep 3
    done; [ "$ok" = 1 ] || die "下载不完整，没有动网站。过几分钟再试"
  fi
  tar -xzf "$T/shop.tar.gz" -C "$T/new" 2>/dev/null || die "安装包打不开，没有动网站"
  [ -f "$T/new/server.js" ] && [ -f "$T/new/deploy.sh" ] && [ -f "$T/new/build/manifest.json" ] || die "这不是网站的安装包，没有动网站"

  # ---------- 换上 ----------
  if [ "$KIND" = compose ]; then compose_update "$AT" "$T/new"
  elif [ -n "$AT" ]; then bash "$T/new/deploy.sh" --no-upgrade ${pass[@]+"${pass[@]}"} </dev/null 9>&- || die "没更新成。上面写着原因；网站仍是原来的版本，数据没动"
  elif [ -r /dev/tty ] && [ -t 1 ]; then bash "$T/new/deploy.sh" ${pass[@]+"${pass[@]}"} </dev/tty; else bash "$T/new/deploy.sh" ${pass[@]+"${pass[@]}"} </dev/null; fi
  echo; say "更新完成：${have:-更早的版本} → $new"
  if [ -f "$T/new/docs/CHANGES.md" ]; then awk '/^## /{n++} n==1' "$T/new/docs/CHANGES.md" | sed 's/^## /这一版：/; s/\*\*//g'; fi
}
# 自己 docker compose up 的那种：换程序文件，重新构建。data、mariadb、secrets、backups、.env、nginx 都不碰
compose_update() {
  local at="$1" from="$2" code="server.js package.json package-lock.json src build public private tools Dockerfile .dockerignore deploy docs deploy.sh art VERSION README.md LICENSE NOTICE.md" x port
  cd "$at"; port="$({ sed -n 's/^PORT=//p' .env 2>/dev/null || true; } | tail -n 1)"; port="${port:-3000}"
  up() { for _ in $(seq 60); do curl -sS -m 5 "http://127.0.0.1:$port/healthz" 2>/dev/null | grep -qE '"ok":true|"code":"(disk_low|db_corrupt)"' && return 0; sleep 2; done; return 1; }
  put() { for x in $code; do [ -e "$1/$x" ] || continue; rm -rf "${at:?}/$x"; cp -a "$1/$x" "$at/"; done; }
  say "先备份数据"; docker compose exec -T shop node tools/backup.js >/dev/null 2>&1 || warn "备份没成功，继续更新"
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
