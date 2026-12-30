/* 把网站跑起来，并负责“换数据”：恢复备份、导入别处的数据时，关掉旧的、换上新的、再开，几秒钟的事。新数据开不起来就自动退回 */
import { createApp } from './app.js';
import { rollback, settle, swapIn } from './backup/swap.js';

export async function run({ port, host = '0.0.0.0', ...opts }) {
  rollback(opts.dataDir); // 上次换到一半断电了：先退回原来的
  const h = { app: null, port, busy: false };
  const open = () => {
    const app = createApp({ ...opts, onSwap: (from) => { if (h.busy) return; h.busy = true; setTimeout(() => change(from).catch((e) => { console.error('换数据失败，网站没能重新打开', e); process.exit(1); }), 300).unref?.(); } });
    return new Promise((ok, no) => { app.server.once('error', async (e) => { await app.close().catch(() => {}); no(e); }); app.server.listen({ port: h.port, host, backlog: 4096 }, () => { h.port = app.server.address().port; h.app = app; ok(app); }); });
  };
  async function change(from) {
    try {
      await h.app.close();
      let keep;
      try { keep = swapIn(opts.dataDir, from); await open(); } catch (e) {
        console.error('新数据开不起来，退回原来的', e);
        rollback(opts.dataDir); await open(); h.app.faults.add('恢复数据没成功，已退回', e.message); return;
      }
      settle(opts.dataDir, keep); try { h.app.db.sweep?.(); } catch (e) { console.error('清理旧库', e); }
      h.app.note('换上新数据', '原来的数据留了一份，在「备份」里可以换回来');
    } finally { h.busy = false; }
  }
  try { await open(); } catch (e) { if (/malformed|not a database|corrupt/i.test(e.message)) console.error('数据库文件坏了，网站起不来。抢救办法见 README「数据库坏了」：停掉网站，运行 node tools/rescue.js'); throw e; }
  h.close = () => h.app.close();
  return h;
}
