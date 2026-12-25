import { useMemo, useState } from 'react';
import {
  ChevronRight,
  Route,
  Zap,
  ShieldCheck,
  Calendar,
  Sparkles,
  Lock,
  Unlock,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { fmtDateTime, fmtDurationMin, fmtNum } from '../utils/format';
import { EChart } from '../components/EChart';

export function ConsolePage() {
  const { views, accounts, user, setPage, theme, jumpToTrip, refreshAll, toast } = useApp();
  const [showChargeView, setShowChargeView] = useState(false);

  const isDark = theme === 'dark';
  const axisColor = isDark ? '#7c8799' : '#8b95a5';
  const splitColor = isDark ? 'rgba(255,255,255,0.06)' : 'rgba(15,23,42,0.06)';

  const vehicle = views?.vehicle;
  const status = views?.status || {};
  const summary = views?.summary || {};
  const parking = views?.parking || {};
  const analytics = views?.analytics;
  const mileage = views?.mileage;
  const latestTrip = views?.trips?.[0] || null;
  const latestCharge = views?.charges?.[0] || null;

  const isCharging = vehicle?.vehicleState === 'charging' || showChargeView;

  const noaPercent = Number(summary?.noaStat?.adMileagePercent || 0);
  const manualPercent =
    summary?.noaStat?.humanMileagePercent != null && summary.noaStat.humanMileagePercent !== ''
      ? Number(summary.noaStat.humanMileagePercent)
      : Math.max(0, Math.round((100 - noaPercent) * 10) / 10);
  const totalMileage = status.totalMileage ?? summary?.stat?.totalMileage ?? null;
  const noaKm = summary?.noaStat?.adMileage ?? (analytics?.last30?.noaKm || 0);
  const manualKm =
    summary?.noaStat?.humanMileage != null && summary.noaStat.humanMileage !== ''
      ? Number(summary.noaStat.humanMileage)
      : totalMileage != null && noaKm != null
        ? Math.max(0, Math.round(Number(totalMileage) - Number(noaKm)))
        : Math.max(0, Math.round((analytics?.last30?.km || 0) - (analytics?.last30?.noaKm || 0)));

  const drivingModeOption = useMemo(
    () => ({
      tooltip: { trigger: 'item', formatter: '{b}: {c}%' },
      series: [
        {
          type: 'pie',
          radius: ['64%', '84%'],
          avoidLabelOverlap: false,
          label: { show: false },
          itemStyle: { borderRadius: 6, borderColor: isDark ? '#161b24' : '#ffffff', borderWidth: 3 },
          data: [
            { value: noaPercent || 65, name: '智能驾驶', itemStyle: { color: '#3b82f6' } },
            { value: manualPercent || 35, name: '人工驾驶', itemStyle: { color: '#f59e0b' } },
          ],
        },
      ],
      graphic: [
        {
          type: 'text',
          left: 'center',
          top: '38%',
          style: { text: '智驾占比', fill: axisColor, fontSize: 12 },
        },
        {
          type: 'text',
          left: 'center',
          top: '49%',
          style: {
            text: `${fmtNum(noaPercent || 0, 1)}%`,
            fill: isDark ? '#f3f4f6' : '#111827',
            fontSize: 22,
            fontWeight: 800,
          },
        },
        {
          type: 'text',
          left: 'center',
          top: '65%',
          style: { text: `人驾 ${fmtNum(manualPercent, 1)}%`, fill: axisColor, fontSize: 11 },
        },
      ],
    }),
    [noaPercent, manualPercent, isDark, axisColor]
  );

  const energyTrendOption = useMemo(() => {
    const trend = analytics?.dailyTrend || [];
    return {
      tooltip: { trigger: 'axis', valueFormatter: (v: any) => `${v} kWh/100km` },
      grid: { left: 40, right: 16, top: 18, bottom: 26 },
      xAxis: {
        type: 'category',
        boundaryGap: false,
        data: trend.map((x: any) => x.date.slice(5)),
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { color: axisColor, fontSize: 11 },
      },
      yAxis: {
        type: 'value',
        splitLine: { lineStyle: { color: splitColor } },
        axisLabel: { color: axisColor, fontSize: 11 },
      },
      series: [
        {
          name: '平均能耗',
          type: 'line',
          smooth: true,
          showSymbol: false,
          lineStyle: { color: '#ff6900', width: 2.5 },
          areaStyle: {
            color: {
              type: 'linear',
              x: 0,
              y: 0,
              x2: 0,
              y2: 1,
              colorStops: [
                { offset: 0, color: 'rgba(255, 105, 0, 0.28)' },
                { offset: 1, color: 'rgba(255, 105, 0, 0.01)' },
              ],
            },
          },
          data: trend.map((x: any) => x.avgConsumption),
        },
      ],
    };
  }, [analytics, axisColor, splitColor]);

  const mileageTrendOption = useMemo(() => {
    const pts: Array<[string, number]> = mileage?.points || [];
    const sampled = pts.length > 60 ? pts.filter((_, i) => i % Math.ceil(pts.length / 60) === 0 || i === pts.length - 1) : pts;
    const labels = sampled.map((p) => p[0].slice(2));
    const histValues: Array<number | null> = sampled.map((p) => p[1]);
    const tailValues: Array<number | null> = sampled.map(() => null);
    if (mileage?.tail && sampled.length > 0) {
      labels.push(String(mileage.tail[0]).slice(2));
      tailValues[tailValues.length - 1] = sampled[sampled.length - 1][1];
      histValues.push(null);
      tailValues.push(mileage.tail[1]);
    }
    return {
      tooltip: { trigger: 'axis' },
      grid: { left: 52, right: 16, top: 18, bottom: 26 },
      xAxis: {
        type: 'category',
        boundaryGap: false,
        data: labels,
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { color: axisColor, fontSize: 11 },
      },
      yAxis: {
        type: 'value',
        splitLine: { lineStyle: { color: splitColor } },
        axisLabel: { color: axisColor, fontSize: 11 },
      },
      series: [
        {
          name: '历史累计里程(km)',
          type: 'line',
          smooth: true,
          showSymbol: false,
          lineStyle: { color: '#3b82f6', width: 2.4 },
          areaStyle: {
            color: {
              type: 'linear',
              x: 0,
              y: 0,
              x2: 0,
              y2: 1,
              colorStops: [
                { offset: 0, color: 'rgba(59, 130, 246, 0.24)' },
                { offset: 1, color: 'rgba(59, 130, 246, 0.01)' },
              ],
            },
          },
          data: histValues,
        },
        ...(mileage?.tail
          ? [
              {
                name: '当月实时衔接(km)',
                type: 'line',
                lineStyle: { color: '#ff6900', width: 2, type: 'dashed' },
                symbolSize: 6,
                itemStyle: { color: '#ff6900' },
                data: tailValues,
              },
            ]
          : []),
      ],
    };
  }, [mileage, axisColor, splitColor]);

  const effDistOption = useMemo(() => {
    const dist = analytics?.last30?.effDist || { low: 48, mid: 39, high: 13 };
    return {
      tooltip: { trigger: 'item', formatter: '{b}: {c}%' },
      series: [
        {
          type: 'pie',
          radius: ['62%', '84%'],
          label: { show: false },
          itemStyle: { borderRadius: 5, borderColor: isDark ? '#161b24' : '#ffffff', borderWidth: 2 },
          data: [
            { value: dist.low, name: '低能耗 (≤15)', itemStyle: { color: '#10b981' } },
            { value: dist.mid, name: '中能耗 (15-20)', itemStyle: { color: '#f59e0b' } },
            { value: dist.high, name: '高能耗 (>20)', itemStyle: { color: '#ef4444' } },
          ],
        },
      ],
      graphic: [
        {
          type: 'text',
          left: 'center',
          top: '42%',
          style: {
            text: fmtNum(analytics?.last30?.avgConsumption || summary?.energyStat?.avyEnergyConsumption, 1),
            fill: isDark ? '#f3f4f6' : '#111827',
            fontSize: 20,
            fontWeight: 800,
          },
        },
        {
          type: 'text',
          left: 'center',
          top: '58%',
          style: { text: 'kWh/100km', fill: axisColor, fontSize: 10 },
        },
      ],
    };
  }, [analytics, summary, isDark, axisColor]);

  const dayNightOption = useMemo(() => {
    const dayRatio = analytics?.last30?.dayRatio ?? 70;
    const nightRatio = analytics?.last30?.nightRatio ?? 30;
    return {
      tooltip: { trigger: 'item', formatter: '{b}: {c}%' },
      series: [
        {
          type: 'pie',
          radius: ['65%', '86%'],
          startAngle: 180,
          endAngle: 360,
          center: ['50%', '74%'],
          label: { show: false },
          data: [
            { value: dayRatio, name: '白天 (06:00-18:00)', itemStyle: { color: '#facc15' } },
            { value: nightRatio, name: '夜间 (18:00-06:00)', itemStyle: { color: '#6366f1' } },
          ],
        },
      ],
    };
  }, [analytics]);

  const quickSeedDemo = async () => {
    try {
      const resp = await fetch('/api/accounts/demo/seed', { method: 'POST', credentials: 'same-origin' });
      if (!resp.ok) throw new Error('生成演示数据失败');
      toast('已开启内置演示数据，可在顶栏切换北京 SU7 Max 与杭州 YU7 Pro', 'success');
      await refreshAll();
    } catch (err) {
      toast(err instanceof Error ? err.message : '操作失败', 'error');
    }
  };

  if (accounts.length === 0) {
    return (
      <div className="card" style={{ textAlign: 'center', padding: '56px 24px' }}>
        <Sparkles size={40} color="var(--brand)" style={{ marginBottom: 14 }} />
        <h2 style={{ margin: '0 0 8px' }}>欢迎使用 Xiaomi EV Owner Manager</h2>
        <p style={{ margin: '0 auto 22px', maxWidth: 460, fontSize: 14, color: 'var(--text-muted)', lineHeight: 1.6 }}>
          当前尚未绑定小米汽车账号。你可以前往账户中心扫码绑定你的小米汽车，或一键加载内置双账号演示数据体验完整界面。
        </p>
        <div style={{ display: 'flex', justifyContent: 'center', gap: 12, flexWrap: 'wrap' }}>
          {user?.role === 'admin' && (
            <>
              <button type="button" className="btn btn-primary" onClick={quickSeedDemo}>
                <Sparkles size={15} /> 一键体验内置演示模式
              </button>
              <button type="button" className="btn" onClick={() => setPage('accounts')}>
                前往扫码绑定小米账号
              </button>
            </>
          )}
        </div>
      </div>
    );
  }

  const today = analytics?.today || { count: 0, km: 0, min: 0, avgConsumption: 0 };
  const yesterday = analytics?.yesterday || { count: 0, km: 0, min: 0, avgConsumption: 0 };
  const l30 = analytics?.last30 || {
    activeDays: 0,
    chargeEnergy: 0,
    avgConsumption: 0,
    maxSpeed: 0,
    avgSpeed: 0,
    count: 0,
    km: 0,
    min: 0,
    effDist: { low: 0, mid: 0, high: 0 },
    dayRatio: 60,
    nightRatio: 40,
  };
  const p30 = analytics?.prev30 || { avgConsumption: 0 };
  const effDeltaPct =
    p30.avgConsumption > 0
      ? Math.round(((l30.avgConsumption - p30.avgConsumption) / p30.avgConsumption) * 1000) / 10
      : 0;

  return (
    <>
      {/* 顶部暗黑渐变车辆 Hero 卡 */}
      <section className="hero-banner">
        <div className="hero-top">
          <div>
            <h1 className="hero-car-name">
              {vehicle?.carName || vehicle?.carModel || '我的小米汽车'}
              {vehicle?.carPlate && (
                <span style={{ marginLeft: 10, fontSize: 13, fontWeight: 500, opacity: 0.72 }}>
                  {vehicle.carPlate}
                </span>
              )}
            </h1>
            <div className="hero-car-meta">
              {latestTrip?.tripEndLocation || vehicle?.carModel || '已连接本地数据台账'}
              {parking?.parkingSpotNumber ? ` · 车位 ${parking.parkingSpotNumber}` : ''}
              {status.inTemp != null ? ` · 车内 ${fmtNum(status.inTemp, 1)}°C` : ''}
            </div>
          </div>

          <div className="hero-pills">
            <span className="hero-pill">
              {status.lock === 2 ? <Lock size={13} /> : <Unlock size={13} />}
              {status.lock === 2 ? '已落锁' : status.lock === 1 ? '未落锁' : '驻车状态'}
            </span>
            <button
              type="button"
              className="hero-pill btn"
              onClick={() => setShowChargeView((s) => !s)}
            >
              {isCharging ? '返回车况总览' : '查看补能视图'}
            </button>
            <span className="hero-pill green">
              ● {vehicle?.vehicleState === 'charging' ? '充电中' : vehicle?.vehicleState === 'driving' ? '行驶中' : '车况正常'}
            </span>
          </div>
        </div>

        {isCharging ? (
          <div className="hero-charge-box">
            <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 16 }}>
              <div>
                <div style={{ fontSize: 12, color: '#6ee7b7', marginBottom: 4 }}>● 补能视图预览</div>
                <div className="hero-metric-val">
                  {status.batteryLevel != null ? Math.round(status.batteryLevel) : '—'}
                  <small>%</small>
                </div>
                <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.65)', marginTop: 2 }}>
                  当前动态续航 {status.remainingRange != null ? Math.round(status.remainingRange) : '—'} km
                </div>
              </div>
              <div>
                <div className="hero-metric-label">最近补能电量</div>
                <div style={{ fontSize: 20, fontWeight: 700 }} className="tabular">
                  {latestCharge ? `${fmtNum(latestCharge.energy, 1)} kWh` : '—'}
                </div>
              </div>
              <div>
                <div className="hero-metric-label">最近补能方式</div>
                <div style={{ fontSize: 20, fontWeight: 700 }}>
                  {latestCharge ? (latestCharge.type === 'DC' ? '直流快充' : '交流慢充') : '—'}
                </div>
              </div>
              <div>
                <div className="hero-metric-label">估算补能费用</div>
                <div style={{ fontSize: 20, fontWeight: 700 }} className="tabular">
                  {latestCharge ? `¥${fmtNum(latestCharge.estimatedCost, 2)}` : '—'}
                </div>
              </div>
            </div>
            <div className="charge-bar-track">
              <div
                className="charge-bar-fill"
                style={{ width: `${Math.min(100, Math.max(5, Number(status.batteryLevel || 0)))}%` }}
              />
            </div>
          </div>
        ) : (
          <div className="hero-metrics">
            <div>
              <div className="hero-metric-label">剩余电量</div>
              <div className="hero-metric-val">
                {status.batteryLevel != null ? Math.round(status.batteryLevel) : '—'}
                <small>%</small>
              </div>
            </div>
            <div>
              <div className="hero-metric-label">剩余续航</div>
              <div className="hero-metric-val">
                {status.remainingRange != null ? Math.round(status.remainingRange) : '—'}
                <small>km</small>
              </div>
            </div>
            <div>
              <div className="hero-metric-label">累计总里程</div>
              <div className="hero-metric-val">
                {totalMileage != null ? Number(totalMileage).toLocaleString('zh-CN', { maximumFractionDigits: 1 }) : '—'}
                <small>km</small>
              </div>
            </div>
            <div>
              <div className="hero-metric-label">近 30 天驾驶时长</div>
              <div className="hero-metric-val" style={{ fontSize: 24, paddingTop: 4 }}>
                {fmtDurationMin(l30.min)}
              </div>
            </div>
          </div>
        )}
      </section>

      {/* 4 张快捷状态入口卡 */}
      <div className="grid-4">
        <div
          className="kpi-tile clickable"
          onClick={() => (latestTrip?.tripId ? jumpToTrip(String(latestTrip.tripId)) : setPage('trips'))}
        >
          <div className="kpi-label">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <Route size={14} color="var(--brand)" /> 最近一次行程
            </span>
            <ChevronRight size={14} />
          </div>
          <div style={{ fontSize: 14, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {latestTrip
              ? `${latestTrip.tripStartLocation || latestTrip.startLocation || '起点'} → ${latestTrip.tripEndLocation || latestTrip.endLocation || '终点'}`
              : '暂无行程'}
          </div>
          <div className="kpi-sub tabular">
            {latestTrip
              ? `${fmtDateTime(latestTrip.tripStartTime).slice(5)} · ${fmtNum(Number(latestTrip.drivingMileage || 0) / 1000, 1)} km`
              : '同步后展示最新行程'}
          </div>
        </div>

        <div className="kpi-tile clickable" onClick={() => setPage('charging')}>
          <div className="kpi-label">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <Zap size={14} color="var(--green)" /> 最近一次充电
            </span>
            <ChevronRight size={14} />
          </div>
          <div style={{ fontSize: 15, fontWeight: 700 }} className="tabular">
            {latestCharge ? `补入 ${fmtNum(latestCharge.energy, 1)} kWh` : '暂无充电记录'}
          </div>
          <div className="kpi-sub tabular">
            {latestCharge
              ? `${fmtDateTime(latestCharge.startTime).slice(5)} · 约 ¥${fmtNum(latestCharge.estimatedCost, 2)}`
              : '点击查看补能记录'}
          </div>
        </div>

        <div className="kpi-tile clickable" onClick={() => setPage('status')}>
          <div className="kpi-label">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <ShieldCheck size={14} color="var(--blue)" /> 车况健康提醒
            </span>
            <ChevronRight size={14} />
          </div>
          <div style={{ fontSize: 15, fontWeight: 700 }}>
            {status.alerts?.length ? `${status.alerts.length} 项需关注` : '胎压与车况正常'}
          </div>
          <div className="kpi-sub tabular">
            四轮胎压均值{' '}
            {status.tireKpa?.fl != null
              ? `${Math.round(((status.tireKpa.fl || 0) + (status.tireKpa.fr || 0) + (status.tireKpa.rl || 0) + (status.tireKpa.rr || 0)) / 4)} kPa`
              : '—'}
          </div>
        </div>

        <div className="kpi-tile clickable" onClick={() => setPage('efficiency')}>
          <div className="kpi-label">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <Calendar size={14} color="var(--amber)" /> 月度报告与能效
            </span>
            <ChevronRight size={14} />
          </div>
          <div style={{ fontSize: 15, fontWeight: 700 }}>查看月度用车回顾</div>
          <div className="kpi-sub">里程、能耗、智驾与行程之最</div>
        </div>
      </div>

      {/* 今日行车简报 */}
      <div className="card">
        <div className="card-header">
          <h2 className="card-title">今日行车简报</h2>
          <span className="card-subtitle">基于已同步的行程详情按自然日（北京时间）实时统计</span>
        </div>
        <div className="grid-4">
          <div style={{ padding: 14, borderRadius: 12, background: 'var(--bg-subtle)', border: '1px solid var(--border)' }}>
            <div className="kpi-label">今日行程</div>
            <div className="kpi-value">{today.count}<small>次</small></div>
            <div className="kpi-sub">
              较昨日 {today.count >= yesterday.count ? `+${today.count - yesterday.count}` : today.count - yesterday.count} 次
            </div>
          </div>
          <div style={{ padding: 14, borderRadius: 12, background: 'var(--bg-subtle)', border: '1px solid var(--border)' }}>
            <div className="kpi-label">今日里程</div>
            <div className="kpi-value">{fmtNum(today.km, 1)}<small>km</small></div>
            <div className="kpi-sub">
              昨日 {fmtNum(yesterday.km, 1)} km
            </div>
          </div>
          <div style={{ padding: 14, borderRadius: 12, background: 'var(--bg-subtle)', border: '1px solid var(--border)' }}>
            <div className="kpi-label">今日驾驶</div>
            <div className="kpi-value" style={{ fontSize: 20, paddingTop: 4 }}>{fmtDurationMin(today.min)}</div>
            <div className="kpi-sub">昨日 {fmtDurationMin(yesterday.min)}</div>
          </div>
          <div style={{ padding: 14, borderRadius: 12, background: 'var(--bg-subtle)', border: '1px solid var(--border)' }}>
            <div className="kpi-label">今日平均电耗</div>
            <div className="kpi-value">{today.avgConsumption > 0 ? fmtNum(today.avgConsumption, 1) : '—'}<small>kWh/100km</small></div>
            <div className="kpi-sub">30日均值 {fmtNum(l30.avgConsumption, 1)}</div>
          </div>
        </div>
      </div>

      {/* 综合分析 + 驾驶模式分析 */}
      <div className="grid-2">
        <div className="card">
          <div className="card-header">
            <h2 className="card-title">近 30 天综合分析</h2>
            <button type="button" className="btn btn-sm" onClick={() => setPage('efficiency')}>
              完整能效分析 →
            </button>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 12 }}>
            <div style={{ padding: 12, borderRadius: 12, background: 'var(--bg-subtle)' }}>
              <div className="kpi-label">活跃天数</div>
              <div className="kpi-value" style={{ fontSize: 20 }}>{l30.activeDays}<small>天</small></div>
            </div>
            <div style={{ padding: 12, borderRadius: 12, background: 'var(--bg-subtle)' }}>
              <div className="kpi-label">总补能</div>
              <div className="kpi-value" style={{ fontSize: 20 }}>{fmtNum(l30.chargeEnergy, 1)}<small>kWh</small></div>
            </div>
            <div style={{ padding: 12, borderRadius: 12, background: 'var(--bg-subtle)' }}>
              <div className="kpi-label">平均能耗</div>
              <div className="kpi-value" style={{ fontSize: 20 }}>{fmtNum(l30.avgConsumption, 1)}<small>kWh/100km</small></div>
            </div>
            <div style={{ padding: 12, borderRadius: 12, background: 'var(--bg-subtle)' }}>
              <div className="kpi-label">最高车速</div>
              <div className="kpi-value" style={{ fontSize: 20 }}>{l30.maxSpeed || '—'}<small>km/h</small></div>
            </div>
            <div style={{ padding: 12, borderRadius: 12, background: 'var(--bg-subtle)' }}>
              <div className="kpi-label">平均车速</div>
              <div className="kpi-value" style={{ fontSize: 20 }}>{fmtNum(l30.avgSpeed, 1)}<small>km/h</small></div>
            </div>
            <div style={{ padding: 12, borderRadius: 12, background: 'var(--bg-subtle)' }}>
              <div className="kpi-label">行程次数</div>
              <div className="kpi-value" style={{ fontSize: 20 }}>{l30.count}<small>次</small></div>
            </div>
          </div>
        </div>

        <div className="card">
          <div className="card-header">
            <h2 className="card-title">驾驶模式分析（智驾 vs 人驾）</h2>
            <span className="card-subtitle">NOA / LCC 辅助驾驶占比</span>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '200px 1fr', alignItems: 'center', gap: 16 }}>
            <EChart option={drivingModeOption} height={190} />
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '12px 14px', borderRadius: 12, background: 'var(--bg-subtle)' }}>
                <span style={{ fontSize: 13 }}>
                  <span style={{ color: '#3b82f6', marginRight: 6 }}>●</span>智能驾驶里程
                </span>
                <b className="tabular">{noaKm} km ({fmtNum(noaPercent, 1)}%)</b>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '12px 14px', borderRadius: 12, background: 'var(--bg-subtle)' }}>
                <span style={{ fontSize: 13 }}>
                  <span style={{ color: '#f59e0b', marginRight: 6 }}>●</span>人工驾驶里程
                </span>
                <b className="tabular">{manualKm} km ({fmtNum(manualPercent, 1)}%)</b>
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.5 }}>
                数据来自小米汽车官方 <code>trip/dataPage</code> 智驾统计，包含高速/城市 NOA 及 LCC 里程。
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* 行车趋势双图 */}
      <div className="card">
        <div className="card-header">
          <h2 className="card-title">行车与里程趋势</h2>
          <span className="card-subtitle">
            累计里程由历史月报按日累加{mileage?.tail ? '，末段虚线衔接当前实时总里程' : ''}
          </span>
        </div>
        <div className="grid-2">
          <div>
            <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 6 }}>近 30 天能耗趋势 (kWh/100km)</div>
            <EChart option={energyTrendOption} height={220} />
          </div>
          <div>
            <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 6 }}>累计里程增长曲线 (km)</div>
            <EChart option={mileageTrendOption} height={220} />
          </div>
        </div>
      </div>

      {/* 底部三联卡片 */}
      <div className="grid-3">
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">能效分布（近 30 天）</h3>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '140px 1fr', alignItems: 'center', gap: 12 }}>
            <EChart option={effDistOption} height={140} />
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 13 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span><span style={{ color: '#10b981' }}>●</span> 低能耗 (≤15)</span>
                <b className="tabular">{l30.effDist.low}%</b>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span><span style={{ color: '#f59e0b' }}>●</span> 中能耗 (15-20)</span>
                <b className="tabular">{l30.effDist.mid}%</b>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span><span style={{ color: '#ef4444' }}>●</span> 高能耗 (&gt;20)</span>
                <b className="tabular">{l30.effDist.high}%</b>
              </div>
            </div>
          </div>
        </div>

        <div className="card">
          <div className="card-header">
            <h3 className="card-title">昼夜驾驶分布（近 30 天）</h3>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '140px 1fr', alignItems: 'center', gap: 12 }}>
            <EChart option={dayNightOption} height={140} />
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: 13 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span><span style={{ color: '#facc15' }}>●</span> 白天 (06:00-18:00)</span>
                <b className="tabular">{l30.dayRatio}%</b>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span><span style={{ color: '#6366f1' }}>●</span> 夜间 (18:00-06:00)</span>
                <b className="tabular">{l30.nightRatio}%</b>
              </div>
            </div>
          </div>
        </div>

        <div className="card">
          <div className="card-header">
            <h3 className="card-title">周期能耗对比</h3>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr auto 1fr', alignItems: 'center', gap: 10, marginTop: 12 }}>
            <div style={{ padding: 14, borderRadius: 12, background: 'var(--bg-subtle)', textAlign: 'center' }}>
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>近 30 天</div>
              <div style={{ fontSize: 22, fontWeight: 800, marginTop: 4 }} className="tabular">
                {fmtNum(l30.avgConsumption, 1)}
              </div>
              <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>kWh/100km</div>
            </div>
            <span className="badge badge-gray">VS</span>
            <div style={{ padding: 14, borderRadius: 12, background: 'var(--brand-soft)', textAlign: 'center' }}>
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>上 30 天</div>
              <div style={{ fontSize: 22, fontWeight: 800, marginTop: 4 }} className="tabular">
                {p30.avgConsumption > 0 ? fmtNum(p30.avgConsumption, 1) : '—'}
              </div>
              <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>kWh/100km</div>
            </div>
          </div>
          <div style={{ textAlign: 'center', marginTop: 12, fontSize: 12 }}>
            {p30.avgConsumption > 0 ? (
              <span className={effDeltaPct > 0 ? 'delta-up' : 'delta-down'}>
                较上周期 {effDeltaPct > 0 ? `↑ ${effDeltaPct}%` : `↓ ${Math.abs(effDeltaPct)}%`}
              </span>
            ) : (
              <span style={{ color: 'var(--text-muted)' }}>积累满 60 天数据后自动环比</span>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
