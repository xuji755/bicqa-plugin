# 维护指南（CONTRIBUTING）

感谢参与维护。本仓库是一组 DSH/Cordis 插件 + 一个 bundle 聚合包，请遵守以下规范保持可持续维护。

## 目录职责

| 路径 | 说明 |
|---|---|
| `kes-perf-plugin/` | KES 性能分析插件（kb 驱动直连 + MCP 采集 + BIC-QA 客户端 + 5 工具） |
| `bicqa-plugin/` | BIC-QA 工具集（13 工具 + `bicqa` 设置命名空间；依赖 schemastery） |
| `bicqa-settings-ui/` | 浏览器端设置卡片（`dsh.client.platform: web` 双面包） |
| `dsh-kes-bicqa/` | bundle 聚合包（`dsh.bundle.patch` 一键安装） |
| `driver/nodejs/node_modules/` | **修复后的 kb 驱动，整体 vendored**（勿在仓库内 npm install 覆盖） |
| `scripts/set-version.mjs` | 统一设置 4 个包的 version |

## 改动插件代码

1. 改 `index.js` / `client.js`；
2. **本机生效**：递增 `cordis.patch.yml` 中该插件行的 `?v=N`（Node 按 URL 缓存 ESM 模块，只改文件不重载）；浏览器端卡片改动需刷新页面（serve 端 no-cache）或重启 DSH；
3. **回归**：运行 `node verify-static-plugins.mjs`（模拟 loader + 真实 `register` 校验，含 object 根参数检查）；涉及安装流程的改动按 `README-install.md` 完整验证。

## 版本与发布流程（保持 4 个包同版本）

1. 统一升版本（4 个包保持同一版本号；CI 只发布其中 2 个 BIC-QA 包，kes/bundle 在仓库内保持版本一致即可）：
   ```bash
   node scripts/set-version.mjs 1.1.0
   ```
2. 提交并打 tag（tag 名 `v<版本>` 触发自动发布）：
   ```bash
   git add -A && git commit -m "release: v1.1.0"
   git tag v1.1.0
   git push && git push --tags
   ```
3. `.github/workflows/publish.yml` 自动把 **2 个 BIC-QA 包**（`@dbaiops/bicqa-plugin`、`@dbaiops/bicqa-settings-ui`）发布到 npm
   （需要仓库 Secret：`NPM_TOKEN`，npmjs.com → Access Tokens → 新建 **Publish** 类型 token 并启用 **2FA bypass**）。
4. 自检：`npm view @dbaiops/bicqa-plugin version`。

> 手动发布（不走 CI）见 `PUBLISH.md`；发布顺序：`bicqa-plugin` → `bicqa-settings-ui`。
> `kes-perf-plugin` 与 `dsh-kes-bicqa` 目前**不发布**（KES 走仓库分发）；将来要发 bundle 需先发布 kes 包。

## 安全红线

- **禁止提交** `bicqa.config.json`、任何 `*.local.json`、`apply-diag.json`（见 `.gitignore`）；
- 设置命名空间里的密钥字段必须用 `Schema.string().role('secret')` 标记，值不下发浏览器；
- 不在代码里写死任何真实连接串/口令（默认值一律用占位符并报清晰错误）。

## 提交规范（建议）

- 提交信息：`<类型>: <简述>`，类型如 `feat / fix / docs / chore / refactor / build`；
- 一个提交一个主题；发布提交用 `release: vX.Y.Z`。

## 测试与诊断脚本

- `verify-static-plugins.mjs`：模拟 loader 导入 + 真实注册校验（改工具 schema 必跑）；
- `check-preset-yaml.mjs`：校验 agent preset 组合文件 YAML。
