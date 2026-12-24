'use strict';

/**
 * 数据导出：Markdown / CSV / JSON。
 * 纯字符串生成，文件落盘交给主进程的保存对话框。
 * 事件日志与违纪记录是两类独立数据：Markdown 分段输出，CSV 用「记录类型」区分。
 */

const LEVEL_ORDER = ['严重', '一般', '轻微'];

function weekday(dateStr) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr || '')) return '';
  const [y, m, d] = dateStr.split('-').map(Number);
  return '周' + '日一二三四五六'[new Date(y, m - 1, d).getDay()];
}

function timeText(record) {
  if (record.timeMode === 'allday' || !record.start) return '';
  if (record.timeMode === 'range' && record.end && record.end !== record.start) return `${record.start}–${record.end}`;
  return record.start;
}

function kindLabel(kind) {
  return { event: '事件', custom: '自定义' }[kind] || '事件';
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function stamp() {
  const d = new Date();
  return `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}-${pad2(d.getHours())}${pad2(d.getMinutes())}`;
}

function active(list) {
  return (list || []).filter(item => !item.deletedAt);
}

function byDateDesc(a, b) {
  return (
    String(b.date || '').localeCompare(String(a.date || '')) ||
    String(b.start || '').localeCompare(String(a.start || '')) ||
    String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
  );
}

/** 按日期倒序排列后分月输出事件日志，并单独输出违纪记录 */
function toMarkdown(entries, options = {}) {
  const sorted = active(entries).slice().sort(byDateDesc);
  const violations = active(options.violations).slice().sort(byDateDesc);

  const lines = [];
  const title = options.title || '社团日志';
  lines.push(`# ${title}`);
  lines.push('');
  lines.push(
    `> 导出时间 ${new Date().toLocaleString('zh-CN')} · ${sorted.length} 条日志 · ${violations.length} 条违纪记录`
  );
  lines.push('');
  lines.push('## 事件日志');
  lines.push('');

  if (!sorted.length) {
    lines.push('（暂无事件日志）');
    lines.push('');
  }

  let currentMonth = '';
  for (const entry of sorted) {
    const month = entry.date.slice(0, 7);
    if (month !== currentMonth) {
      currentMonth = month;
      const [y, m] = month.split('-');
      lines.push(`### ${y} 年 ${Number(m)} 月`);
      lines.push('');
    }

    const bits = [`**${entry.date}**`, weekday(entry.date), timeText(entry)];
    const head = bits.filter(Boolean).join(' · ');
    lines.push(`#### ${entry.title || kindLabel(entry.kind)}`);
    lines.push('');
    lines.push(`- ${head}`);
    lines.push(`- 作者：${entry.author || '未标注'}`);
    if (entry.status) lines.push(`- 状态：${entry.status}`);
    if (entry.tags && entry.tags.length) lines.push(`- 标签：${entry.tags.map(t => '`' + t + '`').join(' ')}`);
    lines.push('');

    if (entry.content) {
      for (const para of entry.content.split(/\n{2,}/)) {
        lines.push(para.trim());
        lines.push('');
      }
    }

    if (entry.attachments && entry.attachments.length) {
      lines.push(`附件：${entry.attachments.map(a => `[${a.name}](${a.file})`).join(' · ')}`);
      lines.push('');
    }

    lines.push('---');
    lines.push('');
  }

  lines.push('## 违纪记录');
  lines.push('');
  if (!violations.length) {
    lines.push('（暂无违纪记录）');
    lines.push('');
  } else {
    lines.push('| 日期 | 时间 | 成员 | 等级 | 处理方式 | 说明 | 记录人 |');
    lines.push('| --- | --- | --- | --- | --- | --- | --- |');
    for (const v of violations) {
      lines.push(
        `| ${v.date || ''} | ${v.start || '—'} | ${v.member || '未记名'} | ${v.level} | ${v.action || '—'} | ${(
          v.note || '—'
        ).replace(/\n/g, ' ')} | ${v.author || '未标注'} |`
      );
    }
    lines.push('');
  }

  return lines.join('\n');
}

function csvCell(value) {
  const text = String(value === null || value === undefined ? '' : value).replace(/\r?\n/g, ' / ');
  return '"' + text.replace(/"/g, '""') + '"';
}

function toCsv(entries, violations) {
  const rows = [
    [
      '日期',
      '星期',
      '开始',
      '结束',
      '作者',
      '记录类型',
      '标题',
      '详情',
      '状态',
      '标签',
      '违纪成员',
      '违纪等级',
      '处理方式',
      '情况说明',
      '附件数'
    ]
  ];
  const sorted = active(entries).slice().sort(byDateDesc);
  const sortedViolations = active(violations).slice().sort(byDateDesc);

  for (const entry of sorted) {
    rows.push([
      entry.date,
      weekday(entry.date),
      entry.start || '',
      entry.end || '',
      entry.author || '',
      kindLabel(entry.kind),
      entry.title || '',
      entry.content || '',
      entry.status || '',
      (entry.tags || []).join(' '),
      '',
      '',
      '',
      '',
      (entry.attachments || []).length
    ]);
  }
  for (const v of sortedViolations) {
    rows.push([
      v.date,
      weekday(v.date),
      v.start || '',
      '',
      v.author || '',
      '违纪记录',
      v.member || '未记名',
      v.note || '',
      '',
      '',
      v.member || '',
      v.level || '',
      v.action || '',
      v.note || '',
      0
    ]);
  }
  // BOM 让 Excel 直接认出 UTF-8
  return '\ufeff' + rows.map(r => r.map(csvCell).join(',')).join('\r\n');
}

function toJson(store) {
  return JSON.stringify(
    {
      schema: 3,
      updatedAt: new Date().toISOString(),
      members: store.members || [],
      entries: active(store.entries),
      violations: active(store.violations)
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
  const entries = active(store.entries);
  const violations = active(store.violations);
  if (format === 'csv') return toCsv(entries, violations);
  if (format === 'json') return toJson(store);
  return toMarkdown(entries, Object.assign({}, options, { violations }));
}

module.exports = { build, toMarkdown, toCsv, toJson, suggestedName, LEVEL_ORDER };
