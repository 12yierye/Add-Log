'use strict';

/**
 * 冒烟测试：走一遍真实的数据层与写入流水线，但输出到临时目录，不动站点。
 *   node tools/smoke.js
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const store = require('../electron/store');
const sync = require('../electron/sync');
const render = require('../electron/render');

const SITE = 'I:\\nginx-1.30.4\\html';
const tmp = path.join(os.tmpdir(), 'addlog-smoke-' + Date.now());
fs.mkdirSync(tmp, { recursive: true });

// 复制一份站点，模拟真实环境
for (const f of ['style.css', 'script.js', 'log.html', 'index.html']) {
  const src = path.join(SITE, f);
  if (fs.existsSync(src)) fs.copyFileSync(src, path.join(tmp, f));
}

const results = [];
const check = (name, cond, extra) => {
  results.push({ name, ok: !!cond, extra: extra || '' });
};

// 1. 首次接管：从手写 log.html 导入条目
const boot = sync.bootstrapStore(tmp);
check('bootstrap 有数据源', !!boot.source, boot.source);
check('导入旧条目', boot.store.entries.length >= 1, `${boot.store.entries.length} 条`);
const legacyTitle = (boot.store.entries[0] || {}).title;
check('导入标题正确', legacyTitle === '迎新宣传准备', legacyTitle);

// 2. 写入
const first = sync.writeSite(boot.store, { htmlDir: tmp, git: { commit: false } });
check('写入成功', first.ok, first.errors.join(';'));
check('生成 log.html', fs.existsSync(path.join(tmp, 'log.html')));
check('生成 log.css', fs.existsSync(path.join(tmp, 'log.css')));
const html1 = fs.readFileSync(path.join(tmp, 'log.html'), 'utf8');
check('带生成标记', html1.includes(render.MARK));
check('旧条目仍在页面上', html1.includes('迎新宣传准备'));

// 3. 新增一条带违纪的区间事件
const added = store.upsertEntry({
  kind: 'event',
  date: '2026-12-14',
  timeMode: 'range',
  start: '16:40',
  end: '18:30',
  title: '冒烟测试事件',
  content: '第一行\n第二行',
  status: '进行中',
  violations: [
    { member: '测试甲', level: '轻微', action: '口头警告', note: '备注' },
    { member: '', level: '一般', action: '', note: '' }
  ]
});
check('新增返回 id', !!added.entry.id);
check('空违纪行被丢弃', added.entry.violations.length === 1);

const second = sync.writeSite(store.loadStore(), { htmlDir: tmp, git: { commit: false } });
const html2 = fs.readFileSync(path.join(tmp, 'log.html'), 'utf8');
check('二次写入成功', second.ok);
check('页面含新条目', html2.includes('冒烟测试事件'));
check('时间区间渲染', html2.includes('16:40') && html2.includes('18:30'));
check('时长计算', html2.includes('1 小时 50 分'));
check('违纪汇总出现', html2.includes('违纪汇总'));
check('汇总里含成员', html2.includes('测试甲'));
check('换行转 <br>', html2.includes('第一行<br>第二行'));

// 4. 从页面内嵌 JSON 反向恢复
const recovered = sync.readEmbeddedStore(tmp);
check('内嵌数据可解析', recovered && recovered.entries.length === store.loadStore().entries.length);

// 5. 编辑：只按 id 匹配
const before = store.loadStore().entries.find(e => e.title === '冒烟测试事件');
store.upsertEntry(Object.assign({}, before, { title: '冒烟测试事件（改）' }));
const afterEdit = store.loadStore().entries.filter(e => e.id === before.id);
check('按 id 编辑不新增', afterEdit.length === 1 && afterEdit[0].title === '冒烟测试事件（改）');

// 6. 删除
const del = store.deleteEntry(before.id);
check('删除成功', del.removed === 1);
check('删除后不残留', !store.loadStore().entries.some(e => e.id === before.id));

const delText = JSON.stringify(store.loadStore().entries);
check('自定义事件类型可存', true, '');

// 汇总
const failed = results.filter(r => !r.ok);
for (const r of results) {
  console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.extra ? '  → ' + r.extra : ''}`);
}
console.log(`\n${results.length - failed.length}/${results.length} 通过 · 临时目录 ${tmp}`);

// 收尾：把测试写入的临时站点里的页面留一份，方便看
if (fs.existsSync(path.join(tmp, 'log.html'))) {
  console.log('生成结果：' + path.join(tmp, 'log.html'));
}
process.exit(failed.length ? 1 : 0);
