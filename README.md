# bicqa-plugin —— KES 性能分析 + BIC-QA 工具集（DSH 插件）

在 [DeepSeek Harness（DSH）](https://github.com/deepseek-ai/deepseek-harness) 内为
**KingbaseES（KES）** 提供一站式性能分析与数据库知识问答能力：

- **KWR 报告生成 → BIC-QA 深度分析 → 官方 HTML 分析报告自动取回**（异步发起，5-10 分钟后台完成）
- BIC-QA 数据库知识问答 / AWR / 日志 / 慢 SQL 分析（默认异步 + 流式取回，不阻塞等待）
- DSH 设置界面配置 API Key（`bicqa` 设置卡片）
- npm 发布 2 个 BIC-QA 包；KES 组件经本仓库开源分发（含修复版 kb 驱动）

## 快速开始

```bash
# 1. 安装已发布的 2 个 BIC-QA 包
dsh plugin --profile web add @dbaiops/bicqa-plugin
dsh plugin --profile web add @dbaiops/bicqa-settings-ui
#    （bicqa-settings-ui 是设置界面卡片，新增后重启 DSH 生效）

# 2. KES 组件（未发 npm，从本仓库分发）
git clone https://github.com/xuji755/bicqa-plugin.git
#    按 README-install.md 的 file:// 方式挂载 kes-perf-plugin（仓库自带修复版 kb 驱动）

# 3. 配置：工作区根放 bicqa.config.json（参考 bicqa.config.example.json；apiKey 必填）
# 4. 重启 DSH，新会话即可使用工具 + 设置界面卡片
```

> 完整安装手册见 [README-install.md](./README-install.md)，发布说明见 [PUBLISH.md](./PUBLISH.md)
> （当前发布 2 个 bicqa 包；KES 相关包通过本仓库开源分发）。

## 提供的能力

| 组件 | 工具 | 用途 |
|---|---|---|
| `@dbaiops/kes-perf-plugin` | `kes_kwr_report` / `kes_perf_analyze` / `kes_perf_fetch` / `kes_perf_status` / `kes_sql_debug` | KWR 生成、关键指标采集、BIC-QA 深度分析（异步 + 官方 HTML 报告取回） |
| `@dbaiops/bicqa-plugin` | `bicqa_ask`（默认异步流式）/ `bicqa_fetch` / `bicqa_ping` / `bicqa_status` 等 13 个 | BIC-QA 问答 / 报告分析 / 会话管理；设置命名空间 |
| `@dbaiops/bicqa-settings-ui` | 浏览器设置卡片 | DSH 设置 → 插件配置 渲染 `bicqa` 表单 |
| `@dbaiops/dsh-kes-bicqa` | bundle 聚合包 | `dsh plugin add` 一键安装全部 |

## 仓库结构

```
bicqa-plugin/
├─ kes-perf-plugin/          # KES 性能分析插件（5 工具）
├─ bicqa-plugin/             # BIC-QA 工具集（13 工具 + 设置命名空间）
├─ bicqa-settings-ui/        # 浏览器端设置卡片（dsh.client 双面包）
├─ dsh-kes-bicqa/            # bundle 聚合包（dsh.bundle.patch）
├─ driver/nodejs/            # 修复后的 KES 官方 Node 驱动（kb，vendored，clone 即用）
├─ scripts/                  # 维护脚本（版本号统一）
├─ samples/                  # 演示数据（合成的 KWR 采集报告、样例日志，供 bicqa_ask 文件分析体验）
├─ .github/workflows/        # 发布工作流（tag → 自动发布 npm）
├─ README-install.md         # 详细安装手册（依赖/配置/两种安装方式/验证/排障）
├─ PUBLISH.md                # 发布指南（npm 账号/发布步骤/自检）
├─ README-kb-driver.md       # kb 驱动修复说明
├─ bicqa.config.example.json # 配置模板（不含密钥）
└─ LICENSE                   # MIT
```

## 配置说明（`bicqa.config.json`）

```json
{
  "apiKey": "sk-你的BIC-QA_API_KEY",          // 必填；为空则 BIC-QA 功能不启用
  "baseUrl": "https://api.bic-qa.com",
  "outputDir": "bicqa-reports",
  "kes": {
    "dbUrl": "postgresql://USER:PASSWORD@HOST:5432/kingbase",   // 必填，需读写权限
    "mcpServerJs": "node_modules/@modelcontextprotocol/server-postgres/dist/index.js",
    "driverNodePath": "node_modules/kb/node_modules",            // 可选；默认相对插件目录
    "topn": 30
  }
}
```

配置优先级：**插件行 config > bicqa.config.json > DSH 设置界面（settings）> 环境变量**。

## 开发与维护

- 开发/贡献/提交规范见 [CONTRIBUTING.md](./CONTRIBUTING.md)
- 发布流程（npm 账号、一键发布、自检）见 [PUBLISH.md](./PUBLISH.md)
- 修改插件代码后：递增 `cordis.patch.yml` 中 `?v=N` 或重启 DSH（Node 按 URL 缓存 ESM 模块）

## 安全须知

- **绝不提交** `bicqa.config.json`（含 API Key 与数据库口令）；仓库只提供 `bicqa.config.example.json`
- 设置界面 API Key 字段为"仅写入"（schema 标记 `role('secret')`，值不下发浏览器）
- KES 连接串建议使用最小权限账号

## License

[MIT](./LICENSE) © 2026 xuji755
