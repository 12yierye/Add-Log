# Add-Log

社团日志的录入工具：在桌面端填表，直接把结果写进资源机站点的 `log.html`，并自动 commit / push。

配套站点仓库：`12yierye/Resources-Site`（`I:\nginx-1.30.4\html`）。

## 它能做什么

- **快速记录**：打开就能写，日期默认今天，时间默认当前时刻，可用 `Ctrl + S` 保存
- **事件时间**：支持「时间点」（一瞬间）、「时间段」（区间，自动算时长）、「只记日期」三种
- **违纪记录**：姓名 + 等级（轻微 / 一般 / 严重）+ 处理方式 + 说明，可留空，可一条日志挂多条
- **自定义事件**：标题、详情、日期全部手填，日期可以往前推到任意一天
- **随时改、随时删**：左侧列表点开就是编辑，删除按唯一 id 匹配，不做内容比对
- **同步到站点**：保存即重写 `log.html` 与 `log.css`，可选自动 commit、push
- **页面自动排版**：日志页按月份分组、按日期倒序，顶部有统计条和违纪汇总

## 快速开始

```bat
:: 开发运行（首次会自动 npm install）
start.bat

:: 或者
npm install
npx electron .
```

打包免安装版本：

```bat
npm run dist
:: 产物：dist\Add-Log-1.0.0-portable.exe
```

便携版会把 `data/` 放在 exe 同级的目录里，整个文件夹拷走就能继续用。

## 目录结构

```
Add-Log/
├─ app/                 渲染进程界面（原生 HTML/CSS/JS，无框架、无构建）
│  ├─ index.html
│  ├─ app.css           深色界面
│  └─ app.js            列表、表单、快捷键
├─ electron/            主进程
│  ├─ main.js           窗口与 IPC
│  ├─ preload.js        contextBridge 暴露的接口
│  ├─ config.js         路径、配置读写、原子写入
│  ├─ store.js          数据模型与增删改查（logs.json）
│  ├─ render.js         log.html / log.css 生成器
│  ├─ sync.js           写盘流水线（备份 → 写入 → git）
│  ├─ git.js            commit / push
│  └─ devhooks.js       仅自检用（截图、端到端填表）
├─ tools/
│  ├─ preview.js        离线渲染一份预览页到 .preview/
│  └─ smoke.js          数据层 + 写入流水线冒烟测试
└─ data/                运行时数据（已 gitignore）
   ├─ logs.json         唯一数据源
   ├─ logs.prev.json    上一版备份
   ├─ config.json       站点目录、git 开关
   └─ backups/          接管前的旧 log.html 备份
```

## 数据模型

`data/logs.json`：

```json
{
  "schema": 1,
  "updatedAt": "2026-12-14T10:10:20.000Z",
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
      "violations": [
        { "member": "张三", "level": "轻微", "action": "口头警告", "note": "迟到 12 分钟" }
      ],
      "createdAt": "2026-12-14T10:10:20.000Z",
      "updatedAt": "2026-12-14T10:10:20.000Z"
    }
  ]
}
```

- `kind`：`event` / `custom` / `violation`，只影响页面上的强调色
- `timeMode`：`point` / `range` / `allday`
- `violations`：可以为空数组；成员、处理方式、说明全空的行会被自动丢弃
- 编辑与删除**只按 `id`** 匹配

## 写入规则

1. 先检查目标目录是否存在
2. 旧 `log.html` 若没有生成标记，先备份到 `data/backups/`（不放进 web 根目录）
3. 原子写入 `log.css` 与 `log.html`
4. 按设置执行 `git add log.html log.css` → `commit` → `push`

`log.html` 是静态生成的页面：不依赖前端脚本取数，双击打开、nginx 托管、禁用 JS 都能正常显示。生成时整份数据会以 JSON 内嵌在页面底部，`data/logs.json` 丢了可以「从 log.html 恢复数据」。

### 页面结构

- 顶部统计条：记录数 / 违纪数 / 最近更新
- 违纪汇总：按成员聚合次数与等级，没有违纪时整块不输出
- 时间轴：按月份分组，卡片显示日期 + 星期 + 时间（含时长）+ 状态标签
- 卡片内违纪块：姓名、等级色标、处理方式、说明

## 首次接管

如果 `log.html` 还是手写的静态条目，第一次启动会自动解析 `.log-item` 把它导入 `logs.json`，并备份原文件，不会丢内容。

## 故障排查

| 现象 | 处理 |
| --- | --- |
| `git push` 报 `schannel: CRYPT_E_NO_REVOCATION_CHECK` | 设置里勾选「推送失败时允许跳过 TLS 证书校验」（本机证书吊销检查被代理阻断） |
| push 报认证失败 | 先在命令行手动 `git push` 一次，让凭据管理器记住账号 |
| 目标目录不是 git 仓库 | 检查设置里的站点目录，或忽略该提示（仍会写入文件） |
| 写入后页面没变化 | 浏览器强制刷新，或确认 nginx 指向的就是这个目录 |

## 开发自检

```bat
node tools/smoke.js                        :: 22 项数据层/写入断言
node tools/preview.js                      :: 生成 .preview/log.html 预览
```

截图与端到端（仅开发用）：

```bat
set ADD_LOG_E2E=1
set ADD_LOG_CAPTURE=H:\Programs\Add-Log\.preview\ui.png
npx electron .
```
