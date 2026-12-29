// 打包：npm run pack → dist/shop.tar.gz。不含本机数据、密码和开发依赖
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const b = spawnSync(process.execPath, ['tools/build.js'], { cwd: root, stdio: 'inherit' }); // 先打包前端，保证装进去的是最新的
if (b.status !== 0) { console.error('前端打包失败'); process.exit(1); }
mkdirSync(path.join(root, 'dist'), { recursive: true });
const files = ['package.json', 'package-lock.json', 'server.js', 'deploy.sh', '.env.example', 'README.md', 'src', 'build', 'public', 'private', 'tools', 'deploy', 'docs', 'Dockerfile', '.dockerignore', 'docker-compose.yml', 'nginx', 'LICENSE', 'NOTICE.md'];
// 首屏图不进仓库，只放进你自己的安装包：把图放在 素材备份/图/scene/hoshino-2.webp 或 art/home.webp
const art = ['art/home.webp', '素材备份/图/scene/hoshino-2.webp'].map((f) => path.join(root, f)).find(existsSync), box = path.join(root, 'dist', 'with'); rmSync(box, { recursive: true, force: true }); mkdirSync(path.join(box, 'art'), { recursive: true }); if (art) copyFileSync(art, path.join(box, 'art', 'home.webp'));
const bsd = /bsdtar/.test(spawnSync('tar', ['--version'], { encoding: 'utf8' }).stdout), who = bsd ? ['--uid', '0', '--gid', '0', '--uname', 'root', '--gname', 'root'] : ['--owner=root:0', '--group=root:0']; // 不把这台电脑的用户名写进包里
const tar = (name, extra = []) => { const r = spawnSync('tar', ['-czf', 'dist/' + name, ...who, ...extra, ...files, ...(art ? ['-C', 'dist/with', 'art'] : [])], { cwd: root, stdio: 'inherit' }); if (r.status !== 0) { console.error('打包失败', r.error || ''); process.exit(1); } console.log(`dist/${name}  ${(statSync(path.join(root, 'dist', name)).size / 1e6).toFixed(1)} MB`); };
tar('shop.tar.gz');
// 带示例内容的那份只多一个 DEMO 标记：第一次安装时脚本看到它，就放入示例商品、展会、订单、公告
const mark = path.join(root, 'dist', 'DEMO'); writeFileSync(mark, '第一次安装时放入示例内容\n');
tar('shop-demo.tar.gz', ['-C', 'dist', 'DEMO', '-C', '..']);
rmSync(mark); rmSync(box, { recursive: true, force: true });
console.log(`shop.tar.gz 是空的，正式上线用；shop-demo.tar.gz 带示例内容，看效果用。已经装过的，用哪份更新都一样，数据不动
传到服务器后：mkdir shop && tar -xzf shop.tar.gz -C shop && cd shop && sudo bash deploy.sh`);
