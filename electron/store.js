'use strict';

/**
 * 日志数据层（schema 3）。
 *
 * 每个站点一份数据：data/sites/<目录名>-<hash>/logs.json
 * {
 *   schema: 3,
 *   updatedAt: ISO,
 *   members: [Member],
 *   entries: [Entry],          // 事件日志（event / custom），不含违纪记录
 *   violations: [Violation]    // 独立的违纪记录
 * }
 *
 * Entry（事件日志）：
 *   id / kind('event'|'custom') / date / timeMode('point'|'range'|'allday')
 *   start / end / title / content / status / tags
 *   author                      # 作者，新增/编辑时必须由用户手动填写
 *   attachments [{ file, name, w, h, size }]
 *   createdAt / updatedAt / deletedAt
 *
 * Violation（违纪记录）：
 *   id / date / start(可为空) / memberId / member / level / action / note
 *   author                      # 记录人，新增/编辑时必须由用户手动填写
 *   createdAt / updatedAt / deletedAt
 */

const fs = require('fs');
const path = require('path');
const cfg = require('./config');

const SCHEMA = 3;
const LEVELS = ['轻微', '一般', '严重'];
const STATUS_TONES = {
  进行中: 'orange',
  筹备中: 'gray',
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

function makeId(prefix) {
  return (prefix || 'lg') + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6);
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

/* ---------------- 成员 ---------------- */

function normalizeMember(raw, previous) {
  const base = previous || {};
  const source = raw || {};
  return {
    id: (typeof source.id === 'string' && source.id) || base.id || makeId('mb'),
    name: str(source.name !== undefined ? source.name : base.name, 40),
    note: str(source.note !== undefined ? source.note : base.note, 200),
    active: source.active !== undefined ? !!source.active : base.active !== false,
    createdAt: base.createdAt || str(source.createdAt, 40) || nowIso(),
    updatedAt: base.updatedAt || str(source.updatedAt, 40) || nowIso()
  };
}

/* ---------------- 事件日志 ---------------- */

function normalizeAttachment(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const file = str(raw.file, 300).replace(/\\/g, '/');
  if (!file) return null;
  return {
    file,
    name: str(raw.name, 120) || path.basename(file),
    w: Number(raw.w) || 0,
    h: Number(raw.h) || 0,
    size: Number(raw.size) || 0
  };
}

function normalizeTags(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const item of raw) {
    const tag = str(item, 12);
    if (tag && !out.includes(tag)) out.push(tag);
    if (out.length >= 5) break;
  }
  return out;
}

function normalizeDeletedAt(value) {
  return value && /^\d{4}-\d{2}-\d{2}T/.test(String(value)) ? String(value) : '';
}

function normalizeEntry(raw, previous, members) {
  const base = previous || {};
  const source = raw || {};
  const out = {};
  out.id = typeof source.id === 'string' && source.id ? source.id : base.id || makeId();

  const kindIn = source.kind === undefined ? base.kind || 'event' : source.kind;
  out.kind = kindIn === 'custom' ? 'custom' : 'event';

  out.date = isDate(source.date) ? source.date : isDate(base.date) ? base.date : todayStr();

  const modeIn = source.timeMode || base.timeMode || 'point';
  out.timeMode = ['point', 'range', 'allday'].includes(modeIn) ? modeIn : 'point';

  const startIn = isTime(source.start) ? source.start : isTime(base.start) ? base.start : '';
  const endIn = isTime(source.end) ? source.end : isTime(base.end) ? base.end : '';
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

  out.title = str(source.title !== undefined ? source.title : base.title, 80);
  out.content = str(source.content !== undefined ? source.content : base.content, 4000);
  out.status = str(source.status !== undefined ? source.status : base.status, 20);
  out.tags = normalizeTags(source.tags !== undefined ? source.tags : base.tags);
  out.author = str(source.author !== undefined ? source.author : base.author, 40);

  const attRaw = Array.isArray(source.attachments) ? source.attachments : base.attachments;
  out.attachments = Array.isArray(attRaw) ? attRaw.map(normalizeAttachment).filter(Boolean) : [];

  out.createdAt = base.createdAt || str(source.createdAt, 40) || nowIso();
  out.updatedAt = base.updatedAt || str(source.updatedAt, 40) || nowIso();
  out.deletedAt = normalizeDeletedAt(source.deletedAt !== undefined ? source.deletedAt : base.deletedAt);
  return out;
}

/* ---------------- 违纪记录（独立数据） ---------------- */

function normalizeViolation(raw, previous, members) {
  const base = previous || {};
  const source = raw || {};
  const out = {};
  out.id = typeof source.id === 'string' && source.id ? source.id : base.id || makeId('vio');
  out.date = isDate(source.date) ? source.date : isDate(base.date) ? base.date : todayStr();

  const startIn = isTime(source.start) ? source.start : isTime(base.start) ? base.start : '';
  out.start = startIn;

  out.member = str(source.member !== undefined ? source.member : base.member, 40);
  out.memberId = str(source.memberId !== undefined ? source.memberId : base.memberId, 40);
  if (!out.memberId && out.member) {
    const hit = (members || []).find(m => m.name === out.member);
    if (hit) out.memberId = hit.id;
  }
  if (out.memberId && !out.member) {
    const hit = (members || []).find(m => m.id === out.memberId);
    if (hit) out.member = hit.name;
  }

  const levelIn = source.level !== undefined ? source.level : base.level;
  out.level = LEVELS.includes(levelIn) ? levelIn : '一般';
  out.action = str(source.action !== undefined ? source.action : base.action, 40);
  out.note = str(source.note !== undefined ? source.note : base.note, 400);
  out.author = str(source.author !== undefined ? source.author : base.author, 40);

  out.createdAt = base.createdAt || str(source.createdAt, 40) || nowIso();
  out.updatedAt = base.updatedAt || str(source.updatedAt, 40) || nowIso();
  out.deletedAt = normalizeDeletedAt(source.deletedAt !== undefined ? source.deletedAt : base.deletedAt);
  return out;
}

/** 兼容读取 schema 2（违纪嵌在 entry.violations）并升级为 schema 3 结构 */
function normalizeStore(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const members = Array.isArray(source.members) ? source.members.map(m => normalizeMember(m, m)) : [];
  const entries = [];
  const violations = [];

  const rawEntries = Array.isArray(source.entries) ? source.entries : [];
  for (const item of rawEntries) {
    if (!item || typeof item !== 'object') continue;
    const embedded = Array.isArray(item.violations) ? item.violations : [];

    if (item.kind === 'violation' && !embedded.length) {
      // 旧版「违纪」类型条目：转换成独立违纪记录
      violations.push(
        normalizeViolation(
          {
            id: item.id,
            date: item.date,
            start: item.timeMode === 'allday' ? '' : item.start,
            member: item.title || '',
            level: '一般',
            action: item.status || '',
            note: item.content || '',
            author: item.author || '',
            createdAt: item.createdAt,
            updatedAt: item.updatedAt,
            deletedAt: item.deletedAt
          },
          item,
          members
        )
      );
      continue;
    }

    const clean = Object.assign({}, item);
    delete clean.violations;
    if (clean.kind === 'violation') clean.kind = 'custom';
    entries.push(normalizeEntry(clean, clean, members));

    for (const v of embedded) {
      if (!v || typeof v !== 'object') continue;
      const migrated = normalizeViolation(
        {
          date: item.date,
          start: item.timeMode === 'allday' ? '' : item.start,
          memberId: v.memberId,
          member: v.member,
          level: v.level,
          action: v.action,
          note: v.note,
          author: item.author || '',
          createdAt: item.createdAt,
          updatedAt: item.updatedAt,
          deletedAt: item.deletedAt
        },
        null,
        members
      );
      if (migrated.member || migrated.action || migrated.note) violations.push(migrated);
    }
  }

  const rawViolations = Array.isArray(source.violations) ? source.violations : [];
  for (const v of rawViolations) {
    if (!v || typeof v !== 'object') continue;
    violations.push(normalizeViolation(v, v, members));
  }

  return {
    schema: SCHEMA,
    updatedAt: str(source.updatedAt, 40) || nowIso(),
    members,
    entries,
    violations
  };
}

/* ---------------- 读写 ---------------- */

function storePath(dir) {
  return path.join(cfg.siteDataDir(dir), 'logs.json');
}

function emptyStore() {
  return { schema: SCHEMA, updatedAt: nowIso(), members: [], entries: [], violations: [] };
}

function loadStore(dir) {
  const target = dir || cfg.activeDir();
  let raw;
  try {
    raw = JSON.parse(fs.readFileSync(storePath(target), 'utf8'));
  } catch (_) {
    return emptyStore();
  }
  if (!raw || (!Array.isArray(raw.entries) && !Array.isArray(raw.violations))) return emptyStore();
  return normalizeStore(raw);
}

function saveStore(dir, store) {
  const target = dir || cfg.activeDir();
  const file = storePath(target);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  // 留一份上一版，手滑删错还能捞回来
  try {
    if (fs.existsSync(file)) fs.copyFileSync(file, path.join(path.dirname(file), 'logs.prev.json'));
  } catch (_) {
    /* 备份失败不阻塞主流程 */
  }
  const payload = {
    schema: SCHEMA,
    updatedAt: nowIso(),
    members: (store && store.members) || [],
    entries: (store && store.entries) || [],
    violations: (store && store.violations) || []
  };
  cfg.atomicWrite(file, JSON.stringify(payload, null, 2));
  return payload;
}

/** 1.x 的 data/logs.json 迁移进当前站点的数据目录 */
function migrateLegacy() {
  const legacy = path.join(cfg.dataDir(), 'logs.json');
  if (!fs.existsSync(legacy)) return { migrated: false };

  const target = storePath(cfg.activeDir());
  if (fs.existsSync(target)) {
    const backup = path.join(cfg.dataDir(), 'logs.legacy.json');
    if (!fs.existsSync(backup)) {
      try {
        fs.renameSync(legacy, backup);
      } catch (_) {
        /* 忽略 */
      }
    }
    return { migrated: false, backup };
  }

  try {
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.renameSync(legacy, target);
    const prev = path.join(cfg.dataDir(), 'logs.prev.json');
    if (fs.existsSync(prev)) fs.renameSync(prev, path.join(path.dirname(target), 'logs.prev.json'));
    return { migrated: true, target };
  } catch (err) {
    return { migrated: false, error: err.message };
  }
}

/* ---------------- 排序与查询 ---------------- */

function sortByDateDesc(list, field) {
  return list.slice().sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? 1 : -1;
    const at = (a[field || 'start'] || '');
    const bt = (b[field || 'start'] || '');
    if (at !== bt) return at < bt ? 1 : -1;
    return (b.createdAt || '') < (a.createdAt || '') ? -1 : 1;
  });
}

/** 事件日期倒序，同一天按开始时间倒序，再按创建时间倒序 */
function sortEntries(entries) {
  return sortByDateDesc(entries, 'start');
}

function sortViolations(violations) {
  return sortByDateDesc(violations, 'start');
}

function activeEntries(entries) {
  return (entries || []).filter(e => !e.deletedAt);
}

function trashedEntries(entries) {
  return (entries || []).filter(e => e.deletedAt).sort((a, b) => (a.deletedAt < b.deletedAt ? 1 : -1));
}

function activeViolations(violations) {
  return (violations || []).filter(v => !v.deletedAt);
}

function trashedViolations(violations) {
  return (violations || []).filter(v => v.deletedAt).sort((a, b) => (a.deletedAt < b.deletedAt ? 1 : -1));
}

/* ---------------- 事件日志增删改 ---------------- */

function upsertEntry(dir, input) {
  const store = loadStore(dir);
  const existing = input && input.id ? store.entries.find(e => e.id === input.id) : null;
  const entry = normalizeEntry(input || {}, existing, store.members);
  if (!entry.author) throw new Error('请填写作者姓名');
  entry.updatedAt = nowIso();
  if (existing) {
    store.entries[store.entries.indexOf(existing)] = entry;
  } else {
    store.entries.push(entry);
  }
  const payload = saveStore(dir, store);
  return { entry, store: payload };
}

function deleteEntry(dir, id) {
  const store = loadStore(dir);
  const target = store.entries.find(e => e.id === id);
  if (!target) return { removed: 0, entry: null };
  target.deletedAt = nowIso();
  const payload = saveStore(dir, store);
  return { removed: 1, entry: target, store: payload };
}

function restoreEntry(dir, id) {
  const store = loadStore(dir);
  const target = store.entries.find(e => e.id === id);
  if (!target || !target.deletedAt) return { restored: 0, entry: null };
  target.deletedAt = '';
  const payload = saveStore(dir, store);
  return { restored: 1, entry: target, store: payload };
}

function purgeEntry(dir, id) {
  const store = loadStore(dir);
  const target = store.entries.find(e => e.id === id);
  if (!target) return { purged: 0, files: [] };
  store.entries = store.entries.filter(e => e.id !== id);
  saveStore(dir, store);
  return { purged: 1, files: (target.attachments || []).map(a => a.file) };
}

/* ---------------- 违纪记录增删改 ---------------- */

function upsertViolation(dir, input) {
  const store = loadStore(dir);
  const existing = input && input.id ? store.violations.find(v => v.id === input.id) : null;
  const violation = normalizeViolation(input || {}, existing, store.members);
  if (!violation.author) throw new Error('请填写记录人（作者）');
  if (!violation.member && !violation.action && !violation.note) {
    throw new Error('请填写违纪成员、处理方式或情况说明');
  }
  violation.updatedAt = nowIso();
  if (existing) {
    store.violations[store.violations.indexOf(existing)] = violation;
  } else {
    store.violations.push(violation);
  }
  const payload = saveStore(dir, store);
  return { violation, store: payload };
}

function deleteViolation(dir, id) {
  const store = loadStore(dir);
  const target = store.violations.find(v => v.id === id);
  if (!target) return { removed: 0, violation: null };
  target.deletedAt = nowIso();
  const payload = saveStore(dir, store);
  return { removed: 1, violation: target, store: payload };
}

function restoreViolation(dir, id) {
  const store = loadStore(dir);
  const target = store.violations.find(v => v.id === id);
  if (!target || !target.deletedAt) return { restored: 0, violation: null };
  target.deletedAt = '';
  const payload = saveStore(dir, store);
  return { restored: 1, violation: target, store: payload };
}

function purgeViolation(dir, id) {
  const store = loadStore(dir);
  const target = store.violations.find(v => v.id === id);
  if (!target) return { purged: 0 };
  store.violations = store.violations.filter(v => v.id !== id);
  saveStore(dir, store);
  return { purged: 1 };
}

function emptyTrash(dir) {
  const store = loadStore(dir);
  const doomedEntries = store.entries.filter(e => e.deletedAt);
  const doomedViolations = store.violations.filter(v => v.deletedAt);
  store.entries = store.entries.filter(e => !e.deletedAt);
  store.violations = store.violations.filter(v => !v.deletedAt);
  saveStore(dir, store);
  return {
    purged: doomedEntries.length + doomedViolations.length,
    files: doomedEntries.reduce((acc, e) => acc.concat((e.attachments || []).map(a => a.file)), [])
  };
}

/* ---------------- 成员增删改 ---------------- */

function upsertMember(dir, input) {
  const store = loadStore(dir);
  const existing = input && input.id ? store.members.find(m => m.id === input.id) : null;

  if (!existing && input && input.name) {
    const clash = store.members.find(m => m.name === str(input.name, 40));
    if (clash) return { member: clash, store, duplicated: true };
  }

  const member = normalizeMember(input || {}, existing);
  member.updatedAt = nowIso();
  const oldName = existing ? existing.name : '';

  if (existing) {
    store.members[store.members.indexOf(existing)] = member;
  } else {
    store.members.push(member);
  }

  // 改名时同步已挂在违纪记录上的姓名（按 memberId 精确匹配，不做内容比较）
  if (existing && oldName && oldName !== member.name) {
    for (const v of store.violations) {
      if (v.memberId === member.id) v.member = member.name;
    }
  }

  const payload = saveStore(dir, store);
  return { member, store: payload, duplicated: false };
}

function deleteMember(dir, id) {
  const store = loadStore(dir);
  const target = store.members.find(m => m.id === id);
  if (!target) return { removed: 0 };
  store.members = store.members.filter(m => m.id !== id);
  // 历史记录保留姓名，只是不再关联成员档案
  for (const v of store.violations) {
    if (v.memberId === id) v.memberId = '';
  }
  saveStore(dir, store);
  return { removed: 1, member: target };
}

/* ---------------- 统计 ---------------- */

/** 最近 n 个月的记录数：[{ key: '2026-12', label: '12月', count }] */
function monthlyCounts(entries, months) {
  const list = activeEntries(entries);
  const map = new Map();
  for (const e of list) {
    const key = e.date.slice(0, 7);
    map.set(key, (map.get(key) || 0) + 1);
  }
  const out = [];
  const now = new Date();
  for (let i = (months || 12) - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const key = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
    out.push({ key, label: `${d.getMonth() + 1}月`, count: map.get(key) || 0 });
  }
  return out;
}

/** 违纪按成员聚合（传入独立的违纪记录数组） */
function violationSummary(violations) {
  const all = activeViolations(Array.isArray(violations) ? violations : []);
  const map = new Map();
  for (const v of all) {
    const name = v.member || '未记名';
    if (!map.has(name)) {
      map.set(name, { name, memberId: v.memberId || '', count: 0, levels: { 轻微: 0, 一般: 0, 严重: 0 }, last: '' });
    }
    const row = map.get(name);
    row.count += 1;
    row.levels[v.level] = (row.levels[v.level] || 0) + 1;
    if (v.date > row.last) row.last = v.date;
  }
  const rows = Array.from(map.values()).sort((a, b) => {
    if (b.count !== a.count) return b.count - a.count;
    return a.name.localeCompare(b.name, 'zh-Hans-CN');
  });
  return { total: all.length, rows, levels: countLevels(all) };
}

function countLevels(violations) {
  const out = { 轻微: 0, 一般: 0, 严重: 0 };
  for (const v of violations || []) out[v.level] = (out[v.level] || 0) + 1;
  return out;
}

/* ---------------- 旧页面导入 ---------------- */

/**
 * 首次接管时把旧 log.html 里手写的 .log-item 搬进 store，
 * 保证站点上已有的记录不会因为换成生成页而消失。
 */
function importLegacyEntries(html) {
  if (typeof html !== 'string') return [];
  const blocks = html.match(/<div class="log-item"[\s\S]*?<\/div>\s*(?=<div class="log-item"|<\/div>)/g) || [];
  const out = [];
  for (const block of blocks) {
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
  normalizeViolation,
  normalizeMember,
  normalizeStore,
  emptyStore,
  storePath,
  loadStore,
  saveStore,
  migrateLegacy,
  sortEntries,
  sortViolations,
  activeEntries,
  trashedEntries,
  activeViolations,
  trashedViolations,
  upsertEntry,
  deleteEntry,
  restoreEntry,
  purgeEntry,
  upsertViolation,
  deleteViolation,
  restoreViolation,
  purgeViolation,
  emptyTrash,
  upsertMember,
  deleteMember,
  monthlyCounts,
  violationSummary,
  countLevels,
  importLegacyEntries
};
