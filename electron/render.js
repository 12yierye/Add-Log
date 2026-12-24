'use strict';

/**
 * log.html / log.css 生成器。
 *
 * 页面是「静态生成」的：不依赖前端 JS 拉数据，浏览器禁用脚本、直接双击打开、
 * 或者 nginx 静态托管都能正常显示。生成的同时会把整份数据以 JSON 内嵌在页面里，
 * 这样即使数据文件丢了，也能从 log.html 反向恢复。
 */

const {
  STATUS_TONES,
  sortEntries,
  sortViolations,
  activeEntries,
  activeViolations,
  monthlyCounts,
  violationSummary
} = require('./store');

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
  const diff = b - a;
  if (diff <= 0) return '';
  const h = Math.floor(diff / 60);
  const m = diff % 60;
  if (h && m) return `${h} 小时 ${m} 分`;
  if (h) return `${h} 小时`;
  return `${m} 分钟`;
}

function monthLabel(dateStr) {
  const [, m] = dateStr.split('-');
  // 年份已经单独成组，这里只写月份，避免「2026 年」重复两遍
  return `${Number(m)} 月`;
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

function renderGallery(list) {
  if (!list || !list.length) return '';
  const shown = list.slice(0, 6);
  const shots = shown
    .map(
      a => `        <a class="log-shot" href="${esc(a.file)}" target="_blank" rel="noopener">
          <img src="${esc(a.file)}" alt="${esc(a.name)}" loading="lazy">
        </a>`
    )
    .join('\n');
  const more = list.length > shown.length ? `\n        <span class="log-shot-more">+${list.length - shown.length}</span>` : '';
  return `<div class="log-gallery">
${shots}${more}
      </div>`;
}

function renderTags(tags) {
  if (!tags || !tags.length) return '';
  return `<div class="log-tags">${tags.map(t => `<span class="log-tag">#${esc(t)}</span>`).join('')}</div>`;
}

function renderEntry(entry) {
  const kindClass =
    entry.kind === 'violation' ? 'kind-violation' : entry.kind === 'custom' ? 'kind-custom' : 'kind-event';
  const tone = STATUS_TONES[entry.status] || 'gray';
  const statusTag = entry.status ? `<span class="tag ${tone}">${esc(entry.status)}</span>` : '';
  const dur = entry.timeMode === 'range' ? humanDuration(entry.start, entry.end) : '';
  const durBadge = dur ? `<span class="log-dur">${esc(dur)}</span>` : '';
  const title = entry.title ? `<div class="log-title">${esc(entry.title)}</div>` : '';
  const content = entry.content ? `<div class="log-content">${paragraphs(entry.content)}</div>` : '';
  const gallery = renderGallery(entry.attachments);
  const tags = renderTags(entry.tags);
  const author = `<span class="log-author">作者 · ${esc(entry.author || '未标注')}</span>`;
  const wd = weekday(entry.date);

  return `      <div class="log-item ${kindClass}" data-id="${esc(entry.id)}">
        <div class="log-top">
          <span class="log-date">${esc(entry.date)}<span class="log-week">周${esc(wd)}</span></span>
          ${timeBadge(entry)}${durBadge}${statusTag}${author}
        </div>
        ${title}
        ${content}
        ${tags}
        ${gallery}
      </div>`;
}

function timeBadgePlain(record) {
  if (!record.start) return '';
  return `<span class="log-time">${esc(record.start)}</span>`;
}

function renderViolationCard(v) {
  const wd = weekday(v.date);
  const member = v.member
    ? `<span class="vio-member">${esc(v.member)}</span>`
    : '<span class="vio-member vio-member-anon">未记名</span>';
  const action = v.action ? `<span class="vio-action">${esc(v.action)}</span>` : '';
  const note = v.note ? `<div class="vio-note">${paragraphs(v.note)}</div>` : '';
  return `      <article class="vio-card" data-id="${esc(v.id)}">
        <div class="vio-card-top">
          <span class="log-date">${esc(v.date)}<span class="log-week">周${esc(wd)}</span></span>
          ${timeBadgePlain(v)}
          <span class="sev ${severityClass(v.level)}">${esc(v.level)}</span>
          <span class="log-author">记录人 · ${esc(v.author || '未标注')}</span>
        </div>
        <div class="vio-card-line">${member}${action}</div>
        ${note}
      </article>`;
}

function renderViolationSection(violations) {
  if (!violations.length) return '';
  const sorted = sortViolations(violations);
  return `    <section class="vio-records" id="violation-records">
      <div class="vio-records-head"><h3>违纪记录</h3><span>共 ${sorted.length} 条</span></div>
      <div class="vio-records-list">
${sorted.map(renderViolationCard).join('\n')}
      </div>
    </section>
`;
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
  let lastYear = '';
  for (const entry of sorted) {
    const year = entry.date.slice(0, 4);
    if (year !== lastYear) {
      chunks.push(`      <div class="log-year" id="year-${esc(year)}"><span>${esc(year)}</span></div>`);
      lastYear = year;
      lastMonth = '';
    }
    const month = monthLabel(entry.date);
    if (month !== lastMonth) {
      chunks.push(`      <div class="log-month"><span>${esc(month)}</span></div>`);
      lastMonth = month;
    }
    chunks.push(renderEntry(entry));
  }
  return chunks.join('\n');
}

function renderYearNav(entries) {
  const years = Array.from(new Set(entries.map(e => e.date.slice(0, 4)))).sort((a, b) => (a < b ? 1 : -1));
  if (years.length < 2) return '';
  const links = years
    .map((y, i) => `<a class="log-year-link${i === 0 ? ' is-active' : ''}" href="#year-${esc(y)}">${esc(y)}</a>`)
    .join('');
  return `    <nav class="log-years">${links}</nav>\n`;
}

function buildViolationSummary(summary) {
  if (!summary.total) return '';
  const items = summary.rows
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

  return `    <section class="vio-summary">
      <div class="vio-summary-head">
        <h3>违纪汇总</h3>
        <span class="vio-summary-total">共 ${summary.total} 条 · 涉及 ${summary.rows.length} 人</span>
      </div>
      <div class="vio-summary-list">
${items}
      </div>
    </section>
`;
}

/** 近 6 个月记录数的小柱状图，纯内联 SVG，不依赖脚本 */
function renderTrend(entries) {
  const data = monthlyCounts(entries, 6);
  if (!entries.length) return '';
  const max = Math.max(1, ...data.map(d => d.count));
  const width = 420;
  const height = 96;
  const gap = 14;
  const slot = (width - gap * (data.length - 1)) / data.length;
  // 柱子别做得像色块：最宽 40，整组居中
  const barWidth = Math.min(40, slot);
  const offset = (width - (barWidth * data.length + gap * (data.length - 1))) / 2;
  const baseY = height - 18;

  const bars = data
    .map((d, i) => {
      const h = d.count ? Math.max(4, Math.round((d.count / max) * 62)) : 2;
      const x = offset + i * (barWidth + gap);
      const y = baseY - h;
      const fill = d.count ? '#1a73e8' : '#e3e8f0';
      const label = `<text x="${(x + barWidth / 2).toFixed(1)}" y="${baseY + 14}" text-anchor="middle" font-size="11" fill="#9aa0a6">${d.label}</text>`;
      const count = d.count
        ? `<text x="${(x + barWidth / 2).toFixed(1)}" y="${(y - 5).toFixed(1)}" text-anchor="middle" font-size="10" fill="#5f6368">${d.count}</text>`
        : '';
      return `      <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barWidth.toFixed(1)}" height="${h}" rx="4" fill="${fill}"></rect>
      ${label}
      ${count}`;
    })
    .join('\n');

  return `    <section class="log-trend">
      <div class="log-trend-head"><h3>近 6 个月</h3><span>按月统计的记录数</span></div>
      <svg viewBox="0 0 ${width} ${height}" width="100%" height="${height}" role="img" aria-label="近六个月记录数">
${bars}
      </svg>
    </section>
`;
}

function renderLogHtml(store, options = {}) {
  const all = Array.isArray(store.entries) ? store.entries : [];
  const allViolations = Array.isArray(store.violations) ? store.violations : [];
  const entries = activeEntries(all);
  const violations = activeViolations(allViolations);
  const summary = violationSummary(allViolations);
  // 这次生成的时间：概览、页脚、内嵌数据统一用它
  const generatedAt = options.now || new Date().toISOString();
  const payload = {
    schema: 3,
    updatedAt: generatedAt,
    members: store.members || [],
    entries: all,
    violations: allViolations
  };
  const json = JSON.stringify(payload).replace(/</g, '\\u003c').replace(/\u2028|\u2029/g, '');

  const overview = `    <div class="log-overview">
      <div class="log-stat"><span class="log-stat-num">${entries.length}</span><span class="log-stat-label">条日志</span></div>
      <div class="log-stat"><span class="log-stat-num">${violations.length}</span><span class="log-stat-label">条违纪</span></div>
      <div class="log-stat log-stat-wide"><span class="log-stat-num">${esc(
        localStamp(generatedAt)
      )}</span><span class="log-stat-label">最近更新</span></div>
    </div>

`;

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>社团日志</title>
    <link rel="icon" type="image/png" href="log-icon.png">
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

${overview}${renderTrend(all)}${buildViolationSummary(summary)}${renderYearNav(entries)}    <div class="timeline">
${renderTimeline(entries)}
    </div>

${renderViolationSection(violations)}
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
    margin-bottom: 14px;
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

/* ---------- 趋势图 ---------- */
.page-log .log-trend {
    margin-bottom: 22px;
    padding: 14px 16px 6px;
    background: #fff;
    border: 1px solid #e8ecf3;
    border-radius: 10px;
}

.page-log .log-trend-head {
    display: flex;
    align-items: baseline;
    gap: 10px;
    margin-bottom: 6px;
}

.page-log .log-trend-head h3 {
    font-size: 13px;
    font-weight: 700;
    color: #3c4043;
    letter-spacing: 0.5px;
}

.page-log .log-trend-head span {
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

/* ---------- 年份导航 ---------- */
.page-log .log-years {
    display: flex;
    gap: 8px;
    margin-bottom: 16px;
    flex-wrap: wrap;
}

.page-log .log-year-link {
    padding: 5px 14px;
    border-radius: 20px;
    background: #f1f4f9;
    color: #5b6b82;
    font-size: 12px;
    font-weight: 600;
    text-decoration: none;
    transition: background 0.2s, color 0.2s;
}

.page-log .log-year-link:hover,
.page-log .log-year-link.is-active {
    background: #1a73e8;
    color: #fff;
}

/* ---------- 年份与月份分组 ---------- */
.page-log .log-year {
    position: relative;
    margin: 22px 0 10px -24px;
    line-height: 1;
}

.page-log .log-year:first-child {
    margin-top: 4px;
}

.page-log .log-year span {
    display: inline-block;
    padding: 5px 14px;
    background: #e8f0fe;
    border-radius: 8px;
    font-size: 13px;
    font-weight: 700;
    color: #1a73e8;
    letter-spacing: 1px;
}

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

/* ---------- 标签 ---------- */
.page-log .log-tags {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-top: 10px;
}

.page-log .log-tag {
    padding: 2px 9px;
    background: #f1f4f9;
    border-radius: 20px;
    font-size: 11.5px;
    color: #5b6b82;
}

/* ---------- 附件相册 ---------- */
.page-log .log-gallery {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(110px, 1fr));
    gap: 8px;
    margin-top: 12px;
    align-items: start;
}

.page-log .log-shot {
    position: relative;
    display: block;
    aspect-ratio: 4 / 3;
    border-radius: 8px;
    overflow: hidden;
    background: #eef2f8;
    border: 1px solid #e8ecf3;
}

.page-log .log-shot img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
    transition: transform 0.25s;
}

.page-log .log-shot:hover img {
    transform: scale(1.04);
}

.page-log .log-shot-more {
    display: grid;
    place-items: center;
    aspect-ratio: 4 / 3;
    border-radius: 8px;
    background: #f1f4f9;
    color: #5b6b82;
    font-size: 13px;
    font-weight: 600;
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

/* ---------- 作者与违纪记录（独立于事件日志） ---------- */
.page-log .log-author {
    margin-left: auto;
    font-size: 12px;
    color: #7a7f87;
    white-space: nowrap;
}

.page-log .vio-records {
    margin-top: 28px;
    padding: 16px 18px 6px;
    background: #fef7f6;
    border: 1px solid #f7dcd8;
    border-radius: 10px;
}

.page-log .vio-records-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 12px;
    margin-bottom: 12px;
}

.page-log .vio-records-head h3 {
    font-size: 14px;
    font-weight: 700;
    color: #c5221f;
    letter-spacing: 0.5px;
}

.page-log .vio-records-head span {
    font-size: 12px;
    color: #b3766f;
}

.page-log .vio-records-list {
    display: grid;
    gap: 10px;
}

.page-log .vio-card {
    padding: 12px 14px;
    background: #fff;
    border: 1px solid #f7dcd8;
    border-left: 3px solid #c5221f;
    border-radius: 8px;
}

.page-log .vio-card-top {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
    margin-bottom: 8px;
}

.page-log .vio-card-line {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
    font-size: 13px;
}

.page-log .vio-card .vio-note {
    margin-top: 6px;
    color: #7a5a56;
    font-size: 12.5px;
    line-height: 1.7;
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

    .page-log .log-gallery {
        grid-template-columns: repeat(auto-fill, minmax(90px, 1fr));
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
