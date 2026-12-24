'use strict';

const { contextBridge, ipcRenderer } = require('electron');

const invoke = (channel, ...args) => ipcRenderer.invoke(channel, ...args);

contextBridge.exposeInMainWorld('addlog', {
  info: () => invoke('app:info'),
  getConfig: () => invoke('config:get'),
  saveConfig: patch => invoke('config:save', patch),
  pickDir: () => invoke('config:pickDir'),

  sites: {
    list: () => invoke('sites:list'),
    add: (dir, name) => invoke('sites:add', dir, name),
    switch: dir => invoke('sites:switch', dir),
    remove: dir => invoke('sites:remove', dir)
  },

  logs: {
    list: () => invoke('logs:list'),
    newId: () => invoke('logs:newId'),
    save: entry => invoke('logs:save', entry),
    remove: id => invoke('logs:delete', id),
    restore: id => invoke('logs:restore', id),
    purge: id => invoke('logs:purge', id),
    emptyTrash: () => invoke('trash:empty'),
    recover: () => invoke('logs:recover')
  },

  violations: {
    newId: () => invoke('violations:newId'),
    save: violation => invoke('violations:save', violation),
    remove: id => invoke('violations:delete', id),
    restore: id => invoke('violations:restore', id),
    purge: id => invoke('violations:purge', id)
  },

  members: {
    save: member => invoke('members:save', member),
    remove: id => invoke('members:delete', id)
  },

  attach: {
    pick: entryId => invoke('attach:pick', entryId),
    clipboard: entryId => invoke('attach:clipboard', entryId),
    buffer: (entryId, name, data) => invoke('attach:buffer', entryId, name, data),
    remove: file => invoke('attach:remove', file)
  },

  exportAs: format => invoke('export:run', format),

  syncNow: () => invoke('sync:run'),
  openSite: () => invoke('site:open'),
  revealSite: () => invoke('site:reveal'),
  revealData: () => invoke('data:reveal')
});
