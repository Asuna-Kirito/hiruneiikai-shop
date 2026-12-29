// 打包：npm run pack → dist/shop.tar.gz。不含本机数据、密码和开发依赖
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const b = spawnSync(process.execPath, ['tools/build.js'], { cwd: root, stdio: 'inherit' }); // 先打包前端，保证装进去的是最新的
if (b.status !== 0) { console.error('前端打包失败'); process.exit(1); }
mkdirSync(path.join(root, 'dist'), { recursive: true });
const files = ['package.json', 'package-lock.json', 'server.js', 'deploy.sh', '.env.example', 'README.md', 'src', 'build', 'public', 'private', 'tools', 'deploy', 'docs', 'Dockerfile', '.dockerignore', 'docker-compose.yml', 'nginx', 'LICENSE', 'NOTICE.md', 'VERSION'];
// 版本号：最后一次提交的日期加编号。服务器上的一键更新靠它知道有没有新版
const git = (...a) => spawnSync('git', a, { cwd: root, encoding: 'utf8' }).stdout?.trim() || '';
const version = git('log', '-1', '--format=%cd-%h', '--date=format:%Y.%m.%d') + (git('status', '--porcelain') ? '+' : '');
if (version.length > 3) writeFileSync(path.join(root, 'VERSION'), version + '\n'); else if (!existsSync(path.join(root, 'VERSION'))) writeFileSync(path.join(root, 'VERSION'), 'unknown\n');
const github = process.argv.includes('--github'); // 放到 GitHub 上的：不带首屏图、不带示例
if (github) { rmSync(path.join(root, 'dist', 'github'), { recursive: true, force: true }); mkdirSync(path.join(root, 'dist', 'github'), { recursive: true }); }
// 首屏图不进仓库，只放进你自己的安装包：把图放在 素材备份/图/scene/hoshino-2.webp 或 art/home.webp
const art = !github && ['art/home.webp', '素材备份/图/scene/hoshino-2.webp'].map((f) => path.join(root, f)).find(existsSync), box = path.join(root, 'dist', 'with'); rmSync(box, { recursive: true, force: true }); mkdirSync(path.join(box, 'art'), { recursive: true }); if (art) copyFileSync(art, path.join(box, 'art', 'home.webp'));
const bsd = /bsdtar/.test(spawnSync('tar', ['--version'], { encoding: 'utf8' }).stdout), who = bsd ? ['--uid', '0', '--gid', '0', '--uname', 'root', '--gname', 'root'] : ['--owner=root:0', '--group=root:0']; // 不把这台电脑的用户名写进包里
const tar = (name, extra = []) => { const r = spawnSync('tar', ['-czf', 'dist/' + name, ...who, ...extra, ...files, ...(art ? ['-C', 'dist/with', 'art'] : [])], { cwd: root, stdio: 'inherit' }); if (r.status !== 0) { console.error('打包失败', r.error || ''); process.exit(1); } console.log(`dist/${name}  ${(statSync(path.join(root, 'dist', name)).size / 1e6).toFixed(1)} MB`); };
if (github) {
  tar('github/shop.tar.gz'); const f = path.join(root, 'dist', 'github', 'shop.tar.gz');
  writeFileSync(f + '.sha256', createHash('sha256').update(readFileSync(f)).digest('hex') + '  shop.tar.gz\n'); copyFileSync(path.join(root, 'VERSION'), path.join(root, 'dist', 'github', 'VERSION')); rmSync(box, { recursive: true, force: true }); process.exit(0);
}
tar('shop.tar.gz');
// 带示例内容的那份只多一个 DEMO 标记：第一次安装时脚本看到它，就放入示例商品、展会、订单、公告
const mark = path.join(root, 'dist', 'DEMO'); writeFileSync(mark, '第一次安装时放入示例内容\n');
tar('shop-demo.tar.gz', ['-C', 'dist', 'DEMO', '-C', '..']);
rmSync(mark); rmSync(box, { recursive: true, force: true });
console.log(`shop.tar.gz 是空的，正式上线用；shop-demo.tar.gz 带示例内容，看效果用。已经装过的，用哪份更新都一样，数据不动
传到服务器后：mkdir shop && tar -xzf shop.tar.gz -C shop && cd shop && sudo bash deploy.sh`);
