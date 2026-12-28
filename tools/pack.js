// 打包：npm run pack → dist/shop.tar.gz。不含本机数据、密码和开发依赖
import { spawnSync } from 'node:child_process';
import { mkdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const b = spawnSync(process.execPath, ['tools/build.js'], { cwd: root, stdio: 'inherit' }); // 先打包前端，保证装进去的是最新的
if (b.status !== 0) { console.error('前端打包失败'); process.exit(1); }
mkdirSync(path.join(root, 'dist'), { recursive: true });
const files = ['package.json', 'package-lock.json', 'server.js', 'deploy.sh', '.env.example', 'README.md', 'src', 'build', 'public', 'private', 'tools', 'deploy', 'docs', 'Dockerfile', '.dockerignore', 'docker-compose.yml'];
const tar = (name, extra = []) => { const r = spawnSync('tar', ['-czf', 'dist/' + name, ...extra, ...files], { cwd: root, stdio: 'inherit' }); if (r.status !== 0) { console.error('打包失败', r.error || ''); process.exit(1); } console.log(`dist/${name}  ${(statSync(path.join(root, 'dist', name)).size / 1e6).toFixed(1)} MB`); };
tar('shop.tar.gz');
// 带示例内容的那份只多一个 DEMO 标记：第一次安装时脚本看到它，就放入示例商品、展会、订单、公告
const mark = path.join(root, 'dist', 'DEMO'); writeFileSync(mark, '第一次安装时放入示例内容\n');
tar('shop-demo.tar.gz', ['-C', 'dist', 'DEMO', '-C', '..']);
rmSync(mark);
console.log(`shop.tar.gz 是空的，正式上线用；shop-demo.tar.gz 带示例内容，看效果用。已经装过的，用哪份更新都一样，数据不动
传到服务器后：mkdir shop && tar -xzf shop.tar.gz -C shop && cd shop && sudo bash deploy.sh`);
