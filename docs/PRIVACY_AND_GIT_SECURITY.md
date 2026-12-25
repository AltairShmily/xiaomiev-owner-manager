# 隐私保护与 Git / GitLab 防泄露规范

本项目涉及小米账号登录凭证、手机 `deviceId`、车辆 VIN、GPS 轨迹与个人服务器部署信息。为了确保 **GitHub / GitLab 提交记录中永不出现隐私或敏感信息**，仓库内置了从「本地开发 → 服务端推送拦截 → CI 合并门禁 → 事后清除」的五层防护体系。

---

## 第 1 层：`.gitignore` 与环境变量隔离（防误加）

1. **禁止入库文件**：`.gitignore` 已默认屏蔽 `.env`、`.env.*`（仅保留 `.env.example`）、`.app_secret`、`xiaomi_auth.json`、`*.pem`、`*.key`、`*.cookie`、`*.sql`、`*.dump`、`*backup*.json`、`data/`、`logs/` 等运行时与备份文件。
2. **禁止硬编码指纹/凭证**：
   - 小米协议请求头中的模拟机型与系统版本已抽离到 `XIAOMI_DEVICE_MODEL`、`XIAOMI_DEVICE_OS_VERSION`、`XIAOMI_DEVICE_NAME` 环境变量，默认仅使用公开通用量产机型代号，不含任何个人设备 ID。
   - 真实 `deviceId`、`passToken`、`serviceToken`、数据库密码、`APP_SECRET` 仅允许存放在 PostgreSQL 加密字段或部署环境的 `.env` 中。

---

## 第 2 层：本地 Git Hooks 前置拦截（防误提交）

克隆仓库后，请第一时间执行以下命令启用仓库内置的 Git 钩子：

```bash
pnpm run setup:hooks
```

启用后，每次执行 `git commit` 时会自动触发两道本地检查（脚本位于 `scripts/privacy-check.mjs`）：

- **`.githooks/pre-commit`**：扫描本次暂存区（`git diff --cached`）的新增代码与文件名，一旦命中真实小米 `deviceId`（`an_*` / `wb_*`）、`passToken` / `serviceToken` / `ssecurity` / `cUserId`、私钥、公网 IPv4、中国手机号、真实 VIN 或禁止文件类型，立即中止提交。
- **`.githooks/commit-msg`**：扫描提交说明文本，防止在 commit message 中粘贴设备 ID、服务器公网 IP 或账号邮箱。

手动扫描命令：

```bash
# 扫描当前工作区所有被 Git 追踪的文件
pnpm run check:privacy

# 扫描当前分支的全部历史提交（含 commit message 与历史文件内容）
pnpm run check:privacy:history
```

> 若某行确认为公开无害示例常量并触发误报，可在该行末尾添加注释 `privacy-check:ignore` 放行。

---

## 第 3 层：GitLab 服务端拦截（防绕过本地 Hook）

本地 Git Hooks 可被 `git commit --no-verify` 跳过，因此在 **GitLab** 上务必启用服务端强制防线：

### 方案 A：GitLab Secret Push Protection（推荐，GitLab.com / 自建 EE 17.2+）

在 GitLab 项目页面依次进入：
1. **Settings → Security & Compliance → Configuration**（设置 → 安全与合规 → 配置）
2. 开启 **Secret push protection**（推送密钥保护）。
3. 开启后，GitLab 会在接收 `git push` 时实时扫描提交内容，命中密钥或凭证会**直接拒绝推送**，不会写入远端仓库历史。

### 方案 B：GitLab Push Rules（推送规则，适用于 GitLab Premium / Ultimate）

在 **Settings → Repository → Push rules** 中配置：
- 勾选 **Reject unverified users** / **Check whether the commit author is a GitLab user**
- **Prohibited file names**（禁止文件名正则）：
  ```regex
  (\.env(\..+)?$|\.app_secret$|xiaomi_auth\.json$|\.(pem|key|p12|sql|dump|cookie)$|backup.*\.json$)
  ```
- **Prohibit commit message regex** / 自定义规则中限制包含真实 `deviceId` 或公网 IP 的提交信息。

### 方案 C：自建开源版 GitLab CE（Server-side `pre-receive` Hook）

如果是免费自建的 GitLab CE，可在 GitLab 服务器为仓库配置服务端 `custom_hooks/pre-receive` 钩子，使用 `gitleaks` 在服务端拦截任何包含隐私的推送：

```bash
#!/usr/bin/env bash
set -euo pipefail
while read -r oldrev newrev refname; do
  if [ "$newrev" = "0000000000000000000000000000000000000000" ]; then
    continue
  fi
  if [ "$oldrev" = "0000000000000000000000000000000000000000" ]; then
    range="$newrev"
  else
    range="${oldrev}..${newrev}"
  fi
  if ! gitleaks git --log-opts="$range" --redact; then
    echo "❌ 推送被 GitLab 服务端 pre-receive 钩子拒绝：检测到敏感信息，请清理后再推送。" >&2
    exit 1
  fi
done
```

---

## 第 4 层：GitLab CI 与 GitHub Actions 合并门禁（兜底审计）

仓库已内置双平台流水线与定制规则文件 `.gitleaks.toml`：

- **GitLab CI**：`.gitlab-ci.yml` 包含 `privacy-check:custom`（全量工作区 + 全量历史扫描）与 `privacy-check:gitleaks`（Gitleaks + `.gitleaks.toml` 定制规则）。
  - 建议在 GitLab **Settings → Merge requests** 中勾选 **Pipelines must succeed**（流水线必须通过才能合并），并保护 `main` 分支禁止直接推送。
- **GitHub Actions**：`.github/workflows/privacy-guard.yml` 在每次 `push` 和 `pull_request` 自动运行相同双重扫描；同时建议在 GitHub 仓库 **Settings → Code security** 开启 **Secret scanning** 与 **Push protection**。

---

## 第 5 层：提交者邮箱匿名化与历史泄露应急处理

### 1. 使用平台匿名邮箱（避免暴露个人 Gmail/QQ 邮箱）

```bash
# GitHub 示例
git config user.email "<你的ID>+<用户名>@users.noreply.github.com"

# GitLab 示例（在 GitLab Preferences -> Emails 查看分配的 noreply 地址）
git config user.email "<你的ID>-<用户名>@users.noreply.gitlab.com"
```

### 2. 若不慎将真实设备 ID 或密钥推入历史记录，如何彻底清除？

1. **第一步（最重要）**：立即轮换/失效已泄露的凭证（例如小米账号改密/重新扫码令旧 `passToken` 失效、重置 `APP_SECRET` 与数据库密码、更换 SSH 密码）。
2. **第二步**：使用官方推荐的 [`git-filter-repo`](https://github.com/newren/git-filter-repo) 清洗整条历史（不要再使用老旧的 `git filter-branch`）：

```bash
# 安装 git-filter-repo
pip install git-filter-repo

# 方式一：按文本替换敏感字符串（创建 expressions.txt，每行写 "敏感词==>REDACTED"）
git filter-repo --replace-text expressions.txt

# 方式二：彻底从所有历史中删除误提交的敏感文件（如 .env）
git filter-repo --invert-paths --path .env

# 强制覆盖远端分支（需先临时解除目标分支的 Force Push 保护）
git push --force-with-lease origin <branch-name>
```

3. **第三步**：在 GitLab 后台执行 **Settings → General → Advanced → Housekeeping（仓库清理 / Git GC）** 或清理已关闭 MR 的引用缓存，确保悬空旧提交对象被彻底回收。
