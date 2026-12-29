import { appendFileSync, existsSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { networkInterfaces } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { dbUrl } from './src/db/url.js';
import { run } from './src/run.js';

const root = path.dirname(fileURLToPath(import.meta.url));
const envFile = process.env.ENV_FILE || path.join(root, '.env'); // Docker 里代码目录是只读的，放在数据目录
if (existsSync(envFile)) process.loadEnvFile(envFile);
if (!process.env.ADMIN_PASSWORD) {
  const password = randomBytes(9).toString('base64url');
  appendFileSync(envFile, `\nADMIN_PASSWORD=${password}\n`, { mode: 0o600 });
  process.env.ADMIN_PASSWORD = password;
  console.log('首次启动：已生成随机后台密码，写在 .env 的 ADMIN_PASSWORD 里，可自行修改后重启。');
}

const { PORT = '3000', HOST = '0.0.0.0', DATA_DIR = './data', ADMIN_USER = 'admin', ADMIN_PASSWORD, TRUST_PROXY, IMG_HOST = '', GUARD } = process.env;
const site = await run({
  port: Number(PORT), host: HOST, dataDir: path.resolve(root, DATA_DIR), adminUser: ADMIN_USER, adminPassword: ADMIN_PASSWORD, trustProxy: TRUST_PROXY === '1', imgHost: IMG_HOST.replace(/\/$/, ''),
  withSeed: false, // 从空的开始。要示例内容运行 node tools/demo.js
  artFile: path.join(root, 'art', 'home.webp'),
  dbUrl: dbUrl(), // 留空用 data/shop.db；mariadb://用户:密码@地址/shop 用 MariaDB
  guard: GUARD !== '0', // 自动临时封掉刷网站的 IP
  autoBackup: true, // 隔几天一次、留几份，在后台「备份」里设
}).catch((e) => {
  console.error(e.code === 'EADDRINUSE' ? `端口 ${PORT} 已被别的程序占用，请在 .env 里把 PORT 改成别的数字（例如 3100）再启动。` : e);
  process.exit(1);
});
console.log(`本机访问  http://localhost:${PORT}   后台 http://localhost:${PORT}/admin （账号 ${ADMIN_USER}）`);
if (HOST === '0.0.0.0' && !process.env.ENV_FILE) for (const list of Object.values(networkInterfaces())) for (const n of list) if (n.family === 'IPv4' && !n.internal) console.log(`同一局域网的手机访问  http://${n.address}:${PORT}`);
// 出现没预料到的错误时，带着未知状态继续跑比重启更危险；退出后由 systemd 两秒内拉起
for (const ev of ['uncaughtException', 'unhandledRejection']) process.on(ev, (e) => { console.error(ev, e); try { site.app.faults.add('程序崩溃后重启', e?.message || e); } catch { /* 记不下来也要退出 */ } process.exit(1); });
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => site.close().then(() => process.exit(0)));
