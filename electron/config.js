'use strict';

/**
 * 路径与配置。
 *
 * 便携版（electron-builder portable）会把 PORTABLE_EXECUTABLE_DIR 指向 exe 所在目录，
 * 所以配置和数据都放在 exe 旁边的 data/ 里，整个文件夹拷走就能继续用。
 * 开发模式下放在项目根目录的 data/。
 */

const fs = require('fs');
const path = require('path');

const DEFAULT_HTML_DIR = 'I:\\nginx-1.30.4\\html';

const DEFAULT_CONFIG = {
  htmlDir: DEFAULT_HTML_DIR,
  git: {
    commit: true,
    push: true,
    remote: 'origin',
    // 部分网络环境下 Windows schannel 的证书吊销检查会失败，此时可按需跳过 TLS 校验
    insecureSsl: false
  },
  window: { width: 1200, height: 800 }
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

function logsPath() {
  return path.join(dataDir(), 'logs.json');
}

function ensureDataDir() {
  fs.mkdirSync(dataDir(), { recursive: true });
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
  const config = deepMerge(DEFAULT_CONFIG, stored);
  // 老版本或手改坏了也别让界面崩掉
  if (typeof config.htmlDir !== 'string' || !config.htmlDir.trim()) {
    config.htmlDir = DEFAULT_HTML_DIR;
  }
  return config;
}

function saveConfig(patch) {
  ensureDataDir();
  const config = deepMerge(loadConfig(), patch || {});
  atomicWrite(configPath(), JSON.stringify(config, null, 2));
  return config;
}

/** 先写临时文件再改名，避免半个文件把数据搞坏 */
function atomicWrite(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, content, 'utf8');
  fs.renameSync(tmp, file);
}

function logHtmlPath(htmlDir) {
  return path.join(htmlDir || loadConfig().htmlDir, 'log.html');
}

function logCssPath(htmlDir) {
  return path.join(htmlDir || loadConfig().htmlDir, 'log.css');
}

module.exports = {
  DEFAULT_CONFIG,
  baseDir,
  dataDir,
  configPath,
  logsPath,
  ensureDataDir,
  loadConfig,
  saveConfig,
  atomicWrite,
  readJson,
  logHtmlPath,
  logCssPath
};
