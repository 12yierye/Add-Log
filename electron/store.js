'use strict';

/**
 * 日志数据层。
 *
 * 唯一数据源是 data/logs.json，结构：
 * {
 *   schema: 1,
 *   updatedAt: ISO 字符串,
 *   entries: [Entry]
 * }
 *
 * Entry（一条日志）：
 *   id          唯一 id，删除/编辑只认它（不做内容比较）
 *   kind        'event' | 'custom' | 'violation'  决定卡片强调色
 *   date        'YYYY-MM-DD' 记录所属日期，默认今天，可改
 *   timeMode    'point'（一瞬间）| 'range'（区间）| 'allday'（只记日期）
 *   start/end   'HH:MM'，range 时两个都要，point 只取 start
 *   title       事件标题（可为空，违纪记录可以不写标题）
 *   content     补充描述
 *   status      状态文案，空字符串表示不显示
 *   violations  [{ member, level, action, note }]，可以为空数组（违纪记录允许留空）
 *   createdAt / updatedAt
 */

const fs = require('fs');
const path = require('path');
const cfg = require('./config');

const SCHEMA = 1;

const LEVELS = ['轻微', '一般', '严重'];
const STATUS_TONES = {
  进行中: 'orange',
  筹备中: 'blue',
  已完成: 'green',
  待定: 'gray',
  已取消: 'gray'
};

function pad2(n) {
  return String(n).padStart(2, '0');
}

function todayStr(date) {
  const d = date instanceof Date ? date : new Date();
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function nowIso() {
  return new Date().toISOString();
}

function makeId() {
  return 'lg-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6);
}

function isDate(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function isTime(value) {
  return typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

function str(value, max) {
  if (value === null || value === undefined) return '';
  let out = String(value).replace(/\r\n/g, '\n').replace(/\u00a0/g, ' ');
  out = out.trim();
  if (max && out.length > max) out = out.slice(0, max);
  return out;
}

function normalizeViolation(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const member = str(raw.member, 40);
  const level = LEVELS.includes(raw.level) ? raw.level : '一般';
  const action = str(raw.action, 40);
  const note = str(raw.note, 400);
  // 全空的一行不落库，界面上「留空」就是不记录
  if (!member && !action && !note) return null;
  return { member, level, action, note };
}

function normalizeEntry(raw, previous) {
  const base = previous || {};
  const out = {};
  out.id = typeof raw.id === 'string' && raw.id ? raw.id : base.id || makeId();

  const kindIn = raw.kind || base.kind || 'event';
  out.kind = ['event', 'custom', 'violation'].includes(kindIn) ? kindIn : 'event';

  out.date = isDate(raw.date) ? raw.date : isDate(base.date) ? base.date : todayStr();

  const modeIn = raw.timeMode || base.timeMode || 'point';
  out.timeMode = ['point', 'range', 'allday'].includes(modeIn) ? modeIn : 'point';

  const startIn = isTime(raw.start) ? raw.start : isTime(base.start) ? base.start : '';
  const endIn = isTime(raw.end) ? raw.end : isTime(base.end) ? base.end : '';
  if (out.timeMode === 'allday') {
    out.start = '';
    out.end = '';
  } else if (out.timeMode === 'range') {
    out.start = startIn || endIn;
    out.end = endIn || startIn;
    if (out.end < out.start) out.end = out.start; // 跨零点先按同一天处理，避免出现负时长
  } else {
    out.start = startIn;
    out.end = '';
  }

  out.title = str(raw.title !== undefined ? raw.title : base.title, 80);
  out.content = str(raw.content !== undefined ? raw.content : base.content, 2000);
  out.status = str(raw.status !== undefined ? raw.status : base.status, 20);

  const vioRaw = Array.isArray(raw.violations) ? raw.violations : base.violations;
  const list = Array.isArray(vioRaw) ? vioRaw.map(normalizeViolation).filter(Boolean) : [];
  out.violations = list;

  out.createdAt = base.createdAt || str(raw.createdAt, 40) || nowIso();
  out.updatedAt = nowIso();
  return out;
}

function emptyStore() {
  return { schema: SCHEMA, updatedAt: nowIso(), entries: [] };
}

function loadStore() {
  cfg.ensureDataDir();
  const file = cfg.logsPath();
  let raw;
  try {
    raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (_) {
    return emptyStore();
  }
  if (!raw || !Array.isArray(raw.entries)) return emptyStore();
  return {
    schema: SCHEMA,
    updatedAt: str(raw.updatedAt, 40) || nowIso(),
    entries: raw.entries.map(e => normalizeEntry(e, e)).filter(Boolean)
  };
}

function saveStore(store) {
  cfg.ensureDataDir();
  const file = cfg.logsPath();
  // 留一份上一版，手滑删错还能捞回来
  try {
    if (fs.existsSync(file)) fs.copyFileSync(file, path.join(cfg.dataDir(), 'logs.prev.json'));
  } catch (_) {
    /* 备份失败不阻塞主流程 */
  }
  const payload = { schema: SCHEMA, updatedAt: nowIso(), entries: store.entries };
  cfg.atomicWrite(file, JSON.stringify(payload, null, 2));
  return payload;
}

/** 日期倒序，同一天按开始时间倒序，再按创建时间倒序 */
function sortEntries(entries) {
  return entries.slice().sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? 1 : -1;
    const at = a.start || '';
    const bt = b.start || '';
    if (at !== bt) return at < bt ? 1 : -1;
    return (b.createdAt || '') < (a.createdAt || '') ? -1 : 1;
  });
}

function upsertEntry(input) {
  const store = loadStore();
  const existing = input && input.id ? store.entries.find(e => e.id === input.id) : null;
  const entry = normalizeEntry(input || {}, existing);
  if (existing) {
    const index = store.entries.indexOf(existing);
    store.entries[index] = entry;
  } else {
    store.entries.push(entry);
  }
  const payload = saveStore(store);
  return { entry, store: payload };
}

function deleteEntry(id) {
  const store = loadStore();
  const before = store.entries.length;
  store.entries = store.entries.filter(e => e.id !== id);
  if (store.entries.length === before) {
    return { removed: 0, store: { schema: SCHEMA, updatedAt: store.updatedAt, entries: store.entries } };
  }
  const payload = saveStore(store);
  return { removed: before - store.entries.length, store: payload };
}

/**
 * 首次接管时把旧 log.html 里手写的 .log-item 搬进 store，
 * 保证站点上已有的记录不会因为换成生成页而消失。
 */
function importLegacyEntries(html) {
  if (typeof html !== 'string') return [];
  const blocks = html.match(/<div class="log-item"[\s\S]*?<\/div>\s*(?=<div class="log-item"|<\/div>)/g);
  const source = blocks || [];
  const out = [];
  for (const block of source) {
    const date = pick(block, /class="log-date"[^>]*>([\s\S]*?)<\/div>/);
    const title = pick(block, /class="log-title"[^>]*>([\s\S]*?)<\/div>/);
    const content = pick(block, /class="log-content"[^>]*>([\s\S]*?)<\/div>/);
    const tag = pick(block, /class="tag[^"]*"[^>]*>([\s\S]*?)<\/span>/);
    if (!date && !title) continue;
    out.push(
      normalizeEntry({
        kind: 'event',
        date: isDate(date) ? date : todayStr(),
        timeMode: 'allday',
        title,
        content,
        status: tag
      })
    );
  }
  return out;
}

function pick(block, re) {
  const m = block.match(re);
  if (!m) return '';
  return m[1]
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .trim();
}

module.exports = {
  SCHEMA,
  LEVELS,
  STATUS_TONES,
  todayStr,
  nowIso,
  makeId,
  isDate,
  isTime,
  normalizeEntry,
  emptyStore,
  loadStore,
  saveStore,
  sortEntries,
  upsertEntry,
  deleteEntry,
  importLegacyEntries
};
