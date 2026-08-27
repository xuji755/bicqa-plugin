# DSH × KingbaseES MCP 数据库接入

让 DSH 通过 MCP 直连 KingbaseES（只读），并可把库数据交给 BIC-QA 分析。

## 架构

```
DSH Host
  └─ mcp-client 插件行（cordis.patch.yml: id=mcp-client-kes）
       └─ stdio 子进程: node D:\bic-qa\mcp\node_modules\@modelcontextprotocol\server-postgres\dist\index.js
            └─ pg 驱动（纯 JS）─► KingbaseES V9 @ 192.168.32.100:54321（库: kingbase，用户: system）
工具: mcp__kes__query（只读 SQL 查询）
```

## 配置位置

`C:\Users\jacks\.dsh\profiles\web\cordis.patch.yml`（profile 补丁层，宿主组成）：

```yaml
- insert:
    - id: mcp-client-kes
      name: '@deepseek-ai/dsh-mcp-client'
      config:
        transport: stdio
        serverName: kes
        command: 'C:\Program Files\nodejs\node.exe'
        args:
          - 'D:\bic-qa\mcp\node_modules\@modelcontextprotocol\server-postgres\dist\index.js'
          - 'postgresql://system:system@192.168.32.100:54321/kingbase'
        toolCallTimeoutMs: 60000
        failOnStartupError: false
        reconnect:
          enabled: true
          initialDelayMs: 2000
          maxDelayMs: 30000
          maxAttempts: 10
```

要点：
- **连接串是命令行参数**（server-postgres v0.6.2 规范），不是环境变量
- `command` 必须用绝对路径 `node.exe`（宿主 spawn 环境 PATH 没有 node/npx，且 Windows 上 npx 是 .cmd 无法直接 spawn）
- **patch 补丁层是热监听的**：改完 `cordis.patch.yml` 后 mcp-client 自动重连新 server，**无需重启 DSH**
- `failOnStartupError: false`：数据库不可达时 DSH 照常启动，工具延迟注册并自动重连（最多 10 次，指数退避）
- 连接串含明文口令，仅限本机；换库/换库名改 args 里的 URL 即可
- server 包装在 `D:\bic-qa\mcp\node_modules`（node + npm-cli.js 离线安装，绕开沙箱无网限制）

## 使用

工具 `mcp__kes__query` 直接可用，例如：
```
用 mcp__kes__query 查询当前有哪些表（schemaname/tablename）
用 mcp__kes__query 查 perf 库的 KWR 性能快照（kwr_snap_database 等）
```

只读限制（server-postgres 为 read-only query 工具，禁止非 SELECT 语句），适合巡检/查数。

## 与 BIC-QA 协同（闭环）

```
mcp__kes__query 查库（KWR 性能快照/慢 SQL/统计信息，如 kwr_snap_*、ksh_statements）
  → 结果导出为文件（写入工作区）
  → bicqa_ask(filePaths=[...]) 交给 BIC-QA 分析
  → BIC-QA 报告回落到 bicqa-reports/
```

## 升级路径

- 需要读写/EXPLAIN/表结构浏览等更多工具 → 换 `crystaldba/postgres-mcp`（config 用 env: DATABASE_URI），改配置后热生效
- 需要 Oracle → 装 Oracle Instant Client + oracledb 系 MCP server（另配一个 mcp-client 行）
- 生产环境口令安全 → 后续可改用 DSH 凭据服务，避免明文

## 排查

- 工具未出现/掉线：看 DSH 日志中 `mcp-client(kes)` 相关行（连接失败会告警+重试）
- 连接串错误：直接跑 `node D:\bic-qa\mcp\node_modules\@modelcontextprotocol\server-postgres\dist\index.js 'postgresql://...'` 看 stderr
- 连库测试脚本：`D:\bic-qa\probe` 下的 pg 驱动与验证脚本可复用（TCP 测试 + 版本 + 库列表）
