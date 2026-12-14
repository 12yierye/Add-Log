'use strict';

/**
 * log.html / log.css 生成器。
 *
 * 页面是「静态生成」的：不依赖前端 JS 拉数据，浏览器禁用脚本、直接双击打开、
 * 或者 nginx 静态托管都能正常显示。生成的同时会把整份数据以 JSON 内嵌在页面里，
 * 这样即使 data/logs.json 丢了，也能从 log.html 反向恢复。
 */

const { STATUS_TONES, sortEntries } = require('./store');

const MARK = '<!-- ADD-LOG:GENERATED -->';

function esc(text) {
  return String(text === null || text === undefined ? '' : text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** 正文里的换行保留成 <br>，空行额外拉一段间距 */
function paragraphs(text) {
  const t = String(text || '').trim();
  if (!t) return '';
  return esc(t).replace(/\n{2,}/g, '<br><br>').replace(/\n/g, '<br>');
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function minutesOf(hhmm) {
  if (!hhmm) return null;
  const [h, m] = hhmm.split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return null;
  return h * 60 + m;
}

function humanDuration(start, end) {
  const a = minutesOf(start);
  const b = minutesOf(end);
  if (a === null || b === null) return '';
  let diff = b - a;
  if (diff <= 0) return '';
  const h = Math.floor(diff / 60);
  const m = diff % 60;
  if (h && m) return `${h} 小时 ${m} 分`;
  if (h) return `${h} 小时`;
  return `${m} 分钟`;
}

function monthLabel(dateStr) {
  const [y, m] = dateStr.split('-');
  return `${y} 年 ${Number(m)} 月`;
}

function weekday(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  if (Number.isNaN(date.getTime())) return '';
  return '日一二三四五六'[date.getDay()];
}

function shortDate(dateStr) {
  const [, m, d] = dateStr.split('-');
  return `${Number(m)} 月 ${Number(d)} 日`;
}

function localStamp(iso) {
  const d = iso ? new Date(iso) : new Date();
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function timeBadge(entry) {
  if (entry.timeMode === 'allday' || !entry.start) return '';
  if (entry.timeMode === 'range' && entry.end && entry.end !== entry.start) {
    return `<span class="log-time">${esc(entry.start)} <span class="log-time-sep">–</span> ${esc(entry.end)}</span>`;
  }
  return `<span class="log-time">${esc(entry.start)}</span>`;
}

function severityClass(level) {
  if (level === '轻微') return 'sev-low';
  if (level === '严重') return 'sev-high';
  return 'sev-mid';
}

function renderViolationsInline(list) {
  if (!list || !list.length) return '';
  const rows = list
    .map(v => {
      const parts = [];
      if (v.member) parts.push(`<span class="vio-member">${esc(v.member)}</span>`);
      else parts.push('<span class="vio-member vio-member-anon">未记名</span>');
      parts.push(`<span class="sev ${severityClass(v.level)}">${esc(v.level)}</span>`);
      if (v.action) parts.push(`<span class="vio-action">${esc(v.action)}</span>`);
      const note = v.note ? `<div class="vio-note">${paragraphs(v.note)}</div>` : '';
      return `<div class="log-vio-item"><div class="log-vio-line">${parts.join('')}</div>${note}</div>`;
    })
    .join('\n          ');
  return `<div class="log-vio">
          <div class="log-vio-head">违纪记录<span class="log-vio-count">${list.length}</span></div>
          ${rows}
        </div>`;
}

function renderEntry(entry) {
  const kindClass = entry.kind === 'violation' ? 'kind-violation' : entry.kind === 'custom' ? 'kind-custom' : 'kind-event';
  const tone = STATUS_TONES[entry.status] || 'gray';
  const statusTag = entry.status ? `<span class="tag ${tone}">${esc(entry.status)}</span>` : '';
  const dur = entry.timeMode === 'range' ? humanDuration(entry.start, entry.end) : '';
  const durBadge = dur ? `<span class="log-dur">${esc(dur)}</span>` : '';
  const title = entry.title ? `<div class="log-title">${esc(entry.title)}</div>` : '';
  const content = entry.content ? `<div class="log-content">${paragraphs(entry.content)}</div>` : '';
  const vio = renderViolationsInline(entry.violations);
  const wd = weekday(entry.date);

  return `      <div class="log-item ${kindClass}" data-id="${esc(entry.id)}">
        <div class="log-top">
          <span class="log-date">${esc(entry.date)}<span class="log-week">周${esc(wd)}</span></span>
          ${timeBadge(entry)}${durBadge}${statusTag}
        </div>
        ${title}
        ${content}
        ${vio}
      </div>`;
}

function renderTimeline(entries) {
  if (!entries.length) {
    return `      <div class="log-empty">
        <div class="log-empty-title">还没有日志</div>
        <div class="log-empty-sub">打开 Add-Log 记下第一条吧</div>
      </div>`;
  }
  const sorted = sortEntries(entries);
  const chunks = [];
  let lastMonth = '';
  for (const entry of sorted) {
    const month = monthLabel(entry.date);
    if (month !== lastMonth) {
      chunks.push(`      <div class="log-month"><span>${esc(month)}</span></div>`);
      lastMonth = month;
    }
    chunks.push(renderEntry(entry));
  }
  return chunks.join('\n');
}

function buildViolationSummary(entries) {
  const all = [];
  for (const entry of entries) {
    for (const v of entry.violations || []) {
      all.push({ ...v, date: entry.date, entryId: entry.id });
    }
  }
  if (!all.length) return { html: '', count: 0, people: 0 };

  const map = new Map();
  for (const v of all) {
    const name = v.member || '未记名';
    if (!map.has(name)) map.set(name, { name, count: 0, levels: { 轻微: 0, 一般: 0, 严重: 0 }, last: '' });
    const row = map.get(name);
    row.count += 1;
    row.levels[v.level] = (row.levels[v.level] || 0) + 1;
    if (v.date > row.last) row.last = v.date;
  }

  const rows = Array.from(map.values()).sort((a, b) => {
    if (b.count !== a.count) return b.count - a.count;
    return a.name.localeCompare(b.name, 'zh-Hans-CN');
  });

  const items = rows
    .map(r => {
      const levelChips = ['严重', '一般', '轻微']
        .filter(l => r.levels[l] > 0)
        .map(l => `<span class="sev ${severityClass(l)}">${l} ${r.levels[l]}</span>`)
        .join('');
      return `        <div class="vio-person">
          <span class="vio-person-name">${esc(r.name)}</span>
          <span class="vio-person-count">${r.count} 次</span>
          <span class="vio-person-levels">${levelChips}</span>
          <span class="vio-person-last">最近 ${esc(shortDate(r.last))}</span>
        </div>`;
    })
    .join('\n');

  const html = `    <section class="vio-summary">
      <div class="vio-summary-head">
        <h3>违纪汇总</h3>
        <span class="vio-summary-total">共 ${all.length} 条 · 涉及 ${rows.length} 人</span>
      </div>
      <div class="vio-summary-list">
${items}
      </div>
    </section>
`;
  return { html, count: all.length, people: rows.length };
}

function renderLogHtml(store, options = {}) {
  const entries = Array.isArray(store.entries) ? store.entries : [];
  const summary = buildViolationSummary(entries);
  const latest = entries.reduce((acc, e) => (e.updatedAt && e.updatedAt > acc ? e.updatedAt : acc), '');
  const statEntries = entries.length;
  const payload = {
    schema: store.schema || 1,
    updatedAt: store.updatedAt || new Date().toISOString(),
    entries
  };
  const json = JSON.stringify(payload).replace(/</g, '\\u003c').replace(/\u2028|\u2029/g, '');

  const overview = `    <div class="log-overview">
      <div class="log-stat"><span class="log-stat-num">${statEntries}</span><span class="log-stat-label">条记录</span></div>
      <div class="log-stat"><span class="log-stat-num">${summary.count}</span><span class="log-stat-label">条违纪</span></div>
      <div class="log-stat log-stat-wide"><span class="log-stat-num">${esc(localStamp(options.now || latest) || localStamp(new Date().toISOString()))}</span><span class="log-stat-label">最近更新</span></div>
    </div>

`;

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>社团日志</title>
    <link rel="stylesheet" href="style.css">
    <link rel="stylesheet" href="log.css">
    <meta name="generator" content="Add-Log">
</head>
<body class="page-log page-top">
    ${MARK}
    <div class="container">
        <span class="back-btn" data-url="index.html">< 返回主页</span>
        <h2>社团日志</h2>
        <p class="subtitle">记录我们的每一个足迹</p>

${overview}${summary.html}    <div class="timeline">
${renderTimeline(entries)}
    </div>

        <div class="addlog-foot">
            本页由 Add-Log 生成与维护 · 数据更新于 ${esc(localStamp(payload.updatedAt))}
        </div>
    </div>

    <script src="script.js"></script>
    <!-- 以下为 Add-Log 的原始数据，供程序读取与恢复，请勿手动修改 -->
    <script id="add-log-data" type="application/json">${json}</script>
</body>
</html>
`;
}

function buildLogCss() {
  return `/* 由 Add-Log 生成，社团日志页专用样式。重新生成会覆盖本文件，请勿手动修改。 */

/* ---------- 概览条 ---------- */
.page-log .log-overview {
    display: flex;
    gap: 10px;
    margin-bottom: 22px;
    padding: 14px 16px;
    background: #f7f9fc;
    border: 1px solid #e8ecf3;
    border-radius: 10px;
}

.page-log .log-stat {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
}

.page-log .log-stat-wide {
    flex: 1.6;
}

.page-log .log-stat-num {
    font-size: 18px;
    font-weight: 700;
    color: #1a73e8;
    line-height: 1.3;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.page-log .log-stat-wide .log-stat-num {
    font-size: 14px;
    font-weight: 600;
    color: #3c4043;
    padding-top: 3px;
    font-variant-numeric: tabular-nums;
}

.page-log .log-stat-label {
    font-size: 12px;
    color: #9aa0a6;
}

/* ---------- 违纪汇总 ---------- */
.page-log .vio-summary {
    margin-bottom: 24px;
    padding: 16px 18px;
    background: #fef7f6;
    border: 1px solid #f7dcd8;
    border-radius: 10px;
}

.page-log .vio-summary-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 12px;
    margin-bottom: 12px;
}

.page-log .vio-summary-head h3 {
    font-size: 14px;
    font-weight: 700;
    color: #c5221f;
    letter-spacing: 0.5px;
}

.page-log .vio-summary-total {
    font-size: 12px;
    color: #b3766f;
}

.page-log .vio-summary-list {
    display: flex;
    flex-direction: column;
    gap: 8px;
}

.page-log .vio-person {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 8px 12px;
    background: #fff;
    border-radius: 8px;
    font-size: 13px;
    box-shadow: 0 1px 2px rgba(198, 40, 40, 0.06);
}

.page-log .vio-person-name {
    font-weight: 600;
    color: #3c4043;
    min-width: 60px;
}

.page-log .vio-person-count {
    color: #c5221f;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
}

.page-log .vio-person-levels {
    display: flex;
    gap: 4px;
    flex-wrap: wrap;
}

.page-log .vio-person-last {
    margin-left: auto;
    font-size: 12px;
    color: #9aa0a6;
    white-space: nowrap;
}

/* ---------- 月份分组 ---------- */
.page-log .log-month {
    position: relative;
    margin: 10px 0 14px -24px;
    line-height: 1;
}

.page-log .log-month span {
    display: inline-block;
    padding: 4px 12px;
    background: #eef2f8;
    border-radius: 20px;
    font-size: 12px;
    font-weight: 600;
    color: #5b6b82;
    letter-spacing: 0.5px;
}

/* ---------- 日志卡片 ---------- */
.page-log .log-item {
    padding: 16px 20px;
    margin-bottom: 14px;
    background: #fff;
    border: 1px solid #e8ecf3;
    border-left: 3px solid #1a73e8;
    border-radius: 10px;
    box-shadow: 0 1px 2px rgba(16, 24, 40, 0.04);
    transition: box-shadow 0.2s, border-color 0.2s;
}

.page-log .log-item:hover {
    background: #fff;
    transform: none;
    box-shadow: 0 6px 18px rgba(16, 24, 40, 0.08);
}

.page-log .log-item.kind-custom {
    border-left-color: #9aa0a6;
}

.page-log .log-item.kind-violation {
    border-left-color: #c5221f;
    background: #fffdfd;
}

.page-log .log-item.kind-custom::before {
    background: #9aa0a6;
}

.page-log .log-item.kind-violation::before {
    background: #c5221f;
}

.page-log .log-item::before {
    top: 24px;
}

.page-log .log-top {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
    margin-bottom: 8px;
}

.page-log .log-date {
    font-size: 13px;
    font-weight: 700;
    color: #1a73e8;
    margin-bottom: 0;
    font-variant-numeric: tabular-nums;
}

.page-log .log-week {
    margin-left: 6px;
    font-weight: 400;
    color: #9aa0a6;
}

.page-log .log-time {
    padding: 2px 9px;
    background: #eef4fe;
    border-radius: 6px;
    font-size: 12px;
    color: #1967d2;
    font-variant-numeric: tabular-nums;
}

.page-log .log-time-sep {
    color: #8ab4f8;
    padding: 0 1px;
}

.page-log .log-dur {
    font-size: 12px;
    color: #9aa0a6;
}

.page-log .log-item .tag {
    margin-top: 0;
    margin-left: auto;
    margin-right: 0;
}

.page-log .log-title {
    font-size: 16px;
    font-weight: 600;
    color: #202124;
    margin-bottom: 6px;
    line-height: 1.45;
}

.page-log .log-content {
    font-size: 14px;
    color: #5f6368;
    line-height: 1.7;
    word-break: break-word;
}

/* ---------- 卡片内的违纪记录 ---------- */
.page-log .log-vio {
    margin-top: 12px;
    padding: 10px 14px;
    background: #fef7f6;
    border-radius: 8px;
    border: 1px dashed #f0cec9;
}

.page-log .log-vio-head {
    font-size: 12px;
    font-weight: 700;
    color: #c5221f;
    margin-bottom: 8px;
    letter-spacing: 0.5px;
}

.page-log .log-vio-count {
    display: inline-block;
    margin-left: 6px;
    padding: 0 6px;
    background: #c5221f;
    color: #fff;
    border-radius: 10px;
    font-size: 11px;
    line-height: 16px;
}

.page-log .log-vio-item {
    padding: 6px 0;
    border-top: 1px solid rgba(197, 34, 31, 0.1);
}

.page-log .log-vio-item:first-of-type {
    border-top: none;
    padding-top: 0;
}

.page-log .log-vio-line {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
    font-size: 13px;
}

.page-log .vio-member {
    font-weight: 600;
    color: #3c4043;
}

.page-log .vio-member-anon {
    color: #9aa0a6;
    font-weight: 400;
    font-style: italic;
}

.page-log .vio-action {
    color: #7a4a45;
    font-size: 12px;
    padding: 1px 8px;
    background: #fff;
    border: 1px solid #f0cec9;
    border-radius: 20px;
}

.page-log .vio-note {
    margin-top: 4px;
    font-size: 12px;
    color: #8b6b66;
    line-height: 1.6;
    word-break: break-word;
}

/* ---------- 等级标记 ---------- */
.page-log .sev {
    display: inline-block;
    padding: 1px 8px;
    border-radius: 20px;
    font-size: 11px;
    font-weight: 600;
    line-height: 16px;
    white-space: nowrap;
}

.page-log .sev-low {
    background: #fff4e0;
    color: #b26a00;
}

.page-log .sev-mid {
    background: #fdecea;
    color: #d93025;
}

.page-log .sev-high {
    background: #c5221f;
    color: #fff;
}

/* ---------- 空状态与页脚 ---------- */
.page-log .log-empty {
    padding: 48px 20px;
    text-align: center;
    background: #f7f9fc;
    border: 1px dashed #dfe4ec;
    border-radius: 10px;
}

.page-log .log-empty-title {
    font-size: 15px;
    color: #5f6368;
    margin-bottom: 6px;
}

.page-log .log-empty-sub {
    font-size: 13px;
    color: #9aa0a6;
}

.page-log .addlog-foot {
    margin-top: 26px;
    padding-top: 16px;
    border-top: 1px dashed #e0e0e0;
    text-align: center;
    font-size: 12px;
    color: #b0b4b9;
}

@media (max-width: 640px) {
    .page-log .log-overview {
        flex-wrap: wrap;
    }

    .page-log .log-stat {
        flex: 1 1 40%;
    }

    .page-log .vio-person {
        flex-wrap: wrap;
    }

    .page-log .vio-person-last {
        margin-left: 0;
        width: 100%;
    }
}
`;
}

module.exports = {
  MARK,
  esc,
  renderLogHtml,
  buildLogCss,
  humanDuration,
  localStamp
};
