# 发布指南（npm 公共插件库）

把本项目的 4 个包发布到 npm，让所有人 `dsh plugin add` 一键安装使用。

## 〇、GitHub 仓库（先建好再发布）

仓库地址已填进各包 `package.json`：`https://github.com/xuji755/bicqa-plugin.git`。
本机目录 `D:\bic-qa` 就是仓库根（含 README/LICENSE/.gitignore/工作流/驱动等），创建并推送：

```bash
# 0. 前置：安装 Git 与 GitHub CLI（本机当前未安装 Git）
winget install Git.Git GitHub.cli
#    然后新开一个终端让 PATH 生效

# 1. 创建并推送（用你的 xuji755 账号授权）
gh auth login
cd D:\bic-qa
git init -b main
git add -A
git commit -m "init: KES 性能分析 + BIC-QA 工具集（DSH 插件）"
gh repo create xuji755/bicqa-plugin --public --source . --remote origin --push

# 方式 B（不用 gh）：github.com → New repository → 名称 bicqa-plugin → Public 后：
#   git remote add origin https://github.com/xuji755/bicqa-plugin.git
#   git push -u origin main
```

推送后**在仓库 Settings → Secrets and variables → Actions 添加 `NPM_TOKEN`**
（npmjs.com → Access Tokens → Generate New Token → **Publish** 类型），之后打 tag 即自动发布。

## 〇、发布前的检查清单

1. 已填好你的账号信息：npm scope = `@bic-qa`（你的 npm 用户名），`repository.url` = `https://github.com/xuji755/bicqa-plugin.git`（记得先在 GitHub 建同名仓库 `xuji755/bicqa-plugin`）；
2. 确认没有把 `node_modules`、`apply-diag.json`、`bicqa.config.json`（含密钥！）打进发布包：
   - npm **永远不会**打包 `node_modules`（schemastery 等依赖会在安装时自动拉取）；
   - 每个包 `files` 字段已限定只发布必要文件（`index.js` / `client.js` / `cordis.patch.yml`）；
   - 用 `npm pack --dry-run` 预览包内容，确认不含 `bicqa.config.json`、`apply-diag.json`、`node_modules`；
3. 发布前先在本地按 `README-install.md` 完整验证一遍功能（本机已通过）。

> 4 个包（scope 为 `@bic-qa`，即你的 npm 用户名）：
>
> | 包 | 内容 |
> |---|---|
> | `@bic-qa/kes-perf-plugin` | KES KWR 生成 + BIC-QA 深度分析（5 工具） |
> | `@bic-qa/bicqa-plugin` | BIC-QA 工具集（13 工具）+ 设置命名空间 |
> | `@bic-qa/bicqa-settings-ui` | 浏览器端设置卡片（dsh.client 双面包） |
> | `@bic-qa/dsh-kes-bicqa` | **bundle 聚合包**（`dsh.bundle.patch`，一键安装全部） |

## 一、npm 账号申请（你现在就可以做）

1. 打开 <https://www.npmjs.com/signup>，用邮箱注册（免费）：
   - 用户名即你的 scope（如 `zhangsan` → 包名 `@zhangsan/...`）；
   - 密码 10 位以上；填邮箱并完成验证邮件；
2. （强烈建议）登录后开启 **2FA**：npmjs.com → 头像 → Account Settings → Two-Factor Authentication → 选 **Authorization** 模式（发布需一次性验证码，防被盗发）；
3. 本机登录：
   ```bash
   npm login        # 输入用户名/密码/邮箱；开启 2FA 后会在发布时要求一次性码
   npm whoami       # 显示你的用户名即登录成功
   ```
4. 可选：在 <https://www.npmjs.com/orgs/create> 建一个组织（如 `kes-bicqa`），包名用 `@组织名/...` 更正式，适合多人维护。

## 二、发布（推荐：统一版本 + tag 自动发布）

4 个包**保持同一版本号**，仓库已配置 `.github/workflows/publish.yml`：推送 `v*` 标签即按依赖序自动发布。

```bash
# 1. 统一升版本（4 个包同步，改一个脚本即可）
node scripts/set-version.mjs 1.0.1

# 2. 提交 + 打标签 + 推送（触发 CI 自动发布到 npm）
git add -A && git commit -m "release: v1.0.1"
git tag v1.0.1
git push && git push --tags
```

- 前提：仓库 Secret `NPM_TOKEN`（见"〇、GitHub 仓库"一节）。
- 想手动发布（不走 CI）：按依赖顺序在各包目录 `npm publish --access public`
  （`kes-perf-plugin` → `bicqa-plugin` → `bicqa-settings-ui` → `dsh-kes-bicqa`）；
- 发布前建议每个包 `npm pack --dry-run` 检查内容（确认不含密钥/node_modules）。

## 三、用户安装（三种方式）

### 方式 A：bundle 一键安装（推荐，体验最接近"插件库"）

```bash
# ① 安装（自动把 4 个子包 + MCP 依赖装进 profile，并自动注册全部插件行）
dsh plugin --profile <你的profile名> add @bic-qa/dsh-kes-bicqa
#   例如：dsh plugin --profile web add @bic-qa/dsh-kes-bicqa
#   等价于 pnpm --dir <profile目录> add @bic-qa/dsh-kes-bicqa，装完自动加入 bundles 层

# ② 配置（两处）
#    - 编辑 <profile>/cordis.patch.yml 中 mcp-client-kes 行的连接串占位符 → 你的 KES 连接串
#    - 工作区根放 bicqa.config.json（apiKey + kes.dbUrl，见 README-install.md）
# ③ 重启 DSH，新会话即可使用 18 个工具 + 设置界面卡片
```

### 方式 B：单独装某几个包

```bash
dsh plugin --profile web add @bic-qa/bicqa-plugin
# 然后手动在 cordis.patch.yml 加行：
#   - id: bicqa
#     name: '@bic-qa/bicqa-plugin'
#     config: { configPath: '绝对路径/bicqa.config.json' }   # 可选，默认读工作区根 bicqa.config.json
```

### 方式 C：GitHub 开源 + 本地安装（不上 npm 也可以分发）

- 把 `D:\bic-qa` 下的 `kes-perf-plugin/`、`bicqa-plugin/`、`bicqa-settings-ui/`、`dsh-kes-bicqa/`、`driver/`、`mcp/`、
  `README-install.md`、`PUBLISH.md` 推到一个公开仓库（注意：**不要**提交 `bicqa.config.json`、`apply-diag.json`）；
- 用户可 `dsh plugin add github:你的用户名/dsh-kes-bicqa`（git 安装）或克隆后按 README-install.md 的
  file:// 方式挂载；
- npm 方式安装时 kb 驱动与 MCP server 作为依赖自动拉取；GitHub 方式则随仓库一并提供 `driver/`、`mcp/`。

## 四、发布后自检

```bash
npm view @bic-qa/dsh-kes-bicqa version          # 能看到版本即发布成功
npm view @bic-qa/dsh-kes-bicqa dependencies     # 依赖清单正确
# 在干净环境（或另一台机器）按「方式 A」安装验证一次最稳妥
```

## 五、注意事项

- **不要发布** `bicqa.config.json`（含 API Key 与数据库口令）；仓库里只放 `bicqa.config.example.json`。
- kb 驱动是**本地修复版**：npm 安装时它不在依赖里，插件按 `kes.driverNodePath` 配置定位（默认相对插件目录）。
  若要把驱动也做成可安装依赖，可把 `D:\bic-qa\driver\nodejs\node_modules\kb` 修复后的内容打成
  `@你的scope/kb-fixed` 包并设为 kes-perf-plugin 依赖，发布指南同步更新。
- bundle 里 mcp-client-kes 行的连接串是占位符，用户必须改；README 要写清楚。
- 若 DSH 官方未来开放插件市场，可提交本仓库入驻；当前分发渠道即 npm + GitHub。
