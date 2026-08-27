# 发布指南（npm 公共插件库）

把本项目发布到 npm 供大家 `dsh plugin add` 安装使用。
**当前发布范围：2 个 BIC-QA 包**（`@dbaiops/bicqa-plugin`、`@dbaiops/bicqa-settings-ui`）；
KES 相关（`kes-perf-plugin`、bundle `dsh-kes-bicqa`）**不发布**，通过本仓库开源分发（file:// / GitHub 安装）。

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

1. 已填好你的账号信息：npm scope = `@dbaiops`（你的 npm 组织），`repository.url` = `https://github.com/xuji755/bicqa-plugin.git`（记得先在 GitHub 建同名仓库 `xuji755/bicqa-plugin`）；
2. 确认没有把 `node_modules`、`apply-diag.json`、`bicqa.config.json`（含密钥！）打进发布包：
   - npm **永远不会**打包 `node_modules`（schemastery 等依赖会在安装时自动拉取）；
   - 每个包 `files` 字段已限定只发布必要文件（`index.js` / `client.js` / `cordis.patch.yml`）；
   - 用 `npm pack --dry-run` 预览包内容，确认不含 `bicqa.config.json`、`apply-diag.json`、`node_modules`；
3. 发布前先在本地按 `README-install.md` 完整验证一遍功能（本机已通过）。

> 包清单（scope 为 `@dbaiops`，即你的 npm 组织；✅=发布到 npm，⬜=仓库开源不发布）：
>
> | 包 | 内容 | 发布 |
> |---|---|---|
> | `@dbaiops/bicqa-plugin` | BIC-QA 工具集（13 工具）+ 设置命名空间 | ✅ |
> | `@dbaiops/bicqa-settings-ui` | 浏览器端设置卡片（dsh.client 双面包） | ✅ |
> | `@dbaiops/kes-perf-plugin` | KES KWR 生成 + BIC-QA 深度分析（5 工具） | ⬜（依赖本地修复版 kb 驱动，走仓库分发） |
> | `@dbaiops/dsh-kes-bicqa` | bundle 聚合包（依赖 kes，未发布） | ⬜ |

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

2 个 BIC-QA 包**保持同一版本号**，仓库已配置 `.github/workflows/publish.yml`：推送 `v*` 标签即自动发布这两个包。

```bash
# 1. 统一升版本（4 个包同步，改一个脚本即可；未发布的 kes/bundle 版本保持一致不冲突）
node scripts/set-version.mjs 1.0.1

# 2. 提交 + 打标签 + 推送（触发 CI 自动发布 2 个 bicqa 包）
git add -A && git commit -m "release: v1.0.1"
git tag v1.0.1
git push && git push --tags
```

- 前提：仓库 Secret `NPM_TOKEN`（见"〇、GitHub 仓库"一节；token 需开启 **2FA bypass**，否则发布被 403）。
- 想手动发布（不走 CI）：
  ```bash
  cd D:\bic-qa\bicqa-plugin         && npm --registry=https://registry.npmjs.org/ publish --access public
  cd D:\bic-qa\bicqa-settings-ui    && npm --registry=https://registry.npmjs.org/ publish --access public
  ```
- 发布前建议每个包 `npm pack --dry-run` 检查内容（确认不含密钥/node_modules）。

## 三、用户安装

### 方式 A：npm 安装 2 个 BIC-QA 包 + 仓库克隆 KES（当前推荐）

```bash
# ① 安装已发布的 BIC-QA 包
dsh plugin --profile web add @dbaiops/bicqa-plugin
dsh plugin --profile web add @dbaiops/bicqa-settings-ui
#    （bicqa-settings-ui 是浏览器卡片；新增客户端包后重启 DSH 生效）

# ② KES 组件从本仓库分发（未发 npm）
git clone https://github.com/xuji755/bicqa-plugin.git
#    按 README-install.md 的 file:// 方式挂载 kes-perf-plugin（含 vendor 的 kb 驱动）

# ③ 配置：工作区根放 bicqa.config.json（apiKey + kes.dbUrl，见 README-install.md）
# ④ 重启 DSH，新会话即可使用工具 + 设置界面卡片
```

### 方式 B：手动在 cordis.patch.yml 加行

```bash
dsh plugin --profile web add @dbaiops/bicqa-plugin
# 然后手动加行：
#   - id: bicqa
#     name: '@dbaiops/bicqa-plugin'
#     config: { configPath: '绝对路径/bicqa.config.json' }   # 可选，默认读工作区根 bicqa.config.json
```

### 方式 C：GitHub 开源 + 本地安装（KES 与完整套件走这里）

- 仓库即 `D:\bic-qa` 整树（含 `kes-perf-plugin/`、`bicqa-plugin/`、`bicqa-settings-ui/`、`dsh-kes-bicqa/`、
  `driver/` 修复版 kb 驱动、`README-install.md`、`PUBLISH.md`；**不含** `bicqa.config.json` 等密钥）；
- 用户克隆后按 README-install.md 的 file:// 方式挂载全部组件（含 KES）；
- `dsh-kes-bicqa` bundle 需先发布 kes-perf-plugin 才可用 npm 一键安装；当前未发布，请用方式 C 或 A。

## 四、发布后自检

```bash
npm view @dbaiops/bicqa-plugin version          # 能看到版本即发布成功
npm view @dbaiops/bicqa-settings-ui version     # 能看到版本即发布成功
# 在干净环境（或另一台机器）按「方式 A」安装验证一次最稳妥
```

## 五、注意事项

- **不要发布** `bicqa.config.json`（含 API Key 与数据库口令）；仓库里只放 `bicqa.config.example.json`。
- kb 驱动是**本地修复版**：npm 安装时它不在依赖里，插件按 `kes.driverNodePath` 配置定位（默认相对插件目录）。
  若要把驱动也做成可安装依赖，可把 `D:\bic-qa\driver\nodejs\node_modules\kb` 修复后的内容打成
  `@你的scope/kb-fixed` 包并设为 kes-perf-plugin 依赖，发布指南同步更新。
- bundle 里 mcp-client-kes 行的连接串是占位符，用户必须改；README 要写清楚。
- 若 DSH 官方未来开放插件市场，可提交本仓库入驻；当前分发渠道即 npm + GitHub。
