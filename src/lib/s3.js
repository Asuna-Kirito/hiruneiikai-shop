/* 往 Cloudflare R2（S3 接口）存取文件。签名用 node:crypto 自己算，不装任何库。
   文件一边读一边传，不整个放进内存；能限速，不和顾客抢带宽 */
import { createHash, createHmac } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { rm, stat } from 'node:fs/promises';
import http from 'node:http';
import https from 'node:https';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const sha = (s) => createHash('sha256').update(s).digest('hex'), mac = (k, s) => createHmac('sha256', k).update(s).digest();
const enc = (s) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
/** 签名 V4。now 给测试用，和官方例子对得上 */
export function sign({ method, url, headers = {}, body = 'UNSIGNED-PAYLOAD', id, secret, region = 'auto', service = 's3', now = new Date() }) {
  const t = now.toISOString().replace(/[-:]|\.\d+/g, ''), day = t.slice(0, 8), h = { ...Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), String(v).trim()])), host: url.host, 'x-amz-date': t, 'x-amz-content-sha256': body };
  const names = Object.keys(h).sort(), signed = names.join(';'), q = [...url.searchParams].map(([k, v]) => [enc(k), enc(v)]).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : 1)).map((x) => x.join('=')).join('&');
  const scope = `${day}/${region}/${service}/aws4_request`, ask = [method, url.pathname, q, ...names.map((k) => `${k}:${h[k]}`), '', signed, body].join('\n');
  const key = mac(mac(mac(mac('AWS4' + secret, day), region), service), 'aws4_request');
  return { ...h, authorization: `AWS4-HMAC-SHA256 Credential=${id}/${scope}, SignedHeaders=${signed}, Signature=${createHmac('sha256', key).update(['AWS4-HMAC-SHA256', t, scope, sha(ask)].join('\n')).digest('hex')}` };
}
/** 每秒最多过去多少字节 */
function slow(rate) {
  let next = Date.now(), timer = null;
  return new Transform({ transform(c, _, ok) { next = Math.max(next, Date.now()) + c.length / rate * 1000; const ms = next - Date.now() - 200; if (ms > 0) timer = setTimeout(() => ok(null, c), ms); else ok(null, c); }, destroy(e, ok) { clearTimeout(timer); ok(e); } });
}
const WHY = { AccessDenied: '密钥没有这个存储桶的权限', NoSuchBucket: '没有这个存储桶', InvalidAccessKeyId: '访问密钥 ID 不对', SignatureDoesNotMatch: '密钥不对', RequestTimeTooSkewed: '服务器时间不准', NoSuchKey: '没有这个文件' };

export function createS3({ endpoint, bucket, id, secret, rate = 0, timeout = 60000 }) {
  const base = new URL(endpoint);
  function go(method, key, { query = {}, headers = {}, file = null, size = 0, body = null, to = null } = {}) {
    const url = new URL(base); url.pathname = '/' + [bucket, ...key.split('/')].filter(Boolean).map(enc).join('/'); for (const [k, v] of Object.entries(query)) url.searchParams.set(k, v);
    const h = sign({ method, url, headers, id, secret, body: body ? sha(body) : file ? 'UNSIGNED-PAYLOAD' : sha('') }), qs = Object.entries(query).map(([k, v]) => `${enc(k)}=${enc(String(v))}`).sort().join('&');
    return new Promise((ok, no) => {
      const req = (url.protocol === 'http:' ? http : https).request({ method, host: url.hostname, port: url.port || undefined, path: url.pathname + (qs && '?' + qs), headers: { ...h, 'content-length': file ? size : body ? Buffer.byteLength(body) : 0 }, timeout }, async (res) => {
        try {
          if (to && res.statusCode === 200) { try { await pipeline(res, createWriteStream(to)); } catch (e) { await rm(to, { force: true }); throw e; } const want = Number(res.headers['content-length']); if (want && (await stat(to)).size !== want) throw new Error('没下完'); return ok({ status: 200, headers: res.headers, text: '' }); }
          const parts = []; let n = 0; for await (const c of res) { if ((n += c.length) > 16e6) throw new Error('回应太大'); parts.push(c); } const text = Buffer.concat(parts).toString('utf8');
          if (res.statusCode < 300) return ok({ status: res.statusCode, headers: res.headers, text });
          const code = /<Code>(\w+)<\/Code>/.exec(text)?.[1] || ''; no(Object.assign(new Error(WHY[code] || `存储服务没收下（${res.statusCode}${code && ' ' + code}）`), { status: res.statusCode, code }));
        } catch (e) { no(e); }
      });
      req.on('timeout', () => req.destroy(new Error('太久没回应'))); req.on('error', (e) => no(['ENOTFOUND', 'ECONNREFUSED', 'EAI_AGAIN'].includes(e.code) ? Object.assign(new Error('连不上存储服务，看看地址对不对'), { code: e.code }) : e));
      if (file) pipeline(createReadStream(file, size ? { end: size - 1, highWaterMark: 1 << 16 } : {}), ...(rate ? [slow(rate)] : []), req).catch(no); else req.end(body || undefined);
    });
  }
  const un = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(n)).replace(/&amp;/g, '&');
  return {
    async put(key, file) { await go('PUT', key, { file, size: (await stat(file)).size }); },
    text: async (key, body) => { await go('PUT', key, { body }); },
    read: async (key) => (await go('GET', key)).text,
    get: (key, to) => go('GET', key, { to }),
    del: (key) => go('DELETE', key),
    /** 某个前缀下的全部：[{ key, size, at }] */
    async list(prefix) {
      const out = []; let token = '';
      for (let i = 0; i < 1000; i++) {
        const { text } = await go('GET', '', { query: { 'list-type': '2', prefix, 'max-keys': '1000', ...(token && { 'continuation-token': token }) } });
        for (const [, x] of text.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) { const f = (n) => un(new RegExp(`<${n}>([^<]*)</${n}>`).exec(x)?.[1] || ''); out.push({ key: f('Key'), size: Number(f('Size')), at: Date.parse(f('LastModified')) }); }
        token = un(/<NextContinuationToken>([^<]*)</.exec(text)?.[1] || ''); if (!token || !/<IsTruncated>true</.test(text)) break;
      }
      return out;
    },
  };
}
