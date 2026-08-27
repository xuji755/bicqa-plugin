# BIC-QA × DeepSeek Harness 集成插件

本插件让 DSH 会话内可以直接调用 **BIC-QA Open API**（https://api.bic-qa.com）做数据库知识查找、问答、AWR/日志分析。

## 1. 配置

编辑 `bicqa.config.json`，填入你的 API Key：

```json
{
  "apiKey": "sk-xxxxxxxx...",
  "baseUrl": "https://api.bic-qa.com",
  "language": "zh-CN",
  "timeoutMs": 300000,
  "outputDir": "bicqa-reports",
  "curlPath": "curl.exe",
  "maxUploadBytes": 20971520,
  "autoDownloadReports": true
}
```

- API Key 在 https://www.bic-qa.com 「个人中心 → API Key」创建，只展示一次，请妥善保存。
- 改完配置后，在会话里让模型调用一次 `bicqa_reload_config`（或重启插件）即可生效。

## 2. 提供的工具（Host 端动态模型工具）

| 工具 | 作用 |
| --- | --- |
| `bicqa_status` | 查看配置/会话状态（Key 已脱敏），不联网 |
| `bicqa_ping` | 连通性与鉴权自检（调用会话列表接口） |
| `bicqa_ask` | **主入口**：知识问答 / 携带文件（AWR 报告、日志、SQL 等）分析；自动建会话、上传附件、SSE 流式问答、下载生成报告到本地 |
| `bicqa_create_session` | 显式创建会话 |
| `bicqa_upload_attachment` | 低层：上传附件（需自行生成 batchId） |
| `bicqa_delete_attachment` | 删除未发送附件 |
| `bicqa_download_file` | 下载会话生成的文件 |
| `bicqa_stop_session` | 停止进行中的远端回答 |
| `bicqa_session_detail` | 查询会话历史（可顺带下载其中文件） |
| `bicqa_rename_session` | 重命名会话 |
| `bicqa_list_sessions` | 分页查询会话列表（可模糊搜标题） |
| `bicqa_reload_config` | 重新加载配置文件 |

## 3. 典型用法

```
# 数据库知识查找 / 问答
请用 bicqa_ask 问 BIC-QA："Oracle 中 log file sync 等待事件高是什么原因？"

# AWR 分析（文件在 DSH 工作区）
请用 bicqa_ask 分析 D:\bic-qa\awr\awrrpt_ORCL_1_4255_4256.html，问题："请分析这份 AWR 报告的风险"

# 日志分析
请用 bicqa_ask 分析 D:\bic-qa\logs\alert_orcl.log，问题："这份告警日志有什么异常？"

# 多轮追问（复用会话）
用 bicqa_ask 继续问："针对刚才的报告，shared pool 需要调整吗？"，conversationId 用上一次返回的
```

## 4. 与 DSH 数据库接入的协同（未来方向）

当前 BIC-QA 通过「上传文件」接受数据。DSH 侧接入数据库后，协同链路为：

```
DSH 连接数据库（如 PostgreSQL/Oracle）
  → 导出 AWR 报告 / 慢 SQL / 日志 / 巡检脚本输出到工作区
  → 调用 bicqa_ask(filePaths=[...]) 交给 BIC-QA 分析
  → BIC-QA 生成的分析报告回落到 bicqa-reports/ 目录
  → DSH 可继续基于报告做后续处置
```

`bicqa_ask` 的 `filePaths` 参数就是这条链路的接口；多个文件用同一个批次上传，BIC-QA 会一起分析。

## 5. 注意事项

- API Key 仅存于本地配置文件，只通过 `Authorization: Bearer` 头发送，不会出现在工具返回内容中。
- 流式聊天接口限流 20 次/分钟，下载 30 次/分钟；429 时请退避重试。
- 聊天可能耗时较长，默认超时 300 秒，可在配置中调整 `timeoutMs`。
- 下载的报告默认保存到 `bicqa-reports/`（配置 `outputDir` 可改）。
- 插件为动态 Cordis 插件，重启 DSH 后需重新运行；会话状态保存在 `bicqa.config.json.state.json`，可跨插件重启复用。
