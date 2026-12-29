/* 公告：写、改、发布、置顶、删除 */
import { readJson } from '../lib/http.js';
import { sameVersion } from './admin-goods.js';

const BIG = 512 * 1024;
export function adminPostRoutes({ r, db, posts, settings, live, audit }) {
  r.add('GET', '/api/admin/post-templates', () => ({ templates: settings.getPostTpl() }));
  r.add('POST', '/api/admin/post-templates', async ({ req }) => { const template = settings.savePostTpl('', await readJson(req, BIG)); audit(req, '新建公告模板', template.name); return { template }; });
  r.add('PUT', '/api/admin/post-templates/:id', async ({ req, params }) => { const template = settings.savePostTpl(params.id, await readJson(req, BIG)); audit(req, '修改公告模板', template.name); return { template }; });
  r.add('DELETE', '/api/admin/post-templates/:id', ({ req, params }) => { audit(req, '删除公告模板', settings.dropPostTpl(params.id).name); return { ok: true }; });
  r.add('GET', '/api/admin/posts', () => ({ posts: posts.list() }));
  r.add('GET', '/api/admin/posts/:id', ({ params }) => ({ post: posts.get(params.id) }));
  r.add('POST', '/api/admin/posts', async ({ req }) => { const post = posts.save(null, await readJson(req, BIG)); live.siteChanged(); audit(req, post.status === 'on' ? '发布公告' : '写草稿', post.title); return { post }; });
  r.add('PUT', '/api/admin/posts/:id', async ({ req, params }) => {
    const b = await readJson(req, BIG), was = posts.get(params.id);
    sameVersion(db, b.seen, was.updatedAt, ['编辑公告', '发布公告', '撤下公告'], was.title);
    const post = posts.save(was.id, b); live.siteChanged(); audit(req, was.status === 'draft' && post.status === 'on' ? '发布公告' : '编辑公告', post.title); return { post };
  });
  r.add('PATCH', '/api/admin/posts/:id', async ({ req, params }) => {
    const b = await readJson(req), was = posts.get(params.id), post = posts.patch(was.id, b);
    live.siteChanged(); if (post.status !== was.status) audit(req, post.status === 'on' ? '发布公告' : '撤下公告', post.title); return { post };
  });
  r.add('DELETE', '/api/admin/posts/:id', ({ req, params }) => { const p = posts.remove(params.id); live.siteChanged(); audit(req, '删除公告', p.title); return { ok: true }; });
}
