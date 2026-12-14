'use strict';

const path = require('path');
const fs = require('fs');
const { app, BrowserWindow, ipcMain, dialog, shell, Menu } = require('electron');

const cfg = require('./config');
const store = require('./store');
const sync = require('./sync');
const git = require('./git');
const render = require('./render');

let mainWindow = null;
let bootstrapInfo = { source: 'empty' };

function createWindow() {
  const config = cfg.loadConfig();
  mainWindow = new BrowserWindow({
    width: (config.window && config.window.width) || 1200,
    height: (config.window && config.window.height) || 800,
    minWidth: 960,
    minHeight: 640,
    backgroundColor: '#141416',
    title: 'Add-Log',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false
    }
  });

  Menu.setApplicationMenu(null);
  mainWindow.loadFile(path.join(__dirname, '..', 'app', 'index.html'));

  // 开发自检钩子（无环境变量时不做任何事）
  require('./devhooks').attach(mainWindow, app);

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function ok(data) {
  return { ok: true, data };
}

function fail(error) {
  return { ok: false, error: error instanceof Error ? error.message : String(error) };
}

function summarize(entry) {
  const title = entry.title || entry.date;
  return title.length > 18 ? title.slice(0, 18) + '…' : title;
}

function listPayload() {
  const config = cfg.loadConfig();
  let data;
  if (bootstrapInfo.source === 'empty') {
    const boot = sync.bootstrapStore(config.htmlDir);
    bootstrapInfo = { source: boot.source };
    data = boot.store;
  } else {
    data = store.loadStore();
  }
  return {
    entries: store.sortEntries(data.entries),
    updatedAt: data.updatedAt,
    source: bootstrapInfo.source,
    htmlDir: config.htmlDir,
    git: config.git,
    htmlPath: cfg.logHtmlPath(config.htmlDir),
    isRepo: git.isRepo(config.htmlDir)
  };
}

function afterMutation(action, entryTitle, result) {
  const payload = listPayload();
  return {
    sync: {
      ok: result.ok,
      errors: result.errors,
      backup: result.backup,
      htmlPath: result.htmlPath,
      git: result.git
    },
    entries: payload.entries,
    updatedAt: payload.updatedAt
  };
}

app.whenReady().then(() => {
  const config = cfg.loadConfig();
  try {
    cfg.ensureDataDir();
  } catch (_) {
    /* 数据目录建不出来时后续操作会给出具体报错 */
  }

  ipcMain.handle('app:info', () =>
    ok({
      version: app.getVersion(),
      baseDir: cfg.baseDir(),
      dataDir: cfg.dataDir(),
      isPackaged: app.isPackaged
    })
  );

  ipcMain.handle('config:get', () => ok(cfg.loadConfig()));

  ipcMain.handle('config:save', (_evt, patch) => {
    try {
      const next = cfg.saveConfig(patch || {});
      return ok(next);
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle('config:pickDir', async () => {
    const config = cfg.loadConfig();
    const res = await dialog.showOpenDialog(mainWindow, {
      title: '选择站点目录（包含 log.html 的目录）',
      defaultPath: config.htmlDir,
      properties: ['openDirectory']
    });
    if (res.canceled || !res.filePaths.length) return ok(null);
    return ok(res.filePaths[0]);
  });

  ipcMain.handle('logs:list', () => {
    try {
      return ok(listPayload());
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle('logs:save', (_evt, input) => {
    try {
      const existing = input && input.id ? store.loadStore().entries.find(e => e.id === input.id) : null;
      const { entry } = store.upsertEntry(input);
      const data = store.loadStore();
      const isEdit = !!existing;
      const result = sync.writeSite(data, {
        commitMessage: isEdit ? `log: 修改「${summarize(entry)}」` : `log: 新增「${summarize(entry)}」`
      });
      return ok(Object.assign({ entry, isEdit }, afterMutation(isEdit ? 'edit' : 'add', summarize(entry), result)));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle('logs:delete', (_evt, id) => {
    try {
      const before = store.loadStore();
      const target = before.entries.find(e => e.id === id);
      const { removed } = store.deleteEntry(id);
      if (!removed) return fail('没有找到这条记录');
      const data = store.loadStore();
      const result = sync.writeSite(data, {
        commitMessage: `log: 删除「${summarize(target || { date: '' })}」`
      });
      return ok(Object.assign({ removed }, afterMutation('delete', summarize(target || {}), result)));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle('logs:recover', () => {
    try {
      const config = cfg.loadConfig();
      const embedded = sync.readEmbeddedStore(config.htmlDir);
      if (!embedded) return fail('log.html 里没有可恢复的数据');
      const saved = store.saveStore(embedded);
      return ok({ entries: store.sortEntries(saved.entries), updatedAt: saved.updatedAt });
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle('sync:run', () => {
    try {
      const data = store.loadStore();
      const result = sync.writeSite(data, { commitMessage: `log: 重新生成社团日志（${data.entries.length} 条）` });
      return ok(afterMutation('sync', '', result));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle('site:open', async () => {
    try {
      const config = cfg.loadConfig();
      const file = cfg.logHtmlPath(config.htmlDir);
      if (!fs.existsSync(file)) return fail('log.html 还不存在，先保存一条日志吧');
      const err = await shell.openPath(file);
      if (err) return fail(err);
      return ok(file);
    } catch (e) {
      return fail(e);
    }
  });

  ipcMain.handle('site:reveal', () => {
    try {
      const config = cfg.loadConfig();
      if (!fs.existsSync(config.htmlDir)) return fail('目录不存在：' + config.htmlDir);
      shell.showItemInFolder(cfg.logHtmlPath(config.htmlDir));
      return ok(true);
    } catch (e) {
      return fail(e);
    }
  });

  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
