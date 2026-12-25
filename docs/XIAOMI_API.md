# 小米汽车接口与数据同步说明

> 本项目仅用于个人私有化数据归档与分析，严格遵守**只读采集原则**（不调用任何解锁、开空调、鸣笛等控车写接口）。协议实测参考开源项目 [wilsonwys/xiaomiev-cf](https://github.com/wilsonwys/xiaomiev-cf)。

## 1. 登录与授权链路（小米 Passport）

| 步骤 | 接口 | 说明 |
| --- | --- | --- |
| 二维码生成 | `GET https://account.xiaomi.com/longPolling/loginUrl` | 参数 `sid=iccc_app_api`、`callback=https://mobile.iccc.xiaomiev.com/mobile/sts`、Cookie `deviceId=<id>`（支持自定义填入 iOS/非小米安卓设备 ID） |
| 扫码长轮询 | `GET <lp>` → `GET <location>` | 从 `Set-Cookie` 提取 `iccc_app_api_serviceToken`、`passToken`、`cUserId` |
| 静默续期 | `GET https://account.xiaomi.com/pass/serviceLogin` | 使用 `passToken` + `userId` + `deviceId` 刷新 `serviceToken`，并强制保留长格式 `cUserId` |

**容错策略**：当用户在手机端重新登录导致 `passToken` 被顶掉时，同步引擎不会立即清除凭据，而是保留现有 `serviceToken` 继续尝试业务接口；仅当 ICCC 明确返回 HTTP/code `401` 时，才将该小米账号标记为 `expired`（待续期），暂停自动同步并提示重新扫码，不影响其他已绑定小米账号。

## 2. ICCC 只读业务接口（POST + JSON）

Base：`https://mobile.iccc.xiaomiev.com/mobile`

| 能力 | 路径 | 留档 `source` | 说明 |
| --- | --- | --- | --- |
| 车辆列表 | `/clientbusiness/IcccUserAuthService/getUserCarListV3` | `getUserCarListV3` | 获取自有与授权车辆，Base64 解码 `encodeVin` 获得 `vid` |
| 月份目录 | `/trip/queryTripMonths` | `queryTripMonths` | 历史有数据的年月目录（服务端保留约 14 个月） |
| 月度统计 | `/trip/queryMonthStats` | `queryMonthStats` | 月里程、每日里程、能耗统计与智驾统计 |
| 行程总览 | `/trip/dataPage` | `trip/dataPage` | 绑定天数、总里程、能耗排名与智驾占比 |
| 行程列表 | `/trip/list` | `trip/list` | 逐日行程摘要（服务端仅保留最近 365 天） |
| 行程详情 | `/trip/detail` | `trip/detail` | 起终点经纬度、均速/最高速、5 维驾驶评分、能耗构成、NOA |
| 行程轨迹 | `/trip/track` | `trip/track` | 完整 GPS `locationTrack[]` |
| 充电月份 | `/data-stats/charging/queryMonths` | `queryChargeMonths` | 有充电记录的年月范围 |
| 充电列表 | `/data-stats/charging/chargeList` | `charge/month`, `charge/record` | 充电电量、入电池电量、时长（秒）、交直流类型（DC/AC） |
| 停车位 | `/datasync/widget/parking-spot/query` | `parking-spot` | 停车位编号 |
| 实时车况 | `/clientbusiness/IcccCarControlService/refreshResults` | `refreshResults` | 24 项实测 `iid`，同时持久化变化至 `vehicle_status_snapshots` |

## 3. 24 项实测车况 `iid` 清单

- 电量/续航/里程/动态：`4.4.1`（电量 %）、`4.4.3`（续航 km）、`13.2.1`（总里程 km）、`13.3.1`（车速 km/h）、`13.6.1`（档位 0=P/1=R/2=N/3=D）
- 座舱与空调：`7.2.1`（车内温度 °C）、`7.2.3`（空调目标温度 °C）、`7.1.1`（空调开关）、`7.1.4`（除霜）、`7.7.13`（极速制冷）、`7.7.12`（极速制热）
- 门窗与后备箱：`2.1.3`（门锁 1=解锁/2=锁定）、`2.8.3`（电动后备箱）、`5.1.1`~`5.4.1`（四车窗开合 %）
- 四轮胎压：`9.1.1`~`9.4.1`（四轮胎压）、`9.5.1`（单位 0=kPa/1=BAR/2=PSI，系统统一换算为 kPa）
- 远程启动：`13.11.4`（状态）、`13.11.5`（上次启动时间戳）

## 4. 实测关键字段与单位约定（防止能耗/智驾统计错位）

- **`trip/detail` 能耗字段**：
  - `totalPowerConsumption`（字符串，单位 `kWh`）：单次行程总耗电量（累计耗电）
  - `tripEnergyConsumption`（字符串，单位 `kWh/100km`）：单次行程百公里平均能耗
  - `idlePowerConsumption`（字符串，单位 `kWh`）：单次行程怠速耗电量
  - `noaMileage` / `lccAccMileage`：部分车型/固件在单程详情接口返回 `null`，此时前端不误判为「未使用」，完整智驾里程以 `trip/dataPage.noaStat` 与 `queryMonthStats.noaStats` 为准
- **`queryMonthStats` 月报字段**：
  - `noaStats`：`adDuration`（毫秒，`/ 3600000` 转小时）、`hnoaMileage`（高速 NOA km）、`cnoaMileage`（城市 NOA km）、`basicPilotMileage`（LCC km）、`apaCnt`（自动泊车）、`avpCnt`（代客泊车）
  - `energyStats`：`drivingEnergyPercent`（驱动 %）、`tempCtrlEnergyPercent`（温控 %）、`deviceEnergyPercent`（设备 %）、`otherEnergyPercent`（其他 %）

