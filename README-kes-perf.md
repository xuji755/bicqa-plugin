# KES 性能分析插件（kes-perf）

DSH 内一键完成 **KingbaseES 性能采集 → BIC-QA 智能分析** 的自动化工作流，分析报告直接显示在前端面板。支持**异步发起**（分析约 5-10 分钟，发起后立即返回，稍后用 `kes_perf_fetch` 取结果）。

## 架构

```
kes-perf 插件（动态 Cordis，Host + Client）
├─ Host（编排层）
│  ├─ 自带 KES 驱动客户端：subprocess 拉起 node，用金仓官方驱动 kb（已修复 Node24/SCRAM bug）直连
│  ├─ 自带 MCP 客户端：subprocess 拉起 MCP server（server-postgres）→ JSON-RPC 查询 KES（只读采集）
│  ├─ 自带 BIC-QA 客户端：curl 直连 Open API（建会话/传附件/SSE 问答，默认问题禁工具）
│  ├─ kes_kwr_report   【功能一】官方 HTML KWR 报告 → BIC-QA 分析（默认异步）
│  ├─ kes_perf_analyze 【功能二】关键指标采集 → BIC-QA 分析（默认异步）
│  ├─ kes_perf_fetch   取回异步任务结果（taskId / conversationId）
│  ├─ kes_perf_status  状态概览（配置/最近分析/进行中任务）
│  ├─ kes_sql_debug    调试：用修复后的 kb 驱动执行任意 SQL
│  └─ harness.handle('kes-perf:latest') → 最新报告（供前端面板）
└─ Client（前端）
   └─ tool.view.cordis 面板：任务状态（分析中/完成/失败）+ 报告标题/窗口/文件路径 + Markdown 预览（刷新）
```

> 说明：动态插件无法通过工具注册表调用其他工具（受限 ctx 只暴露 schema 投影），
> 故 kes-perf 自带轻量客户端，**复用同一个 MCP server 二进制与同一 BIC-QA API**。

## 配置（bicqa.config.json 的 kes 段）

```json
{
  "apiKey": "sk-...",                     // BIC-QA API Key（kes 插件也用它）
  "baseUrl": "https://api.bic-qa.com",
  "outputDir": "bicqa-reports",
  "kes": {
    "dbUrl": "postgresql://system:system@192.168.32.100:54321/kingbase",
    "mcpServerJs": "D:\\bic-qa\\mcp\\node_modules\\@modelcontextprotocol\\server-postgres\\dist\\index.js",
    "topn": 30
  }
}
```

KES 驱动为金仓官方 Node 驱动（包名 `kb`，目录 `D:\bic-qa\driver\nodejs`，已修复 Node 24 兼容与
SCRAM-SHA-256 握手 bug，详见 `README-kb-driver.md`）。服务器要求 SCRAM-SHA-256，`perf.kwr_report`
需读写连接（`kwr_report` 内部 CREATE VIEW），故功能一用 kb 驱动直连而非只读 MCP。

## 使用流程（异步推荐）

```
1. kes_kwr_report(beginSnap, endSnap)      → 立即返回 taskId + conversationId + status: running
2. （5-10 分钟后）kes_perf_fetch(taskId)   → 返回完整分析，前端面板同步更新
   （或 kes_perf_fetch(conversationId) 兜底）
```

- 默认 `async: true`；传 `async: false` 则阻塞等待完整结果（可能长达 5-10 分钟）。
- 分析问题默认附带"请勿调用任何工具、请勿生成文件、直接把完整分析文本写在回答中"，
  避免 BIC-QA agent 陷入 `write_file` 工具循环导致 curl 单向流超时。
- 报告文件名带时间戳（如 `kwr_report_822_823_20260826T200342.html`），避免 BIC-QA 对同名
  附件缓存/复用，每次分析都是新文件身份。

## 功能

### 功能一：kes_kwr_report（完整 KWR 报告）
- 用修复后的 kb 驱动直连执行 `SELECT * FROM perf.kwr_report(begin, end, 'html')`，生成官方
  HTML 报告（实测约 331KB / 1.6s）→ 存本地 → 上传 BIC-QA 分析
- BIC-QA 侧使用 `kingbase-kwr-report-analysis` 技能深度分析，**生成正式的 HTML 深度分析报告
  文件**（`<源文件名>_<task-id>_analysis.html`），插件自动从 file 事件/回答链接提取路径并
  下载到本地 `kwr_analysis_<b>_<e>_<ts>.html`
- **兜底**：若 BIC-QA 未提供官方 HTML 文件（如分析简单直接文本输出），则把回答正文渲染为
  自包含 HTML 落盘（`downloadNote` 标注来源）
- **自动降级**：若官方函数失败，自动改用综合采集合成报告（`reportSource: synthesized`）

### 功能二：kes_perf_analyze（关键指标）
通过 MCP server 采集并分析：
- **LOAD PROFILE**（每秒事务/读写/行操作/temp/死锁）
- **缓冲区命中率**
- **TIME MODEL**（前台 DB Time 分布）
- **Top 等待事件**（窗口增量）
- **Top SQL**（ksh_history_data + ksh_statements ASH 采样）

组装 Markdown 数据包 → BIC-QA 诊断 → 分析 md 落盘

### 参数（两功能通用）
- `beginSnap` / `endSnap`：快照窗口，缺省自动取最近两个
- `async`：异步发起（默认 true；false 则同步等待）
- `analyze`：是否交给 BIC-QA（默认 true）
- `question` / `title`：自定义分析问题与会话标题

## 输出文件（outputDir，默认 bicqa-reports/）

| 文件 | 内容 |
|---|---|
| `kwr_report_<b>_<e>_<ts>.html` | 官方 KWR 报告（原始） |
| `kwr_synth_<b>_<e>_<ts>.md` | 合成数据包（降级时） |
| `kwr_analysis_<b>_<e>_<ts>.html` | 功能一分析报告（自包含 HTML，BIC-QA 回答渲染） |
| `kes_perf_<b>_<e>_<ts>.md` | 功能二采集数据包 |
| `kes_perf_analysis_<b>_<e>_<ts>.html` | 功能二分析报告（自包含 HTML） |
| `kes_tasks.json` | 异步任务状态（内存 + 落盘，插件重启可恢复） |

> 原始 KWR 报告（`kwr_report_*.html`）与 BIC-QA 分析报告（`kwr_analysis_*.html`）为两个不同文件，
> 注意区分；分析正文同时在工具返回值 `analysis` 字段与前端面板展示。

## 前端面板
运行插件后，会话里的 cordis 运行卡片上会出现 **KES 性能分析面板**：显示任务状态
（⏳ 后台分析中 / 完成 / 失败）、会话 ID、文件路径与报告 Markdown 预览（可展开全文/刷新）。

## 已知限制
- MCP server 为只读（SELECT），`kwr_report` 因内部 CREATE VIEW 不可用 → 功能一改用 kb 驱动直连。
- Top SQL 依赖 ASH 采样（ksh_history_data），空闲窗口可能为空。
- BIC-QA 深度分析约需 5-10 分钟，SSE 等待上限 15 分钟；超时任务会标记 error，可用
  conversationId 到 BIC-QA 侧（bicqa_session_detail）核对。
