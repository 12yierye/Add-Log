'use strict';

/**
 * 离线预览：不启动 Electron，用同一套生成器把示例数据渲染到 .preview/ 下。
 *   node tools/preview.js
 */

const fs = require('fs');
const path = require('path');

const OUT = path.join(__dirname, '..', '.preview');
// 让 config/store 把数据写到预览目录，绝不碰真实的 data/
process.env.PORTABLE_EXECUTABLE_DIR = OUT;

const store = require('../electron/store');
const render = require('../electron/render');
const sharp = require('sharp');

const SITE = 'I:\\nginx-1.30.4\\html';

const demoEntries = [
  {
    kind: 'event',
    date: '2026-12-14',
    timeMode: 'range',
    start: '16:40',
    end: '18:30',
    title: '迎新摊位布置',
    content: '在架空层搭好摊位，贴了新的招新海报。\n道具箱和音响暂存在器材室，活动结束后记得还回去。',
    status: '进行中',
    tags: ['招新', '物料'],
    author: '张三',
    attachments: [
      { file: 'images/log/lg-demo-a/1.jpg', name: '摊位正面.jpg' },
      { file: 'images/log/lg-demo-a/2.jpg', name: '海报.jpg' },
      { file: 'images/log/lg-demo-a/3.jpg', name: '合影.jpg' }
    ]
  },
  {
    kind: 'custom',
    date: '2026-12-09',
    timeMode: 'range',
    start: '19:00',
    end: '21:15',
    title: '临时加练',
    content: '临时约的排练，来了 7 个人，把开场走位过了一遍。',
    status: '已完成',
    tags: ['排练'],
    author: '李四'
  },
  {
    kind: 'event',
    date: '2026-11-28',
    timeMode: 'allday',
    title: '社团文化节收尾',
    content: '清点物资，归还借来的桌椅。<script>alert("xss")</script> 这段是故意写进来测试转义的。',
    status: '已完成',
    tags: ['收尾'],
    author: '王五'
  },
  {
    kind: 'event',
    date: '2026-11-06',
    timeMode: 'point',
    start: '12:30',
    title: '和指导老师碰了个面',
    content: '确认了经费申请的流程，下次把预算表交上去。',
    status: '',
    tags: ['经费'],
    author: '张三'
  },
  {
    kind: 'event',
    date: '2025-10-18',
    timeMode: 'range',
    start: '09:00',
    end: '11:30',
    title: '去年的社团开放日',
    content: '跨年条目，用来检查年份分组和年份导航。',
    status: '已完成',
    tags: [],
    author: '李四'
  }
];

const demoViolations = [
  {
    date: '2026-12-14',
    start: '16:10',
    member: '张三',
    level: '轻微',
    action: '口头警告',
    note: '例会迟到 12 分钟，未提前说明。',
    author: '李四'
  },
  {
    date: '2026-12-09',
    start: '19:05',
    member: '王五',
    level: '一般',
    action: '书面检讨',
    note: '无故缺席且未请假。',
    author: '张三'
  },
  {
    date: '2026-12-09',
    start: '19:10',
    member: '赵六',
    level: '严重',
    action: '暂停活动一次',
    note: '连续两次缺席，并且没有回复通知。',
    author: '张三'
  }
];

async function ensureDemoImages() {
  const dir = path.join(OUT, 'images', 'log', 'lg-demo-a');
  fs.mkdirSync(dir, { recursive: true });
  const colors = ['#3b4a5a', '#5a4a3b', '#3b5a48'];
  await Promise.all(
    colors.map((color, i) =>
      sharp({ create: { width: 800, height: 600, channels: 3, background: color } })
        .jpeg({ quality: 80 })
        .toFile(path.join(dir, `${i + 1}.jpg`))
    )
  );
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  await ensureDemoImages();

  const members = ['张三', '李四', '王五'].map(name => store.normalizeMember({ name, note: '2024 级' }));
  const entries = demoEntries.map(item => store.normalizeEntry(item, null, members));
  const violations = demoViolations.map(item => store.normalizeViolation(item, null, members));
  const now = new Date().toISOString();
  const data = { schema: 3, updatedAt: now, members, entries, violations };

  fs.writeFileSync(path.join(OUT, 'log.html'), render.renderLogHtml(data, { now }), 'utf8');
  fs.writeFileSync(path.join(OUT, 'log.css'), render.buildLogCss(), 'utf8');
  fs.writeFileSync(path.join(OUT, 'log-data.json'), JSON.stringify(data, null, 2) + '\n', 'utf8');

  for (const asset of ['style.css', 'script.js']) {
    const src = path.join(SITE, asset);
    if (fs.existsSync(src)) fs.copyFileSync(src, path.join(OUT, asset));
  }
  const icon = path.join(__dirname, '..', 'app', 'icon.png');
  if (fs.existsSync(icon)) fs.copyFileSync(icon, path.join(OUT, 'log-icon.png'));

  console.log(`预览已生成：${path.join(OUT, 'log.html')}（${entries.length} 条日志 / ${violations.length} 条违纪）`);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
