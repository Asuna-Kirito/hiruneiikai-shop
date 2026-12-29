# 在后台点「更新」，真的让系统服务跑一遍。要先登录好（用到 req、login、B）。参数：登录密码、更新后应该是哪一版、（可选）从哪里取新版
web_update_test() {
  local pw="$1" want="$2" base="${3:-}" U; upd() { req GET /api/admin/update; }
  if [ -n "$base" ]; then sudo mkdir -p /etc/systemd/system/shop-web-update.service.d; printf '[Service]\nEnvironment=SHOP_BASE=%s\n' "$base" | sudo tee /etc/systemd/system/shop-web-update.service.d/test.conf >/dev/null; sudo systemctl daemon-reload; fi
  systemctl is-active shop-web-update.path; echo 2000.01.01-0000000 | sudo tee /opt/shop/VERSION >/dev/null; sudo systemctl restart shop; sleep 3; login "$pw" >/dev/null
  upd | grep >/dev/null '"able":true'; req POST /api/admin/update '{"password":"wrong"}' | grep >/dev/null error; sleep 2; upd | grep >/dev/null '"state":""'; echo "✓ 密码不对，什么都没发生"
  req POST /api/admin/update "{\"password\":\"$pw\"}" | grep -o '"state":"[a-z]*"'; for _ in $(seq 120); do sleep 1; U="$(upd || true)"; echo "$U" | grep >/dev/null '"state":"\(ok\|fail\)"' && break; done
  echo "$U" | grep -o '"state":"[a-z]*"\|"from":"[^"]*"\|"to":"[^"]*"\|"version":"[^"]*"' || true; sudo tail -5 /var/lib/shop-update/log; echo "$U" | grep >/dev/null '"state":"ok"'; [ "$(cat /opt/shop/VERSION)" = "$want" ]; login "$pw" >/dev/null; req GET /api/admin/orders | grep >/dev/null '"total":1'
  [ "$(stat -c %U:%a /var/lib/shop-update)" = root:755 ]; [ "$(stat -c %U /var/lib/shop-update/log)" = root ]; if sudo -u shop touch /var/lib/shop-update/x 2>/dev/null; then echo "✗ 网站的用户居然能改"; return 1; fi; sudo test ! -e /opt/shop/data/update.req; systemctl is-active shop-web-update.path
  local was; was="$(md5sum < /etc/passwd)"; sudo -u shop ln -s /etc/passwd /opt/shop/data/update.req; sudo systemctl start shop-web-update.service; [ "$(md5sum < /etc/passwd)" = "$was" ]; sudo test ! -L /opt/shop/data/update.req; echo "✓ 标记换成软链接也动不了别的文件"
  if [ -n "$base" ]; then sudo rm -rf /etc/systemd/system/shop-web-update.service.d; sudo systemctl daemon-reload; fi; echo "✓ 在后台更新没问题"
}
