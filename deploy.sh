#!/usr/bin/env bash
set -euo pipefail

echo "=========================================="
echo "  Xiaomi EV Owner Manager 一键部署脚本"
echo "=========================================="

if ! command -v docker >/dev/null 2>&1; then
  echo "[错误] 未检测到 Docker，请先安装 Docker 后再运行本脚本。"
  exit 1
fi

if docker compose version >/dev/null 2>&1; then
  COMPOSE="docker compose"
elif command -v docker-compose >/dev/null 2>&1; then
  COMPOSE="docker-compose"
else
  echo "[错误] 未检测到 docker compose，请安装 Docker Compose 插件。"
  exit 1
fi

if [ ! -f .env ]; then
  echo "[信息] 未检测到 .env，正在从 .env.example 生成并自动填充高熵密钥..."
  cp .env.example .env
  RAND_DB=$(openssl rand -hex 12 2>/dev/null || head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n')
  RAND_SECRET=$(openssl rand -hex 32 2>/dev/null || head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n')
  sed -i "s/^DB_PASSWORD=.*/DB_PASSWORD=${RAND_DB}/" .env
  sed -i "s/^APP_SECRET=.*/APP_SECRET=${RAND_SECRET}/" .env
  echo "[提示] 已生成 .env，默认管理员为 admin / change_this_admin_password，建议立即修改 ADMIN_PASSWORD！"
fi

mkdir -p pgdata data
echo "[信息] 正在构建并启动 PostgreSQL 与应用容器..."
$COMPOSE up -d --build

APP_PORT=$(grep -E '^APP_PORT=' .env | cut -d'=' -f2 || echo "18080")
echo ""
echo "[成功] 部署完成！请访问：http://<你的本机或NAS IP>:${APP_PORT:-18080}"
echo "[提示] 登录后可在「我的 -> 一键开启演示模式」体验内置数据，或直接扫码绑定小米账号。"
