'use strict';

/**
 * 把数据写进站点的流水线：
 *   1. 检查目标目录
 *   2. 旧 log.html 若不是本工具生成的，先备份一份
 *   3. 原子写入 log.css 与 log.html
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

/** 从 log.html 内嵌的 JSON 里恢复数据（data/logs.json 损坏或换机器时用） */
function readEmbeddedStore(htmlDir) {
  const file = cfg.logHtmlPath(htmlDir);
  let html;
  try {
    html = fs.readFileSync(file, 'utf8');
  } catch (_) {
    return null;
  }
  const m = html.match(/<script id="add-log-data" type="application\/json">([\s\S]*?)<\/script>/);
  if (!m) return null;
  try {
    const data = JSON.parse(m[1]);
    if (!data || !Array.isArray(data.entries)) return null;
    return {
      schema: data.schema || 1,
      updatedAt: data.updatedAt,
      entries: data.entries.map(e => store.normalizeEntry(e, e))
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
function bootstrapStore(htmlDir) {
  const local = store.loadStore();
  if (local.entries.length) return { store: local, source: 'local' };

  const embedded = readEmbeddedStore(htmlDir);
  if (embedded && embedded.entries.length) {
    const saved = store.saveStore(embedded);
    return { store: saved, source: 'embedded' };
  }

  let html = '';
  try {
    html = fs.readFileSync(cfg.logHtmlPath(htmlDir), 'utf8');
  } catch (_) {
    /* 还没有 log.html 也很正常 */
  }
  if (html && !html.includes(render.MARK)) {
    const legacy = store.importLegacyEntries(html);
    if (legacy.length) {
      const saved = store.saveStore({ schema: store.SCHEMA, updatedAt: store.nowIso(), entries: legacy });
      return { store: saved, source: 'legacy' };
    }
  }
  return { store: local, source: 'empty' };
}

function writeSite(dataStore, options = {}) {
  const config = cfg.loadConfig();
  const htmlDir = options.htmlDir || config.htmlDir;
  const result = { ok: false, htmlPath: '', cssPath: '', backup: '', git: null, errors: [] };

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

  const html = render.renderLogHtml(dataStore, { now: options.now });
  const css = render.buildLogCss();

  try {
    cfg.atomicWrite(cssPath, css);
    cfg.atomicWrite(htmlPath, html);
  } catch (err) {
    result.errors.push('写入文件失败：' + err.message);
    return result;
  }

  result.ok = true;

  const gitCfg = Object.assign({}, config.git, options.git || {});
  if (gitCfg.commit) {
    const message = options.commitMessage || `log: 更新社团日志（${dataStore.entries.length} 条）`;
    result.git = git.commitAndPush(htmlDir, ['log.html', 'log.css'], message, {
      push: !!gitCfg.push,
      remote: gitCfg.remote || 'origin',
      allowInsecureSsl: !!gitCfg.insecureSsl
    });
  }
  return result;
}

module.exports = { writeSite, readEmbeddedStore, bootstrapStore, stamp };
