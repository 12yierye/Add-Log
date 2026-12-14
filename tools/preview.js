'use strict';

/**
 * 离线预览：不启动 Electron，用同一套生成器把示例数据渲染到 .preview/ 下，
 * 方便直接看 log.html 的效果（也用于改样式后快速比对）。
 *   node tools/preview.js
 */

const fs = require('fs');
const path = require('path');
const store = require('../electron/store');
const render = require('../electron/render');

const OUT = path.join(__dirname, '..', '.preview');
const SITE = 'I:\\nginx-1.30.4\\html';

const demo = [
  {
    kind: 'event',
    date: '2026-12-14',
    timeMode: 'range',
    start: '16:40',
    end: '18:30',
    title: '迎新摊位布置',
    content: '在架空层搭好摊位，贴了新的招新海报。\n道具箱和音响暂存在器材室，活动结束后记得还回去。',
    status: '进行中',
    violations: []
  },
  {
    kind: 'violation',
    date: '2026-12-14',
    timeMode: 'point',
    start: '16:10',
    title: '例会迟到',
    content: '',
    status: '',
    violations: [
      { member: '张三', level: '轻微', action: '口头警告', note: '迟到 12 分钟，未提前说明。' }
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
    violations: [
      { member: '李四', level: '一般', action: '书面检讨', note: '无故缺席且未请假。' },
      { member: '王五', level: '严重', action: '暂停活动一次', note: '连续两次缺席，并且没有回复通知。' }
    ]
  },
  {
    kind: 'event',
    date: '2026-11-28',
    timeMode: 'allday',
    title: '社团文化节收尾',
    content: '清点物资，归还借来的桌椅。<script>alert("xss")</script> 这段是故意写进来测试转义的。',
    status: '已完成',
    violations: []
  },
  {
    kind: 'event',
    date: '2026-11-06',
    timeMode: 'point',
    start: '12:30',
    title: '和指导老师碰了个面',
    content: '确认了经费申请的流程，下次把预算表交上去。',
    status: '',
    violations: [
      { member: '张三', level: '轻微', action: '提醒一次', note: '' }
    ]
  }
];

const entries = demo.map(item => store.normalizeEntry(item, null));
const data = { schema: 1, updatedAt: new Date().toISOString(), entries };

fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, 'log.html'), render.renderLogHtml(data, { now: new Date().toISOString() }), 'utf8');
fs.writeFileSync(path.join(OUT, 'log.css'), render.buildLogCss(), 'utf8');

for (const asset of ['style.css', 'script.js']) {
  const src = path.join(SITE, asset);
  if (fs.existsSync(src)) fs.copyFileSync(src, path.join(OUT, asset));
}

console.log('预览已生成：' + path.join(OUT, 'log.html') + `（${entries.length} 条）`);
