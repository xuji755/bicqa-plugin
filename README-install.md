# KES 性能分析插件 + BIC-QA 工具集 —— 详细安装手册

在 DSH（DeepSeek Harness，Web 版）内安装三个静态组件，实现 **KingbaseES KWR 报告生成 →
BIC-QA 深度分析 → 官方 HTML 分析报告自动取回** 的完整自动工作流，以及 BIC-QA 数据库知识问答 /
AWR / 日志 / 慢 SQL 分析能力。

## 0. 组件总览

| 组件 | 类型 | 提供工具 | 说明 |
|---|---|---|---|
| `mcp-client-kes` | 宿主插件行（`@deepseek-ai/dsh-mcp-client`） | `mcp__kes__query` | KingbaseES 只读 SQL 查询（MCP server-postgres） |
| `kes-perf-plugin` | 静态插件包（`D:\bic-qa\kes-perf-plugin`） | `kes_kwr_report` / `kes_perf_analyze` / `kes_perf_fetch` / `kes_perf_status` / `kes_sql_debug` | KWR 报告生成 + BIC-QA 深度分析（异步），自动下载官方 HTML 分析报告 |
| `bicqa-plugin` | 静态插件包（`D:\bic-qa\bicqa-plugin`） | `bicqa_ask`（默认异步+流式取回） / `bicqa_fetch` / `bicqa_ping` / `bicqa_status` / `bicqa_create_session` / `bicqa_upload_attachment` / `bicqa_delete_attachment` / `bicqa_download_file` / `bicqa_stop_session` / `bicqa_session_detail` / `bicqa_rename_session` / `bicqa_list_sessions` / `bicqa_reload_config` | BIC-QA OpenAPI 工具集（知识问答 / AWR/日志分析 / 附件上传 / 报告下载 / 会话管理）；**默认异步发起，`bicqa_fetch` 逐步取回流式结果**，无需长时间阻塞等待 |

> 本机（`D:\bic-qa`）**已完成全部安装**；以下为可复现的完整步骤与原理。

---

## 一、依赖准备（一次性）

| 依赖 | 说明 |
|---|---|
| KingbaseES 实例 | 需开启 KWR 快照（`sys_kwr.enable=on`），并有**读写**账号（`perf.kwr_report` 内部会 CREATE VIEW） |
| KES 官方 Node 驱动 | `D:\bic-qa\driver\nodejs`（包 `kb`，修复了 Node24/SCRAM-SHA-256 bug；换机器见 `README-kb-driver.md`） |
| MCP server | `D:\bic-qa\mcp`（`@modelcontextprotocol/server-postgres`，功能二采集用，只读） |
| BIC-QA API Key | 官网申请：<https://api.bic-qa.com/bic-qa-html/apikey-guide.zhcn.html> |
| curl | Windows 自带 `curl.exe` 即可（配置项 `curlPath` 可换） |

> 换机器时把 `driver/`、`mcp/`、`kes-perf-plugin/`、`bicqa-plugin/` 四个目录整体拷贝即可
> （bicqa-plugin 自带 `node_modules`，内含 schemastery 依赖，见第八节）。

---

## 二、配置 API KEY（两种方式任选，可叠加）

### 方式 ①：配置文件 `bicqa.config.json`（默认，兼容性最好）

插件启动时自动读取 `bicqa.config.json`（按 `bicqa.config.json` → `D:/bic-qa/bicqa.config.json` 顺序找）：

```json
{
  "apiKey": "sk-你的BIC-QA_API_KEY",             // ← 必填：BIC-QA 密钥（kes 插件也用它）
  "baseUrl": "https://api.bic-qa.com",
  "language": "zh-CN",
  "timeoutMs": 300000,
  "outputDir": "bicqa-reports",
  "curlPath": "curl.exe",
  "maxUploadBytes": 20971520,
  "autoDownloadReports": true,
  "kes": {
    "dbUrl": "postgresql://system:system@192.168.32.100:54321/kingbase",
    "mcpServerJs": "D:\\bic-qa\\mcp\\node_modules\\@modelcontextprotocol\\server-postgres\\dist\\index.js",
    "topn": 30
  }
}
```

- `apiKey`：BIC-QA 鉴权密钥，**必须**；`kes.dbUrl`：KES 驱动直连串（读写权限）；`kes.mcpServerJs`：MCP server 入口。
- 改完**无需重启插件**：`kes_perf_status` / `bicqa_reload_config` 每次调用都会重新加载配置。

### 方式 ②：DSH 设置界面（推荐日常使用）

bicqa-plugin 已注册 `bicqa` **设置命名空间**（依赖插件自带 schemastery，见第八节），配套
**浏览器端设置卡片** `bicqa-settings-ui`（注册到 `settings.plugin.item` 槽位，key=`bicqa`）。安装后：

1. 打开 DSH Web 界面 → **设置（Settings）→ 插件配置**；
2. 找到 **「BIC-QA 插件」** 卡片，填写 `apiKey`（仅写入，留空保持当前值）、`baseUrl`、
   `timeoutMs`、`outputDir`、`maxUploadBytes`、`autoDownloadReports` 等字段并**保存**；
3. 立即生效（插件监听变更自动重载），**设置界面里的值优先于 `bicqa.config.json`**（文件里未写的字段回退到文件配置）。

> 卡片显示的前提：① bicqa-plugin 的命名空间已注册（`bicqa_status` 返回 `settingsNamespace`）；
> ② `bicqa-settings-ui` 客户端包已进入浏览器 roster —— **新增该客户端包后必须重启一次 DSH 进程**，
> 重启后再打开设置页即可看到卡片。

---

## 三、安装方式 A：宿主层 patch（全会话共享，本机已装）

在 profile 补丁层 `C:\Users\jacks\.dsh\profiles\web\cordis.patch.yml` 追加（本机已追加且验证通过）：

```yaml
# KES 只读 MCP 接入（可选，功能二采集与 mcp__kes__query 用）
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
        reconnect: { enabled: true, initialDelayMs: 2000, maxDelayMs: 30000, maxAttempts: 10 }

# KES 性能分析静态插件
- insert:
    - id: kes-perf
      name: 'file:///D:/bic-qa/kes-perf-plugin/index.js?v=4'

# BIC-QA OpenAPI 静态插件
- insert:
    - id: bicqa
      name: 'file:///D:/bic-qa/bicqa-plugin/index.js?v=4'

# BIC-QA 设置卡片（浏览器端，Settings → 插件配置 渲染表单；新增后需重启 DSH 生效）
- insert:
    - id: bicqa-settings-ui
      name: 'bicqa-settings-ui'
```

### 关键规则（务必阅读）

1. **必须指向 `index.js`**：Node ESM 目录导入不支持裸目录，`name` 必须是 `file:///.../index.js`
   （或 `file:///.../index.js?v=N`）。
2. **`?v=N` 是模块版本号**：Node 按 URL 缓存 ESM 模块。**只改插件代码不会自动重载**（Web profile 的
   HMR 默认关闭，且只改注释不产生结构差异也不触发重载）。修改插件代码后请**递增 `?v=N`**（如 `?v=4`→`?v=5`）
   强制重新导入，或重启 DSH 进程。
3. 保存 patch 后 loader 热监听**结构性变化**（新增/改名/改 config）并应用；新行一般几秒内生效。
4. 工具型插件只**消费**宿主服务（`subprocess`/`fs`/`timer`/`tools`），不发布服务，因此宿主层直接挂载即可，
   preset 中也不需要 `isolate` realm。

### 使用 skill（推荐，场景与工作流已固化）

工具常驻目录、无需显式指定（模型按请求自动选择）；为明确调用场景已提供技能 **`bicqa-kes`**
（位于 `C:\Users\jacks\.dsh\skills\bicqa-kes\SKILL.md`，技能目录自动监听发现）。
内容：① 场景判定表（kes_* 采集分析 vs bicqa_* 问答/文件分析 vs mcp__kes__query 只读查库）；
② KES 性能分析异步工作流（发起 → 等 5-10 分钟 → `kes_perf_fetch` 取回官方 HTML 报告）；
③ BIC-QA 多轮追问/会话找回/手动下载；④ 参数速查与故障处理。

---

## 四、安装方式 B：agent preset（按会话挂载）

适用：想按会话区分工具集、或做多环境隔离。做法：以 `standard` 预设为基础复制出 `kes-perf` 预设，
追加两个插件行。

1. 复制预设（本机已创建 `C:\Users\jacks\.dsh\.agent-presets\kes-perf\`）：

   ```powershell
   Copy-Item -Recurse `
     'C:\Users\jacks\AppData\Local\npm-cache\_npx\<HASH>\node_modules\@deepseek-ai\dsh\config\agent-presets\standard' `
     'C:\Users\jacks\.dsh\.agent-presets\kes-perf'
   ```
   （`<HASH>` 是实际 npm cache 目录名；也可用 agentPresets 服务的 `copy('standard','kes-perf')`。）

2. 在 `agent.cordis.yml` 末尾追加（工具型插件，无服务发布，无需 realm）：

   ```yaml
   - id: kes-perf
     name: 'file:///D:/bic-qa/kes-perf-plugin/index.js?v=1'

   - id: bicqa
     name: 'file:///D:/bic-qa/bicqa-plugin/index.js?v=1'
   ```

3. 写 `preset.yml` 显示元数据：

   ```yaml
   name: KES 数据库性能分析
   description: 标准编码 Agent + KES 性能分析（KWR + BIC-QA 深度分析）与 BIC-QA 知识问答/报告分析工具集。
   ```

4. 新建会话时选择「KES 数据库性能分析」预设即可；卸载预设即移除工具。
   （注意：宿主层已装插件时，同一会话可能同时看到全局层与 preset 层同名工具——同名以更内层为准，功能一致，无冲突。）

---

## 五、验证安装

对话中直接调用（离线工具，最快）：

```
kes_perf_status   → configLoaded: true、bicqaKeySet: true、dbUrl/driver/outputDir 正确
bicqa_status      → configured: true、settingsNamespace: "bicqa（可在 DSH 设置界面配置）"
bicqa_ping        → HTTP 200，鉴权通过（会话总数 N）
```

完整链路验证（KWR → BIC-QA 分析 → 官方 HTML 报告取回）：

```
kes_kwr_report(beginSnap=822, endSnap=823)
  → 秒回 { ok, reportFile: "...\kwr_report_822_823_<ts>.html", reportBytes: 331065,
           taskId: "kwr-xxxx", conversationId: "...", status: "running" }
（后台 BIC-QA 深度分析约 5-10 分钟：上传报告 → 分析 → 渲染官方 HTML 分析报告）
kes_perf_fetch(taskId="kwr-xxxx")
  → done，analysisFile = "...\kwr_analysis_822_823_<ts>.html"（BIC-QA 官方渲染，数百 KB）
  → downloadNote = "官方HTML分析报告（从回答链接提取，files/download 下载）"
```

> 取回的是 **BIC-QA 官方 HTML 分析报告**（从回答内容 `FINAL_RESPONSE_REQUIRED`/链接块按官方正则提取
> 报告 URL，再走文档 6.5 的 `files/download` API 下载），不是 KWR 原件本身。

---

## 六、工具清单速查

| 工具 | 作用 |
|---|---|
| `kes_kwr_report` | 【功能一】kb 驱动直连 `perf.kwr_report(begin,end,'html')` 生成官方 HTML KWR（文件名带时间戳），交给 BIC-QA 分析；默认异步（立即返回 taskId），`async=false` 同步等待 |
| `kes_perf_analyze` | 【功能二】MCP 采集 LOAD PROFILE/命中率/TIME MODEL/等待事件/Top SQL 组装数据文件 → BIC-QA 分析 |
| `kes_perf_fetch` | 取回异步任务结果（taskId 或 conversationId）；done 时返回完整分析并已下载官方 HTML |
| `kes_perf_status` | 插件状态：配置/driver/MCP/TopN/输出目录/进行中任务（不联网） |
| `kes_sql_debug` | kb 驱动执行任意 SQL（排障用） |
| `bicqa_ask` | 主入口：知识问答/AWR/日志分析；自动建会话、批量上传附件、SSE 流式回答、按规则自动下载报告。**默认 async=true 立即返回 taskId，后台流式生成，用 `bicqa_fetch` 逐步取回**（`async: false` 则阻塞等完整回答） |
| `bicqa_fetch` | 取回异步任务（taskId 或 conversationId）：每次返回截至当前已生成的内容（`partialAnswer`/`answer`）与状态（running/done/error）；done 时报告已自动下载 |
| `bicqa_ping` | 连通性与鉴权自检 |
| `bicqa_status` | 配置与会话状态（Key 脱敏） |
| `bicqa_session_detail` | 会话历史/文件元数据；`extractedFiles` 按官方正则提取可下载文件；`downloadFiles=true` 顺带下载 |
| `bicqa_download_file` | 按 `files/download` 下载指定文件到本地 |
| `bicqa_*` 其余 | create_session / upload_attachment / delete_attachment / stop_session / rename_session / list_sessions / reload_config |

---

## 七、常见问题

| 现象 | 原因与处理 |
|---|---|
| 设置 → 插件配置 看不到「BIC-QA 插件」卡片 | ① 命名空间必须已注册：`bicqa_status` 返回 `settingsNamespace` 非空；**重启早期 settings 服务可能尚未就绪导致注册失败**（插件已用 `ctx.inject(['settings'])` 补注册，`?v=6` 起生效），若仍失败重启一次 DSH；② 浏览器卡片包 `bicqa-settings-ui` 需进入 roster（新增后重启 DSH），并**刷新页面**让 describe 镜像更新 |
| `Invalid schema for function 'xxx': schema must be a JSON Schema of 'type: "object"', got 'type: null'` | 该工具的 `parameters` 是 `{}`（无 `type`），上游模型 API 拒绝。修复：无参工具参数必须写 `{ type: 'object', additionalProperties: false, properties: {} }`。本插件已全部改为 object 根。**这是最容易踩的坑：DSH 注册层接受 `{}`（注解空 schema），但发往模型 API 时会被拒** |
| 修改插件代码后工具还是旧行为 | Node 按 URL 缓存 ESM 模块：递增 patch 里 `?v=N` 或重启 DSH（Web profile 的 HMR 默认关闭；只改注释不触发重载） |
| 动态插件报 `dynamic tool registration must use a tool returned by harness.defineTool(...)` | 动态（cordis 会话内）插件的 `ctx.tools.register` 被守卫，只接受 `harness.defineTool` 产物。静态插件（loader 行）不受此限，用裸定义即可 |
| `Cannot find package '@deepseek-ai/...'` | 插件行的裸包名由 loader 按宿主安装解析；自建插件包放在 DSH 安装之外时，内部不要再裸 import 宿主包（bicqa-plugin 的 schemastery 走自带 node_modules） |
| `缺少 apiKey` / `CONFIG_MISSING` | `bicqa.config.json` 的 `apiKey` 未填，或设置界面未保存；改后调 `bicqa_reload_config` / `kes_perf_status` |
| `KES 驱动查询失败` | 核对 `kes.dbUrl` 可达、账号有读写权限（`perf.kwr_report` 内部 CREATE VIEW，只读连接会报错）、kb 驱动已修复（README-kb-driver.md） |
| 工具不可见 | ① patch 行是否生效（loader 对结构性变化热应用）；② 是否用了 `file:///.../index.js`（不能裸目录）；③ preset 方式确认会话选对预设 |
| 分析长时间 running | BIC-QA 深度分析约 5-10 分钟；超 15 分钟可用 `bicqa_session_detail(conversationId)` 核对远端会话 |
| 官方 HTML 下载失败 | 偶发网络问题；插件自动回退为回答正文渲染（`downloadNote` 会注明来源） |
| `settings namespace "bicqa" is already registered` | bicqa-plugin 被同时挂在宿主层与 preset 层，两个实例都注册同一命名空间；宿主层已装时 preset 里可省略 bicqa 行，或忽略该日志（工具不受影响） |

---

## 八、文件结构与依赖

```
D:\bic-qa\
├─ bicqa.config.json          # 共享配置（apiKey 必填；kes 段给 kes-perf 用）
├─ driver\nodejs\             # KES 官方 Node 驱动（包 kb，已修复）
├─ mcp\                       # @modelcontextprotocol/server-postgres（只读采集）
├─ bicqa-reports\             # 报告输出目录（KWR 原件 + *_analysis.html 官方分析报告 + kes_tasks.json）
├─ kes-perf-plugin\
│  ├─ package.json            # name: kes-perf-plugin, type: module
│  ├─ index.js                # 插件主体：kb 驱动直连 + MCP 采集 + BIC-QA 客户端 + 异步任务 + 5 工具
│  └─ apply-diag.json         # 调试产物：每次 apply 的注册结果（注册失败排查用）
├─ bicqa-plugin\
│  ├─ package.json            # name: bicqa-plugin, type: module；dependencies: @deepseek-ai/schemastery
│  ├─ index.js                # BIC-QA OpenAPI 客户端 + 设置命名空间 + 12 工具
│  └─ node_modules\@deepseek-ai\{schemastery,cosmokit}, @standard-schema\spec
│                             # schemastery 依赖（设置界面渲染 schema 用；换机器需整体拷贝或 npm install）
├─ bicqa-settings-ui\         # （位于 C:\Users\jacks\.dsh\profiles\web\node_modules\）
│  ├─ package.json            # name: bicqa-settings-ui, dsh.client.platform: web, exports["./client"]
│  ├─ index.js                # Host 半占位插件（loader 行挂载用）
│  └─ client.js               # 浏览器半：settings.plugin.item 卡片（key=bicqa），渲染设置表单
├─ verify-static-plugins.mjs  # 诊断脚本：模拟 loader + 真实 register 校验（含 object 根参数检查）
└─ check-preset-yaml.mjs      # 诊断脚本：校验 preset 组合文件 YAML 语法
```

两个插件共用 `bicqa.config.json`（`apiKey` 必填）；kes-perf 额外读 `kes` 段（dbUrl/mcpServerJs/topn）。
bicqa-plugin 的设置命名空间值**优先于**配置文件。

---

## 附：改动插件代码后的重载流程（重要）

1. 改 `D:\bic-qa\kes-perf-plugin\index.js` 或 `bicqa-plugin\index.js`；
2. 把 `cordis.patch.yml`（及 preset 的 `agent.cordis.yml`）中对应行 `?v=N` 递增（`?v=4` → `?v=5`）；
3. 保存后 loader 重新导入并 apply（几秒）；`apply-diag.json` 会更新，可核对 `regResults` 全为 `ok: true`；
4. 或直接重启 DSH 进程（最彻底）。
