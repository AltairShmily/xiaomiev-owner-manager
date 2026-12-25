import { useEffect, useMemo, useState } from 'react';
import { Copy, Trophy } from 'lucide-react';
import { apiRequest, buildVehicleQuery } from '../api/client';
import { useApp } from '../context/AppContext';
import { fmtDurationMin, fmtNum } from '../utils/format';
import { EChart } from '../components/EChart';

export function EfficiencyPage() {
  const { views, activeAccountId, activeVid, theme, jumpToTrip, toast } = useApp();
  const [subView, setSubView] = useState<'overview' | 'monthly'>('overview');
  const [extremes, setExtremes] = useState<{ total: number; speedMinKm: number; items: any[] }>({
    total: 0,
    speedMinKm: 10,
    items: [],
  });

  const months: any[] = views?.months || [];
  const latestMonthKey = months.length ? String(months[months.length - 1].month || months[months.length - 1].key) : '';
  const [selectedMonth, setSelectedMonth] = useState(latestMonthKey);

  useEffect(() => {
    if (latestMonthKey && (!selectedMonth || !months.some((m) => String(m.month || m.key) === selectedMonth))) {
      setSelectedMonth(latestMonthKey);
    }
  }, [latestMonthKey, months, selectedMonth]);

  useEffect(() => {
    if (!activeAccountId || !activeVid) return;
    const qs = buildVehicleQuery(activeAccountId, activeVid);
    apiRequest<{ total: number; speedMinKm: number; items: any[] }>(`/api/extremes?${qs}`)
      .then((res) => setExtremes(res))
      .catch(() => setExtremes({ total: 0, speedMinKm: 10, items: [] }));
  }, [activeAccountId, activeVid]);

  const isDark = theme === 'dark';
  const axisColor = isDark ? '#7c8799' : '#8b95a5';
  const splitColor = isDark ? 'rgba(255,255,255,0.06)' : 'rgba(15,23,42,0.06)';

  const analytics = views?.analytics;
  const summary = views?.summary;
  const status = views?.status;
  const allTime = analytics?.allTime || {
    count: 0,
    km: 0,
    min: 0,
    energyKwh: 0,
    avgConsumption: 0,
    avgSpeed: 0,
    maxSpeed: 0,
    effDist: { low: 0, mid: 0, high: 0 },
  };

  // 能效总览图表
  const hourlyOption = useMemo(
    () => ({
      tooltip: { trigger: 'axis' },
      grid: { left: 36, right: 10, top: 14, bottom: 24 },
      xAxis: {
        type: 'category',
        data: Array.from({ length: 24 }, (_, i) => `${String(i).padStart(2, '0')}时`),
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { color: axisColor, fontSize: 10, interval: 3 },
      },
      yAxis: {
        type: 'value',
        splitLine: { lineStyle: { color: splitColor } },
        axisLabel: { color: axisColor, fontSize: 10 },
      },
      series: [
        {
          type: 'bar',
          barMaxWidth: 10,
          itemStyle: { color: '#ff6900', borderRadius: [4, 4, 0, 0] },
          data: analytics?.hourlyCounts || [],
        },
      ],
    }),
    [analytics, axisColor, splitColor]
  );

  const weekdayOption = useMemo(
    () => ({
      tooltip: { trigger: 'axis' },
      grid: { left: 36, right: 10, top: 14, bottom: 24 },
      xAxis: {
        type: 'category',
        data: ['周一', '周二', '周三', '周四', '周五', '周六', '周日'],
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { color: axisColor, fontSize: 11 },
      },
      yAxis: {
        type: 'value',
        splitLine: { lineStyle: { color: splitColor } },
        axisLabel: { color: axisColor, fontSize: 10 },
      },
      series: [
        {
          type: 'bar',
          barMaxWidth: 18,
          itemStyle: { color: '#ff6900', borderRadius: [6, 6, 0, 0] },
          data: analytics?.weekdayCounts || [],
        },
      ],
    }),
    [analytics, axisColor, splitColor]
  );

  const distEffOption = useMemo(() => {
    const buckets = analytics?.distanceBuckets || [];
    return {
      tooltip: { trigger: 'axis', valueFormatter: (v: any) => `${v} kWh/100km` },
      grid: { left: 40, right: 10, top: 14, bottom: 26 },
      xAxis: {
        type: 'category',
        data: buckets.map((b: any) => b.label.split(' ')[0]),
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { color: axisColor, fontSize: 11 },
      },
      yAxis: {
        type: 'value',
        splitLine: { lineStyle: { color: splitColor } },
        axisLabel: { color: axisColor, fontSize: 10 },
      },
      series: [
        {
          type: 'bar',
          barMaxWidth: 24,
          itemStyle: { color: '#ff6900', borderRadius: [6, 6, 0, 0] },
          data: buckets.map((b: any) => b.avgConsumption),
        },
      ],
    };
  }, [analytics, axisColor, splitColor]);

  // 月度报告数据
  const currentMonthIdx = months.findIndex((m) => String(m.month || m.key) === selectedMonth);
  const currentMonthObj = currentMonthIdx >= 0 ? months[currentMonthIdx] : null;
  const prevMonthObj = currentMonthIdx > 0 ? months[currentMonthIdx - 1] : null;

  const monthlyDailyOption = useMemo(() => {
    const list: Array<{ date: string; mileage: number }> = currentMonthObj?.dayStats?.dayMileages || [];
    return {
      tooltip: { trigger: 'axis', valueFormatter: (v: any) => `${Number(v).toFixed(1)} km` },
      grid: { left: 42, right: 14, top: 18, bottom: 26 },
      xAxis: {
        type: 'category',
        data: list.map((d) => String(d.date).slice(6, 8)),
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
          type: 'bar',
          barMaxWidth: 16,
          itemStyle: {
            borderRadius: [8, 8, 2, 2],
            color: {
              type: 'linear',
              x: 0,
              y: 0,
              x2: 0,
              y2: 1,
              colorStops: [
                { offset: 0, color: '#ff6900' },
                { offset: 1, color: 'rgba(255, 105, 0, 0.16)' },
              ],
            },
          },
          data: list.map((d) => Number(d.mileage || 0)),
        },
      ],
    };
  }, [currentMonthObj, axisColor, splitColor]);

  const getMonthlyNoa = (m: any) => {
    const ns = m?.noaStats || {};
    const legacy = m?.adStats || {};
    const adDurationHours =
      ns.adDuration != null
        ? Math.round((Number(ns.adDuration) / 3600000) * 10) / 10
        : legacy.adDurationHours ?? 0;
    const hnoa = Number(ns.hnoaMileage || 0);
    const cnoa = Number(ns.cnoaMileage || 0);
    const noaMileage = hnoa + cnoa > 0 ? hnoa + cnoa : Number(ns.adMileage ?? legacy.noaMileage ?? 0);
    const lccMileage = Number(ns.basicPilotMileage ?? legacy.lccMileage ?? 0);
    const apaCount = Number(ns.apaCnt ?? legacy.apaCount ?? 0);
    const avpCount = Number(ns.avpCnt ?? legacy.avpCount ?? 0);
    return { adDurationHours, noaMileage, lccMileage, apaCount, avpCount };
  };

  const getMonthlyEnergyPct = (m: any) => {
    const es = m?.energyStats || {};
    return {
      drive: Number(es.drivingEnergyPercent ?? es.drivePercent ?? 0),
      ac: Number(es.tempCtrlEnergyPercent ?? es.acPercent ?? 0),
      device: Number(es.deviceEnergyPercent ?? es.devicePercent ?? 0),
      other: Number(es.otherEnergyPercent ?? es.otherPercent ?? 0),
    };
  };

  const copyMonthlyReport = () => {
    if (!currentMonthObj) return;
    const cs = currentMonthObj.commonStats || {};
    const es = currentMonthObj.energyStats || {};
    const noa = getMonthlyNoa(currentMonthObj);
    const ym = String(currentMonthObj.month || currentMonthObj.key);
    const txt = `📊 ${ym.slice(0, 4)}年${ym.slice(4, 6)}月 小米汽车月度报告\n🚗 行驶里程：${fmtNum(cs.monthMileage, 1)} km（活跃 ${cs.availDays || 0} 天）\n⚡ 总耗电：${fmtNum(es.totalEnergyConsumption, 1)} kWh｜平均电耗：${fmtNum(es.avgEnergyConsumption, 1)} kWh/100km\n🤖 智驾里程：NOA ${fmtNum(noa.noaMileage, 1)} km / LCC ${fmtNum(noa.lccMileage, 1)} km（智驾 ${fmtNum(noa.adDurationHours, 1)}h）`;
    navigator.clipboard?.writeText(txt).then(
      () => toast('已复制月度报告文案', 'success'),
      () => toast('复制失败', 'error')
    );
  };

  return (
    <>
      <div className="page-header">
        <div>
          <h1>{subView === 'overview' ? '能效总览' : '月度报告'}</h1>
          <p>
            {subView === 'overview'
              ? '综合分析全周期能耗、出行节奏、常用路线能效与行程之最记录'
              : '按自然月回顾行驶里程、每日趋势、智驾表现与能耗构成'}
          </p>
        </div>
        <div className="page-actions">
          {subView === 'monthly' && months.length > 0 && (
            <select
              className="select"
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
            >
              {months
                .slice()
                .reverse()
                .map((m) => {
                  const ym = String(m.month || m.key);
                  return (
                    <option key={ym} value={ym}>
                      {ym.slice(0, 4)}-{ym.slice(4, 6)}
                    </option>
                  );
                })}
            </select>
          )}
          <div className="segmented">
            <button
              id="tab-monthly-report"
              type="button"
              className={subView === 'monthly' ? 'active' : ''}
              onClick={() => setSubView('monthly')}
            >
              月度报告
            </button>
            <button
              id="tab-efficiency-overview"
              type="button"
              className={subView === 'overview' ? 'active' : ''}
              onClick={() => setSubView('overview')}
            >
              能效总览
            </button>
          </div>
        </div>
      </div>

      {subView === 'overview' ? (
        <>
          <div className="card">
            <div className="card-header">
              <h2 className="card-title">核心概览</h2>
            </div>
            <div className="grid-4">
              <div style={{ padding: 14, borderRadius: 12, background: 'var(--bg-subtle)', borderTop: '3px solid #3b82f6' }}>
                <div className="kpi-label">累计安全绑定</div>
                <div className="kpi-value" style={{ color: '#3b82f6' }}>
                  {summary?.stat?.carBindDays ?? '—'}<small>天</small>
                </div>
              </div>
              <div style={{ padding: 14, borderRadius: 12, background: 'var(--bg-subtle)', borderTop: '3px solid #8b5cf6' }}>
                <div className="kpi-label">已入库行程</div>
                <div className="kpi-value" style={{ color: '#8b5cf6' }}>
                  {allTime.count}<small>次</small>
                </div>
              </div>
              <div style={{ padding: 14, borderRadius: 12, background: 'var(--bg-subtle)', borderTop: '3px solid #10b981' }}>
                <div className="kpi-label">累计总里程</div>
                <div className="kpi-value" style={{ color: '#10b981' }}>
                  {fmtNum(status?.totalMileage ?? summary?.stat?.totalMileage, 1)}<small>km</small>
                </div>
              </div>
              <div style={{ padding: 14, borderRadius: 12, background: 'var(--bg-subtle)', borderTop: '3px solid #ff6900' }}>
                <div className="kpi-label">已记录总时长</div>
                <div className="kpi-value" style={{ color: '#ff6900', fontSize: 19, paddingTop: 4 }}>
                  {fmtDurationMin(allTime.min)}
                </div>
              </div>
            </div>
            <div className="grid-4" style={{ marginTop: 12 }}>
              <div style={{ padding: 12, borderRadius: 12, background: 'var(--bg-subtle)' }}>
                <div className="kpi-label">行程总耗电</div>
                <div style={{ fontSize: 18, fontWeight: 800 }} className="tabular">{fmtNum(allTime.energyKwh, 1)} kWh</div>
              </div>
              <div style={{ padding: 12, borderRadius: 12, background: 'var(--bg-subtle)' }}>
                <div className="kpi-label">平均百公里能耗</div>
                <div style={{ fontSize: 18, fontWeight: 800, color: 'var(--green)' }} className="tabular">
                  {fmtNum(allTime.avgConsumption, 1)} kWh/100km
                </div>
              </div>
              <div style={{ padding: 12, borderRadius: 12, background: 'var(--bg-subtle)' }}>
                <div className="kpi-label">平均车速</div>
                <div style={{ fontSize: 18, fontWeight: 800 }} className="tabular">{fmtNum(allTime.avgSpeed, 1)} km/h</div>
              </div>
              <div style={{ padding: 12, borderRadius: 12, background: 'var(--bg-subtle)' }}>
                <div className="kpi-label">历史最高车速</div>
                <div style={{ fontSize: 18, fontWeight: 800 }} className="tabular">{allTime.maxSpeed || '—'} km/h</div>
              </div>
            </div>
          </div>

          {/* 行程之最（源自 xiaomiev-cf 特色功能，点击直达对应行程详情） */}
          {extremes.items.length > 0 && (
            <div className="card">
              <div className="card-header">
                <h2 className="card-title">
                  <Trophy size={16} color="var(--brand)" /> 行程之最
                </h2>
                <span className="card-subtitle">
                  基于 {extremes.total} 条行程详情计算（最高速度过滤 &lt;{extremes.speedMinKm}km 短途），点击卡片查看对应行程
                </span>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))', gap: 12 }}>
                {extremes.items.map((it) => (
                  <button
                    key={it.key}
                    type="button"
                    onClick={() => jumpToTrip(String(it.tripId))}
                    style={{
                      textAlign: 'left',
                      padding: '13px 14px',
                      borderRadius: 12,
                      border: '1px solid var(--border)',
                      background: 'var(--bg-subtle)',
                      cursor: 'pointer',
                      color: 'var(--text-primary)',
                    }}
                  >
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{it.label}</div>
                    <div style={{ fontSize: 20, fontWeight: 800, margin: '4px 0', color: 'var(--brand)' }} className="tabular">
                      {typeof it.value === 'number' ? fmtNum(it.value, it.digits ?? 1) : it.value}
                      {it.unit && <small style={{ fontSize: 12, color: 'var(--text-muted)', marginLeft: 3 }}>{it.unit}</small>}
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {it.date} · {it.from || '—'} → {it.to || '—'}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* 行程能耗排行 */}
          <div className="grid-2">
            <div className="card">
              <div className="card-header">
                <h3 className="card-title">单程总耗电排行 Top 6</h3>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {(analytics?.topEnergyTrips || []).map((t: any, idx: number) => (
                  <div
                    key={t.tripId}
                    onClick={() => jumpToTrip(String(t.tripId))}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 10,
                      padding: '9px 12px',
                      borderRadius: 10,
                      background: 'var(--bg-subtle)',
                      cursor: 'pointer',
                      fontSize: 13,
                    }}
                  >
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      <span className="badge badge-orange" style={{ marginRight: 8 }}>{idx + 1}</span>
                      {t.tripStartLocation} → {t.tripEndLocation}
                    </span>
                    <b className="tabular" style={{ whiteSpace: 'nowrap' }}>
                      {fmtNum(t.computedPowerKwh ?? t.totalPowerConsumption ?? t.tripEnergyConsumption, 1)} kWh
                    </b>
                  </div>
                ))}
              </div>
            </div>

            <div className="card">
              <div className="card-header">
                <h3 className="card-title">常用路线平均能效</h3>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {(analytics?.frequentRoutes || []).slice(0, 6).map((r: any) => (
                  <div
                    key={r.route}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 10,
                      padding: '9px 12px',
                      borderRadius: 10,
                      background: 'var(--bg-subtle)',
                      fontSize: 13,
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {r.route}
                      </div>
                      <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                        {r.count} 次 · 均程 {r.avgKm} km · 均时 {r.avgMin} 分钟
                      </div>
                    </div>
                    <b className="tabular" style={{ color: 'var(--brand)', whiteSpace: 'nowrap' }}>
                      {fmtNum(r.avgConsumption, 1)} kWh/100km
                    </b>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* 24小时 / 周内 / 距离区间能耗 */}
          <div className="grid-3">
            <div className="card">
              <div className="card-header">
                <h3 className="card-title">24 小时出行分布</h3>
              </div>
              <EChart option={hourlyOption} height={190} />
            </div>
            <div className="card">
              <div className="card-header">
                <h3 className="card-title">周内出行节奏</h3>
              </div>
              <EChart option={weekdayOption} height={190} />
            </div>
            <div className="card">
              <div className="card-header">
                <h3 className="card-title">行程距离与平均能耗</h3>
              </div>
              <EChart option={distEffOption} height={190} />
            </div>
          </div>
        </>
      ) : (
        /* ==================== 月度报告视图 ==================== */
        currentMonthObj ? (
          <>
            <div className="card">
              <div className="card-header">
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <h2 className="card-title">
                    {selectedMonth.slice(0, 4)}年{selectedMonth.slice(4, 6)}月用车报告
                  </h2>
                  <span className="badge badge-orange">月度统计归档</span>
                </div>
                <button type="button" className="btn btn-sm" onClick={copyMonthlyReport}>
                  <Copy size={13} /> 复制月报总结
                </button>
              </div>

              <div className="grid-4">
                <div style={{ padding: 14, borderRadius: 12, background: 'var(--bg-subtle)' }}>
                  <div className="kpi-label">用车天数</div>
                  <div className="kpi-value">{currentMonthObj.commonStats?.availDays ?? '—'}<small>天</small></div>
                </div>
                <div style={{ padding: 14, borderRadius: 12, background: 'var(--bg-subtle)' }}>
                  <div className="kpi-label">月度总里程</div>
                  <div className="kpi-value">{fmtNum(currentMonthObj.commonStats?.monthMileage, 1)}<small>km</small></div>
                  {prevMonthObj && (
                    <div className="kpi-sub">
                      上月 {fmtNum(prevMonthObj.commonStats?.monthMileage, 1)} km
                    </div>
                  )}
                </div>
                <div style={{ padding: 14, borderRadius: 12, background: 'var(--bg-subtle)' }}>
                  <div className="kpi-label">月度总耗电</div>
                  <div className="kpi-value">{fmtNum(currentMonthObj.energyStats?.totalEnergyConsumption, 1)}<small>kWh</small></div>
                </div>
                <div style={{ padding: 14, borderRadius: 12, background: 'var(--bg-subtle)' }}>
                  <div className="kpi-label">月度平均能耗</div>
                  <div className="kpi-value">{fmtNum(currentMonthObj.energyStats?.avgEnergyConsumption, 1)}<small>kWh/100km</small></div>
                  <div className="kpi-sub">最佳 {fmtNum(currentMonthObj.energyStats?.bestEnergyConsumption, 1)}</div>
                </div>
              </div>
            </div>

            <div className="grid-2" style={{ gridTemplateColumns: '1.6fr 1fr' }}>
              <div className="card">
                <div className="card-header">
                  <h3 className="card-title">每日里程趋势 (km)</h3>
                  <span className="badge badge-blue">
                    单日最远 {fmtNum(currentMonthObj.dayStats?.maxTripMileage, 1)} km
                  </span>
                </div>
                <EChart option={monthlyDailyOption} height={270} />
              </div>

              <div className="card">
                <div className="card-header">
                  <h3 className="card-title">智驾与能耗分析</h3>
                </div>
                {(() => {
                  const noa = getMonthlyNoa(currentMonthObj);
                  const epct = getMonthlyEnergyPct(currentMonthObj);
                  return (
                    <>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10, textAlign: 'center', marginBottom: 18 }}>
                        <div style={{ padding: 12, borderRadius: 10, background: 'var(--bg-subtle)' }}>
                          <div style={{ fontSize: 18, fontWeight: 800, color: '#10b981' }} className="tabular">
                            {fmtNum(noa.adDurationHours, 1)}
                          </div>
                          <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>智驾时长(h)</div>
                        </div>
                        <div style={{ padding: 12, borderRadius: 10, background: 'var(--bg-subtle)' }}>
                          <div style={{ fontSize: 18, fontWeight: 800, color: '#3b82f6' }} className="tabular">
                            {fmtNum(noa.noaMileage, 1)}
                          </div>
                          <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>NOA里程(km)</div>
                        </div>
                        <div style={{ padding: 12, borderRadius: 10, background: 'var(--bg-subtle)' }}>
                          <div style={{ fontSize: 18, fontWeight: 800, color: '#ec4899' }} className="tabular">
                            {fmtNum(noa.lccMileage, 1)}
                          </div>
                          <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>LCC里程(km)</div>
                        </div>
                      </div>

                      <div style={{ display: 'flex', justifyContent: 'space-around', fontSize: 13, padding: '10px 0', borderTop: '1px solid var(--border)', borderBottom: '1px solid var(--border)', marginBottom: 14 }}>
                        <span>自动泊车：<b>{noa.apaCount}</b> 次</span>
                        <span>代客泊车：<b>{noa.avpCount}</b> 次</span>
                      </div>

                      <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: 13 }}>
                        {[
                          ['行驶驱动', epct.drive, '#ff6900'],
                          ['空调温控', epct.ac, '#3b82f6'],
                          ['车载设备', epct.device, '#8b5cf6'],
                          ['其他耗电', epct.other, '#94a3b8'],
                        ].map(([label, pct, color]) => (
                          <div key={String(label)}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                              <span>{label}</span>
                              <b className="tabular">{pct}%</b>
                            </div>
                            <div style={{ height: 6, borderRadius: 999, background: 'var(--bg-hover)', overflow: 'hidden' }}>
                              <div style={{ height: '100%', width: `${Number(pct)}%`, background: String(color), borderRadius: 999 }} />
                            </div>
                          </div>
                        ))}
                      </div>
                    </>
                  );
                })()}
              </div>
            </div>
          </>
        ) : (
          <div className="card" style={{ textAlign: 'center', padding: 48, color: 'var(--text-muted)' }}>
            暂无月度报告数据，请先完成同步
          </div>
        )
      )}
    </>
  );
}
