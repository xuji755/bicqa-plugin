# KES 官方 Node 驱动（kb）—— vendored 修复版

本目录 `node_modules/` 内的 `kb` 包是金仓官方 Node 驱动（V009R001B0001）的**本地修复版**，
修复了 DSH/Node24 环境下的 4 个问题（详见仓库根 [README-kb-driver.md](../../README-kb-driver.md)）：

1. `lib/client.js`：事件时序 + 用户名处理
2. `lib/connection.js`：状态判定 + `client_encoding`
3. `lib/sasl.js`：SCRAM-SHA-256 消息格式

## 为什么整体 vendored

`kb` 的传递依赖包含 `kingbase-*` 系列包，无法保证在公共 npm registry 上可解析；
因此把**整个可用的 `node_modules` 快照**提交进仓库，**clone 即用、无需安装**。

## 使用

- 插件通过 `kes.driverNodePath` 配置定位（默认相对插件目录 `../driver/nodejs/node_modules`）；
- 本机路径：`D:\bic-qa\kes-perf-plugin\..\driver\nodejs\node_modules`；
- 若依赖 kb 驱动升级，替换 `node_modules/` 后务必用 `kes_sql_debug` 与完整 KWR 链路回归。

> 注意：**不要在仓库内对该目录执行 `npm install` 覆盖**——它是受控的修复版快照。
> 如需从官方驱动重新打补丁，保留一份干净的官方拷贝在仓库外操作。
