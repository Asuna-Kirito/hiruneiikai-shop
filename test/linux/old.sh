#!/usr/bin/env bash
# 旧系统上 Node 26 跑不跑得了；跑不了的，24 能不能把网站开起来
set -Eeuo pipefail
W=$(mktemp -d); mkdir "$W/app"; tar -xzf dist/shop.tar.gz -C "$W/app"
for l in 26 24; do mkdir "$W/n$l"; f=$(curl -fsS https://nodejs.org/dist/latest-v$l.x/SHASUMS256.txt | grep -oE "node-v[0-9.]+-linux-x64\.tar\.xz" | head -1); curl -fsS "https://nodejs.org/dist/latest-v$l.x/$f" | tar -xJ -C "$W/n$l" --strip-components=1; done
for img in ubuntu:20.04 ubuntu:22.04 debian:11 debian:12 rockylinux:8 rockylinux:9; do
  docker pull -q $img >/dev/null; used=""
  echo "FROM $img
RUN (apt-get update && apt-get install -y libatomic1) || dnf install -y libatomic" | docker build -q -t "old-$(printf %s "$img" | tr -c a-z0-9 -)" - >/dev/null; img="old-$(printf %s "$img" | tr -c a-z0-9 -)"   # 和 deploy.sh 一样先补 libatomic
  for l in 26 24; do
    m="$(docker run --rm -v "$W/n$l:/opt/node:ro" $img /opt/node/bin/node -v 2>&1 || true)"; echo "    Node $l：${m:0:300}"
    if docker run --rm -v "$W/n$l:/opt/node:ro" $img /opt/node/bin/node -e 'require("node:sqlite")' >/dev/null 2>&1; then used=$l; break; fi
  done
  [ -n "$used" ] || { echo "✗ $img 两个版本都跑不了"; exit 1; }
  docker run --rm -v "$W/n$used:/opt/node:ro" -v "$W/app:/src:ro" $img bash -c 'cp -r /src /app && cd /app && (NODE_ENV=production PORT=3000 /opt/node/bin/node server.js >/tmp/log 2>&1 &) ; for i in $(seq 20); do /opt/node/bin/node -e "fetch(\"http://127.0.0.1:3000/shop\").then(r=>process.exit(r.status===200?0:1),()=>process.exit(1))" && exit 0; sleep .5; done; cat /tmp/log; exit 1'
  echo "✓ $img 用 Node $used，网站正常"
done
