'use strict';

/**
 * 把数据写进站点的流水线：
 *   1. 检查目标目录
 *   2. 旧 log.html 若不是本工具生成的，先备份一份
 *   3. 原子写入 log-icon.png / log.css / log.html
 *   4. 按设置提交 / 推送
 */

const fs = require('fs');
const path = require('path');
const cfg = require('./config');
const store = require('./store');
const render = require('./render');
const git = require('./git');

function stamp() {
  const d = new Date();
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

function readHtml(dir) {
  try {
    return fs.readFileSync(cfg.logHtmlPath(dir), 'utf8');
  } catch (_) {
    return '';
  }
}

/** 从 log.html 内嵌的 JSON 里恢复数据（数据文件损坏或换机器时用） */
function readEmbeddedStore(dir) {
  const html = readHtml(dir);
  if (!html) return null;
  const m = html.match(/<script id="add-log-data" type="application\/json">([\s\S]*?)<\/script>/);
  if (!m) return null;
  try {
    const data = JSON.parse(m[1]);
    if (!data || !Array.isArray(data.entries)) return null;
    const members = Array.isArray(data.members) ? data.members.map(x => store.normalizeMember(x, x)) : [];
    return {
      schema: data.schema || 2,
      updatedAt: data.updatedAt,
      members,
      entries: data.entries.map(e => store.normalizeEntry(e, e, members))
    };
  } catch (_) {
    return null;
  }
}

/**
 * 启动时决定用哪份数据：
 *   本地有数据 → 用本地的
 *   本地为空 → 先从 log.html 内嵌数据恢复，再退回到解析旧的静态条目
 */
function bootstrapStore(dir) {
  const target = dir || cfg.activeDir();
  const local = store.loadStore(target);
  if (local.entries.length || local.members.length) return { store: local, source: 'local' };

  const embedded = readEmbeddedStore(target);
  if (embedded && embedded.entries.length) {
    const saved = store.saveStore(target, embedded);
    return { store: saved, source: 'embedded' };
  }

  const html = readHtml(target);
  if (html && !html.includes(render.MARK)) {
    const legacy = store.importLegacyEntries(html);
    if (legacy.length) {
      const written = store.saveStore(target, Object.assign(store.emptyStore(), { entries: legacy }));
      return { store: written, source: 'legacy' };
    }
  }
  return { store: local, source: 'empty' };
}

/** 站点图标：优先用应用图标，保证日志页标签页也有图标 */
function writeIcon(htmlDir, result) {
  const source = path.join(__dirname, '..', 'app', 'icon.png');
  const target = path.join(htmlDir, 'log-icon.png');
  try {
    if (!fs.existsSync(source)) return;
    const next = fs.readFileSync(source);
    let same = false;
    try {
      same = fs.statSync(target).size === next.length;
    } catch (_) {
      same = false;
    }
    if (!same) fs.writeFileSync(target, next);
    result.iconPath = target;
  } catch (err) {
    result.errors.push('写入图标失败：' + err.message);
  }
}

function writeSite(dataStore, options = {}) {
  const config = cfg.loadConfig();
  const htmlDir = options.htmlDir || options.dir || config.activeDir;
  const result = { ok: false, htmlPath: '', cssPath: '', iconPath: '', backup: '', git: null, errors: [] };

  if (!htmlDir || !fs.existsSync(htmlDir)) {
    result.errors.push(`目标目录不存在：${htmlDir}`);
    return result;
  }

  const htmlPath = cfg.logHtmlPath(htmlDir);
  const cssPath = cfg.logCssPath(htmlDir);
  result.htmlPath = htmlPath;
  result.cssPath = cssPath;

  // 非本工具生成的 log.html 先留一份，别让人手写的内容直接没了。
  // 备份放到应用自己的 data/backups，不要留在站点目录（那是 web 根目录，会被直接暴露）
  try {
    if (fs.existsSync(htmlPath)) {
      const old = fs.readFileSync(htmlPath, 'utf8');
      if (!old.includes(render.MARK)) {
        const dir = path.join(cfg.dataDir(), 'backups');
        fs.mkdirSync(dir, { recursive: true });
        const backup = path.join(dir, `log.html.${stamp()}.bak`);
        fs.copyFileSync(htmlPath, backup);
        result.backup = backup;
      }
    }
  } catch (err) {
    result.errors.push('备份旧 log.html 失败：' + err.message);
  }

  // 生成时间统一用当前时刻：页脚的「数据更新于」和概览的「最近更新」都指向这次生成
  const html = render.renderLogHtml(dataStore, { now: options.now || new Date().toISOString() });
  const css = render.buildLogCss();

  try {
    cfg.atomicWrite(cssPath, css);
    cfg.atomicWrite(htmlPath, html);
    writeIcon(htmlDir, result);
  } catch (err) {
    result.errors.push('写入文件失败：' + err.message);
    return result;
  }

  result.ok = true;

  const gitCfg = Object.assign({}, config.git, options.git || {});
  if (gitCfg.commit) {
    const message = options.commitMessage || `log: 更新社团日志（${dataStore.entries.length} 条）`;
    result.git = git.commitAndPush(htmlDir, ['log.html', 'log.css', 'log-icon.png'], message, {
      push: !!gitCfg.push,
      remote: gitCfg.remote || 'origin',
      allowInsecureSsl: !!gitCfg.insecureSsl
    });
  }
  return result;
}

module.exports = { writeSite, readEmbeddedStore, bootstrapStore, stamp };
