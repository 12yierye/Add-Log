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
for (const f of ['style.css', 'script.js', 'log-icon.png']) {
  const src = path.join(SITE, f);
  if (fs.existsSync(src)) fs.copyFileSync(src, path.join(site, f));
}
// 固定的旧版手写页面，用来验证首次接管导入，不受真实站点当前数据影响
fs.writeFileSync(
  path.join(site, 'log.html'),
  `<!DOCTYPE html><html><body><div class="log-item">
    <span class="log-date">2025-09-01</span>
    <div class="log-title">迎新宣传准备</div>
    <div class="log-content">布置摊位</div>
  </div></body></html>`,
  'utf8'
);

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
const first = sync.writeSite(boot.store, { dir: site });
check('写入成功', first.ok, first.errors.join(';'));
check('生成 log.css', fs.existsSync(path.join(site, 'log.css')));
check('生成 log-data.json', fs.existsSync(path.join(site, 'log-data.json')));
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

/* 4. 新增事件日志：必须手动填写作者，不再携带内嵌违纪 */
let missingAuthor = '';
try {
  store.upsertEntry(site, { kind: 'event', date: '2026-12-14', title: '没有作者' });
} catch (err) {
  missingAuthor = err.message;
}
check('事件缺少作者被拒绝', /作者/.test(missingAuthor), missingAuthor);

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
  author: '作者甲',
  attachments: [{ file: 'images/log/lg-test/1.jpg', name: '现场.jpg', w: 800, h: 600, size: 1234 }]
});
check('新增事件返回 id', !!added.entry.id);
check('事件已保存作者', added.entry.author === '作者甲');
check('事件不再包含 violations 字段', !('violations' in added.entry));
check('标签已保存', added.entry.tags.length === 2);
check('附件已保存', added.entry.attachments.length === 1);

/* 4.5 独立违纪记录：必须填写作者与内容 */
let missingVioAuthor = '';
try {
  store.upsertViolation(site, { date: '2026-12-14', member: '测试甲', level: '轻微' });
} catch (err) {
  missingVioAuthor = err.message;
}
check('违纪缺少作者被拒绝', /作者|记录人/.test(missingVioAuthor), missingVioAuthor);

const vio1 = store.upsertViolation(site, {
  date: '2026-12-14',
  start: '16:10',
  memberId: m1.member.id,
  member: '测试甲',
  level: '轻微',
  action: '口头警告',
  note: '迟到 12 分钟',
  author: '记录人甲'
});
const vio2 = store.upsertViolation(site, {
  date: '2026-12-15',
  member: '测试乙',
  level: '严重',
  action: '书面检讨',
  note: '无故缺席',
  author: '记录人乙'
});
check('违纪记录独立保存', !!vio1.violation.id && !!vio2.violation.id);
check('违纪作者已保存', vio1.violation.author === '记录人甲');
check('事件数组不含违纪', store.loadStore(site).entries.every(e => !e.violations));

/* 5. 再写一次，检查渲染 */
sync.writeSite(store.loadStore(site), { dir: site });
const html2 = fs.readFileSync(path.join(site, 'log.html'), 'utf8');
const dataFile = JSON.parse(fs.readFileSync(path.join(site, 'log-data.json'), 'utf8'));
check('页面含新条目', html2.includes('冒烟测试事件'));
check('页面显示日志作者', html2.includes('作者 · 作者甲'));
check('页面显示独立违纪记录区', html2.includes('id="violation-records"') && html2.includes('记录人 · 记录人甲'));
check('违纪不在事件卡片内重复渲染', !visible(html2).includes('log-vio-item'));
check('时间区间渲染', html2.includes('16:40') && html2.includes('18:30'));
check('时长计算', html2.includes('1 小时 50 分'));
check('违纪汇总出现', html2.includes('违纪汇总'));
check('汇总里含成员', html2.includes('测试甲'));
check('换行转 <br>', html2.includes('第一行<br>第二行'));
check('标签渲染', html2.includes('#测试'));
check('附件相册渲染', html2.includes('class="log-shot"'));
check('附件路径正确', html2.includes('images/log/lg-test/1.jpg'));
check('log-data.json 为 schema 3', dataFile.schema === 3 && Array.isArray(dataFile.violations) && dataFile.violations.length === 2);
check('readDataFile 可解析', !!sync.readDataFile(site) && sync.readDataFile(site).violations.length === 2);

/* 6. 改名同步到独立违纪记录 */
store.upsertMember(site, { id: m1.member.id, name: '测试甲改', note: '' });
const renamed = store.loadStore(site).violations.find(v => v.id === vio1.violation.id);
check('改名同步到违纪记录', renamed.member === '测试甲改', renamed.member);

/* 6.5 违纪汇总 */
const summary = store.violationSummary(store.loadStore(site).violations);
check('违纪汇总按人聚合', summary.rows.length >= 2 && summary.total >= 2, `${summary.rows.length} 人 / ${summary.total} 条`);

/* 7. 内嵌数据与 log-data.json 可还原 */
const recovered = sync.readEmbeddedStore(site);
check('内嵌数据可解析', !!recovered && recovered.entries.length >= 2);
check('内嵌违纪数据可解析', !!recovered && recovered.violations.length === 2);
check('内嵌成员可解析', !!recovered && recovered.members.length >= 2);

/* 7.5 schema 2 数据迁移：内嵌违纪拆成独立记录 */
const legacyStore = store.normalizeStore({
  schema: 2,
  members: [],
  entries: [
    {
      id: 'lg-old',
      kind: 'event',
      date: '2026-01-01',
      title: '旧事件',
      content: '内容',
      violations: [{ member: '旧成员', level: '一般', action: '提醒', note: '旧说明' }]
    }
  ]
});
check('旧 schema 事件与违纪分离', legacyStore.entries.length === 1 && legacyStore.violations.length === 1);
check('旧 schema 迁移保留字段', legacyStore.violations[0].member === '旧成员' && legacyStore.violations[0].date === '2026-01-01');

/* 8. 软删除 / 恢复 / 彻底删除 */
const del = store.deleteEntry(site, added.entry.id);
check('事件软删除成功', del.removed === 1);
const delVio = store.deleteViolation(site, vio2.violation.id);
check('违纪软删除成功', delVio.removed === 1);
check('回收站里有两类记录', store.trashedEntries(store.loadStore(site).entries).length === 1 && store.trashedViolations(store.loadStore(site).violations).length === 1);
sync.writeSite(store.loadStore(site), { dir: site });
const html3 = fs.readFileSync(path.join(site, 'log.html'), 'utf8');
check('回收站事件不进页面', !visible(html3).includes('冒烟测试事件'));
check('内嵌数据仍保留回收站条目', html3.includes('冒烟测试事件'));

store.restoreEntry(site, added.entry.id);
store.restoreViolation(site, vio2.violation.id);
sync.writeSite(store.loadStore(site), { dir: site });
const html4 = fs.readFileSync(path.join(site, 'log.html'), 'utf8');
check('恢复后回到页面', visible(html4).includes('冒烟测试事件'));
check('恢复的违纪回到页面', visible(html4).includes('记录人 · 记录人乙'));

/* 9. 跨年份分组与导航 */
store.upsertEntry(site, {
  kind: 'event',
  date: '2025-05-01',
  timeMode: 'allday',
  title: '去年的活动',
  author: '作者乙'
});
sync.writeSite(store.loadStore(site), { dir: site });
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
check('Markdown 含作者', md.includes('作者：作者甲'));
check('Markdown 含独立违纪段', md.includes('## 违纪记录') && md.includes('记录人甲'));
check('Markdown 含月份分组', /### \d{4} 年 \d{1,2} 月/.test(md));
check('CSV 含表头与作者列', csv.startsWith('\ufeff"日期"') && csv.includes('"作者"'));
const parsedJson = JSON.parse(json);
check('JSON 可解析并含违纪数组', parsedJson.schema === 3 && Array.isArray(parsedJson.violations) && parsedJson.violations.length > 0);

/* 11. 统计 */
const months = store.monthlyCounts(store.loadStore(site).entries, 12);
check('月度统计 12 个月', months.length === 12);

/* 12. 转义 */
store.upsertEntry(site, {
  kind: 'event',
  date: '2026-12-15',
  title: '<img src=x onerror=alert(1)>',
  content: '</script><b>x</b>',
  author: '<b>作者</b>'
});
store.upsertViolation(site, {
  date: '2026-12-15',
  member: '<i>成员</i>',
  level: '轻微',
  note: '<script>alert(1)</script>',
  author: '<b>记录人</b>'
});
sync.writeSite(store.loadStore(site), { dir: site });
const html6 = fs.readFileSync(path.join(site, 'log.html'), 'utf8');
check('标题被转义', html6.includes('&lt;img src=x onerror=alert(1)&gt;'));
check('脚本闭合被转义', !visible(html6).includes('<b>x</b>'));
check('违纪内容被转义', html6.includes('&lt;i&gt;成员&lt;/i&gt;') && !html6.includes('<script>alert(1)</script>'));

/* 13. 彻底删除 */
const purge = store.purgeEntry(site, added.entry.id);
check('彻底删除事件返回附件清单', purge.purged === 1 && purge.files.length === 1, purge.files[0]);
const purgeVio = store.purgeViolation(site, vio1.violation.id);
check('彻底删除违纪记录', purgeVio.purged === 1);

const failed = results.filter(r => !r.ok);
for (const r of results) {
  console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.extra ? '  → ' + r.extra : ''}`);
}
console.log(`\n${results.length - failed.length}/${results.length} 通过 · 临时目录 ${TMP}`);
process.exit(failed.length ? 1 : 0);
