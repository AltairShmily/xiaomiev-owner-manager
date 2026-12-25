# Xiaomi EV Owner Manager

[![License: GPL v3](https://img.shields.io/badge/License-GPLv3-blue.svg)](LICENSE)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-4169E1?logo=postgresql&logoColor=white)](docker-compose.yml)
[![Docker Compose](https://img.shields.io/badge/Deploy-Docker%20Compose-0db7ed?logo=docker&logoColor=white)](docker-compose.yml)

面向小米汽车（SU7、YU7 等车型）车主的**开源私有化多账户车辆数据管理平台**。支持通过 Docker Compose 部署在本地 NAS（群晖、绿联、极空间、飞牛 fnOS）或个人服务器，使用 PostgreSQL 持久化保存历史行程、足迹轨迹、充电记录与峰谷电费、能效月报与实时车况快照。

---

## 核心特性

- **现代双主题 UI 设计**：参考 [xiaomiev-mate](https://github.com/Ponyix/xiaomiev-mate) 的设计美学，采用深色窄侧栏 + 暗黑渐变车辆 Hero 卡 + 浅/深一键主题切换 + 右侧滑出详情抽屉，全面适配桌面端与移动端。
- **实测可靠的小米 ICCC 协议**：参考 [xiaomiev-cf](https://github.com/wilsonwys/xiaomiev-cf) 实测协议，支持扫码登录（兼容自定义 `deviceId`）、`passToken` 静默续期、11 个只读业务接口、24 项实时车况 `iid`，坚持**严格只读不控车**与原始 JSON 完整留档。
- **多小米账号与多车辆无缝切换**：支持同时绑定多个小米账号及其名下自有/授权车辆，数据按 `(account_id, vid)` 严格隔离，顶栏下拉一键切换，支持归档只读（解绑凭据但保留全部历史数据）。
- **多本地用户与角色权限管理（RBAC）**：支持管理员（`admin`）创建多个本地成员账号（如家人只读账号 `viewer`），按小米账号粒度精准分配查看权限。
- **内置演示数据模式**：支持一键开启/重建双账号模拟数据（北京 SU7 Max + 杭州 YU7 Pro 及只读家人账号），未扫码即可完整体验全部图表、地图、雷达图与权限切换。
- **无缝数据迁移**：内置原格式 JSON 备份导出与导入，**原生兼容 `xiaomiev-cf` 导出的备份文件**。
- **Docker / NAS 开箱即用**：提供 PostgreSQL 16 + 应用服务的标准 `docker-compose.yml` 与 `deploy.sh`。

---

## 功能模块一览

| 模块 | 核心能力 |
| --- | --- |
| **控制台** | 暗黑渐变车辆 Hero 卡（支持补能视图切换）、今日行车简报、近 30 天综合分析、智驾（NOA/LCC）vs 人驾占比、能耗趋势与累计里程曲线 |
| **行程** | 月份/长短途/起终点搜索筛选、时间轴行程卡片（内嵌轻量 SVG 轨迹预览）、右侧抽屉详情（完整 GPS 地图 + 轨迹回放 + 5 维驾驶评分雷达图 + 能耗拆解） |
| **足迹** | 交互式足迹地图（全部路线 / 高频路线 / 起终点切换）、默认 Leaflet + 免 Key 高德瓦片、可选高德 JS API 2.0、常去地点排行联动筛选 |
| **充电** | 快充 DC / 慢充 AC 筛选、月度充电柱状图、电量进度环与充电效率、按账号自定义固定/峰谷分时电价自动估算费用 |
| **能效与月报** | 分段切换「能效总览」（含**行程之最**点击直达行程、单程耗电排行、24h/周内/距离能耗画像）与「月度报告」（每日里程柱状图、智驾详情、一键复制月报） |
| **车况健康** | 24 项实时车况分组展示、四轮胎压（统一换算 kPa + 异常提醒）、本地持久化车况快照状态时间线与多轴趋势曲线 |
| **我的 / 账户中心** | 多小米账号扫码绑定/续期/归档/删除、本地多用户 RBAC 权限管理、`xiaomiev-cf` 备份导入导出、原始记录浏览器、地图与电价配置 |

---

## 快速部署（Docker Compose / NAS）

```bash
git clone https://github.com/AltairShmily/xiaomiev-owner-manager.git
cd xiaomiev-owner-manager
cp .env.example .env
# 修改 .env 中的 DB_PASSWORD、ADMIN_PASSWORD、APP_SECRET
chmod +x deploy.sh
./deploy.sh
```

部署完成后在浏览器打开 `http://<你的设备IP>:18080`。更详细的群晖/绿联/极空间/飞牛 NAS 与 HTTPS 反向代理指南，请参阅 [docs/NAS_DEPLOY.md](docs/NAS_DEPLOY.md)。

### 本地开发运行

前置条件：Node.js 22+、pnpm 10+、PostgreSQL 15/16。

```bash
pnpm install
# 启用本地 Git 隐私防泄露钩子（拦截 deviceId / Token / 公网 IP / 敏感文件误提交）
pnpm run setup:hooks
# 启动 PostgreSQL 容器（仅数据库）
docker compose up -d postgres
# 启动后端与前端开发服务器
DATABASE_URL="postgresql://postgres:xiaomiev_change_me@localhost:5432/xiaomiev_owner" ENABLE_DEMO_SEED=true pnpm dev:server
pnpm dev:web
```

> 🔒 隐私与提交安全规范（含 GitLab Push Rules / Secret Push Protection / CI 门禁与历史清理指南）：请参阅 [docs/PRIVACY_AND_GIT_SECURITY.md](docs/PRIVACY_AND_GIT_SECURITY.md)。

---

## 参考与致谢

- [Ponyix/xiaomiev-mate](https://github.com/Ponyix/xiaomiev-mate)：UI 视觉设计风格、页面信息架构与私有化 NAS 使用场景的重要参考。
- [wilsonwys/xiaomiev-cf](https://github.com/wilsonwys/xiaomiev-cf)：小米 Passport/ICCC 协议实测、24 项车况 `iid` 字典、原格式留档思想与「行程之最」设计的重要参考。

---

## 开源协议与免责声明

- 本项目基于 **[GNU General Public License v3.0 (GPL-3.0)](LICENSE)** 开源。
- 本项目为非官方开源工具，与小米公司无任何关联；小米汽车接口为非官方公开协议，使用本项目所产生的账号风控、接口变动或数据风险由使用者自行承担，请仅部署在可信私有环境中管理自有车辆数据。
