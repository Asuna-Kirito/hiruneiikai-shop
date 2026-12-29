// 发布：npm run release。打一个不带首屏图的包，放到 GitHub 的 Releases，服务器上 sudo shop-update 就能取到。只留最近三个
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const run = (c, a, quiet = false) => { const r = spawnSync(c, a, { cwd: root, encoding: 'utf8', stdio: quiet ? 'pipe' : ['ignore', 'inherit', 'inherit'] }); if (r.status !== 0) { console.error(`${c} ${a.join(' ')} 没成功`, r.stderr || ''); process.exit(1); } return (r.stdout || '').trim(); };
if (run('git', ['status', '--porcelain'], true)) { console.error('还有没提交的改动，先提交'); process.exit(1); }
run('git', ['fetch', '-q', 'origin']); if (run('git', ['rev-parse', 'HEAD'], true) !== run('git', ['rev-parse', 'origin/main'], true)) { console.error('还没推送，先 git push'); process.exit(1); }
run(process.execPath, ['tools/pack.js', '--github']);
const v = readFileSync(root + 'VERSION', 'utf8').trim(), notes = /^## [^]*?(?=\n## |$(?![^]))/m.exec(readFileSync(root + 'docs/CHANGES.md', 'utf8'))[0].split('\n').slice(1).join('\n').trim();
run('gh', ['release', 'create', 'v' + v, ...['shop.tar.gz', 'shop.tar.gz.sha256', 'VERSION'].map((f) => 'dist/github/' + f), '--target', run('git', ['rev-parse', 'HEAD'], true), '--title', v, '--notes', notes, '--latest']);
for (const { tagName } of JSON.parse(run('gh', ['release', 'list', '--limit', '50', '--json', 'tagName'], true)).slice(3)) run('gh', ['release', 'delete', tagName, '--cleanup-tag', '-y']);
console.log('已发布 ' + v);
