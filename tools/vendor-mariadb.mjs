// 把 MariaDB 官方连接器打成一个文件：npm run vendor → src/vendor/mariadb.js。网站运行时就不用 npm install。升级连接器之后才需要跑
import { build } from 'esbuild';
import { copyFileSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('..', import.meta.url)), v = JSON.parse(readFileSync(root + 'node_modules/mariadb/package.json')).version;
await build({ stdin: { contents: "export { createConnection } from 'mariadb';", resolveDir: root }, outfile: root + 'src/vendor/mariadb.js', bundle: true, minify: true, platform: 'node', format: 'esm', target: 'node22', legalComments: 'none', banner: { js: `/* mariadb-connector-nodejs ${v} · LGPL-2.1-or-later · https://github.com/mariadb-corporation/mariadb-connector-nodejs */\nimport { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);` } });
copyFileSync(root + 'node_modules/mariadb/LICENSE', root + 'src/vendor/LICENSE-mariadb.txt');
console.log('连接器已打包', v);
