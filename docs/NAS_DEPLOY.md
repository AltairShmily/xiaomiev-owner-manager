# 本地与 NAS（Docker Compose）部署指南

本项目采用 **PostgreSQL 16 + Node.js/React 前后端一体镜像** 的双容器编排方案，适配群晖（Synology DSM 7）、绿联（UGOS Pro）、极空间（ZOS）、飞牛（fnOS）、Unraid 及任意 Linux/macOS 服务器。

---

## 1. 快速启动（推荐）

```bash
git clone https://github.com/AltairShmily/xiaomiev-owner-manager.git
cd xiaomiev-owner-manager
cp .env.example .env
# 编辑 .env，设置 DB_PASSWORD、ADMIN_PASSWORD 和 APP_SECRET
chmod +x deploy.sh
./deploy.sh
```

启动后在浏览器访问：`http://<你的NAS局域网IP>:18080`

---

## 2. 常见 NAS 图形界面部署要点

### 群晖 DSM 7（Container Manager） / 飞牛 fnOS / 绿联 UGOS Pro
1. 在 NAS 共享目录下新建文件夹（例如 `/volume1/docker/xiaomiev-owner-manager`），将本仓库文件放入其中。
2. 在目录内创建 `.env`（可复制 `.env.example`），务必修改：
   - `DB_PASSWORD`：PostgreSQL 密码（建议 16 位以上字母数字）
   - `ADMIN_PASSWORD`：Web 管理员登录密码
   - `APP_SECRET`：凭据 AES-256-GCM 加密主密钥（执行 `openssl rand -hex 32` 生成；若留空则首次启动自动保存在 `./data/.app_secret`）
3. 打开 NAS 的 Docker / Compose 项目管理，导入 `docker-compose.yml` 并构建启动。
4. 确保 `./pgdata` 与 `./data` 目录已持久化挂载，升级容器时数据不会丢失。

---

## 3. 局域网 HTTP 与外网 HTTPS 反向代理注意事项

- **纯局域网 HTTP 访问**（如 `http://192.168.1.50:18080`）：保持 `.env` 中 `COOKIE_SECURE=false`（默认），否则浏览器会拒绝携带登录会话 Cookie。
- **通过 Nginx Proxy Manager / Lucky / Tailscale / Cloudflare Tunnel 配置 HTTPS 外网访问**：
  - 将 `.env` 中 `COOKIE_SECURE=true` 与 `TRUST_PROXY=true`，然后执行 `docker compose up -d` 生效。

---

## 4. PostgreSQL 数据库备份与恢复

### 方式一：应用内按小米账号导出 JSON（推荐日常备份与迁移）
登录 Web 后台 → 进入 **我的 → 数据备份与原始记录**，即可一键导出任意小米账号的完整原始 JSON（且完全兼容 `xiaomiev-cf` 导出的备份文件导入）。

### 方式二：PostgreSQL 整库逻辑备份
```bash
# 导出整库 SQL（含全部本地用户、RBAC 权限、多小米账号与车况快照）
docker exec xiaomiev-owner-postgres pg_dump -U postgres xiaomiev_owner > backup_$(date +%Y%m%d).sql

# 恢复整库
cat backup_20261225.sql | docker exec -i xiaomiev-owner-postgres psql -U postgres -d xiaomiev_owner
```
> 提醒：若迁移至新服务器，请一并备份 `.env` 中的 `APP_SECRET`（或 `./data/.app_secret`），否则无法解密数据库中已保存的小米登录凭据（重新扫码亦可恢复）。
