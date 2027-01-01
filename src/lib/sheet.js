/* 读表格：.xlsx 和 .csv，不用任何库。只取文字和数字，公式、宏、外部链接一概不碰；太大的、解压后膨胀得离谱的直接拒绝 */
import { inflateRawSync } from 'node:zlib';

const MAX = 120e6, ROWS = 60000, COLS = 120, CELLS = 2e6, say = (m) => Object.assign(new Error(m), { told: true });
function unzip(buf, want) {
  let e = -1; for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65558); i--) if (buf.readUInt32LE(i) === 0x06054b50) { e = i; break; } if (e < 0) throw say('这不是表格文件，或者文件坏了');
  const n = buf.readUInt16LE(e + 10), out = new Map(); let at = buf.readUInt32LE(e + 16), total = 0;
  for (let i = 0; i < n && at + 46 <= buf.length; i++) {
    if (buf.readUInt32LE(at) !== 0x02014b50) break; const way = buf.readUInt16LE(at + 10), flag = buf.readUInt16LE(at + 8), size = buf.readUInt32LE(at + 20), full = buf.readUInt32LE(at + 24), nl = buf.readUInt16LE(at + 28), xl = buf.readUInt16LE(at + 30), cl = buf.readUInt16LE(at + 32), h = buf.readUInt32LE(at + 42), name = buf.toString('utf8', at + 46, at + 46 + nl).replace(/\\/g, '/'); at += 46 + nl + xl + cl;
    if (!want(name)) continue; if (flag & 1) throw say('表格加了密码，先去掉密码再导'); if ((total += full) > MAX) throw say('表格太大了，分几次导'); if (h + 30 > buf.length || buf.readUInt32LE(h) !== 0x04034b50) throw say('表格文件坏了'); const from = h + 30 + buf.readUInt16LE(h + 26) + buf.readUInt16LE(h + 28), raw = buf.subarray(from, from + size);
    try { out.set(name, (way === 0 ? raw : inflateRawSync(raw, { maxOutputLength: MAX })).toString('utf8')); } catch { throw say('表格文件坏了'); }
  }
  return out;
}
const plain = (s) => s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(lt|gt|amp|quot|apos));/gi, (m, h, d, n) => (n ? { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" }[n.toLowerCase()] : (() => { const c = h ? parseInt(h, 16) : Number(d); return c > 0 && c < 0x110000 ? String.fromCodePoint(c) : ''; })()));
const words = (x) => { let s = ''; for (const m of x.replace(/<rPh[\s\S]*?<\/rPh>/g, '').matchAll(/<(?:\w+:)?t(?:\s[^>]*)?>([^<]*)<\/(?:\w+:)?t>/g)) s += m[1]; return plain(s); };
const colOf = (r) => { let n = 0; for (const c of r) { const k = c.charCodeAt(0); if (k < 65 || k > 90) break; n = n * 26 + k - 64; } return n - 1; };
/** Excel 里的日期是“从 1899-12-30 起第几天” */
const DATES = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 30, 31, 32, 33, 34, 35, 36, 45, 46, 47, 50, 51, 52, 53, 54, 55, 56, 57, 58]);
const dateText = (v) => new Date(Math.round(v * 86400) * 1000 - 2209161600e3).toISOString().slice(0, 19).replace('T', ' ');
function readXlsx(buf) {
  const z = unzip(buf, (n) => /^xl\/(sharedStrings|styles|workbook)\.xml$|^xl\/worksheets\/[^/]+\.xml$/.test(n)), sheet = [...z.keys()].filter((n) => n.startsWith('xl/worksheets/')).sort((a, b) => a.length - b.length || a.localeCompare(b))[0]; if (!sheet) throw say('表格里没有内容');
  const shared = []; for (const m of (z.get('xl/sharedStrings.xml') || '').matchAll(/<(?:\w+:)?si>([\s\S]*?)<\/(?:\w+:)?si>/g)) shared.push(words(m[1]));
  const st = z.get('xl/styles.xml') || '', own = new Set([...st.matchAll(/<(?:\w+:)?numFmt\s[^>]*?numFmtId="(\d+)"[^>]*?formatCode="([^"]*)"/g)].filter((m) => /[ymdh]/i.test(plain(m[2]).replace(/"[^"]*"|\[[^\]]*\]/g, ''))).map((m) => Number(m[1]))), xfs = [...(/<(?:\w+:)?cellXfs[\s\S]*?<\/(?:\w+:)?cellXfs>/.exec(st)?.[0] || '').matchAll(/<(?:\w+:)?xf\s[^>]*?numFmtId="(\d+)"/g)].map((m) => Number(m[1])), isDate = (s) => { const f = xfs[Number(s)]; return DATES.has(f) || own.has(f); };
  const rows = []; let cells = 0;
  for (const r of z.get(sheet).matchAll(/<(?:\w+:)?row(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?row>/g)) {
    const row = []; let next = 0;
    for (const c of r[1].matchAll(/<(?:\w+:)?c((?:\s[^>]*?)?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g)) {
      const a = c[1], ref = /\sr="([A-Z]+)\d+"/.exec(a)?.[1], i = ref ? colOf(ref) : next; next = i + 1; if (i >= COLS || c[2] === undefined) continue; if (++cells > CELLS) throw say('表格太大了，分几次导');
      const t = /\st="(\w+)"/.exec(a)?.[1], v = /<(?:\w+:)?v(?:\s[^>]*)?>([^<]*)<\/(?:\w+:)?v>/.exec(c[2])?.[1]; row[i] = t === 's' ? shared[Number(v)] ?? '' : t === 'inlineStr' ? words(c[2]) : v === undefined ? '' : t === 'str' || t === 'b' || t === 'e' ? plain(v) : isDate(/\ss="(\d+)"/.exec(a)?.[1]) && Number(v) > 20000 ? dateText(Number(v)) : String(v);
    }
    rows.push(Array.from(row, (x) => x ?? '')); if (rows.length > ROWS) throw say('超过六万行了，分几次导');
  }
  return rows;
}
function decode(buf) { if (buf[0] === 0xff && buf[1] === 0xfe) return new TextDecoder('utf-16le').decode(buf); try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { return new TextDecoder('gb18030').decode(buf); } } // 淘宝、支付宝导出来的多半是 GBK
function readCsv(buf) {
  const s = decode(buf).replace(/^\ufeff/, ''), head = s.slice(0, 20000), sep = (head.match(/\t/g) || []).length > (head.match(/,/g) || []).length ? '\t' : ',', rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < s.length; i++) { const c = s[i]; if (q) { if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; } else if (c === '"' && !cell.trim()) { q = true; cell = ''; } else if (c === sep) { if (row.length < COLS) row.push(cell.trim()); cell = ''; } else if (c === '\n') { row.push(cell.trim()); rows.push(row); row = []; cell = ''; if (rows.length > ROWS) throw say('超过六万行了，分几次导'); } else if (c !== '\r') cell += c; }
  if (cell || row.length) { row.push(cell.trim()); rows.push(row); } return rows;
}
/** 返回 { head: 表头, rows: 每行 }。前面的说明文字会跳过：表头是头 40 行里填得最满的那行 */
export function readSheet(buf) {
  if (buf[0] === 0xd0 && buf[1] === 0xcf) throw say('这是老式的 .xls，用 Excel 或 WPS 另存成 .xlsx 再导'); const all = (buf[0] === 0x50 && buf[1] === 0x4b ? readXlsx(buf) : readCsv(buf)).map((r) => r.map((x) => String(x).replace(/^[\t'=]+"?|"$/g, '').trim())); // 平台为了防止变成科学计数，常在订单号前面加 =" 或制表符
  const full = (r) => r.filter(Boolean).length, top = all.slice(0, 40); let at = 0; for (let i = 1; i < top.length; i++) if (full(top[i]) > full(top[at]) + 1 || (full(top[at]) < 3 && full(top[i]) > full(top[at]))) at = i;
  const head = all[at] || []; if (full(head) < 2) throw say('没找到表头'); const names = new Map(); return { head: head.map((h, i) => { const n = (h || `第 ${i + 1} 列`).slice(0, 60), k = names.get(n) || 0; names.set(n, k + 1); return k ? `${n} (${k + 1})` : n; }), rows: all.slice(at + 1).filter((r) => full(r) > 1) };
}
