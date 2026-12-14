'use strict';

/**
 * 数据导出：Markdown / CSV / JSON。
 * 纯字符串生成，文件落盘交给主进程的保存对话框。
 */

const LEVEL_ORDER = ['严重', '一般', '轻微'];

function weekday(dateStr) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr || '')) return '';
  const [y, m, d] = dateStr.split('-').map(Number);
  return '周' + '日一二三四五六'[new Date(y, m - 1, d).getDay()];
}

function timeText(entry) {
  if (entry.timeMode === 'allday' || !entry.start) return '';
  if (entry.timeMode === 'range' && entry.end && entry.end !== entry.start) return `${entry.start}–${entry.end}`;
  return entry.start;
}

function kindLabel(kind) {
  return { event: '事件', custom: '自定义', violation: '违纪' }[kind] || '事件';
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function stamp() {
  const d = new Date();
  return `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}-${pad2(d.getHours())}${pad2(d.getMinutes())}`;
}

/** 按日期倒序排列后分月输出 */
function toMarkdown(entries, options = {}) {
  const sorted = entries
    .filter(e => !e.deletedAt)
    .slice()
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : (b.start || '').localeCompare(a.start || '')));

  const lines = [];
  const title = options.title || '社团日志';
  lines.push(`# ${title}`);
  lines.push('');
  lines.push(`> 导出时间 ${new Date().toLocaleString('zh-CN')} · 共 ${sorted.length} 条记录`);
  lines.push('');

  let currentMonth = '';
  for (const entry of sorted) {
    const month = entry.date.slice(0, 7);
    if (month !== currentMonth) {
      currentMonth = month;
      const [y, m] = month.split('-');
      lines.push(`## ${y} 年 ${Number(m)} 月`);
      lines.push('');
    }

    const bits = [`**${entry.date}**`, weekday(entry.date), timeText(entry)];
    const head = bits.filter(Boolean).join(' · ');
    lines.push(`### ${entry.title || kindLabel(entry.kind)}`);
    lines.push('');
    lines.push(`- ${head}`);
    if (entry.status) lines.push(`- 状态：${entry.status}`);
    if (entry.tags && entry.tags.length) lines.push(`- 标签：${entry.tags.map(t => '`' + t + '`').join(' ')}`);
    lines.push('');

    if (entry.content) {
      for (const para of entry.content.split(/\n{2,}/)) {
        lines.push(para.trim());
        lines.push('');
      }
    }

    if (entry.violations && entry.violations.length) {
      lines.push('| 成员 | 等级 | 处理方式 | 说明 |');
      lines.push('| --- | --- | --- | --- |');
      for (const v of entry.violations) {
        lines.push(
          `| ${v.member || '未记名'} | ${v.level} | ${v.action || '—'} | ${(v.note || '—').replace(/\n/g, ' ')} |`
        );
      }
      lines.push('');
    }

    if (entry.attachments && entry.attachments.length) {
      lines.push(`附件：${entry.attachments.map(a => `[${a.name}](${a.file})`).join(' · ')}`);
      lines.push('');
    }

    lines.push('---');
    lines.push('');
  }

  return lines.join('\n');
}

function csvCell(value) {
  const text = String(value === null || value === undefined ? '' : value).replace(/\r?\n/g, ' / ');
  return '"' + text.replace(/"/g, '""') + '"';
}

function toCsv(entries) {
  const rows = [
    ['日期', '星期', '开始', '结束', '类型', '标题', '详情', '状态', '标签', '违纪数', '违纪明细', '附件数']
  ];
  const sorted = entries.filter(e => !e.deletedAt).slice().sort((a, b) => (a.date < b.date ? 1 : -1));
  for (const entry of sorted) {
    rows.push([
      entry.date,
      weekday(entry.date),
      entry.start || '',
      entry.end || '',
      kindLabel(entry.kind),
      entry.title || '',
      entry.content || '',
      entry.status || '',
      (entry.tags || []).join(' '),
      (entry.violations || []).length,
      (entry.violations || [])
        .map(v => `${v.member || '未记名'}/${v.level}${v.action ? '/' + v.action : ''}${v.note ? '/' + v.note : ''}`)
        .join('; '),
      (entry.attachments || []).length
    ]);
  }
  // BOM 让 Excel 直接认出 UTF-8
  return '\ufeff' + rows.map(r => r.map(csvCell).join(',')).join('\r\n');
}

function toJson(store) {
  return JSON.stringify(
    {
      schema: store.schema,
      updatedAt: new Date().toISOString(),
      members: store.members || [],
      entries: (store.entries || []).filter(e => !e.deletedAt)
    },
    null,
    2
  );
}

function suggestedName(format, scope) {
  const ext = format === 'markdown' ? 'md' : format === 'csv' ? 'csv' : 'json';
  return `社团日志-${scope || '全部'}-${stamp()}.${ext}`;
}

function build(format, store, options = {}) {
  const entries = (store.entries || []).filter(e => !e.deletedAt);
  if (format === 'csv') return toCsv(entries);
  if (format === 'json') return toJson(store);
  return toMarkdown(entries, options);
}

module.exports = { build, toMarkdown, toCsv, toJson, suggestedName, LEVEL_ORDER };
