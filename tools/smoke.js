'use strict';

/**
 * 冒烟测试：走一遍真实的数据层与写入流水线，但输出到临时目录，不动站点。
 *   node tools/smoke.js
 */

const fs = require('fs');
const os = require('os');
const path = require('path');

const TMP = path.join(os.tmpdir(), 'addlog-smoke-' + Date.now());
fs.mkdirSync(TMP, { recursive: true });
process.env.PORTABLE_EXECUTABLE_DIR = TMP; // 数据也写到临时目录

const store = require('../electron/store');
const sync = require('../electron/sync');
const render = require('../electron/render');
const exporter = require('../electron/exporter');

const SITE = 'I:\\nginx-1.30.4\\html';
const site = path.join(TMP, 'site');
fs.mkdirSync(site, { recursive: true });
for (const f of ['style.css', 'script.js', 'log.html', 'index.html']) {
  const src = path.join(SITE, f);
  if (fs.existsSync(src)) fs.copyFileSync(src, path.join(site, f));
}

/** 去掉内嵌 JSON（它故意保留了回收站条目），只看真正渲染出来的页面 */
function visible(html) {
  return html.replace(/<script id="add-log-data"[\s\S]*?<\/script>/, '');
}

const results = [];
const check = (name, cond, extra) => results.push({ name, ok: !!cond, extra: extra === undefined ? '' : String(extra) });

/* 1. 首次接管：从手写 log.html 导入 */
const boot = sync.bootstrapStore(site);
check('bootstrap 有数据源', !!boot.source, boot.source);
check('导入旧条目', boot.store.entries.length >= 1, `${boot.store.entries.length} 条`);
check('导入标题正确', boot.store.entries[0].title === '迎新宣传准备', boot.store.entries[0].title);

/* 2. 写入 */
const first = sync.writeSite(boot.store, { dir: site, git: { commit: false } });
check('写入成功', first.ok, first.errors.join(';'));
check('生成 log.css', fs.existsSync(path.join(site, 'log.css')));
check('生成 favicon', fs.existsSync(path.join(site, 'log-icon.png')));
const html1 = fs.readFileSync(path.join(site, 'log.html'), 'utf8');
check('带生成标记', html1.includes(render.MARK));
check('旧条目仍在页面上', html1.includes('迎新宣传准备'));
check('引用 favicon', html1.includes('log-icon.png'));

/* 3. 成员 */
const m1 = store.upsertMember(site, { name: '测试甲', note: '2024 级' });
const m2 = store.upsertMember(site, { name: '测试乙' });
const dup = store.upsertMember(site, { name: '测试甲' });
check('新增成员', !!m1.member.id && !!m2.member.id);
check('同名成员被拦截', dup.duplicated === true);

/* 4. 新增带标签、违纪、附件的日志 */
const added = store.upsertEntry(site, {
  kind: 'event',
  date: '2026-12-14',
  timeMode: 'range',
  start: '16:40',
  end: '18:30',
  title: '冒烟测试事件',
  content: '第一行\n第二行',
  status: '进行中',
  tags: ['测试', '自动化'],
  attachments: [{ file: 'images/log/lg-test/1.jpg', name: '现场.jpg', w: 800, h: 600, size: 1234 }],
  violations: [
    { memberId: m1.member.id, member: '测试甲', level: '轻微', action: '口头警告', note: '备注' },
    { member: '', level: '一般', action: '', note: '' }
  ]
});
check('新增返回 id', !!added.entry.id);
check('空违纪行被丢弃', added.entry.violations.length === 1);
check('标签已保存', added.entry.tags.length === 2);
check('附件已保存', added.entry.attachments.length === 1);

/* 5. 再写一次，检查渲染 */
sync.writeSite(store.loadStore(site), { dir: site, git: { commit: false } });
const html2 = fs.readFileSync(path.join(site, 'log.html'), 'utf8');
check('页面含新条目', html2.includes('冒烟测试事件'));
check('时间区间渲染', html2.includes('16:40') && html2.includes('18:30'));
check('时长计算', html2.includes('1 小时 50 分'));
check('违纪汇总出现', html2.includes('违纪汇总'));
check('汇总里含成员', html2.includes('测试甲'));
check('换行转 <br>', html2.includes('第一行<br>第二行'));
check('标签渲染', html2.includes('#测试'));
check('附件相册渲染', html2.includes('class="log-shot"'));
check('附件路径正确', html2.includes('images/log/lg-test/1.jpg'));

/* 6. 改名同步 */
store.upsertMember(site, { id: m1.member.id, name: '测试甲改', note: '' });
const renamed = store.loadStore(site).entries.find(e => e.id === added.entry.id);
check('改名同步到历史记录', renamed.violations[0].member === '测试甲改', renamed.violations[0].member);

/* 6.5 违纪汇总 */
const summary = store.violationSummary(store.loadStore(site).entries);
check('违纪汇总按人聚合', summary.rows.length >= 1 && summary.total >= 1, `${summary.rows.length} 人 / ${summary.total} 条`);

/* 7. 内嵌数据可还原 */
const recovered = sync.readEmbeddedStore(site);
check('内嵌数据可解析', !!recovered && recovered.entries.length >= 2);
check('内嵌成员可解析', !!recovered && recovered.members.length >= 2);

/* 8. 软删除 / 恢复 / 彻底删除 */
const del = store.deleteEntry(site, added.entry.id);
check('软删除成功', del.removed === 1);
check('回收站里有记录', store.trashedEntries(store.loadStore(site).entries).length === 1);
sync.writeSite(store.loadStore(site), { dir: site, git: { commit: false } });
const html3 = fs.readFileSync(path.join(site, 'log.html'), 'utf8');
check('回收站条目不进页面', !visible(html3).includes('冒烟测试事件'));
check('内嵌数据仍保留回收站条目', html3.includes('冒烟测试事件'));

store.restoreEntry(site, added.entry.id);
sync.writeSite(store.loadStore(site), { dir: site, git: { commit: false } });
const html4 = fs.readFileSync(path.join(site, 'log.html'), 'utf8');
check('恢复后回到页面', visible(html4).includes('冒烟测试事件'));

const purge = store.purgeEntry(site, added.entry.id);
check('彻底删除', purge.purged === 1);
check('彻底删除返回附件清单', purge.files.length === 1, purge.files[0]);

/* 9. 跨年份分组与导航 */
store.upsertEntry(site, {
  kind: 'event',
  date: '2025-05-01',
  timeMode: 'allday',
  title: '去年的活动'
});
sync.writeSite(store.loadStore(site), { dir: site, git: { commit: false } });
const html5 = fs.readFileSync(path.join(site, 'log.html'), 'utf8');
check('出现年份锚点', html5.includes('id="year-2026"') && html5.includes('id="year-2025"'));
check('出现年份导航', html5.includes('class="log-years"'));
check('出现趋势图', html5.includes('class="log-trend"'));

/* 10. 导出 */
const data = store.loadStore(site);
const md = exporter.build('markdown', data);
const csv = exporter.build('csv', data);
const json = exporter.build('json', data);
check('Markdown 含标题', md.includes('# 社团日志'));
check('Markdown 含月份分组', /## \d{4} 年 \d{1,2} 月/.test(md));
check('CSV 含表头', csv.startsWith('\ufeff"日期"'));
check('JSON 可解析', (() => {
  try {
    return JSON.parse(json).entries.length > 0;
  } catch (_) {
    return false;
  }
})());

/* 11. 统计 */
const months = store.monthlyCounts(store.loadStore(site).entries, 12);
check('月度统计 12 个月', months.length === 12);
/* 12. 转义 */
store.upsertEntry(site, {
  kind: 'event',
  date: '2026-12-15',
  title: '<img src=x onerror=alert(1)>',
  content: '</script><b>x</b>'
});
sync.writeSite(store.loadStore(site), { dir: site, git: { commit: false } });
const html6 = fs.readFileSync(path.join(site, 'log.html'), 'utf8');
check('标题被转义', html6.includes('&lt;img src=x onerror=alert(1)&gt;'));
check('脚本闭合被转义', !visible(html6).includes('<b>x</b>'));

const failed = results.filter(r => !r.ok);
for (const r of results) {
  console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.extra ? '  → ' + r.extra : ''}`);
}
console.log(`\n${results.length - failed.length}/${results.length} 通过 · 临时目录 ${TMP}`);
process.exit(failed.length ? 1 : 0);
