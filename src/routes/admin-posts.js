/* 公告：写、改、发布、置顶、删除 */
import { readJson } from '../lib/http.js';
import { sameVersion } from './admin-goods.js';

const BIG = 512 * 1024;
const LABEL = { '': '不标', soon: '未开始', on: '进行中', done: '已完成', changed: '有调整', delayed: '延期', off: '已取消' }, name = (p) => p.title || p.event?.name || '';
export function adminPostRoutes({ r, db, posts, settings, live, audit }) {
  /** 标成已取消会顺带停掉这场的接单，商品那边也要刷新 */
  const changed = (p) => { if (p.event) live.catalogChanged(); live.siteChanged(); };
  r.add('GET', '/api/admin/post-templates', () => ({ templates: settings.getPostTpl() }));
  r.add('POST', '/api/admin/post-templates', async ({ req }) => { const template = settings.savePostTpl('', await readJson(req, BIG)); audit(req, '新建公告模板', template.name); return { template }; });
  r.add('PUT', '/api/admin/post-templates/:id', async ({ req, params }) => { const template = settings.savePostTpl(params.id, await readJson(req, BIG)); audit(req, '修改公告模板', template.name); return { template }; });
  r.add('DELETE', '/api/admin/post-templates/:id', ({ req, params }) => { audit(req, '删除公告模板', settings.dropPostTpl(params.id).name); return { ok: true }; });
  r.add('GET', '/api/admin/posts', () => ({ posts: posts.list(), index: posts.index() }));
  /** 活动通知：写一句话，每一页顶上马上滚起来 */
  r.add('POST', '/api/admin/shout', async ({ req }) => { const post = posts.shout(await readJson(req)); changed(post); audit(req, '发活动通知', post.title); return { post, live: posts.flashing() }; });
  r.add('GET', '/api/admin/shout', () => ({ live: posts.flashing() }));
  r.add('GET', '/api/admin/posts/:id', ({ params }) => ({ post: posts.get(params.id) }));
  r.add('POST', '/api/admin/posts', async ({ req }) => { const post = posts.save(null, await readJson(req, BIG)); changed(post); audit(req, post.status === 'on' ? '发布公告' : '写草稿', name(post)); return { post }; });
  r.add('PUT', '/api/admin/posts/:id', async ({ req, params }) => {
    const b = await readJson(req, BIG), was = posts.get(params.id);
    sameVersion(db, b.seen, was.updatedAt, ['编辑公告', '发布公告', '撤下公告', '标记公告', '更新公告', '标成快讯', '取消快讯'], name(was));
    const post = posts.save(was.id, b); changed(post); audit(req, was.status === 'draft' && post.status === 'on' ? '发布公告' : '编辑公告', name(post)); return { post };
  });
  r.add('PATCH', '/api/admin/posts/:id', async ({ req, params }) => {
    const b = await readJson(req), was = posts.get(params.id), post = posts.patch(was.id, b);
    changed(post); if (post.status !== was.status) audit(req, post.status === 'on' ? '发布公告' : '撤下公告', name(post)); if (post.state !== was.state) audit(req, '标记公告', `${name(post)} ${LABEL[post.state]}`); if (post.flash !== was.flash) audit(req, post.flash ? '标成快讯' : '取消快讯', name(post)); return { post };
  });
  r.add('POST', '/api/admin/posts/:id/log', async ({ req, params }) => { const post = posts.note(params.id, await readJson(req)); changed(post); audit(req, '更新公告', name(post)); return { post }; });
  r.add('DELETE', '/api/admin/posts/:id/log/:at', ({ req, params }) => { const post = posts.unnote(params.id, Number(params.at)); changed(post); audit(req, '删除公告更新', name(post)); return { post }; });
  r.add('DELETE', '/api/admin/posts/:id', ({ req, params }) => { const p = posts.remove(params.id); live.siteChanged(); audit(req, '删除公告', p.title); return { ok: true }; });
}
