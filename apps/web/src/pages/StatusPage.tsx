import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  RefreshCw,
  Thermometer,
  Lock,
  Unlock,
  Wind,
  Car,
} from 'lucide-react';
import { apiRequest, buildVehicleQuery, type ParsedStatus } from '../api/client';
import { useApp } from '../context/AppContext';
import { fmtDateTime, fmtDurationMin, fmtHM, fmtNum } from '../utils/format';
import { EChart } from '../components/EChart';

const GEAR_LABELS: Record<number, string> = { 0: 'P 驻车档', 1: 'R 倒档', 2: 'N 空档', 3: 'D 前进档' };
const STATE_LABELS: Record<string, { text: string; badge: string; color: string }> = {
  parked: { text: '驻车', badge: 'badge-green', color: '#22c55e' },
  driving: { text: '行驶中', badge: 'badge-orange', color: '#ff6900' },
  charging: { text: '充电中', badge: 'badge-blue', color: '#3b82f6' },
};

export function StatusPage() {
  const { views, activeAccountId, activeVid, user, theme, refreshViews, toast } = useApp();
  const [history, setHistory] = useState<{
    eventCounts: { alerts: number; charging: number; parked: number; driving: number };
    alerts: Array<{ sampledAt: string; type: string; title: string; detail: string }>;
    segments: Array<{ state: string; startAt: string; endAt: string; durationMin: number }>;
    snapshots: any[];
  }>({
    eventCounts: { alerts: 0, charging: 0, parked: 0, driving: 0 },
    alerts: [],
    segments: [],
    snapshots: [],
  });
  const [metricTab, setMetricTab] = useState<'all' | 'soc' | 'range' | 'temp'>('all');
  const [polling, setPolling] = useState(false);

  const status: ParsedStatus = views?.status || {
    batteryLevel: null,
    remainingRange: null,
    totalMileage: null,
    speed: null,
    inTemp: null,
    targetTemp: null,
    gear: null,
    acOn: null,
    defrost: null,
    maxCool: null,
    maxHeat: null,
    lock: null,
    trunk: null,
    windows: { fl: null, fr: null, rl: null, rr: null },
    tireKpa: { fl: null, fr: null, rl: null, rr: null },
    tireUnit: null,
    remoteStart: null,
    lastRemoteStart: null,
    timestamp: null,
    alerts: [],
  };

  const loadHistory = async () => {
    if (!activeAccountId || !activeVid) return;
    const qs = buildVehicleQuery(activeAccountId, activeVid, { limit: '100' });
    try {
      const res = await apiRequest<typeof history>(`/api/status-history?${qs}`);
      setHistory(res);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    void loadHistory();
  }, [activeAccountId, activeVid]);

  const handlePollStatus = async () => {
    if (!activeAccountId) return;
    setPolling(true);
    try {
      await apiRequest(`/api/accounts/${activeAccountId}/poll-status`, { method: 'POST' });
      toast('已刷新最新 24 项实时车况', 'success');
      await Promise.all([refreshViews(), loadHistory()]);
    } catch (err) {
      toast(err instanceof Error ? err.message : '刷新车况失败', 'error');
    } finally {
      setPolling(false);
    }
  };

  const isDark = theme === 'dark';
  const axisColor = isDark ? '#7c8799' : '#8b95a5';
  const splitColor = isDark ? 'rgba(255,255,255,0.06)' : 'rgba(15,23,42,0.06)';

  const curveOption = useMemo(() => {
    const asc = history.snapshots.slice().reverse();
    const times = asc.map((s) => `${fmtDateTime(s.sampledAt).slice(5)}`);
    const series: any[] = [];
    if (metricTab === 'all' || metricTab === 'soc') {
      series.push({
        name: '电量(%)',
        type: 'line',
        smooth: true,
        yAxisIndex: 0,
        lineStyle: { color: '#6366f1', width: 2.2 },
        itemStyle: { color: '#6366f1' },
        data: asc.map((s) => s.batteryLevel),
      });
    }
    if (metricTab === 'all' || metricTab === 'range') {
      series.push({
        name: '续航(km)',
        type: 'line',
        smooth: true,
        yAxisIndex: 1,
        lineStyle: { color: '#3b82f6', width: 2.2 },
        itemStyle: { color: '#3b82f6' },
        data: asc.map((s) => s.remainingRange),
      });
    }
    if (metricTab === 'all' || metricTab === 'temp') {
      series.push({
        name: '车内温度(°C)',
        type: 'line',
        smooth: true,
        yAxisIndex: 0,
        lineStyle: { color: '#ff6900', width: 2 },
        itemStyle: { color: '#ff6900' },
        data: asc.map((s) => s.inTemp),
      });
    }

    return {
      tooltip: { trigger: 'axis' },
      legend: { top: 0, textStyle: { color: axisColor, fontSize: 12 } },
      grid: { left: 46, right: 46, top: 34, bottom: 26 },
      xAxis: {
        type: 'category',
        data: times,
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { color: axisColor, fontSize: 11 },
      },
      yAxis: [
        {
          type: 'value',
          min: 0,
          max: 100,
          splitLine: { lineStyle: { color: splitColor } },
          axisLabel: { color: axisColor, formatter: '{value}' },
        },
        {
          type: 'value',
          splitLine: { show: false },
          axisLabel: { color: axisColor, formatter: '{value} km' },
        },
      ],
      series,
    };
  }, [history.snapshots, metricTab, axisColor, splitColor]);

  const totalSegMin = history.segments.reduce((s, x) => s + Math.max(1, x.durationMin), 0) || 1;

  const tireColor = (val: number | null) => {
    if (val == null) return 'var(--text-muted)';
    if (val < 220 || val > 330) return 'var(--red)';
    return 'var(--green)';
  };

  return (
    <>
      <div className="page-header">
        <div>
          <h1>车况健康</h1>
          <p>实时展示 24 项实测车况 iid、四轮胎压状态、状态时间线与本地持久化快照曲线</p>
        </div>
        {user?.role === 'admin' && (
          <button type="button" className="btn btn-primary" onClick={handlePollStatus} disabled={polling}>
            <RefreshCw size={15} /> {polling ? '刷新中...' : '刷新实时车况'}
          </button>
        )}
      </div>

      {/* 实时 24 项车况分组卡片 */}
      <div className="grid-4">
        <div className="card card-compact">
          <div className="card-title" style={{ marginBottom: 12 }}>
            <Car size={16} color="var(--brand)" /> 电量、续航与行驶
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 13 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: 'var(--text-muted)' }}>剩余电量</span>
              <b className="tabular">{status.batteryLevel != null ? `${status.batteryLevel}%` : '—'}</b>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: 'var(--text-muted)' }}>预估续航</span>
              <b className="tabular">{status.remainingRange != null ? `${status.remainingRange} km` : '—'}</b>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: 'var(--text-muted)' }}>总里程</span>
              <b className="tabular">{status.totalMileage != null ? `${fmtNum(status.totalMileage, 1)} km` : '—'}</b>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: 'var(--text-muted)' }}>当前车速 / 档位</span>
              <b className="tabular">
                {status.speed ?? 0} km/h · {status.gear != null ? GEAR_LABELS[status.gear] || status.gear : '—'}
              </b>
            </div>
          </div>
        </div>

        <div className="card card-compact">
          <div className="card-title" style={{ marginBottom: 12 }}>
            <Thermometer size={16} color="var(--blue)" /> 座舱与空调系统
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 13 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: 'var(--text-muted)' }}>车内实时温度</span>
              <b className="tabular">{status.inTemp != null ? `${fmtNum(status.inTemp, 1)} °C` : '—'}</b>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: 'var(--text-muted)' }}>空调设定温度</span>
              <b className="tabular">{status.targetTemp != null ? `${fmtNum(status.targetTemp, 1)} °C` : '—'}</b>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: 'var(--text-muted)' }}>空调 / 除霜</span>
              <b>
                {status.acOn === 1 ? '已开启' : '关闭'} / {status.defrost === 1 ? '除霜中' : '关闭'}
              </b>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: 'var(--text-muted)' }}>极速制冷 / 制热</span>
              <b>
                {status.maxCool === 1 ? '开' : '关'} / {status.maxHeat === 1 ? '开' : '关'}
              </b>
            </div>
          </div>
        </div>

        <div className="card card-compact">
          <div className="card-title" style={{ marginBottom: 12 }}>
            {status.lock === 2 ? <Lock size={16} color="var(--green)" /> : <Unlock size={16} color="var(--amber)" />}
            门锁、后备箱与车窗
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 13 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: 'var(--text-muted)' }}>中控门锁</span>
              <b style={{ color: status.lock === 2 ? 'var(--green)' : 'var(--amber)' }}>
                {status.lock === 2 ? '已锁定' : status.lock === 1 ? '已解锁' : '—'}
              </b>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: 'var(--text-muted)' }}>电动后备箱</span>
              <b>{status.trunk === 0 ? '已关闭' : status.trunk === 6 ? '已开启' : '—'}</b>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: 'var(--text-muted)' }}>前排车窗（左/右）</span>
              <b className="tabular">
                {status.windows.fl ?? 0}% / {status.windows.fr ?? 0}%
              </b>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: 'var(--text-muted)' }}>后排车窗（左/右）</span>
              <b className="tabular">
                {status.windows.rl ?? 0}% / {status.windows.rr ?? 0}%
              </b>
            </div>
          </div>
        </div>

        <div className="card card-compact">
          <div className="card-title" style={{ marginBottom: 12 }}>
            <Wind size={16} color="var(--green)" /> 四轮胎压 (kPa)
          </div>
          <div className="grid-2" style={{ gap: 8 }}>
            {[
              ['左前', status.tireKpa.fl],
              ['右前', status.tireKpa.fr],
              ['左后', status.tireKpa.rl],
              ['右后', status.tireKpa.rr],
            ].map(([label, val]) => (
              <div
                key={String(label)}
                style={{
                  padding: '8px 10px',
                  borderRadius: 10,
                  background: 'var(--bg-subtle)',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  fontSize: 13,
                }}
              >
                <span style={{ color: 'var(--text-muted)', fontSize: 12 }}>{label}</span>
                <b className="tabular" style={{ color: tireColor(val as number | null) }}>
                  {val != null ? `${val}` : '—'}
                </b>
              </div>
            ))}
          </div>
          <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 8 }}>
            远程启动：{status.remoteStart === 1 ? '已启动' : '未启动'}
          </div>
        </div>
      </div>

      {/* 事件速览 + 异常提醒 */}
      <div className="card">
        <div className="grid-2" style={{ alignItems: 'start' }}>
          <div>
            <div className="card-title" style={{ marginBottom: 14 }}>事件速览</div>
            <div className="grid-4" style={{ gap: 10 }}>
              <div style={{ textAlign: 'center', padding: 12, borderRadius: 12, background: 'var(--red-soft)' }}>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>异常事件</div>
                <div style={{ fontSize: 22, fontWeight: 800, color: 'var(--red)', marginTop: 4 }} className="tabular">
                  {history.eventCounts.alerts}
                </div>
              </div>
              <div style={{ textAlign: 'center', padding: 12, borderRadius: 12, background: 'var(--blue-soft)' }}>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>充电段</div>
                <div style={{ fontSize: 22, fontWeight: 800, color: 'var(--blue)', marginTop: 4 }} className="tabular">
                  {history.eventCounts.charging}
                </div>
              </div>
              <div style={{ textAlign: 'center', padding: 12, borderRadius: 12, background: 'var(--green-soft)' }}>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>驻车段</div>
                <div style={{ fontSize: 22, fontWeight: 800, color: 'var(--green)', marginTop: 4 }} className="tabular">
                  {history.eventCounts.parked}
                </div>
              </div>
              <div style={{ textAlign: 'center', padding: 12, borderRadius: 12, background: 'var(--brand-soft)' }}>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>行驶段</div>
                <div style={{ fontSize: 22, fontWeight: 800, color: 'var(--brand)', marginTop: 4 }} className="tabular">
                  {history.eventCounts.driving}
                </div>
              </div>
            </div>
          </div>

          <div>
            <div className="card-title" style={{ marginBottom: 12 }}>
              <AlertTriangle size={15} color="var(--red)" /> 异常事件提醒
            </div>
            {history.alerts.length === 0 ? (
              <div style={{ padding: 16, borderRadius: 12, background: 'var(--bg-subtle)', fontSize: 13, color: 'var(--text-muted)' }}>
                近期车况快照未检测到异常胎压或低电量告警。
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {history.alerts.slice(0, 3).map((a, idx) => (
                  <div
                    key={idx}
                    style={{
                      padding: '10px 14px',
                      borderRadius: 10,
                      background: 'var(--bg-subtle)',
                      borderLeft: '3px solid var(--red)',
                      fontSize: 13,
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <b>{a.title}</b>
                      <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>{fmtDateTime(a.sampledAt).slice(5)}</span>
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 4 }}>{a.detail}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 状态时间线 + 关键指标轨迹 */}
      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">状态时间线与关键指标轨迹</h2>
            <span className="card-subtitle">已持久化 {history.snapshots.length} 条历史车况快照</span>
          </div>
          <div className="segmented">
            {[
              ['all', '全部'],
              ['soc', '电量'],
              ['range', '续航'],
              ['temp', '温度'],
            ].map(([k, label]) => (
              <button
                key={k}
                type="button"
                className={metricTab === k ? 'active' : ''}
                onClick={() => setMetricTab(k as typeof metricTab)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {history.segments.length > 0 && (
          <div style={{ marginBottom: 18 }}>
            <div style={{ display: 'flex', height: 34, borderRadius: 10, overflow: 'hidden', gap: 2 }}>
              {history.segments.map((seg, i) => {
                const st = STATE_LABELS[seg.state] || STATE_LABELS.parked;
                const pct = Math.max(4, (seg.durationMin / totalSegMin) * 100);
                return (
                  <div
                    key={i}
                    title={`${st.text} · ${fmtDurationMin(seg.durationMin)} (${fmtHM(seg.startAt)} - ${fmtHM(seg.endAt)})`}
                    style={{
                      width: `${pct}%`,
                      background: st.color,
                      color: '#fff',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontSize: 11,
                      fontWeight: 600,
                      overflow: 'hidden',
                      whiteSpace: 'nowrap',
                      padding: '0 4px',
                    }}
                  >
                    {pct > 10 ? `${st.text} ${fmtDurationMin(seg.durationMin)}` : ''}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        <EChart option={curveOption} height={240} />
      </div>

      {/* 原始快照记录表 */}
      <div className="card">
        <div className="card-header">
          <h3 className="card-title">车况快照记录</h3>
        </div>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>采样时间</th>
                <th>续航</th>
                <th>电量</th>
                <th>总里程</th>
                <th>车辆状态</th>
                <th>车内温度</th>
              </tr>
            </thead>
            <tbody>
              {history.snapshots.length === 0 ? (
                <tr>
                  <td colSpan={6} style={{ textAlign: 'center', color: 'var(--text-muted)' }}>
                    暂无历史快照，后台将按设定频率自动采集
                  </td>
                </tr>
              ) : (
                history.snapshots.slice(0, 20).map((s) => {
                  const st = STATE_LABELS[s.vehicleState] || STATE_LABELS.parked;
                  return (
                    <tr key={s.id}>
                      <td className="tabular">{fmtDateTime(s.sampledAt)}</td>
                      <td className="tabular" style={{ color: 'var(--blue)', fontWeight: 600 }}>
                        {s.remainingRange != null ? `${Math.round(s.remainingRange)} km` : '—'}
                      </td>
                      <td className="tabular">
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                          <div style={{ width: 64, height: 6, borderRadius: 999, background: 'var(--bg-hover)', overflow: 'hidden' }}>
                            <div
                              style={{
                                width: `${Math.min(100, Number(s.batteryLevel || 0))}%`,
                                height: '100%',
                                background: Number(s.batteryLevel || 0) <= 25 ? '#f59e0b' : '#10b981',
                              }}
                            />
                          </div>
                          <b>{s.batteryLevel != null ? `${Math.round(s.batteryLevel)}%` : '—'}</b>
                        </div>
                      </td>
                      <td className="tabular">{s.totalMileage != null ? `${fmtNum(s.totalMileage, 1)} km` : '—'}</td>
                      <td>
                        <span className={`badge ${st.badge}`}>{st.text}</span>
                      </td>
                      <td className="tabular" style={{ color: 'var(--green)', fontWeight: 600 }}>
                        {s.inTemp != null ? `${fmtNum(s.inTemp, 1)}°C` : '—'}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
