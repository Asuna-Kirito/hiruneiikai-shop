/* 账本：成本、费用、每天赚了多少。只有超级管理员看得到 */
import { bad, readJson } from '../lib/http.js';
import { date, today } from '../lib/validate.js';

export function adminBookRoutes({ r, books, limiter, audit, erp, db, live }) {
  const who = (req) => req.user.name || req.user.username;
  const dayIn = (v, no) => { const d = date(v || '', '日期') || no; if (d > today()) throw bad('还没到这一天'); return d; }, yest = () => today(Date.now() - 864e5);
  r.add('GET', '/api/admin/books', async ({ query }) => ({ report: await books.report(dayIn(query.get('day'), yest()), Number(query.get('event')) || 0), today: today() }), 'super');
  r.add('GET', '/api/admin/books/shows', () => books.shows(), 'super');
  r.add('GET', '/api/admin/costs', () => books.costView(), 'super');
  r.add('PUT', '/api/admin/costs', async ({ req }) => { const names = books.saveCosts((await readJson(req, 512 * 1024)).items); audit(req, '改商品成本', names.slice(0, 5).join('、')); return books.costView(); }, 'super');
  r.add('GET', '/api/admin/spends', () => ({ spends: books.spends() }), 'super');
  r.add('POST', '/api/admin/spends', async ({ req }) => { const b = await readJson(req), old = b.id, s = db.tx(() => { const x = books.saveSpend(b); erp.spent(x, { who: who(req) }); return x; }); audit(req, old ? '改费用' : '记费用', s.name); live.erpChanged(); return { spends: books.spends() }; }, 'super');
  r.add('DELETE', '/api/admin/spends/:id', ({ req, params }) => { const s = db.tx(() => { erp.unspent(Number(params.id), who(req)); return books.dropSpend(Number(params.id)); }); audit(req, '删费用', s.name); live.erpChanged(); return { spends: books.spends() }; }, 'super');
  r.add('GET', '/api/admin/books.xlsx', async ({ req, res, query }) => {
    limiter.take('csv:' + req.user.id, 10, 60000); const to = dayIn(query.get('to'), today()), from = dayIn(query.get('from'), today(Date.parse(to) - 30 * 864e5)); if (from > to || Date.parse(to) - Date.parse(from) > 1100 * 864e5) throw bad('时间范围不正确');
    const buf = await books.book(from, to); audit(req, '导出账本');
    res.writeHead(200, { 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Cache-Control': 'no-store', 'Content-Length': buf.length, 'Content-Disposition': `attachment; filename="books-${to}.xlsx"; filename*=UTF-8''${encodeURIComponent('账本')}-${from}-${to}.xlsx` }); res.end(buf);
  }, 'super');
  r.add('GET', '/api/admin/books.docx', async ({ req, res, query }) => {
    limiter.take('csv:' + req.user.id, 10, 60000); const day = dayIn(query.get('day'), yest()), buf = await books.paper(day, Number(query.get('event')) || 0); audit(req, '导出日报', day);
    res.writeHead(200, { 'Content-Type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'Cache-Control': 'no-store', 'Content-Length': buf.length, 'Content-Disposition': `attachment; filename="report-${day}.docx"; filename*=UTF-8''${encodeURIComponent('日报')}-${day}.docx` }); res.end(buf);
  }, 'super');
}
