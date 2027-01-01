// 只跑和这次改动有关的测试：npm run t      对着上一个发布版比：npm run t -- --since v2026.12.29-aedb476      全部：npm run t -- --all
import { execFileSync, spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import os from 'node:os';

const arg = (k) => { const i = process.argv.indexOf(k); return i < 0 ? '' : process.argv[i + 1] || '1'; }, git = (...a) => execFileSync('git', a, { encoding: 'utf8' }).split('\n').filter(Boolean);
const changed = [...new Set([...git('diff', '--name-only', arg('--since') || 'HEAD'), ...git('ls-files', '-o', '--exclude-standard')])], E2E = readdirSync('test/e2e').filter((f) => f.endsWith('.test.js')).map((f) => f.slice(0, -8));
/** 改了哪些文件 → 要跑哪几组浏览器测试。新加一块功能时在这里补一行 */
const MAP = [
  [/src\/erp\/|routes\/manage|private\/vue\/|js\/field\/|field\.css|field\.html|manage\.html|admin-books|domain\/books/, ['manage', 'books']],
  [/js\/(layout|fmtbox|typed|snap|widgets)|lib\/(fmt|place|apart)|js\/home\/|home\.css|library\.css/, ['adapt', 'editor', 'v6', 'home', 'fit']], [/lib\/(motion|scene|site)|chrome\.css|base\.css/, ['home', 'fit', 'overlap', 'look']],
  [/posts|news|flash|article/, ['notice', 'new', 'desk', 'home']], [/js\/(products|sortable|upload|pics|library)|catalog|admin-goods/, ['goods', 'admin', 'new', 'v6']], [/js\/events|domain\/events/, ['goods', 'notice', 'admin']],
  [/js\/shop\/|lib\/goods|shop\.css|cart\.css|ticket\.css|routes\/public|pricing/, ['shop', 'order', 'weak', 'goods']], [/js\/(orders|away|stats)|domain\/order|admin-orders/, ['order', 'desk', 'goods']], [/js\/(users|me|login|reset)|account|domain\/users/, ['admin', 'account', 'goods']],
  [/poster|qr/, ['qr']], [/private\/js\/(core|main|settings|backup|update|home)|admin\.css|panel\.css|live|app\.js/, ['admin']], [/sw\.js|assets|pages\.js/, ['weak', 'home']],
];
const want = process.argv.includes('--all') ? E2E : [...new Set([...changed.flatMap((f) => MAP.filter(([re]) => re.test(f)).flatMap((x) => x[1])), ...changed.map((f) => /^test\/e2e\/(\w+)\.test\.js$/.exec(f)?.[1])])].filter((x) => E2E.includes(x));
const run = (...a) => spawnSync(process.execPath, a, { stdio: 'inherit' }).status === 0, t0 = Date.now();
let ok = run('--test', '--test-force-exit', '--test-timeout=120000', ...readdirSync('test').filter((f) => f.endsWith('.test.js')).map((f) => 'test/' + f)); // 接口测试十几秒，每次都跑
if (ok && want.length) { console.log('\n浏览器：' + want.join('、')); ok = run('tools/build.js') && run('--test', '--test-force-exit', `--test-concurrency=${Math.max(2, Math.floor(os.availableParallelism() / 2))}`, '--test-timeout=250000', ...want.map((x) => `test/e2e/${x}.test.js`)); }
console.log(`\n${ok ? '✓ 都过了' : '✗ 有没过的'}，用时 ${Math.round((Date.now() - t0) / 1000)} 秒`); process.exit(ok ? 0 : 1);
