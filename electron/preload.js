'use strict';

const { contextBridge, ipcRenderer } = require('electron');

const invoke = (channel, payload) => ipcRenderer.invoke(channel, payload);

contextBridge.exposeInMainWorld('addlog', {
  info: () => invoke('app:info'),
  getConfig: () => invoke('config:get'),
  saveConfig: patch => invoke('config:save', patch),
  pickDir: () => invoke('config:pickDir'),

  list: () => invoke('logs:list'),
  save: entry => invoke('logs:save', entry),
  remove: id => invoke('logs:delete', id),
  recover: () => invoke('logs:recover'),
  syncNow: () => invoke('sync:run'),

  openSite: () => invoke('site:open'),
  revealSite: () => invoke('site:reveal')
});
