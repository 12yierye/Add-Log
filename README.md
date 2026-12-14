# Add-Log

社团日志的桌面工具：填表即写进资源机站点的 `log.html`，自动排版、可选自动 commit / push。

配套站点仓库：`12yierye/Resources-Site`（`I:\nginx-1.30.4\html`）。

## 功能

**日志**
- 打开即写，日期默认今天，时间默认当前时刻，`Ctrl + S` 保存、`Ctrl + N` 新建
- 时间三种模式：**时间点**（一瞬间）、**时间段**（区间，自动算时长）、**只记日期**
- **违纪记录**：成员 + 等级（轻微/一般/严重）+ 处理方式 + 说明；可留空、可一条日志挂多条
- **自定义事件**：标题、详情、日期全手填，日期可往前推到任意一天
- **图片附件**：选择、拖拽、`Ctrl + V` 粘贴；自动压缩到 1600px 宽，存进站点 `images/log/`
- **标签**：最多 5 个，页面上显示成 `#标签`
- 搜索（标题/内容/成员/标签）、按类型筛选、按 id 编辑与删除
- **回收站**：删除先进回收站，可恢复；彻底删除会连图片一起清掉

**成员**
- 成员库（姓名 + 备注），违纪行可直接从成员里选人
- 改名会同步更新历史日志里的姓名（按 memberId 精确匹配）
- 每人违纪次数与最近发生日期

**统计**
- 概览卡片：总记录 / 本月 / 违纪 / 图片
- 近 12 个月柱状图、违纪等级环形图、违纪排行、最近 18 周活跃热力图（全部手写 SVG，无图表库）

**数据工具**
- 导出 **Markdown**（按月分组）/ **CSV**（Excel 直开）/ **JSON**
- 多站点：每个站点独立数据文件，顶栏可切换，互不串数据
- 从 `log.html` 内嵌数据一键恢复

## 快速开始

```bat
:: 开发运行（首次自动 npm install）
start.bat

:: 打包便携版（会先重新生成图标）
npm run dist
:: 产物：dist\Add-Log-2.0.0-portable.exe
```

便携版把 `data/` 放在 exe 同级目录，整个文件夹拷走就能继续用。

## 图标

`build/icon.svg` → `node build/make-icon.js` → 多尺寸 PNG + `build/icon.ico`（16/24/32/48/64/128/256）。
同一套图标用于 exe、窗口、安装包和日志页 favicon（`log-icon.png`）。

## 目录结构

```
Add-Log/
├─ app/                  渲染进程（原生 HTML/CSS/JS，无框架、无构建）
│  ├─ index.html         四个视图 + 设置 + 导出
│  ├─ app.css            深色界面
│  ├─ app.js             状态、列表、表单、成员、回收站、站点
│  ├─ charts.js          手写 SVG 图表（柱状/环形/排行/热力）
│  └─ icon.png
├─ build/
│  ├─ icon.svg           图标源文件
│  ├─ make-icon.js       栅格化 + ICO 打包（sharp）
│  └─ icon.ico / icon.png / png/
├─ electron/
│  ├─ main.js            窗口与 IPC
│  ├─ preload.js         contextBridge 接口
│  ├─ config.js          路径、多站点配置、原子写入
│  ├─ store.js           数据模型（schema 2）与增删改查
│  ├─ attachments.js     图片压缩、落盘、安全删除
│  ├─ render.js          log.html / log.css 生成器
│  ├─ sync.js            写盘流水线（备份 → 写入 → git）
│  ├─ exporter.js        Markdown / CSV / JSON
│  ├─ git.js             commit / push
│  └─ devhooks.js        仅自检用（截图、填表、切视图）
├─ tools/
│  ├─ preview.js         离线渲染预览页
│  ├─ demo-env.js        生成隔离的演示站点 + 演示数据目录
│  └─ smoke.js           45 项断言
└─ data/                 运行时数据（已 gitignore）
   ├─ config.json        站点列表、git 开关
   ├─ sites/<目录名>-<hash>/logs.json
   ├─ sites/.../logs.prev.json
   └─ backups/           接管前的旧 log.html 备份
```

## 数据模型（schema 2）

```json
{
  "schema": 2,
  "updatedAt": "2026-12-14T10:37:00.000Z",
  "members": [
    { "id": "mb-xxx", "name": "张三", "note": "2024 级 / 宣传部", "active": true, "createdAt": "...", "updatedAt": "..." }
  ],
  "entries": [
    {
      "id": "lg-mxn3yafa-qqb8",
      "kind": "event",
      "date": "2026-12-14",
      "timeMode": "range",
      "start": "16:40",
      "end": "18:30",
      "title": "迎新摊位布置",
      "content": "第一行\n第二行",
      "status": "进行中",
      "tags": ["招新", "物料"],
      "violations": [
        { "memberId": "mb-xxx", "member": "张三", "level": "轻微", "action": "口头警告", "note": "迟到 12 分钟" }
      ],
      "attachments": [
        { "file": "images/log/lg-mxn3yafa-qqb8/1.jpg", "name": "摊位正面.jpg", "w": 1600, "h": 1200, "size": 182000 }
      ],
      "createdAt": "...",
      "updatedAt": "...",
      "deletedAt": ""
    }
  ]
}
```

- `kind`：`event` / `custom` / `violation`，只影响页面强调色
- `deletedAt` 非空 = 在回收站，不参与页面生成，但保留在内嵌数据里（保证可恢复）
- 编辑、删除、改名同步**只按 id** 匹配，不做内容比较

## 写入规则

1. 检查目标目录
2. 旧 `log.html` 若无生成标记，先备份到 `data/backups/`（不放在 web 根目录，避免被直接访问）
3. 原子写入 `log.css`、`log.html`、`log-icon.png`
4. 按设置 `git add log.html log.css log-icon.png` → `commit` → `push`

`log.html` 是静态生成的：不依赖前端取数，双击打开 / nginx 托管 / 禁用 JS 都能正常显示；整份数据（含回收站条目、成员）以 JSON 内嵌在页面底部，可反向恢复。

### 页面结构

- 统计条：记录数 / 违纪数 / 最近更新
- 近 6 个月柱状图（内联 SVG）
- 违纪汇总：按成员聚合次数与等级
- 年份导航 + 年份/月份分组
- 卡片：日期 + 星期 + 时间（含时长）+ 状态标签、标题、详情、标签、附件相册（最多 6 张，超出显示 +N）、违纪块

## 首次接管

第一次启动若 `log.html` 还是手写的静态条目，会自动解析 `.log-item` 导入并备份原文件，不丢内容。
1.x 的 `data/logs.json` 会自动迁移到 `data/sites/<站点>/`。

## 故障排查

| 现象 | 处理 |
| --- | --- |
| `git push` 报 `schannel: CRYPT_E_NO_REVOCATION_CHECK` | 设置里勾选「推送失败时允许跳过 TLS 证书校验」 |
| push 认证失败 | 命令行手动 `git push` 一次，让凭据管理器记住账号 |
| 附件没显示 | 确认站点目录下存在 `images/log/<entryId>/`，且 nginx 能读到 |
| 页面没变化 | 浏览器强刷；确认 nginx 指向的就是这个目录 |
| 启动即报错 | 检查 `data/config.json` 里的 `activeDir` 是否还存在 |

## 开发自检

```bat
node tools/smoke.js         :: 45 项断言（导入、成员改名同步、回收站、附件、导出、转义…）
node tools/preview.js       :: 生成 .preview/log.html（含示例图片）
node tools/demo-env.js      :: 生成隔离演示环境
```

截图与端到端（仅开发用）：

```bat
set ADD_LOG_E2E=1                       :: 自动填表并保存
set ADD_LOG_VIEW=stats                  :: 截图前切到指定视图
set ADD_LOG_OPEN_INDEX=0                :: 截图前打开第 1 条记录
set ADD_LOG_CAPTURE_SCROLL=1100         :: 截图前滚动表单
set ADD_LOG_CAPTURE=...\ui.png          :: 截图输出路径
npx electron .
```
