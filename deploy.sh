#!/usr/bin/env bash
# 一键部署 / 更新。在解压后的项目目录里运行：
#
#   sudo bash deploy.sh                                   先用 IP 访问
#   sudo bash deploy.sh --domain a.com --email me@a.com   绑域名并自动申请 HTTPS
#   sudo bash deploy.sh --cdn                             前面套了 Cloudflare，还原访客真实 IP
#
# 更新：运行 sudo shop-update 自动取最新版；或者传新包，再运行同一条命令。数据和密码保留；新版起不来会自动退回旧版。
# 一条命令全包：检查系统、内存、磁盘、时间、网络、端口 → 系统安全更新 → 装好 Node、Nginx、HTTPS → 开机自启、自检、备份。
#   --host / --docker                                     直接装（自带数据库）/ Docker（Nginx + MariaDB + 网站）。不写会问一次，以后记住
#   sudo bash deploy.sh check                             只检查，什么都不改
#   加 --no-upgrade                                       这次不更新系统软件
# 日常：sudo bash deploy.sh status | logs | restart | backup | password | uninstall
set -Eeuo pipefail
umask 022
export LC_ALL=C PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"

APP=shop
DIR=/opt/shop
RUN_USER=shop
PORT=3000
NODE_MIN=26.15.1    # 26 是长期支持版；这个版本补上了 2026 年 12 月的两批安全漏洞。低于它就自动升级
NODE_LINE=v26.x
NODE_MIN2=24.24.0   # 系统太旧跑不了 26 时，退而用 24 的安全版本
NODE_LINE2=v24.x
SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CMD=install DOMAIN="" EMAIL="" CDN=0 IMG="" WWW="" UPGRADE=1 MODE=""

say()  { printf '\033[1;36m==>\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33m[!]\033[0m %s\n' "$*"; }
die()  { printf '\033[1;31m[x]\033[0m %s\n' "$*" >&2; exit 1; }
have() { command -v "$1" >/dev/null 2>&1; }
trap 'die "第 $LINENO 行出错：$BASH_COMMAND。把上面的输出发给我排查"' ERR

while [ $# -gt 0 ]; do
  case "$1" in
    install|check|status|logs|restart|backup|password|uninstall) CMD="$1" ;;
    --domain) DOMAIN="${2:?--domain 后面要写域名}"; shift ;;
    --img)    IMG="${2:?--img 后面要写图片域名}"; shift ;;
    --www)    WWW=1 ;;
    --email)  EMAIL="${2:?--email 后面要写邮箱}"; shift ;;
    --cdn)    CDN=1 ;;
    --no-upgrade) UPGRADE=0 ;;
    --docker) MODE=docker ;;
    --host)   MODE=host ;;
    -h|--help) sed -n '2,16p' "$0"; exit 0 ;;
    *) die "不认识的参数：$1（--help 看用法）" ;;
  esac
  shift
done
[ "$(id -u)" = 0 ] || die "要用 root 运行：sudo bash deploy.sh"
[ "$(uname -s)" = Linux ] || die "只支持 Linux"
have systemctl && [ -d /run/systemd/system ] || die "这个系统没有 systemd，请换 Debian / Ubuntu / Rocky / AlmaLinux 等常见发行版"
[ -z "$DOMAIN" ] || [[ "$DOMAIN" =~ ^[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?\.[A-Za-z]{2,}$ ]] || die "域名格式不对：$DOMAIN"
DOMAIN="${DOMAIN,,}"; IMG="${IMG,,}"
[ -z "$IMG" ] || { [ -n "$DOMAIN" ] || die "--img 要和 --domain 一起用"; [[ "$IMG" =~ ^[a-z0-9]([a-z0-9.-]*[a-z0-9])?\.[a-z]{2,}$ ]] || die "图片域名格式不对：$IMG"; }

# 新版起没起来：能答话、能写库就算。磁盘不足、体检没通过虽然也是 503，但和版本无关，不能因此退回旧版
health() { curl -sS -m 5 "http://127.0.0.1:$PORT/healthz" 2>/dev/null | grep -qE '"ok":true|"code":"(disk_low|db_corrupt)"'; }
wait_up() { for _ in $(seq 1 30); do health && return 0; sleep 1; done; return 1; }
env_get() { [ -f "$DIR/.env" ] && sed -n "s/^$1=//p" "$DIR/.env" | tail -n 1 || true; }
env_set() { touch "$DIR/.env"; sed -i -e "/^$1=/d" -e '$a\' "$DIR/.env"; printf '%s=%s\n' "$1" "$2" >> "$DIR/.env"; }
if [ -f "$DIR/.env" ]; then p="$(env_get PORT)"; PORT="${p:-$PORT}"; fi
# 上次是怎么装的。早先的版本没有记，都是直接装的
WAS=""; if [ -f "$DIR/server.js" ]; then WAS="$(cat "$DIR/.mode" 2>/dev/null || echo host)"; fi
NOW="${WAS:-host}"
dc() { (cd "$DIR" && docker compose "$@"); }
app_start()   { if [ "$NOW" = docker ]; then dc up -d --no-build shop; else systemctl restart "$APP"; fi; }
app_stop()    { if [ "$NOW" = docker ]; then dc stop shop; else systemctl stop "$APP"; fi; }
app_restart() { if [ "$NOW" = docker ]; then dc up -d --no-build --force-recreate shop; else systemctl restart "$APP"; fi; }
app_logs()    { if [ "$NOW" = docker ]; then dc logs --tail "${1:-30}" shop; else journalctl -u "$APP" -n "${1:-30}" --no-pager; fi; }
app_node()    { if [ "$NOW" = docker ]; then dc run --rm -T shop node "$@"; else (cd "$DIR" && setpriv --reuid="$RUN_USER" --regid="$RUN_USER" --clear-groups /opt/node/bin/node "$@"); fi; }

# ---------- 日常命令 ----------
case "$CMD" in
  status)
    if [ "$NOW" = docker ]; then dc ps; else systemctl --no-pager --lines=0 status "$APP" || true; fi
    if health; then say "服务正常"; else warn "健康检查没通过，运行 sudo bash deploy.sh logs 看原因"; fi
    du -sh "$DIR/data" "$DIR/backups" 2>/dev/null || true; df -h "$DIR" | tail -n 1
    exit 0 ;;
  logs) if [ "$NOW" = docker ]; then dc logs --tail 100 -f shop; exit 0; else exec journalctl -u "$APP" -n 100 -f; fi ;;
  restart) app_restart; if wait_up; then say "已重启"; exit 0; else die "重启后没起来，看 sudo bash deploy.sh logs"; fi ;;
  backup) app_node tools/backup.js; ls -1t "$DIR/backups" | head -n 3; exit 0 ;;
  password)
    pw="$(head -c 24 /dev/urandom | base64 | tr -d '/+=' | cut -c1-18)"
    env_set ADMIN_PASSWORD "$pw"; app_restart; wait_up || die "重启失败"
    say "新密码：$pw（旧登录已全部失效）"; exit 0 ;;
  uninstall)
    read -r -p "停用服务，数据保留在 $DIR。输入 yes 确认：" a; [ "$a" = yes ] || exit 1
    if [ "$NOW" = docker ]; then dc down || true; fi
    for u in "$APP" "$APP-backup.timer" "$APP-health.timer" "$APP-guard.path" "$APP-web-update.path" "$APP-cert.timer"; do systemctl disable --now "$u" 2>/dev/null || true; done
    bash "$DIR/deploy/guard.sh" x "$APP" off 2>/dev/null || true
    rm -rf /var/lib/shop-update "/etc/systemd/system/$APP.service.d"; rm -f "/etc/systemd/system/$APP-web-update.path" "/etc/systemd/system/$APP-web-update.service" "/etc/systemd/system/$APP-guard.service" "/etc/systemd/system/$APP-guard.path" "/etc/systemd/system/$APP.service" "/etc/systemd/system/$APP-backup.service" "/etc/systemd/system/$APP-backup.timer" "/etc/systemd/system/$APP-health.service" "/etc/systemd/system/$APP-health.timer" "/etc/systemd/system/$APP-cert.service" "/etc/systemd/system/$APP-cert.timer"
    rm -f "/etc/nginx/conf.d/$APP.conf" /usr/local/bin/shop-update; systemctl daemon-reload; systemctl reload nginx 2>/dev/null || true
    say "已停用。数据还在 $DIR/data"; exit 0 ;;
esac

# ---------- 环境检测 ----------
[ "$CMD" = check ] || { [ -f "$SRC/server.js" ] && [ -d "$SRC/src" ] || die "请在解压后的项目目录里运行"; }
[ "$CMD" = check ] || [ "$SRC" != "$DIR" ] || die "请把安装包解压到别的目录再运行，不要直接在 $DIR 里运行"
. /etc/os-release 2>/dev/null || true
for m in apt-get dnf yum zypper pacman; do if have "$m"; then PM="$m"; break; fi; done
[ -n "${PM:-}" ] || die "找不到包管理器"
BAD=0
good() { printf '  \033[1;32m✓\033[0m %s\n' "$*"; }
note() { printf '  \033[1;33m!\033[0m %s\n' "$*"; }
stop() { printf '  \033[1;31m✗\033[0m %s\n' "$*"; BAD=1; }
# 端口现在归谁：空的就输出空
port_owner() { ss -ltnpH "sport = :$1" 2>/dev/null | sed -n 's/.*users:(("\([^"]*\)".*/\1/p' | head -n 1 || true; }
# 已经装好、又加了 --no-upgrade（一键更新就是这样）：外网探测只等一小会儿，不通就跳过
QUICK=0; if [ "$UPGRADE" = 0 ] && [ -f "$DIR/server.js" ]; then QUICK=1; fi
if [ "$QUICK" = 1 ]; then NET=3; else NET=8; fi
reach() { curl -fsS -m "$NET" -o /dev/null "$1" 2>/dev/null; }
my_ip() { curl -4fsS -m "$NET" https://api.ipify.org 2>/dev/null || true; }

# ---------- 日志、断线 ----------
# 屏幕上看到的，同时记进日志；SSH 断了也接着做完，不会停在换到一半的地方。一键更新自己已经记了，这里不重复
LOG=/var/log/shop-update.log STAGE="" LOGGING=0
CODE="server.js package.json package-lock.json src build public private tools Dockerfile docker-compose.yml .dockerignore deploy art VERSION"
OLDV="$(cat "$DIR/VERSION" 2>/dev/null || true)" NEWV="$(cat "$SRC/VERSION" 2>/dev/null || true)"
finish() {
  local rc=$?; trap - EXIT ERR; set +e
  [ -z "$STAGE" ] || rm -rf "$STAGE"
  if [ "$LOGGING" = 1 ]; then
    exec >&- 2>&-; wait "$TEE"
    if [ "$rc" = 0 ]; then echo "===== $(date '+%F %T %z') 成功：${OLDV:-无} → ${NEWV:-未知} =====" >> "$LOG"; else echo "===== $(date '+%F %T %z') 没成功，网站现在是 $(cat "$DIR/VERSION" 2>/dev/null || echo 更早的版本或还没装) =====" >> "$LOG"; fi
  fi
  exit "$rc"
}
if [ "$CMD" = install ]; then
  trap '' HUP; trap finish EXIT
  if [ -z "${SHOP_LOG:-}" ] && mkdir -p /var/log && (umask 077; : >> "$LOG") 2>/dev/null; then
    if [ "$(stat -c %s "$LOG")" -gt 1048576 ]; then mv -f "$LOG" "$LOG.1"; (umask 077; : > "$LOG"); fi
    chmod 600 "$LOG"; printf '\n===== %s 开始：deploy.sh，%s → %s =====\n' "$(date '+%F %T %z')" "${OLDV:-无}" "${NEWV:-未知}" >> "$LOG"
    # tee -p：屏幕没了也继续写日志。第一次安装会显示初始密码，日志里不留
    exec > >(exec tee -p >(exec sed -u 's/^\(  密码  \)[^ ]*\(   （只显示这一次\)/\1******\2/' >> "$LOG")) 2>&1; TEE=$!; LOGGING=1
    say "SSH 断线不会中断。重连后看进度：sudo tail -f $LOG"
  fi
  # 先把安装包另存一份再动手：解压出来的那份中途被删掉，也不会换到一半
  if [ -f "$DIR/server.js" ]; then STAGE="$(mktemp -d /var/tmp/shop-stage.XXXXXX)"; for x in $CODE nginx DEMO; do if [ -e "$SRC/$x" ]; then cp -a "$SRC/$x" "$STAGE/"; fi; done; SRC="$STAGE"; fi
fi

say "检查环境"
good "系统 ${PRETTY_NAME:-未知}，$(uname -m)，内核 $(uname -r)"
case "$(uname -m)" in x86_64|amd64|aarch64|arm64) ;; *) stop "不支持的 CPU：$(uname -m)" ;; esac
if ldd --version 2>&1 | grep -qi musl; then stop "Alpine 等 musl 系统不支持，请换 Debian 或 Ubuntu（或者用 Docker 部署）"; fi
# 不用 head：它读完一行就关管道，ldd 被打断，pipefail 会当成失败
glibc="$(ldd --version 2>/dev/null | awk 'NR==1{print $NF}' | grep -oE '^[0-9]+\.[0-9]+' || true)"
glibc="${glibc:-0}"
if [ "$(printf '%s\n2.28\n' "$glibc" | sort -V | head -n 1)" != 2.28 ]; then stop "系统太旧（glibc $glibc），请换 Debian 11+ / Ubuntu 20.04+ / Rocky 8+"; fi
case "${ID:-}:${VERSION_ID:-}" in
  debian:10|debian:11|ubuntu:18.04|ubuntu:20.04|centos:7|centos:8) note "这个系统版本已经或快要停止安全更新，网站能跑，有空时换到 Debian 12 / Ubuntu 24.04" ;;
esac
mem="$(awk '/MemTotal/{print int($2/1024)}' /proc/meminfo)"; swap="$(awk '/SwapTotal/{print int($2/1024)}' /proc/meminfo)"
if [ "$mem" -lt 350 ]; then stop "内存只有 ${mem}MB，至少要 512MB 的机器"; elif [ "$mem" -lt 1100 ] && [ "$swap" -lt 200 ]; then note "内存 ${mem}MB，没有交换分区，安装时会补 1GB"; NEED_SWAP=1; else good "内存 ${mem}MB，交换 ${swap}MB，$(nproc) 核"; fi
if [ "$MODE" = docker ] && [ "$mem" -lt 1500 ]; then note "Docker 方式要同时跑 MariaDB，${mem}MB 内存偏紧，建议 2GB 以上，或者用 --host"; fi
at="$DIR"; while [ ! -d "$at" ]; do at="$(dirname "$at")"; done
free="$(df -Pm "$at" | awk 'NR==2{print $4}')"; inode="$(df -Pi "$at" | awk 'NR==2{print $4}')"
if [ "$free" -lt 1024 ]; then stop "磁盘只剩 ${free}MB，至少要 1GB"; elif [ "$free" -lt 3000 ]; then note "磁盘剩 ${free}MB，图片多了会不够"; else good "磁盘剩 $((free / 1024))GB"; fi
case "$inode" in ''|*[!0-9]*) ;; *) [ "$inode" -gt 0 ] && [ "$inode" -lt 20000 ] && note "磁盘的文件数快用完了（还剩 $inode 个）" ;; esac
if [ ! -w "$at" ] || findmnt -no OPTIONS -T "$at" 2>/dev/null | grep -Eq '(^|,)ro(,|$)'; then stop "$at 是只读的，写不进去"; fi
if have curl; then
  if reach https://nodejs.org/dist/index.json || reach https://npmmirror.com/mirrors/node/; then good "能访问外网"; elif [ "$QUICK" = 1 ]; then note "外网现在不太通，跳过，不影响更新"; else stop "访问不了外网，下载不了 Node.js。检查服务器的 DNS 和出站规则"; fi
  # 时间差太多，证书申请不下来，订单时间也会乱
  web="$(curl -sI -m "$NET" https://nodejs.org 2>/dev/null | tr -d '\r' | sed -n 's/^[Dd]ate: //p' | tail -n 1 || true)"
  if [ -n "$web" ]; then off=$(( $(date +%s) - $(date -d "$web" +%s 2>/dev/null || date +%s) )); off=${off#-}; if [ "$off" -gt 120 ]; then note "服务器时间差了 ${off} 秒，安装时会打开自动对时"; else good "时间准确"; fi; fi
fi
for p in 80 443; do o="$(port_owner "$p")"; case "$o" in '') good "端口 $p 空着" ;; nginx) good "端口 $p 归 Nginx，会一起用，不影响已有的网站" ;; *) note "端口 $p 被 $o 占着，不去抢，装好后按最后的提示转发过来" ;; esac; done
o="$(port_owner "$PORT")"; if [ -n "$o" ] && ! systemctl is-active --quiet "$APP"; then note "端口 $PORT 被 $o 占着，会自动换一个"; fi
[ ! -d /www/server/panel ] || note "装了宝塔，Nginx 由面板管，装好后在面板里加反向代理"
if have getenforce && [ "$(getenforce)" = Enforcing ]; then good "SELinux 开着，会自动设好"; fi
if [ -n "$DOMAIN" ] && have curl; then
  me="$(my_ip)"
  for d in "$DOMAIN" ${IMG:+"$IMG"} ${WWW:+"www.$DOMAIN"}; do
    ip="$(getent ahostsv4 "$d" 2>/dev/null | awk 'NR==1{print $1}' || true)"
    if [ -z "$ip" ]; then note "$d 还没有解析，证书会申请不下来。去域名后台加一条 A 记录指向 ${me:-这台服务器}"; elif [ -n "$me" ] && [ "$ip" != "$me" ]; then note "$d 解析到 $ip，这台是 $me。套了 CDN 就正常，没套就要改解析"; else good "$d 已解析到这台服务器"; fi
  done
fi
if [ -x /opt/node/bin/node ]; then good "已有 Node.js $(/opt/node/bin/node -v 2>/dev/null || echo 坏了)"; fi
if [ -f "$DIR/server.js" ]; then if health; then good "网站已经装过，正在正常运行，这次是更新"; else note "网站装过，但现在没有响应"; fi; fi
[ ! -f /var/run/reboot-required ] || note "系统之前更新过内核，等一次重启生效"
if [ "$CMD" = check ]; then echo; if [ "$BAD" = 0 ]; then say "可以部署"; exit 0; else die "先解决上面打 ✗ 的"; fi; fi
[ "$BAD" = 0 ] || die "先解决上面打 ✗ 的，再运行一次"

# ---------- 怎么装 ----------
if [ -z "$MODE" ] && [ -n "$WAS" ]; then MODE="$WAS"; fi
if [ -z "$MODE" ] && [ -t 0 ]; then
  echo; echo "装成哪种？"
  echo "  1) 直接装在系统里：数据库用自带的 SQLite，省内存，下单最快"
  echo "  2) Docker：Nginx、MariaDB、网站各一个容器，和系统隔开，内存建议 2GB 以上"
  echo "  以后想换，加 --host 或 --docker 再运行一次，数据会自动搬过去"
  read -r -p "输入 1 或 2，直接回车选 1：" a
  case "$a" in ''|1) MODE=host ;; 2) MODE=docker ;; *) die "只能输入 1 或 2" ;; esac
fi
MODE="${MODE:-host}"
if [ "$MODE" = docker ]; then say "用 Docker 安装"; else say "直接装在系统里"; fi

pkg() {
  case "$PM" in
    # 刚开机的机器常有后台更新占着锁，等它；个别软件源失效也不该中断
    apt-get) [ -n "${APT_OK:-}" ] || { for _ in $(seq 12); do apt-get update -qq && break; sleep 5; done || true; APT_OK=1; }
             DEBIAN_FRONTEND=noninteractive apt-get -o DPkg::Lock::Timeout=300 install -y -qq "$@" >/dev/null ;;
    dnf|yum) "$PM" install -y -q "$@" >/dev/null ;;
    zypper)  zypper -n -q install "$@" >/dev/null ;;
    pacman)  pacman -Sy --noconfirm --needed "$@" >/dev/null ;;
  esac
}
have curl || pkg curl
have tar  || pkg tar
have xz   || { [ "$PM" = apt-get ] && pkg xz-utils || pkg xz; }

# ---------- 系统：安全更新、对时、交换分区 ----------
# 只在同一个系统版本内更新，不跨版本升级，不自动重启。
# Docker、数据库这些一更新就会重启、影响到同一台机器上别的网站，跳过不动
KEEP='^(docker|containerd|runc|podman|mysql|mariadb|postgresql|redis|mongodb|clickhouse|elasticsearch|php|kubelet|kubeadm|kubectl|k3s)'
upgrade_system() {
  case "$PM" in
    apt-get)
      apt-get update -qq || return 1; APT_OK=1
      local l; l="$(apt list --upgradable 2>/dev/null | sed -n 's|/.*||p' | grep -Ev "$KEEP" || true)"
      [ -n "$l" ] || { good "系统软件都是最新的"; return 0; }
      echo "  更新 $(echo "$l" | wc -l) 个软件，要几分钟"
      # shellcheck disable=SC2086
      DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=l apt-get -o DPkg::Lock::Timeout=300 -o Dpkg::Options::=--force-confdef -o Dpkg::Options::=--force-confold install -y -qq --only-upgrade $l >/tmp/$APP-upgrade.log 2>&1 || return 1 ;;
    dnf|yum) "$PM" -y -q upgrade --exclude='docker*,containerd*,runc,podman*,mysql*,mariadb*,postgresql*,redis*,mongodb*,php*,kube*' >/tmp/$APP-upgrade.log 2>&1 || return 1 ;;
    *) return 0 ;;
  esac
  good "系统软件已更新"
}
stamp="$(find /var/lib/$APP-upgraded -mtime -7 2>/dev/null || true)"   # 一周内更新过就不再跑，重复部署才快
if [ "$UPGRADE" = 1 ] && [ -z "$stamp" ]; then
  say "更新系统软件（不想更新就加 --no-upgrade）"
  if upgrade_system; then touch /var/lib/$APP-upgraded; else warn "系统更新没成功，不影响装网站。日志在 /tmp/$APP-upgrade.log"; fi
fi
# 以后的安全补丁让系统自己装
if [ "$PM" = apt-get ] && [ "$UPGRADE" = 1 ] && [ ! -f /etc/apt/apt.conf.d/20auto-upgrades ]; then
  if pkg unattended-upgrades; then printf 'APT::Periodic::Update-Package-Lists "1";\nAPT::Periodic::Unattended-Upgrade "1";\n' > /etc/apt/apt.conf.d/20auto-upgrades; fi || true
fi
have ss || pkg iproute2 || pkg iproute || true
if have timedatectl; then timedatectl set-ntp true >/dev/null 2>&1 || true; fi
if [ -n "${NEED_SWAP:-}" ] && [ ! -e /swapfile ] && [ "$free" -gt 3000 ]; then
  if { fallocate -l 1G /swapfile 2>/dev/null || dd if=/dev/zero of=/swapfile bs=1M count=1024 status=none; } && chmod 600 /swapfile && mkswap /swapfile >/dev/null 2>&1 && swapon /swapfile 2>/dev/null; then
    grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab; good "补了 1GB 交换分区"
  else rm -f /swapfile; note "这台机器不让加交换分区，不影响"; fi
fi

if [ "$MODE" = docker ]; then
  # ---------- Docker ----------
  if ! have docker; then
    say "安装 Docker（官方脚本）"
    T="$(mktemp -d)"; curl -fsSL --retry 3 -m 60 https://get.docker.com -o "$T/get.sh" || die "下载不了 Docker 安装脚本，检查外网"
    sh "$T/get.sh" >/tmp/$APP-docker.log 2>&1 || sh "$T/get.sh" --mirror Aliyun >>/tmp/$APP-docker.log 2>&1 || die "Docker 没装上，日志在 /tmp/$APP-docker.log"
    rm -rf "$T"
  fi
  systemctl enable -q --now docker 2>/dev/null || true
  docker info >/dev/null 2>&1 || die "Docker 没有运行：systemctl status docker"
  v="$(docker compose version --short 2>/dev/null | sed 's/^v//' || true)"
  [ -n "$v" ] && [ "$(printf '%s\n2.24.0\n' "$v" | sort -V | head -n 1)" = 2.24.0 ] || { pkg docker-compose-plugin || pkg docker-compose-v2 || true; docker compose version >/dev/null 2>&1 || die "缺少 docker compose 插件 2.24 以上，先更新 Docker"; }
  say "Docker $(docker version -f '{{.Server.Version}}')，Compose $(docker compose version --short)"
else
# ---------- Node.js：装到独立目录，不碰系统里已有的版本 ----------
ver_ge() { [ "$(printf '%s\n%s\n' "$2" "$1" | sort -V | head -n 1)" = "$2" ]; }
NODE=/opt/node/bin/node
HAVE=""; if [ -x "$NODE" ]; then HAVE="$("$NODE" -p 'process.versions.node' 2>/dev/null || true)"; fi
# /opt/node/.no26：补了运行库也跑不了 26 的系统，记下来，不用每次更新都重下
if [ -n "$HAVE" ] && { ver_ge "$HAVE" "$NODE_MIN" || { [ -f /opt/node/.no26 ] && [ "${HAVE%%.*}" = 24 ] && ver_ge "$HAVE" "$NODE_MIN2"; }; }; then
  say "Node.js $("$NODE" -v) 已就绪"
  # 同一条线上出了新的小版本（多半是安全修复），顺手升上去；查不到就算了
  if [ "$UPGRADE" = 1 ]; then
    [ "${HAVE%%.*}" = 24 ] && line="$NODE_LINE2" || line="$NODE_LINE"
    new="$(curl -fsS -m 15 "https://nodejs.org/dist/latest-$line/SHASUMS256.txt" 2>/dev/null | grep -oE 'node-v[0-9.]+-linux-x64\.tar\.xz' | head -n 1 | sed -E 's/node-v([0-9.]+)-.*/\1/' || true)"
    if [ -n "$new" ] && [ "$new" != "$HAVE" ] && ver_ge "$new" "$HAVE"; then say "Node.js 有新的小版本 $new"; NEWER=1; fi
  fi
fi
if [ -z "$HAVE" ] || [ -n "${NEWER:-}" ] || ! { ver_ge "$HAVE" "$NODE_MIN" || { [ -f /opt/node/.no26 ] && [ "${HAVE%%.*}" = 24 ] && ver_ge "$HAVE" "$NODE_MIN2"; }; }; then
  case "$(uname -m)" in x86_64|amd64) A=x64 ;; aarch64|arm64) A=arm64 ;; *) die "不支持的 CPU：$(uname -m)" ;; esac
  if ldd --version 2>&1 | grep -qi musl; then die "Alpine 等 musl 系统不支持，请换 Debian 或 Ubuntu"; fi
  [ -z "$HAVE" ] || [ -n "${NEWER:-}" ] || say "Node.js $HAVE 有已知漏洞，升级"
  T="$(mktemp -d)"; ok=0
  # Node 26 要用到 libatomic，很多精简系统没带
  if ! ldconfig -p 2>/dev/null | grep -q "libatomic\.so\.1"; then pkg libatomic1 2>/dev/null || pkg libatomic 2>/dev/null || pkg gcc-libs 2>/dev/null || true; fi
  fetch_node() { # 下载这一条线的最新版，校验，解压到 /opt/node.new，试跑
  local line="$1" min="$2"; ok=0
  for base in https://nodejs.org/dist https://npmmirror.com/mirrors/node; do
    say "下载 Node.js（$base）"
    url="$base/latest-$line"
    curl -fsSL --retry 3 -m 60 "$url/SHASUMS256.txt" -o "$T/sum" || continue
    f="$(awk '{print $2}' "$T/sum" | grep -E "^node-v[0-9.]+-linux-$A\.tar\.xz$" | head -n 1)" || continue
    curl -fsSL --retry 3 -m 900 "$url/$f" -o "$T/$f" || continue
    (cd "$T" && grep " $f\$" sum | sha256sum -c --quiet -) || { warn "校验不通过，换源"; continue; }
    v="${f#node-v}"; v="${v%%-*}"; ver_ge "$v" "$min" || { warn "这个源还停在 $v，换源"; continue; }
    ok=1; break
  done
  [ "$ok" = 1 ] || return 2
  rm -rf /opt/node.new; mkdir -p /opt/node.new
  tar -xJf "$T/$f" -C /opt/node.new --strip-components=1 --no-same-owner
  /opt/node.new/bin/node -e 'require("node:sqlite")' >/dev/null 2>&1 || return 3
  }
  rc=3; if [ ! -f /opt/node/.no26 ]; then rc=0; fetch_node "$NODE_LINE" "$NODE_MIN" || rc=$?; fi
  if [ "$rc" = 3 ]; then note "这个系统跑不了 Node.js 26（缺运行库或系统太旧），用 24 的安全版本。24 官方维护到 2028 年 4 月，网站功能完全一样"; rc=0; fetch_node "$NODE_LINE2" "$NODE_MIN2" || rc=$?; [ "$rc" != 0 ] || touch /opt/node.new/.no26; fi
  if [ "$rc" != 0 ] && [ -n "${NEWER:-}" ]; then warn "新的小版本没装上，继续用 $HAVE"; else
  [ "$rc" != 2 ] || die "Node.js 下载失败，检查服务器能不能访问外网"
  [ "$rc" = 0 ] || die "Node.js 在这个系统上跑不起来（多半是系统太旧），请用 Debian 11+ / Ubuntu 20.04+ / Rocky 8+"
  rm -rf /opt/node; mv /opt/node.new /opt/node; rm -rf "$T"
  say "Node.js $("$NODE" -v) 已安装"
  fi
fi
fi

# ---------- 代码 ----------
id "$RUN_USER" >/dev/null 2>&1 || useradd --system --user-group --home-dir "$DIR" --shell "$(command -v nologin || echo /bin/false)" "$RUN_USER"
mkdir -p "$DIR/data" "$DIR/backups"
# 有的机器给 /opt 设了“新文件所有人可写”的继承权限：清掉，密码文件才安全，MariaDB 也才认自己的配置
if have setfacl; then setfacl -b -k "$DIR" "$DIR/data" "$DIR/backups" 2>/dev/null || true; fi
FIRST=0; [ -f "$DIR/server.js" ] || FIRST=1
if [ "$FIRST" = 0 ]; then
  say "更新前先备份数据"
  app_node tools/backup.js --before-update >/dev/null || warn "备份没成功，继续更新"
  if [ "$WAS" = docker ]; then docker tag hiruneiikai-shop hiruneiikai-shop:old 2>/dev/null || true; fi
  if [ "$WAS" != "$MODE" ]; then # 换一种装法：数据、密码、证书都接着用
    say "从${WAS/host/直接安装}换成${MODE/host/直接安装}"
    if [ "$WAS" = docker ]; then dc stop shop; app_node tools/db.js to-sqlite || die "MariaDB 的数据没搬出来，什么都没改，网站照旧。先运行：sudo bash deploy.sh restart"; dc down; else for u in "$APP-health.timer" "$APP-backup.timer" "$APP"; do systemctl disable --now "$u" 2>/dev/null || true; done
      if [ -n "$(env_get DB_URL)" ]; then # 直接安装也可能用着 MariaDB（switch-db.sh）：先搬成一个文件，再装进容器里那个
        app_node tools/db.js to-sqlite || { systemctl enable -q --now "$APP" "$APP-health.timer" "$APP-backup.timer"; die "MariaDB 的数据没搬出来，什么都没改，网站照旧"; }
        sed -i '/^DB_URL=/d' "$DIR/.env"; rm -rf "/etc/systemd/system/$APP.service.d"
      fi; fi
  fi
  rm -rf "$DIR/.old"; mkdir -p "$DIR/.old"
  for x in $CODE; do if [ -e "$DIR/$x" ]; then cp -a "$DIR/$x" "$DIR/.old/"; fi; done
  if [ -f "$DIR/data/db.json" ]; then cp -a "$DIR/data/db.json" "$DIR/.old/db.json"; fi   # 现在用的是 MariaDB 里的哪个库
fi
put_code() { for x in $CODE; do [ -e "$1/$x" ] || continue; rm -rf "${DIR:?}/$x"; cp -a "$1/$x" "$DIR/"; done; }
# 从 GitHub 下载的源码不带首屏图：旧版自带的那张留下来接着用，网站看起来不变
if [ ! -f "$SRC/art/home.webp" ] && [ -f "$DIR/public/img/scene/hoshino-2.webp" ]; then mkdir -p "$DIR/art"; cp "$DIR/public/img/scene/hoshino-2.webp" "$DIR/art/home.webp"; fi
put_code "$SRC"
NOW="$MODE"

# ---------- 配置 ----------
if [ -z "$(env_get ADMIN_PASSWORD)" ]; then
  PW="$(head -c 24 /dev/urandom | base64 | tr -d '/+=' | cut -c1-18)"
  env_set ADMIN_USER admin; env_set ADMIN_PASSWORD "$PW"
fi
if [ -z "$(env_get PORT)" ]; then
  while ss -ltnH "sport = :$PORT" 2>/dev/null | grep -q .; do PORT=$((PORT + 1)); done
  env_set PORT "$PORT"
fi

# 80 端口被宝塔、1Panel、Caddy 等占着时，不去抢，改为直接开放端口
WEB=nginx
if [ -d /www/server/panel ]; then WEB=none; fi
# Docker 方式自己带 Nginx；系统里已经有 Nginx 在跑的，就用它，不再另起一个去抢端口
if [ "$MODE" = docker ] && docker ps --format '{{.Names}}' | grep -q "^$APP-web"; then owner=""; else owner="$(port_owner 80)"; fi
if [ -n "$owner" ] && { [ "$owner" != nginx ] || [ ! -d /etc/nginx/conf.d ]; }; then WEB=none; fi
BOX=0; if [ "$MODE" = docker ] && [ "$WEB" = nginx ] && [ -z "$owner" ]; then BOX=1; fi   # 1 = Nginx 也用容器
if [ "$MODE" = docker ]; then # 容器里固定监听 0.0.0.0，开给谁由 BIND 决定
  if [ "$WEB" = nginx ]; then env_set BIND 127.0.0.1; env_set TRUST_PROXY 1; else [ -n "$(env_get BIND)" ] || env_set BIND 0.0.0.0; [ -n "$(env_get TRUST_PROXY)" ] || env_set TRUST_PROXY 0; fi
  [ -n "$(env_get HOST)" ] || env_set HOST 127.0.0.1
  env_set SHOP_MEM "$((mem * 45 / 100))m"; env_set DB_MEM "$((mem * 45 / 100))m"; pool=$((mem / 7)); [ "$pool" -ge 96 ] || pool=96; [ "$pool" -le 2048 ] || pool=2048; env_set DB_POOL "${pool}M"
elif [ "$WEB" = nginx ]; then env_set HOST 127.0.0.1; env_set TRUST_PROXY 1
else # 已经按提示改成走面板反代的，更新时不要改回去
  [ -n "$(env_get HOST)" ] || env_set HOST 0.0.0.0
  [ -n "$(env_get TRUST_PROXY)" ] || env_set TRUST_PROXY 0
fi
UIDS="$RUN_USER:$RUN_USER"; if [ "$MODE" = docker ]; then UIDS=1000:1000; fi   # 容器里的用户编号是 1000
chown root:root "$DIR"; for x in $CODE; do if [ -e "$DIR/$x" ]; then chown -R root:root "$DIR/$x"; fi; done; chown -R "$UIDS" "$DIR/data" "$DIR/backups"
chown root:"$RUN_USER" "$DIR/.env"; chmod 640 "$DIR/.env"; chmod 750 "$DIR/data" "$DIR/backups"

# ---------- 系统服务 ----------
if [ "$MODE" = docker ]; then
  say "构建镜像"
  mkdir -p "$DIR/nginx/conf.d"
  if ! dc build shop >/tmp/$APP-build.log 2>&1; then tail -n 30 /tmp/$APP-build.log; die "镜像没构建成功。拉不到基础镜像时，给 Docker 配一个镜像加速地址再运行"; fi
  say "启动 MariaDB"
  mkdir -p "$DIR/mariadb"; if have setfacl; then setfacl -b -k "$DIR/mariadb" 2>/dev/null || true; fi; dc up -d --wait --wait-timeout 180 db || { dc logs --no-log-prefix db 2>&1 | grep -v "Access denied" | head -n 60; die "MariaDB 没起来，把上面的日志发给我"; }
  CHECK_UP="docker inspect -f {{.State.Running}} \$(docker ps -aqf name=^$APP-shop | head -n 1) 2>/dev/null | grep -q true"; AGAIN="cd $DIR && docker compose restart shop"
else
  CHECK_UP="systemctl is-active --quiet $APP"; AGAIN="systemctl restart $APP"
fi
say "配置系统服务：开机自启、崩溃拉起、定期备份、每分钟自检"
if [ "$MODE" = host ]; then
cat > "/etc/systemd/system/$APP.service" <<U
[Unit]
Description=Circle shop
After=network-online.target
Wants=network-online.target
StartLimitIntervalSec=0

[Service]
User=$RUN_USER
WorkingDirectory=$DIR
ExecStart=$NODE server.js
Environment=NODE_ENV=production MALLOC_ARENA_MAX=2
Restart=always
RestartSec=2
TimeoutStopSec=15
LimitNOFILE=65535
MemoryMax=80%
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
PrivateTmp=true
PrivateDevices=true
ProtectKernelTunables=true
ProtectControlGroups=true
RestrictSUIDSGID=true
ReadWritePaths=$DIR/data $DIR/backups

[Install]
WantedBy=multi-user.target
U
cat > "/etc/systemd/system/$APP-backup.service" <<U
[Unit]
Description=Circle shop backup
[Service]
Type=oneshot
User=$RUN_USER
WorkingDirectory=$DIR
ExecStart=$NODE tools/backup.js --auto
Nice=10
U
cat > "/etc/systemd/system/$APP-backup.timer" <<U
[Unit]
Description=Daily backup
[Timer]
OnCalendar=*-*-* 20:20:00 UTC
RandomizedDelaySec=600
Persistent=true
[Install]
WantedBy=timers.target
U
fi
# 进程还在但不响应（卡死）时，systemd 自己发现不了，靠这个每分钟探一次；连续三次失败才重启。
# 只看有没有响应，不看 503：磁盘满时重启没用，只会把顾客踢下线；人为停掉服务时也不插手
cat > "$DIR/.health.sh" <<U
f=/run/$APP-fail
${CHECK_UP} || exit 0
if curl -sS -m 8 -o /dev/null http://127.0.0.1:$PORT/healthz; then rm -f \$f; exit 0; fi
n=\$((\$(cat \$f 2>/dev/null || echo 0) + 1)); echo \$n > \$f
if [ \$n -ge 3 ]; then rm -f \$f; ${AGAIN}; fi
U
cat > "/etc/systemd/system/$APP-health.service" <<U
[Unit]
Description=Circle shop health check
[Service]
Type=oneshot
ExecStart=/bin/bash $DIR/.health.sh
U
cat > "/etc/systemd/system/$APP-health.timer" <<U
[Unit]
Description=Health check every minute
[Timer]
OnBootSec=2min
OnUnitActiveSec=1min
AccuracySec=5s
[Install]
WantedBy=timers.target
U
# 网站封掉的 IP 交给系统防火墙丢掉。没有 nftables 的老系统就只由网站自己挡
have nft || pkg nftables || true
cat > "/etc/systemd/system/$APP-guard.service" <<U
[Unit]
Description=Hand banned IPs to the firewall
StartLimitIntervalSec=0
[Service]
Type=oneshot
ExecStart=/bin/bash $DIR/deploy/guard.sh $DIR/data/ban.txt $APP 80,443,$PORT
U
cat > "/etc/systemd/system/$APP-guard.path" <<U
[Unit]
Description=Watch the ban list
StartLimitIntervalSec=0
[Path]
PathChanged=$DIR/data/ban.txt
[Install]
WantedBy=multi-user.target
U
# 后台里的「更新」按钮：网站只能放一个标记，真正动手的是这个服务，跑的命令写死在 deploy/web-update.sh 里
if [ "$MODE" = host ]; then
cat > "/etc/systemd/system/$APP-web-update.service" <<U
[Unit]
Description=Update the shop when asked from the admin page
StartLimitIntervalSec=0
[Service]
Type=oneshot
TimeoutStartSec=30min
ExecStart=/bin/bash $DIR/deploy/web-update.sh $DIR
U
cat > "/etc/systemd/system/$APP-web-update.path" <<U
[Unit]
Description=Watch for update requests
StartLimitIntervalSec=0
[Path]
PathChanged=$DIR/data/update.req
[Install]
WantedBy=multi-user.target
U
fi
# SELinux 系统上，从 /root 拷来的文件带着错误标签，服务会读不了
if have restorecon; then restorecon -RF /opt/node "$DIR" >/dev/null 2>&1 || true; fi
systemctl daemon-reload
systemctl enable -q "$APP-health.timer"; if [ "$MODE" = host ]; then systemctl enable -q "$APP" "$APP-backup.timer"; fi
if [ "$FIRST" = 1 ] && [ -f "$SRC/DEMO" ] && [ ! -f "$DIR/data/shop.db" ]; then
  say "放入示例内容"
  app_node tools/demo.js || warn "示例没放进去，不影响使用"
fi
STAMP="$(mktemp)"
app_restart
if ! wait_up; then
  app_logs 30 || true
  if [ "$FIRST" = 0 ]; then
    warn "新版本没起来，退回旧版本"
    app_stop || true
    # 新版可能已经把数据库升级过了，旧程序打不开。换回升级前自动留的那份，期间网站没起来，不会丢订单
    bak="$(find "$DIR/data" -maxdepth 1 -name 'shop.db.v*.bak' -newer "$STAMP" | sort | head -n 1)"
    if [ -n "$bak" ] && [ "$WAS" = host ]; then warn "数据库也退回升级前"; rm -f "$DIR/data/shop.db-wal" "$DIR/data/shop.db-shm"; cp "$bak" "$DIR/data/shop.db"; chown "$UIDS" "$DIR/data/shop.db"; fi
    rm -f "$DIR/VERSION"; put_code "$DIR/.old"   # 旧版没有版本号时不能留着新的，不然下次会以为已经是最新
    if [ -f "$DIR/.old/db.json" ] && [ "$WAS" = "$MODE" ]; then rm -f "$DIR/data/shop.db" "$DIR/data/shop.db-wal" "$DIR/data/shop.db-shm"; cp -a "$DIR/.old/db.json" "$DIR/data/db.json"; fi
    if [ "$WAS" != "$MODE" ]; then # 换装法没成功：回到原来那种，数据也回到原来的地方
      if [ "$WAS" = host ]; then if [ -f "$DIR/data/shop.db.moved" ] && [ ! -f "$DIR/data/shop.db" ]; then mv "$DIR/data/shop.db.moved" "$DIR/data/shop.db"; fi; rm -f "$DIR/data/db.json"; dc down >/dev/null 2>&1 || true
      elif [ -f "$DIR/data/db.json.moved" ]; then rm -f "$DIR/data/shop.db" "$DIR/data/shop.db-wal" "$DIR/data/shop.db-shm"; mv "$DIR/data/db.json.moved" "$DIR/data/db.json"; fi
      NOW="$WAS"; if [ "$WAS" = host ]; then chown -R "$RUN_USER:$RUN_USER" "$DIR/data" "$DIR/backups"; systemctl enable -q "$APP" "$APP-backup.timer"; systemctl start "$APP-backup.timer"; else chown -R 1000:1000 "$DIR/data" "$DIR/backups"; fi
    elif [ "$MODE" = docker ]; then if docker image inspect hiruneiikai-shop:old >/dev/null 2>&1; then docker tag hiruneiikai-shop:old hiruneiikai-shop; else dc build shop >/dev/null 2>&1 || true; fi; fi
    app_restart
    if wait_up; then die "已退回旧版本并恢复服务。把上面的日志发给我"; fi
  fi
  die "服务没起来，把上面的日志发给我"
fi
systemctl start "$APP-health.timer"; if [ "$MODE" = host ]; then systemctl start "$APP-backup.timer"; fi
if have nft && systemctl start "$APP-guard.service"; then systemctl enable -q "$APP-guard.path"; systemctl restart "$APP-guard.path"; fi
echo "$MODE" > "$DIR/.mode"
mkdir -p /var/lib/shop-update; chmod 755 /var/lib/shop-update
if [ "$MODE" = host ]; then rm -f "$DIR/data/update.req"; systemctl enable -q "$APP-web-update.path"; systemctl is-active --quiet "$APP-web-update.path" || systemctl start "$APP-web-update.path"; : > /var/lib/shop-update/ready
else systemctl disable -q --now "$APP-web-update.path" 2>/dev/null || true; rm -f /var/lib/shop-update/ready "/etc/systemd/system/$APP-web-update.path" "/etc/systemd/system/$APP-web-update.service"; systemctl daemon-reload; fi
[ -f "$SRC/VERSION" ] || rm -f "$DIR/VERSION"
if [ -f "$DIR/deploy/update.sh" ]; then printf '#!/bin/sh\nexec bash %s/deploy/update.sh "$@"\n' "$DIR" > /usr/local/bin/shop-update; chmod 755 /usr/local/bin/shop-update; fi
if [ "$MODE" = docker ]; then rm -f "/etc/systemd/system/$APP.service" "/etc/systemd/system/$APP-backup.service" "/etc/systemd/system/$APP-backup.timer"; systemctl daemon-reload; docker image prune -f >/dev/null 2>&1 || true; fi   # 旧镜像不清，磁盘会越占越多
say "服务已启动"

# ---------- 防火墙：要赶在申请证书之前放行 ----------
if [ "$WEB" = nginx ]; then OPEN="80 443"; elif [ "$(env_get "$([ "$MODE" = docker ] && echo BIND || echo HOST)")" = 127.0.0.1 ]; then OPEN=""; else OPEN="$PORT"; fi
if have ufw && ufw status 2>/dev/null | grep -q '^Status: active'; then for p in $OPEN; do ufw allow "$p/tcp" >/dev/null; done; fi
if have firewall-cmd && firewall-cmd --state >/dev/null 2>&1; then for p in $OPEN; do firewall-cmd -q --permanent --add-port="$p/tcp"; done; firewall-cmd -q --reload; fi

# ---------- 弱网 ----------
# BBR：手机信号差、丢包多时，默认算法一丢包就大幅降速，BBR 不会。内核不支持就跳过，不影响部署
modprobe tcp_bbr >/dev/null 2>&1 || true
if grep -qw bbr /proc/sys/net/ipv4/tcp_available_congestion_control 2>/dev/null; then
  printf 'net.core.default_qdisc=fq\nnet.ipv4.tcp_congestion_control=bbr\nnet.ipv4.tcp_slow_start_after_idle=0\n' > "/etc/sysctl.d/90-$APP.conf"
  echo tcp_bbr > "/etc/modules-load.d/$APP.conf" 2>/dev/null || true
  if sysctl -q -p "/etc/sysctl.d/90-$APP.conf" >/dev/null 2>&1; then say "已开启 BBR"; else warn "BBR 没开成，不影响使用"; fi
fi

# ---------- Nginx ----------
if [ "$WEB" = nginx ]; then
  # 配置的指纹：前后一样就不去碰 Nginx，正在下单的人不受影响
  ngx_sum() { { cat "$ngx" "$CONFD/$APP.conf"; ls /etc/nginx/sites-enabled; } 2>/dev/null | sha256sum || true; }
  if [ "$BOX" = 1 ]; then
    CONFD="$DIR/nginx/conf.d" ngx="$DIR/nginx/nginx.conf"; NGX_WAS="$(ngx_sum)"; mkdir -p "$CONFD" /var/www/html /etc/letsencrypt
    cp "$SRC/nginx/nginx.conf" "$ngx"
    if [ ! -f "$CONFD/$APP.conf" ] && [ -f /etc/nginx/conf.d/$APP.conf ]; then cp /etc/nginx/conf.d/$APP.conf "$CONFD/"; fi   # 从直接安装换过来的，域名设置接着用
  else
  CONFD=/etc/nginx/conf.d
  have nginx || { say "安装 Nginx"; pkg nginx; }
  if [ ! -f "$CONFD/$APP.conf" ] && [ -f "$DIR/nginx/conf.d/$APP.conf" ]; then mkdir -p "$CONFD"; mv "$DIR/nginx/conf.d/$APP.conf" "$CONFD/"; fi
  mkdir -p /etc/nginx/conf.d /var/www/html
  if have restorecon; then restorecon -RF /var/www >/dev/null 2>&1 || true; fi
  # 各发行版自带的 nginx.conf 差别很大：连接数偏小、有的不加载 conf.d、有的占着默认站点。改之前留一份原件
  ngx=/etc/nginx/nginx.conf; NGX_WAS="$(ngx_sum)"
  [ -f "$ngx.shop-bak" ] || cp "$ngx" "$ngx.shop-bak"
  sed -i -E 's/worker_connections[[:space:]]+[0-9]+;/worker_connections 8192;/' "$ngx"
  grep -q '^worker_rlimit_nofile' "$ngx" || sed -i '1i worker_rlimit_nofile 20000;' "$ngx"
  grep -Eq '^[^#]*conf\.d/\*\.conf' "$ngx" || sed -i -E '0,/^http[[:space:]]*\{/s//http {\n    include \/etc\/nginx\/conf.d\/*.conf;/' "$ngx"
  fi
  V6=0; if grep -qs . /proc/net/if_inet6; then V6=1; fi
  if grep -qs '^# cdn=1' "$CONFD/$APP.conf"; then CDN=1; fi
  REAL=""
  if [ "$CDN" = 1 ]; then
    cft=20; if [ "$QUICK" = 1 ]; then cft=5; fi
    if ips="$(curl -fsS -m $cft https://www.cloudflare.com/ips-v4 && echo && curl -fsS -m $cft https://www.cloudflare.com/ips-v6)"; then ips="$(printf '%s\n' "$ips" | grep -E '^[0-9a-fA-F:.]+/[0-9]+$' | sed 's/.*/    set_real_ip_from &;/')"
    else ips="$(grep -E '^ *set_real_ip_from ' "$CONFD/$APP.conf" 2>/dev/null || true)"; [ -n "$ips" ] || die "拿不到 Cloudflare 的 IP 段"; note "拿不到 Cloudflare 最新的 IP 段，接着用原来的"; fi
    REAL="$ips
    real_ip_header CF-Connecting-IP;"
  fi
  body() { cat <<N
$REAL
    client_max_body_size 26m;
    client_body_timeout 20s;
    client_header_timeout 15s;
    limit_conn shop_conn 2000;
    limit_conn_status 429;
    limit_req_status 429;
    proxy_http_version 1.1;
    proxy_set_header Host \$host;
    proxy_set_header Connection "";
    proxy_set_header X-Forwarded-For \$remote_addr;
    proxy_set_header X-Forwarded-Proto \$scheme;
    location ~ ^/api/(admin/)?stream\$ {
        limit_req zone=shop_api burst=4000 nodelay;
        proxy_pass http://shop_up;
        proxy_buffering off;
        proxy_read_timeout 1h;
    }
    location = /api/admin/login {
        limit_req zone=shop_login burst=20 nodelay;
        proxy_pass http://shop_up;
    }
    location /api/ {
        limit_req zone=shop_api burst=4000 nodelay;
        proxy_pass http://shop_up;
    }
    location / { limit_req zone=shop_page burst=5000 nodelay; proxy_pass http://shop_up; }
N
  }
  zones='limit_req_zone $binary_remote_addr zone=shop_login:5m rate=30r/m;
limit_req_zone $binary_remote_addr zone=shop_api:10m rate=200r/s;
limit_req_zone $binary_remote_addr zone=shop_page:10m rate=300r/s;
limit_conn_zone $binary_remote_addr zone=shop_conn:10m;'
  zones="$zones
# 到网站的连接留着反复用：几百人一起下单时，省掉每次重新连接
upstream shop_up { server 127.0.0.1:$PORT; keepalive 64; keepalive_timeout 55s; }"
  conf="$CONFD/$APP.conf"
  cert="/etc/letsencrypt/live/$DOMAIN"
  if [ -z "$WWW" ] && grep -qs "^# www=1" "$conf"; then WWW=1; fi   # www 开头的一律跳到主域名
  if [ -z "$IMG" ] && [ -f "$conf" ]; then IMG="$(sed -n 's/^# img=//p' "$conf" | head -n 1)"; fi
  if [ -z "$DOMAIN" ] && [ -f "$conf" ]; then DOMAIN="$(sed -n 's/^# domain=//p' "$conf" | head -n 1)"; cert="/etc/letsencrypt/live/$DOMAIN"; fi
  W=""; if [ -n "$WWW" ]; then W="www.$DOMAIN"; fi
  DEF=""; if [ -z "$DOMAIN" ]; then DEF=" default_server"; [ "$BOX" = 1 ] || sed -i -E 's/^([[:space:]]*listen[^#;]*) default_server/\1/' "$ngx"; fi
  # 80 和 443 都要能答证书验证：图片域名套了 CDN 时，验证请求可能走 443 回源
  ACME="location ^~ /.well-known/acme-challenge/ { root /var/www/html; }"
  # Nginx 1.25.1 起 http2 单独写一行，写在 listen 后面会报废弃警告；老版本只认写在后面的
  h2v="$({ if [ "$BOX" = 1 ]; then dc run --rm --no-deps -T --entrypoint nginx web -v; else nginx -v; fi; } 2>&1 | sed -n 's#.*nginx version: [a-z]*/\([0-9]*\.[0-9]*\.[0-9]*\).*#\1#p' || true)"
  H2L=" http2" H2=""; if [ -n "$h2v" ] && [ "$(printf '%s\n1.25.1\n' "$h2v" | sort -V | sed -n 1p)" = 1.25.1 ]; then H2L="" H2="    http2 on;"; fi
  in_cert() { openssl x509 -in "$cert/fullchain.pem" -noout -text 2>/dev/null | grep -Eq "DNS:$1(,|\$|[[:space:]])"; }
  listen80() { echo "    listen 80$DEF;"; if [ "$V6" = 1 ]; then echo "    listen [::]:80$DEF;"; fi; }
  write_http() { { echo "# domain=$DOMAIN"; echo "# cdn=$CDN"; echo "# img=$IMG"; echo "# www=$WWW"; echo "$zones"; echo "server {"; listen80; echo "    server_name ${DOMAIN:-_} $IMG $W;"
    echo "    $ACME"; body; echo "}"; } > "$conf"; }
  write_https() { { echo "# domain=$DOMAIN"; echo "# cdn=$CDN"; echo "# img=$IMG"; echo "# www=$WWW"; echo "$zones"
    echo "server {"; listen80; echo "    server_name $DOMAIN $IMG $W;"; echo "    $ACME"; echo "    location / { return 301 https://\$host\$request_uri; }"; echo "}"
    echo "server {"; echo "    listen 443 ssl$H2L;"; if [ "$V6" = 1 ]; then echo "    listen [::]:443 ssl$H2L;"; fi; [ -z "$H2" ] || echo "$H2"; echo "    server_name $DOMAIN $IMG $W;"
    echo "    ssl_certificate $cert/fullchain.pem;"; echo "    ssl_certificate_key $cert/privkey.pem;"; echo "    ssl_protocols TLSv1.2 TLSv1.3;"; echo "    ssl_session_cache shared:shop_ssl:5m;"; echo "    ssl_session_timeout 1d;"
    echo "    $ACME"; if [ -n "$W" ]; then echo "    if (\$host = $W) { return 301 https://$DOMAIN\$request_uri; }"; fi
    echo "    add_header Strict-Transport-Security \"max-age=15552000\" always;"; body; echo "}"; } > "$conf"; }
  prev="$(mktemp)"; if [ -f "$conf" ]; then cp "$conf" "$prev"; fi
  web_test()  { if [ "$BOX" = 1 ]; then dc run --rm --no-deps -T --entrypoint nginx web -t -c /etc/nginx/nginx.conf; else nginx -t; fi; }
  web_on()    { if [ "$BOX" = 1 ]; then [ -n "$(dc ps -q --status running web 2>/dev/null)" ]; else systemctl is-active --quiet nginx && systemctl is-enabled --quiet nginx; fi; }
  # 在跑的只重新读配置，不断开连接；没在跑的才启动
  web_apply() { if [ "$BOX" = 1 ]; then dc up -d web && sleep 1 && dc exec -T web nginx -s reload; else systemctl enable -q nginx; if systemctl is-active --quiet nginx; then systemctl reload nginx; else systemctl start nginx; fi; fi; NGX_WAS="$(ngx_sum)"; }
  apply() { if [ "$(ngx_sum)" = "$NGX_WAS" ] && web_on; then say "Nginx 配置没变，不用重载"; if [ "$BOX" = 1 ]; then dc up -d web; fi; return 0; fi
    web_test >/tmp/$APP-nginx.log 2>&1 || { cat /tmp/$APP-nginx.log; if [ -s "$prev" ]; then cp "$prev" "$conf"; else rm -f "$conf"; fi; die "Nginx 配置没通过，已还原"; }; web_apply; }
  # 没绑域名时要当默认站点，Debian 自带的欢迎页会抢，先停用（只删链接，原文件还在）
  if [ "$BOX" = 0 ] && [ -z "$DOMAIN" ] && [ -L /etc/nginx/sites-enabled/default ]; then rm -f /etc/nginx/sites-enabled/default; fi
  # RHEL 系默认禁止 Nginx 连本机端口
  if [ "$BOX" = 0 ] && have getenforce && [ "$(getenforce)" = Enforcing ]; then setsebool -P httpd_can_network_connect 1 || warn "SELinux 设置失败，出现 502 时检查它"; fi
  # Nginx 在容器里时，证书由这个定时任务续
  renew_timer() {
    printf '[Unit]\nDescription=Renew certificate\n[Service]\nType=oneshot\nWorkingDirectory=%s\nExecStart=%s renew --quiet --webroot -w /var/www/html\nExecStartPost=/bin/sh -c "docker compose exec -T web nginx -s reload"\n' "$DIR" "$(command -v docker) run --rm -v /etc/letsencrypt:/etc/letsencrypt -v /var/lib/letsencrypt:/var/lib/letsencrypt -v /var/www/html:/var/www/html certbot/certbot" > "/etc/systemd/system/$APP-cert.service"
    printf '[Unit]\nDescription=Renew certificate twice a day\n[Timer]\nOnCalendar=*-*-* 03,15:00:00\nRandomizedDelaySec=3600\nPersistent=true\n[Install]\nWantedBy=timers.target\n' > "/etc/systemd/system/$APP-cert.timer"
    systemctl daemon-reload; systemctl enable -q --now "$APP-cert.timer"
  }
  # 新加了图片域名，旧证书里没有它，要重新申请
  if [ -n "$DOMAIN" ] && [ -f "$cert/fullchain.pem" ] && { [ -z "$IMG" ] || in_cert "$IMG"; } && { [ -z "$W" ] || in_cert "$W"; }; then write_https; apply
  else
    write_http; apply
    if [ -n "$DOMAIN" ]; then
      say "申请 HTTPS 证书"
      args=(certonly --webroot -w /var/www/html --cert-name "$DOMAIN" --expand -d "$DOMAIN" --allow-subset-of-names --non-interactive --agree-tos)
      if [ -n "$IMG" ]; then args+=(-d "$IMG"); fi; if [ -n "$W" ]; then args+=(-d "$W"); fi
      if [ -n "$EMAIL" ]; then args+=(-m "$EMAIL"); else args+=(--register-unsafely-without-email); fi
      if [ "$BOX" = 1 ]; then
        bot=(docker run --rm -v /etc/letsencrypt:/etc/letsencrypt -v /var/lib/letsencrypt:/var/lib/letsencrypt -v /var/www/html:/var/www/html certbot/certbot)
      else
        have certbot || { case "$PM" in dnf|yum) pkg epel-release || true ;; esac; pkg certbot || warn "certbot 安装失败"; }
        bot=(certbot); args+=(--deploy-hook 'systemctl reload nginx')
      fi
      if "${bot[@]}" "${args[@]}"; then
        write_https; apply
        if [ "$BOX" = 0 ]; then
        # RHEL 系装完 certbot 默认不自动续期，要手动打开
        for t in certbot.timer certbot-renew.timer; do systemctl enable --now "$t" >/dev/null 2>&1 && break; done || true
        fi
      else warn "证书没申请下来：先确认域名已解析到这台服务器、安全组放行 80 和 443，再运行一次同样的命令"; fi
    fi
  fi
fi

if [ "$BOX" = 1 ] && [ -n "$DOMAIN" ] && [ -f "$cert/fullchain.pem" ]; then renew_timer; fi
if [ "$WEB" = nginx ] && [ -n "$IMG" ] && [ -f "$cert/fullchain.pem" ] && ! in_cert "$IMG"; then warn "图片域名 $IMG 没拿到证书，图片先走主域名。确认它已解析到这台服务器，再运行一次同样的命令"
elif [ -n "$IMG" ] && [ -f "/etc/letsencrypt/live/$DOMAIN/fullchain.pem" ] && [ "$(env_get IMG_HOST)" != "https://$IMG" ]; then env_set IMG_HOST "https://$IMG"; app_restart; wait_up || warn "设好图片域名后网站还没起来，看 sudo bash deploy.sh logs"; say "图片改走 https://$IMG"; fi
IP=""; if [ "$WEB" = none ] || [ -z "$DOMAIN" ]; then IP="$(my_ip)"; [ -n "$IP" ] || IP="$(hostname -I | awk '{print $1}')"; fi   # 有域名就用不着
if [ "$WEB" = none ]; then BASE="http://$IP:$PORT"; elif [ -n "$DOMAIN" ] && [ -f "$cert/fullchain.pem" ]; then BASE="https://$DOMAIN"; else BASE="http://${DOMAIN:-$IP}"; fi
# ---------- 装完再验一遍 ----------
say "最后检查"
try() { if eval "$2" >/dev/null 2>&1; then good "$1"; else note "$1：没通过，$3"; fi; }
try "网站有响应" health "看 sudo bash deploy.sh logs"
if [ "$MODE" = host ] && [ -n "$(env_get DB_URL)" ]; then try "MariaDB 正常" "systemctl is-active mariadb" "看 journalctl -u mariadb -n 30"; fi
if [ "$MODE" = docker ]; then try "MariaDB 正常" "dc exec -T db healthcheck.sh --connect --innodb_initialized" "看 cd $DIR && docker compose logs db"; fi
try "数据库能写" "health" "多半是磁盘满了"
if [ "$MODE" = docker ]; then try "开机自启" "systemctl is-enabled docker" "运行 systemctl enable docker"; try "每分钟自检" "systemctl is-active $APP-health.timer" "重新运行一次部署"
else try "开机自启" "systemctl is-enabled $APP" "运行 systemctl enable $APP"; try "每分钟自检、定期备份" "systemctl is-active $APP-health.timer && systemctl is-active $APP-backup.timer" "重新运行一次部署"; fi
if have nft; then try "自动封 IP 接上了防火墙" "systemctl is-active $APP-guard.path && nft list table inet ${APP}_guard" "网站自己仍会挡，只是没有防火墙省力"; fi
if [ "$WEB" = nginx ]; then
  try "Nginx 转发正常" "curl -fsSk -m 8 -o /dev/null -H 'Host: ${DOMAIN:-localhost}' http://127.0.0.1/healthz -L --resolve ${DOMAIN:-localhost}:443:127.0.0.1 --resolve ${DOMAIN:-localhost}:80:127.0.0.1" "看 Nginx 的日志"
  if [ -n "$DOMAIN" ] && [ -f "$cert/fullchain.pem" ]; then try "HTTPS 证书有效，到 $(date -d "$(openssl x509 -enddate -noout -in "$cert/fullchain.pem" | cut -d= -f2)" +%F 2>/dev/null)" "openssl x509 -checkend 604800 -noout -in $cert/fullchain.pem" "运行 certbot renew"; fi
fi
[ ! -f /var/run/reboot-required ] || note "系统更新了内核，找个没人的时候运行 reboot 重启一次，网站会自己起来"

echo; if [ "$FIRST" = 1 ]; then say "部署完成：${NEWV:-未知版本}"; else say "更新完成：${OLDV:-更早的版本} → ${NEWV:-未知版本}"; fi
if [ -x /usr/local/bin/shop-update ]; then echo "  更新命令  已装在 /usr/local/bin/shop-update，以后只要运行  sudo shop-update"; else note "更新命令 /usr/local/bin/shop-update 没装上，重新运行一次部署"; fi
echo "  日志  $LOG"
echo "  主页  $BASE/"
echo "  后台  $BASE/admin   账号 $(env_get ADMIN_USER)   第一次登录会要求改密码"
if [ -n "${PW:-}" ]; then echo "  密码  $PW   （只显示这一次，也在 $DIR/.env 里）"; else echo "  密码  没有改动，忘了就运行 sudo bash deploy.sh password"; fi
K=HOST; if [ "$MODE" = docker ]; then K=BIND; fi
if [ "$WEB" = none ] && [ "$(env_get $K)" != 127.0.0.1 ]; then warn "这台机器的 80 端口归${owner:-面板}管。请在它那里把域名反向代理到 127.0.0.1:$PORT，再把 $DIR/.env 里的 $K 改成 127.0.0.1、TRUST_PROXY 改成 1，然后 sudo bash deploy.sh restart"; fi
if [ -n "$OPEN" ]; then echo "  打不开时，先去云服务商控制台的安全组放行端口：$OPEN"; fi
