# kb 驱动（金仓官方 Node 驱动）修复记录

## 背景

KES 服务器（192.168.32.100:54321，KingbaseES V9，SCRAM-SHA-256 认证）在 Node 24 环境下
使用金仓官方 Node 驱动（包名 `kb`，兼容 pg API）直连时，存在 4 个兼容性 bug，
导致连接 `timeout expired`。逐层排查（裸 TCP 协议探测 → SCRAM 握手验证 → 驱动源码定位）
后全部修复，连接成功（~275ms）。

## 驱动位置与版本

- V9 驱动：`D:\bic-qa\driver\nodejs`（kb `V009R001B0001`）✅ 已修复
- V8 驱动：`D:\bic-qa\driver-v8\nodejs`（kb `V008R006B002`），V8/V9 驱动文件相同，
  理论同样存在这些 bug（未修复，需用时按同样方法修）

## 修复的 4 个 bug（`node_modules\kb\lib\`）

### 1. `client.js`：connect 事件监听时序
- 问题：先调用 `o.connect()` 再注册监听；Node 24 下 `readyState === "open"` 同步触发，
  事件丢失 → 卡在等待连接回调。
- 修复：先注册 `connect`/`error` 监听，再调用 `o.connect()`。

### 2. `client.js`：SCRAM 用户名传递
- 问题：`sasl.startSession(e.mechanisms, r.user)` 只传了 mechanisms 与 user，
  但 SASL 客户端构造 bare 消息时未拿到真实用户名 → 握手失败。
- 修复：`startSession(e.mechanisms, r.user)` 传真实用户名。

### 3. `connection.js`：连接状态判定与重连
- 问题：`Connection.prototype.connect` 判定 `connected = readyState === "open"`，
  但此时 stream 可能尚未建立 socket 句柄（`stream._handle` 为空）→ 误判已连接。
- 修复：`connected = readyState === "open" && !!this.stream._handle`，
  未连接时 `stream.connect(port, host)`。

### 4. `connection.js`：`client_encoding` 值
- 问题：编码名 `'utf-8'` 与服务器期望的 `utf8` 不一致。
- 修复：改为 `utf8`。

### 5. `sasl.js`：SCRAM 消息格式
- 问题：`startSession` 无 user 参数；客户端 bare 消息 `n,,r=...` 缺用户名，
  server-final 校验失败。
- 修复：`startSession` 增加 user 参数，`response: "n,,n=" + (u || "*") + ",r=" + r`；
  bare 用 `"n=" + e.username + ",r=" + e.clientNonce`。

## 验证

```bash
node -e "const {Client}=require('kb'); ... SELECT version() ..."
# 返回 KingbaseES V009R001C002B0014，耗时 ~275ms
# SELECT length(perf.kwr_report(822,823,'html')::text) → 331065（官方 HTML 报告生成成功）
```

## 说明

- 驱动内保留的 `[KB]` console.error 调试日志可保留（不影响功能）或按需清理。
- `perf.kwr_report` 内部 CREATE VIEW，需**读写连接**（只读 MCP 会报
  "cannot execute CREATE VIEW in a read-only transaction"），故功能一用 kb 驱动直连。
