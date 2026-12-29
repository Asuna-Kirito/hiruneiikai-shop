/* 数据库入口。业务代码只用这几个：get 取一行、all 取多行、run 写、tx 事务。
   没给 url 就用 SQLite（一个文件，不用装东西）；给了 mariadb://用户:密码@地址/shop 就用 MariaDB */
import { openMaria } from './maria.js';
import { openSqlite, openSqliteReader } from './sqlite.js';

export const openDb = (file, url = '') => (url ? openMaria(file, url) : openSqlite(file));
export const openReader = (file, url = '') => (url ? openMaria(file, url, true) : openSqliteReader(file));
