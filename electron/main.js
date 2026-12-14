'use strict';

const path = require('path');
const fs = require('fs');
const { app, BrowserWindow, ipcMain, dialog, shell, Menu, nativeImage } = require('electron');

const cfg = require('./config');
const store = require('./store');
const sync = require('./sync');
const git = require('./git');
const attachments = require('./attachments');
const exporter = require('./exporter');

let mainWindow = null;
const bootCache = new Map(); // dir -> { source }

const ok = data => ({ ok: true, data });
const fail = error => ({ ok: false, error: error instanceof Error ? error.message : String(error) });

function currentDir() {
  return cfg.activeDir();
}

function createWindow() {
  const config = cfg.loadConfig();
  const iconPath = path.join(__dirname, '..', 'app', 'icon.png');
  mainWindow = new BrowserWindow({
    width: (config.window && config.window.width) || 1280,
    height: (config.window && config.window.height) || 860,
    minWidth: 1040,
    minHeight: 680,
    backgroundColor: '#141416',
    title: 'Add-Log',
    icon: fs.existsSync(iconPath) ? nativeImage.createFromPath(iconPath) : undefined,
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

function summarize(entry) {
  const title = entry.title || entry.date || '';
  return title.length > 18 ? title.slice(0, 18) + '…' : title;
}

function buildListPayload(dir) {
  const config = cfg.loadConfig();
  const target = dir || config.activeDir;
  const data = store.loadStore(target);
  const members = data.members || [];
  const summary = store.violationSummary(data.entries);

  return {
    dir: target,
    entries: store.sortEntries(store.activeEntries(data.entries)),
    trash: store.trashedEntries(data.entries),
    members: members.map(m => {
      const row = summary.rows.find(r => r.name === m.name);
      return Object.assign({}, m, {
        violations: row ? row.count : 0,
        last: row ? row.last : ''
      });
    }),
    updatedAt: data.updatedAt,
    source: bootCache.get(target) || 'local',
    isRepo: git.isRepo(target),
    git: config.git,
    sites: config.sites,
    paths: {
      html: cfg.logHtmlPath(target),
      css: cfg.logCssPath(target),
      data: store.storePath(target)
    },
    summary: {
      entries: store.activeEntries(data.entries).length,
      violations: summary.total,
      levels: summary.levels,
      members: members.length,
      trash: store.trashedEntries(data.entries).length
    }
  };
}

/** 写入 + git，返回给界面的统一结构 */
function commitWrite(dir, commitMessage) {
  const data = store.loadStore(dir);
  const result = sync.writeSite(data, { dir, commitMessage });
  return { sync: { ok: result.ok, errors: result.errors, backup: result.backup, git: result.git }, list: buildListPayload(dir) };
}

function registerIpc() {
  ipcMain.handle('app:info', () =>
    ok({
      version: app.getVersion(),
      baseDir: cfg.baseDir(),
      dataDir: cfg.dataDir(),
      isPackaged: app.isPackaged
    })
  );

  ipcMain.handle('config:get', () => ok(cfg.loadConfig()));

  ipcMain.handle('config:save', (_e, patch) => {
    try {
      return ok(cfg.saveConfig(patch || {}));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle('config:pickDir', async () => {
    const config = cfg.loadConfig();
    const res = await dialog.showOpenDialog(mainWindow, {
      title: '选择站点目录（包含 log.html 的目录）',
      defaultPath: config.activeDir,
      properties: ['openDirectory']
    });
    if (res.canceled || !res.filePaths.length) return ok(null);
    return ok(res.filePaths[0]);
  });

  /* ---------- 站点 ---------- */

  ipcMain.handle('sites:list', () => {
    const config = cfg.loadConfig();
    return ok({ active: config.activeDir, sites: config.sites });
  });

  ipcMain.handle('sites:add', (_e, dir, name) => {
    try {
      const config = cfg.addSite(dir, name);
      bootstrap(dir);
      return ok({ active: config.activeDir, sites: config.sites, list: buildListPayload(dir) });
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle('sites:switch', (_e, dir) => {
    try {
      cfg.setActiveSite(dir);
      bootstrap(dir);
      return ok(buildListPayload(dir));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle('sites:remove', (_e, dir) => {
    try {
      const config = cfg.removeSite(dir);
      return ok({ active: config.activeDir, sites: config.sites, list: buildListPayload(config.activeDir) });
    } catch (err) {
      return fail(err);
    }
  });

  /* ---------- 日志 ---------- */

  ipcMain.handle('logs:list', () => {
    try {
      const dir = currentDir();
      bootstrap(dir);
      return ok(buildListPayload(dir));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle('logs:newId', () => ok(store.makeId()));

  ipcMain.handle('logs:save', (_e, input) => {
    try {
      const dir = currentDir();
      const existing = input && input.id ? store.loadStore(dir).entries.find(e => e.id === input.id) : null;
      const { entry } = store.upsertEntry(dir, input);
      const result = commitWrite(dir, existing ? `log: 修改「${summarize(entry)}」` : `log: 新增「${summarize(entry)}」`);
      return ok(Object.assign({ entry, isEdit: !!existing }, result));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle('logs:delete', (_e, id) => {
    try {
      const dir = currentDir();
      const target = store.loadStore(dir).entries.find(e => e.id === id);
      const { removed } = store.deleteEntry(dir, id);
      if (!removed) return fail('没有找到这条记录');
      const result = commitWrite(dir, `log: 移入回收站「${summarize(target || {})}」`);
      return ok(result);
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle('logs:restore', (_e, id) => {
    try {
      const dir = currentDir();
      const target = store.loadStore(dir).entries.find(e => e.id === id);
      const { restored } = store.restoreEntry(dir, id);
      if (!restored) return fail('这条记录不在回收站里');
      return ok(commitWrite(dir, `log: 恢复「${summarize(target || {})}」`));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle('logs:purge', (_e, id) => {
    try {
      const dir = currentDir();
      const target = store.loadStore(dir).entries.find(e => e.id === id);
      const { purged, files } = store.purgeEntry(dir, id);
      if (!purged) return fail('没有找到这条记录');
      attachments.removeMany(dir, files);
      return ok(commitWrite(dir, `log: 彻底删除「${summarize(target || {})}」`));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle('trash:empty', () => {
    try {
      const dir = currentDir();
      const { purged, files } = store.emptyTrash(dir);
      attachments.removeMany(dir, files);
      return ok(Object.assign({ purged }, commitWrite(dir, `log: 清空回收站（${purged} 条）`)));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle('logs:recover', () => {
    try {
      const dir = currentDir();
      const embedded = sync.readEmbeddedStore(dir);
      if (!embedded) return fail('log.html 里没有可恢复的数据');
      const saved = store.saveStore(dir, embedded);
      return ok(buildListPayload(dir));
    } catch (err) {
      return fail(err);
    }
  });

  /* ---------- 成员 ---------- */

  ipcMain.handle('members:save', (_e, input) => {
    try {
      const dir = currentDir();
      const res = store.upsertMember(dir, input);
      if (res.duplicated) return fail('已经有同名成员了');
      return ok({ member: res.member, list: buildListPayload(dir) });
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle('members:delete', (_e, id) => {
    try {
      const dir = currentDir();
      const { removed } = store.deleteMember(dir, id);
      if (!removed) return fail('没有找到该成员');
      return ok({ list: buildListPayload(dir) });
    } catch (err) {
      return fail(err);
    }
  });

  /* ---------- 附件 ---------- */

  ipcMain.handle('attach:pick', async (_e, entryId) => {
    try {
      const dir = currentDir();
      const res = await dialog.showOpenDialog(mainWindow, {
        title: '选择图片',
        properties: ['openFile', 'multiSelections'],
        filters: [{ name: '图片', extensions: ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp'] }]
      });
      if (res.canceled || !res.filePaths.length) return ok({ added: [], failed: [] });
      return ok(attachments.importFiles(dir, entryId, res.filePaths));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle('attach:clipboard', (_e, entryId) => {
    try {
      return ok(attachments.importClipboard(currentDir(), entryId));
    } catch (err) {
      return fail(err);
    }
  });

  // 拖拽进来的图片走缓冲区，避免依赖 File.path（新版 Electron 已移除）
  ipcMain.handle('attach:buffer', (_e, entryId, name, data) => {
    try {
      const buffer = Buffer.isBuffer(data) ? data : Buffer.from(data);
      return ok(attachments.importBuffer(currentDir(), entryId, buffer, name));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle('attach:remove', (_e, file) => {
    try {
      const removed = attachments.removeFile(currentDir(), file);
      return ok({ removed });
    } catch (err) {
      return fail(err);
    }
  });

  /* ---------- 导出 ---------- */

  ipcMain.handle('export:run', async (_e, format) => {
    try {
      const dir = currentDir();
      const data = store.loadStore(dir);
      const content = exporter.build(format, data);
      const res = await dialog.showSaveDialog(mainWindow, {
        title: '导出日志',
        defaultPath: path.join(app.getPath('documents'), exporter.suggestedName(format)),
        filters: [
          {
            name: format === 'csv' ? 'CSV' : format === 'json' ? 'JSON' : 'Markdown',
            extensions: [format === 'markdown' ? 'md' : format]
          }
        ]
      });
      if (res.canceled || !res.filePath) return ok({ saved: false });
      fs.writeFileSync(res.filePath, content, 'utf8');
      return ok({ saved: true, path: res.filePath });
    } catch (err) {
      return fail(err);
    }
  });

  /* ---------- 站点动作 ---------- */

  ipcMain.handle('sync:run', () => {
    try {
      const dir = currentDir();
      const data = store.loadStore(dir);
      const result = sync.writeSite(data, { dir, commitMessage: `log: 重新生成社团日志（${data.entries.length} 条）` });
      return ok({
        sync: { ok: result.ok, errors: result.errors, backup: result.backup, git: result.git },
        list: buildListPayload(dir)
      });
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle('site:open', async () => {
    try {
      const file = cfg.logHtmlPath(currentDir());
      if (!fs.existsSync(file)) return fail('log.html 还不存在，先保存一条日志吧');
      const err = await shell.openPath(file);
      if (err) return fail(err);
      return ok(file);
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle('site:reveal', () => {
    try {
      const dir = currentDir();
      if (!fs.existsSync(dir)) return fail('目录不存在：' + dir);
      shell.showItemInFolder(cfg.logHtmlPath(dir));
      return ok(true);
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle('data:reveal', () => {
    try {
      shell.showItemInFolder(store.storePath(currentDir()));
      return ok(true);
    } catch (err) {
      return fail(err);
    }
  });
}

function bootstrap(dir) {
  if (bootCache.has(dir)) return;
  const boot = sync.bootstrapStore(dir);
  bootCache.set(dir, boot.source);
}

app.whenReady().then(() => {
  try {
    cfg.ensureDataDir();
    store.migrateLegacy();
  } catch (_) {
    /* 数据目录建不出来时，后续操作会给出具体报错 */
  }

  registerIpc();
  bootstrap(cfg.activeDir());
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
