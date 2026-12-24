'use strict';

/**
 * 路径与配置。
 *
 * 便携版（electron-builder portable）会把 PORTABLE_EXECUTABLE_DIR 指向 exe 所在目录，
 * 所以配置和数据都放在 exe 旁边的 data/ 里，整个文件夹拷走就能继续用。
 *
 * 支持多个站点目录：每个站点有各自独立的数据文件，路径按目录哈希区分，
 * 切换站点不会串数据。
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DEFAULT_HTML_DIR = 'I:\\nginx-1.30.4\\html';

const DEFAULT_GIT = {
  commit: true,
  push: true,
  remote: 'origin',
  // 部分网络环境下 Windows schannel 的证书吊销检查会失败，此时可按需跳过 TLS 校验
  insecureSsl: false
};

function baseDir() {
  if (process.env.PORTABLE_EXECUTABLE_DIR) return process.env.PORTABLE_EXECUTABLE_DIR;
  try {
    // 打包后（非 portable 时）退回 exe 所在目录
    const { app } = require('electron');
    if (app && app.isPackaged) return path.dirname(app.getPath('exe'));
  } catch (_) {
    /* 非 Electron 环境（如 node 脚本预览）走下面的分支 */
  }
  return path.join(__dirname, '..');
}

function dataDir() {
  return path.join(baseDir(), 'data');
}

function configPath() {
  return path.join(dataDir(), 'config.json');
}

function ensureDataDir() {
  fs.mkdirSync(dataDir(), { recursive: true });
}

function makeSiteEntry(dir, name) {
  return {
    dir: path.resolve(dir),
    name: name || path.basename(dir) || dir,
    addedAt: new Date().toISOString()
  };
}

function defaultConfig() {
  return {
    activeDir: DEFAULT_HTML_DIR,
    sites: [makeSiteEntry(DEFAULT_HTML_DIR, '资源机站点')],
    window: { width: 1280, height: 860 }
  };
}

function deepMerge(base, patch) {
  const out = Array.isArray(base) ? base.slice() : Object.assign({}, base);
  if (!patch || typeof patch !== 'object') return out;
  for (const key of Object.keys(patch)) {
    const value = patch[key];
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      out[key] = deepMerge(out[key] || {}, value);
    } else if (value !== undefined) {
      out[key] = value;
    }
  }
  return out;
}

function readJson(file, fallback) {
  try {
    const raw = fs.readFileSync(file, 'utf8');
    return JSON.parse(raw);
  } catch (_) {
    return fallback;
  }
}

function loadConfig() {
  ensureDataDir();
  const stored = readJson(configPath(), {});
  const config = deepMerge(defaultConfig(), stored);

  // 兼容 1.x 的 { htmlDir } 写法
  if (stored && typeof stored.htmlDir === 'string' && stored.htmlDir.trim() && !stored.activeDir) {
    config.activeDir = stored.htmlDir;
  }

  if (!Array.isArray(config.sites) || !config.sites.length) {
    config.sites = [makeSiteEntry(config.activeDir || DEFAULT_HTML_DIR, '资源机站点')];
  }
  config.sites = config.sites
    .filter(s => s && typeof s.dir === 'string' && s.dir.trim())
    .map(s => ({
      dir: path.resolve(s.dir),
      name: s.name || path.basename(s.dir),
      addedAt: s.addedAt || new Date().toISOString()
    }));

  // 老版本或手改坏了也别让界面崩掉
  if (!config.activeDir || !config.sites.some(s => s.dir === path.resolve(config.activeDir))) {
    config.activeDir = config.sites[0].dir;
  } else {
    config.activeDir = path.resolve(config.activeDir);
  }

  // 运行时不再碰 git：旧配置里遗留的 git 字段直接丢弃
  delete config.git;
  return config;
}

function saveConfig(patch) {
  ensureDataDir();
  const config = deepMerge(loadConfig(), patch || {});
  atomicWrite(configPath(), JSON.stringify(config, null, 2));
  return config;
}

function activeDir() {
  return loadConfig().activeDir;
}

/** 站点数据目录：data/sites/<目录名>-<hash8>/ */
function siteDataDir(dir) {
  const target = path.resolve(dir || activeDir());
  const hash = crypto.createHash('sha1').update(target.toLowerCase()).digest('hex').slice(0, 8);
  const base = (path.basename(target) || 'site').replace(/[^\w\u4e00-\u9fa5.-]+/g, '_').slice(0, 24);
  return path.join(dataDir(), 'sites', `${base}-${hash}`);
}

function addSite(dir, name) {
  const config = loadConfig();
  const target = path.resolve(dir);
  if (!config.sites.some(s => s.dir === target)) {
    config.sites.push(makeSiteEntry(target, name));
  }
  config.activeDir = target;
  return saveConfig(config);
}

function removeSite(dir) {
  const config = loadConfig();
  const target = path.resolve(dir);
  config.sites = config.sites.filter(s => s.dir !== target);
  if (!config.sites.length) {
    config.sites = [makeSiteEntry(DEFAULT_HTML_DIR, '资源机站点')];
  }
  if (config.activeDir === target) config.activeDir = config.sites[0].dir;
  return saveConfig(config);
}

function setActiveSite(dir) {
  return saveConfig({ activeDir: path.resolve(dir) });
}

/** 先写临时文件再改名，避免半个文件把数据搞坏 */
function atomicWrite(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, content, 'utf8');
  fs.renameSync(tmp, file);
}

function logHtmlPath(dir) {
  return path.join(dir || activeDir(), 'log.html');
}

function logCssPath(dir) {
  return path.join(dir || activeDir(), 'log.css');
}

function logDataPath(dir) {
  return path.join(dir || activeDir(), 'log-data.json');
}

module.exports = {
  DEFAULT_HTML_DIR,
  baseDir,
  dataDir,
  configPath,
  ensureDataDir,
  loadConfig,
  saveConfig,
  activeDir,
  siteDataDir,
  addSite,
  removeSite,
  setActiveSite,
  atomicWrite,
  readJson,
  logHtmlPath,
  logCssPath,
  logDataPath
};
