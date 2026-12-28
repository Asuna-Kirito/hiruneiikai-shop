// 打包：npm run pack → dist/shop.tar.gz。不含本机数据、密码和开发依赖
import { spawnSync } from 'node:child_process';
import { mkdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const b = spawnSync(process.execPath, ['tools/build.js'], { cwd: root, stdio: 'inherit' }); // 先打包前端，保证装进去的是最新的
if (b.status !== 0) { console.error('前端打包失败'); process.exit(1); }
mkdirSync(path.join(root, 'dist'), { recursive: true });
const files = ['package.json', 'server.js', 'deploy.sh', '.env.example', 'README.md', 'src', 'build', 'public', 'private', 'tools', 'deploy', 'docs'];
const r = spawnSync('tar', ['-czf', 'dist/shop.tar.gz', ...files], { cwd: root, stdio: 'inherit' });
if (r.status !== 0) { console.error('打包失败', r.error || ''); process.exit(1); }
console.log(`dist/shop.tar.gz  ${(statSync(path.join(root, 'dist/shop.tar.gz')).size / 1e6).toFixed(1)} MB
传到服务器后：mkdir shop && tar -xzf shop.tar.gz -C shop && cd shop && sudo bash deploy.sh`);
