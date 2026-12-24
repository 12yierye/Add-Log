'use strict';

/**
 * 演示环境：把 .preview 里的示例数据布置成一个「假站点 + 假数据目录」，
 * 让应用在这个环境里启动，既能看到充实界面，又完全不碰真实数据。
 *
 *   node tools/demo-env.js
 *   PORTABLE_EXECUTABLE_DIR=<项目>/.preview/appdata npx electron .
 */

const fs = require('fs');
const path = require('path');
const sharp = require('sharp');

const OUT = path.join(__dirname, '..', '.preview');
const SITE = path.join(OUT, 'demo-site');
const APP = path.join(OUT, 'appdata');

process.env.PORTABLE_EXECUTABLE_DIR = APP;
const store = require('../electron/store');

async function main() {
  fs.mkdirSync(SITE, { recursive: true });
  fs.mkdirSync(path.join(APP, 'data'), { recursive: true });

  const members = [
    store.normalizeMember({ name: '张三', note: '2024 级 / 宣传部' }),
    store.normalizeMember({ name: '李四', note: '2024 级' }),
    store.normalizeMember({ name: '王五', note: '2025 级' }),
    store.normalizeMember({ name: '赵六', note: '2025 级 / 后勤' })
  ];

  const rawEntries = [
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
      content: '清点物资，归还借来的桌椅。',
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
      tags: ['经费'],
      author: '张三'
    },
    {
      kind: 'event',
      date: '2026-10-22',
      timeMode: 'range',
      start: '18:00',
      end: '20:00',
      title: '十月例会',
      content: '讨论迎新流程，确定了各组的对接人。',
      status: '已完成',
      author: '王五'
    },
    {
      kind: 'event',
      date: '2026-09-17',
      timeMode: 'range',
      start: '16:40',
      end: '18:30',
      title: '社团招新活动',
      content: '架空层摆摊，收到了 30 多份报名表。',
      status: '已完成',
      tags: ['招新'],
      author: '李四',
      attachments: [{ file: 'images/log/lg-demo-a/2.jpg', name: '招新现场.jpg' }]
    },
    {
      kind: 'event',
      date: '2025-10-18',
      timeMode: 'range',
      start: '09:00',
      end: '11:30',
      title: '去年的社团开放日',
      content: '跨年条目，用来检查年份分组。',
      status: '已完成',
      author: '张三'
    }
  ];

  const rawViolations = [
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
      member: '李四',
      level: '一般',
      action: '书面检讨',
      note: '无故缺席且未请假。',
      author: '张三'
    },
    {
      date: '2026-12-09',
      start: '19:10',
      member: '王五',
      level: '严重',
      action: '暂停活动一次',
      note: '连续两次缺席，并且没有回复通知。',
      author: '张三'
    },
    {
      date: '2026-11-06',
      start: '12:35',
      member: '张三',
      level: '轻微',
      action: '提醒一次',
      note: '',
      author: '王五'
    },
    {
      date: '2026-10-22',
      start: '18:05',
      member: '赵六',
      level: '一般',
      action: '口头警告',
      note: '值班未到岗。',
      author: '李四'
    }
  ];

  const entries = rawEntries.map(item => store.normalizeEntry(item, null, members));
  const violations = rawViolations.map(item => store.normalizeViolation(item, null, members));
  const data = { schema: 3, updatedAt: new Date().toISOString(), members, entries, violations };
  store.saveStore(SITE, data);

  // 页面与素材
  const render = require('../electron/render');
  const now = data.updatedAt;
  fs.writeFileSync(path.join(SITE, 'log.html'), render.renderLogHtml(data, { now }), 'utf8');
  fs.writeFileSync(path.join(SITE, 'log.css'), render.buildLogCss(), 'utf8');
  fs.writeFileSync(path.join(SITE, 'log-data.json'), JSON.stringify(data, null, 2) + '\n', 'utf8');
  for (const f of ['style.css', 'script.js']) {
    const src = path.join('I:\\nginx-1.30.4\\html', f);
    if (fs.existsSync(src)) fs.copyFileSync(src, path.join(SITE, f));
  }
  const icon = path.join(__dirname, '..', 'app', 'icon.png');
  fs.copyFileSync(icon, path.join(SITE, 'log-icon.png'));

  const imgDir = path.join(SITE, 'images', 'log', 'lg-demo-a');
  fs.mkdirSync(imgDir, { recursive: true });
  const colors = ['#3b4a5a', '#5a4a3b', '#3b5a48'];
  await Promise.all(
    colors.map((c, i) =>
      sharp({ create: { width: 800, height: 600, channels: 3, background: c } })
        .jpeg({ quality: 80 })
        .toFile(path.join(imgDir, `${i + 1}.jpg`))
    )
  );

  fs.writeFileSync(
    path.join(APP, 'data', 'config.json'),
    JSON.stringify(
      {
        activeDir: SITE.replace(/\\/g, '/'),
        sites: [{ dir: SITE.replace(/\\/g, '/'), name: '演示站点', addedAt: new Date().toISOString() }],
        window: { width: 1280, height: 860 }
      },
      null,
      2
    ),
    'utf8'
  );

  console.log('演示环境：' + SITE);
  console.log('数据目录：' + path.join(APP, 'data'));
  console.log('启动：PORTABLE_EXECUTABLE_DIR=' + APP + ' npx electron .');
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
