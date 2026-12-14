'use strict';

/**
 * 图标生成：把 build/icon.svg 栅格化成多尺寸 PNG，再打包成 Windows 用的 .ico。
 * 用 sharp（libvips/resvg）做矢量栅格化，每种尺寸都是独立渲染，小图标不会糊。
 *
 *   node build/make-icon.js
 *
 * 产物：
 *   build/icon.ico    多尺寸（16/24/32/48/64/128/256），给 electron-builder 与窗口用
 *   build/icon.png    512×512，给非 Windows 平台
 *   app/icon.png      256×256，开发模式下 BrowserWindow 的图标
 *   build/png/*.png   各尺寸单图，方便检查
 */

const fs = require('fs');
const path = require('path');
const sharp = require('sharp');

const ROOT = path.join(__dirname, '..');
const SVG_PATH = path.join(__dirname, 'icon.svg');
const PNG_DIR = path.join(__dirname, 'png');

const ICO_SIZES = [16, 24, 32, 48, 64, 128, 256];
const ALL_SIZES = [16, 20, 24, 32, 40, 48, 64, 96, 128, 256, 512];

/** ICO 容器：头部 + 每张图一条目录项 + 直接塞 PNG 数据（Vista 以上都支持） */
function buildIco(entries) {
  const count = entries.length;
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type = icon
  header.writeUInt16LE(count, 4);

  const dir = Buffer.alloc(16 * count);
  let offset = 6 + 16 * count;
  entries.forEach((entry, i) => {
    const base = i * 16;
    const dim = entry.size >= 256 ? 0 : entry.size;
    dir.writeUInt8(dim, base + 0); // width
    dir.writeUInt8(dim, base + 1); // height
    dir.writeUInt8(0, base + 2); // palette
    dir.writeUInt8(0, base + 3); // reserved
    dir.writeUInt16LE(1, base + 4); // color planes
    dir.writeUInt16LE(32, base + 6); // bits per pixel
    dir.writeUInt32LE(entry.data.length, base + 8);
    dir.writeUInt32LE(offset, base + 12);
    offset += entry.data.length;
  });

  return Buffer.concat([header, dir, ...entries.map(e => e.data)]);
}

async function main() {
  const svg = fs.readFileSync(SVG_PATH);
  fs.mkdirSync(PNG_DIR, { recursive: true });

  const rendered = [];
  for (const size of ALL_SIZES) {
    const out = path.join(PNG_DIR, `icon-${size}.png`);
    await sharp(svg, { density: Math.max(72, Math.ceil((size / 1024) * 72 * 8)) })
      .resize(size, size, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .png({ compressionLevel: 9 })
      .toFile(out);
    rendered.push({ size, file: out });
    process.stdout.write(`  ${size}px ✓\n`);
  }

  const icoEntries = rendered
    .filter(r => ICO_SIZES.includes(r.size))
    .map(r => ({ size: r.size, data: fs.readFileSync(r.file) }));
  const ico = buildIco(icoEntries);
  fs.writeFileSync(path.join(__dirname, 'icon.ico'), ico);

  fs.copyFileSync(path.join(PNG_DIR, 'icon-512.png'), path.join(__dirname, 'icon.png'));
  fs.copyFileSync(path.join(PNG_DIR, 'icon-256.png'), path.join(ROOT, 'app', 'icon.png'));

  console.log(`\nicon.ico  ${(ico.length / 1024).toFixed(1)} KB（${icoEntries.length} 个尺寸）`);
  console.log('icon.png  512×512');
  console.log('app/icon.png  256×256');
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
