'use strict';

/**
 * 图片附件：把选中的图片压缩后写进站点的 images/log/<entryId>/。
 *
 * 用 Electron 自带 nativeImage 解码与缩放，不引入额外图像库；
 * 所有路径都限制在 <站点>/images/log 之内，防止误删站点里的其他文件。
 */

const fs = require('fs');
const path = require('path');

const SUBDIR = path.join('images', 'log');
const MAX_WIDTH = 1600;
const JPEG_QUALITY = 82;

function entryDir(htmlDir, entryId) {
  return path.join(htmlDir, SUBDIR, entryId);
}

function relPath(entryId, index) {
  return ['images', 'log', entryId, `${index}.jpg`].join('/');
}

function nextIndex(dir) {
  let max = 0;
  try {
    for (const name of fs.readdirSync(dir)) {
      const m = /^(\d+)\.jpg$/i.exec(name);
      if (m) max = Math.max(max, Number(m[1]));
    }
  } catch (_) {
    /* 目录不存在就是 0 */
  }
  return max + 1;
}

function saveImage(htmlDir, entryId, image, label) {
  if (!image || image.isEmpty()) return null;

  const size = image.getSize();
  const scaled = size.width > MAX_WIDTH ? image.resize({ width: MAX_WIDTH, quality: 'good' }) : image;
  const buffer = scaled.toJPEG(JPEG_QUALITY);
  if (!buffer || !buffer.length) return null;

  const dir = entryDir(htmlDir, entryId);
  fs.mkdirSync(dir, { recursive: true });
  const index = nextIndex(dir);
  const target = path.join(dir, `${index}.jpg`);
  fs.writeFileSync(target, buffer);

  const outSize = scaled.getSize();
  return {
    file: relPath(entryId, index),
    name: label || `${index}.jpg`,
    w: outSize.width,
    h: outSize.height,
    size: buffer.length
  };
}

function importFiles(htmlDir, entryId, filePaths) {
  const { nativeImage } = require('electron');
  const added = [];
  const failed = [];
  for (const file of filePaths || []) {
    try {
      const image = nativeImage.createFromPath(file);
      const meta = saveImage(htmlDir, entryId, image, path.basename(file));
      if (meta) added.push(meta);
      else failed.push(path.basename(file));
    } catch (_) {
      failed.push(path.basename(file));
    }
  }
  return { added, failed };
}

function importBuffer(htmlDir, entryId, buffer, label) {
  const { nativeImage } = require('electron');
  try {
    const image = nativeImage.createFromBuffer(buffer);
    const meta = saveImage(htmlDir, entryId, image, label || '粘贴的图片');
    return meta ? { added: [meta], failed: [] } : { added: [], failed: [label || '图片'] };
  } catch (_) {
    return { added: [], failed: [label || '图片'] };
  }
}

function importClipboard(htmlDir, entryId) {
  const { clipboard } = require('electron');
  const image = clipboard.readImage();
  if (!image || image.isEmpty()) return { added: [], failed: ['剪贴板里没有图片'] };
  return importBuffer(htmlDir, entryId, image.toPNG(), '剪贴板图片');
}

/** 只允许删 <站点>/images/log 里的文件 */
function safeResolve(htmlDir, relFile) {
  const normalized = String(relFile || '').replace(/\\/g, '/');
  if (!normalized.startsWith('images/log/')) return null;
  const root = path.resolve(htmlDir, SUBDIR);
  const target = path.resolve(htmlDir, normalized);
  if (!target.startsWith(root + path.sep)) return null;
  return target;
}

function removeFile(htmlDir, relFile) {
  const target = safeResolve(htmlDir, relFile);
  if (!target) return false;
  try {
    fs.unlinkSync(target);
    // 顺手清掉空的条目目录
    const dir = path.dirname(target);
    if (fs.readdirSync(dir).length === 0) fs.rmdirSync(dir);
    return true;
  } catch (_) {
    return false;
  }
}

function removeMany(htmlDir, relFiles) {
  let removed = 0;
  for (const file of relFiles || []) {
    if (removeFile(htmlDir, file)) removed += 1;
  }
  return removed;
}

module.exports = {
  SUBDIR,
  importFiles,
  importBuffer,
  importClipboard,
  removeFile,
  removeMany,
  safeResolve
};
