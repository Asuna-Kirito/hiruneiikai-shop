/* 公开的攻击者名单，一天下载一次，在本机比对，从不把顾客的 IP 发出去问。
   只用来加重：名单里的 IP 一扫漏洞就封，光是在名单里不会封——里面混着不少被盗用的家庭宽带，后面可能就是顾客 */
import { readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { BlockList, isIP } from 'node:net';
import path from 'node:path';

const DAY = 864e5, SOURCES = ['https://www.spamhaus.org/drop/drop_v4.json', 'https://www.spamhaus.org/drop/drop_v6.json', 'https://lists.blocklist.de/lists/all.txt'], BIG = 5e6, MOST = 200000;
/** 两种格式都认：一行一个 IP，或一行一个 {"cidr":"…"}。太宽的网段不要，写错一个就会牵连一大片 */
export function parseIps(text) {
  const out = [];
  for (const line of text.split('\n')) {
    const x = (/"cidr":"([^"]+)"/.exec(line)?.[1] || line).trim().toLowerCase(), [ip, n] = x.split('/'), v = isIP(ip); if (!v || out.length >= MOST) continue;
    if (n === undefined) out.push(ip); else if (/^\d{1,3}$/.test(n) && Number(n) >= (v === 4 ? 10 : 24) && Number(n) <= (v === 4 ? 32 : 128)) out.push(x);
  }
  return out;
}
export function createBadIps(dataDir, { fetcher = (...a) => fetch(...a), on = true } = {}) {
  const file = path.join(dataDir, 'badips.txt'); let one = new Set(), nets = new BlockList(), size = 0, at = 0, busy = null, closed = false;
  function load(l) { one = new Set(); nets = new BlockList(); size = l.length; for (const x of l) { const [ip, n] = x.split('/'); if (n === undefined) one.add(ip); else try { nets.addSubnet(ip, Number(n), 'ipv' + isIP(ip)); } catch { /* 坏的一行跳过 */ } } }
  try { load(parseIps(readFileSync(file, 'utf8'))); at = statSync(file).mtimeMs; } catch { /* 还没下载过 */ }
  async function pull() {
    const all = [];
    for (const u of SOURCES) try { const r = await fetcher(u, { signal: AbortSignal.timeout(30000), headers: { 'User-Agent': 'shop-guard' } }); if (!r.ok) continue; const t = await r.text(); if (t.length < BIG) all.push(...parseIps(t)); } catch { /* 这家今天连不上，用别家的 */ }
    if (closed || all.length < 500) return false; // 少得不正常：多半是对方出了问题，接着用旧的
    const l = [...new Set(all)]; load(l); at = Date.now(); try { writeFileSync(file + '.tmp', l.join('\n')); renameSync(file + '.tmp', file); } catch { /* 存不下来就只在内存里 */ } return true;
  }
  const refresh = () => (busy ||= pull().finally(() => { busy = null; }));
  const look = () => { if (on && Date.now() - at > DAY) refresh(); }, first = setTimeout(look, 60000), timer = setInterval(look, 3 * 36e5); first.unref(); timer.unref();
  return { has: (key) => { const v6 = key.includes(':'), ip = v6 ? key + '::' : key; return size > 0 && isIP(ip) > 0 && (one.has(ip) || nets.check(ip, v6 ? 'ipv6' : 'ipv4')); }, refresh, info: () => ({ size, at }), close() { closed = true; clearTimeout(first); clearInterval(timer); } };
}
