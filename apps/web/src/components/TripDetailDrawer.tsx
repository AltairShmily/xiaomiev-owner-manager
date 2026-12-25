import { useEffect, useMemo, useState } from 'react';
import { X, Share2 } from 'lucide-react';
import { apiRequest, buildVehicleQuery } from '../api/client';
import { useApp } from '../context/AppContext';
import { fmtDateTime, fmtDurationMin, fmtHM, fmtNum } from '../utils/format';
import { MapView } from './MapView';
import { EChart } from './EChart';

interface TripDetailDrawerProps {
  tripId: string | null;
  fallbackTrip?: any;
  onClose: () => void;
}

export function TripDetailDrawer({ tripId, fallbackTrip, onClose }: TripDetailDrawerProps) {
  const { activeAccountId, activeVid, theme, toast } = useApp();
  const [detail, setDetail] = useState<any>(fallbackTrip || null);
  const [trackPoints, setTrackPoints] = useState<Array<[number, number]>>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!tripId) return;
    setDetail(fallbackTrip || null);
    setTrackPoints([]);
    setLoading(true);
    const qs = buildVehicleQuery(activeAccountId, activeVid, { tripId });
    apiRequest<{ detail: any; track: Array<{ longitude: number; latitude: number }> }>(`/api/geo?${qs}`)
      .then((res) => {
        if (res.detail) setDetail(res.detail);
        const pts = (res.track || [])
          .filter((p) => p && Number.isFinite(Number(p.longitude)) && Number.isFinite(Number(p.latitude)))
          .map((p) => [Number(p.longitude), Number(p.latitude)] as [number, number]);
        setTrackPoints(pts);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [tripId, activeAccountId, activeVid, fallbackTrip]);

  const isDark = theme === 'dark';
  const perf: Array<{ item: string; score: number }> = Array.isArray(detail?.drivingPerformance)
    ? detail.drivingPerformance
    : [];
  const eperf: Array<{ item: string; score: number }> = Array.isArray(detail?.energyPerformance)
    ? detail.energyPerformance
    : [];

  const radarOption = useMemo(
    () => ({
      radar: {
        radius: '64%',
        indicator: perf.map((p) => ({ name: p.item, max: 100 })),
        axisName: { color: isDark ? '#b6c0cf' : '#4b5563', fontSize: 12 },
        splitArea: { areaStyle: { color: ['transparent'] } },
        splitLine: { lineStyle: { color: isDark ? 'rgba(255,255,255,0.1)' : 'rgba(15,23,42,0.08)' } },
      },
      series: [
        {
          type: 'radar',
          data: [
            {
              value: perf.map((p) => Number(p.score || 0)),
              areaStyle: { color: 'rgba(16, 185, 129, 0.22)' },
              lineStyle: { color: '#10b981', width: 2 },
              itemStyle: { color: '#10b981' },
            },
          ],
        },
      ],
    }),
    [perf, isDark]
  );

  const energyDonutOption = useMemo(() => {
    const colors = ['#ff6900', '#3b82f6', '#8b5cf6', '#94a3b8'];
    return {
      tooltip: { trigger: 'item', formatter: '{b}: {c}%' },
      series: [
        {
          type: 'pie',
          radius: ['60%', '82%'],
          label: { show: false },
          itemStyle: { borderRadius: 4, borderColor: isDark ? '#161b24' : '#ffffff', borderWidth: 2 },
          data: eperf.map((e, i) => ({
            name: e.item,
            value: Number(e.score || 0),
            itemStyle: { color: colors[i % colors.length] },
          })),
        },
      ],
      graphic: [
        {
          type: 'text',
          left: 'center',
          top: '42%',
          style: {
            text: fmtNum(detail?.tripEnergyConsumption, 1),
            fill: isDark ? '#f3f4f6' : '#111827',
            fontSize: 18,
            fontWeight: 800,
          },
        },
        {
          type: 'text',
          left: 'center',
          top: '57%',
          style: { text: 'kWh', fill: '#8b95a5', fontSize: 11 },
        },
      ],
    };
  }, [eperf, detail, isDark]);

  if (!tripId) return null;

  const km = Number(detail?.drivingMileage || 0) / 1000;
  const durationMin = Number(detail?.drivingDuration || 0) / 60000;
  const maxSpeed = Number(detail?.maxSpeed || 0);
  const avgSpeed = Number(detail?.avgSpeed || (durationMin > 0 ? km / (durationMin / 60) : 0));
  const effPer100 = km > 0 && Number(detail?.tripEnergyConsumption || 0) > 0 ? (Number(detail.tripEnergyConsumption) / km) * 100 : null;
  const noaKm = Number(detail?.noaMileage || 0) / 1000;

  const copySummary = () => {
    const text = `🚗 小米汽车行程记录\n时间：${fmtDateTime(detail?.tripStartTime)} - ${fmtHM(detail?.tripEndTime)}\n路线：${detail?.tripStartLocation || '起点'} → ${detail?.tripEndLocation || '终点'}\n里程：${fmtNum(km, 1)} km｜用时：${fmtDurationMin(durationMin)}｜均速：${fmtNum(avgSpeed, 1)} km/h｜能耗：${fmtNum(effPer100, 1)} kWh/100km`;
    navigator.clipboard?.writeText(text).then(
      () => toast('已复制行程分享文案', 'success'),
      () => toast('复制失败，请手动复制', 'error')
    );
  };

  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <div className="drawer-panel" onClick={(e) => e.stopPropagation()}>
        <div className="drawer-head">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <button type="button" className="icon-btn" onClick={onClose}>
              <X size={16} />
            </button>
            <div>
              <div style={{ fontSize: 16, fontWeight: 700 }}>行程详情</div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                {fmtDateTime(detail?.tripStartTime)} 至 {fmtHM(detail?.tripEndTime)}
              </div>
            </div>
          </div>
          <button type="button" className="btn btn-primary btn-sm" onClick={copySummary}>
            <Share2 size={14} /> 分享行程
          </button>
        </div>

        <div className="drawer-body">
          <MapView
            height={260}
            enableReplay
            tracks={
              trackPoints.length >= 2
                ? [
                    {
                      id: tripId,
                      points: trackPoints,
                      startLabel: detail?.tripStartLocation,
                      endLabel: detail?.tripEndLocation,
                      color: '#ff6900',
                      weight: 3.5,
                      opacity: 1,
                    },
                  ]
                : []
            }
          />
          {loading && <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>正在加载完整 GPS 轨迹...</div>}

          <div className="card card-compact">
            <div className="card-title" style={{ marginBottom: 12 }}>行程概览</div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10 }}>
              <div style={{ padding: 12, borderRadius: 10, background: 'var(--bg-subtle)' }}>
                <div style={{ fontSize: 18, fontWeight: 800 }} className="tabular">{fmtNum(km, 1)} km</div>
                <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>行驶里程</div>
              </div>
              <div style={{ padding: 12, borderRadius: 10, background: 'var(--bg-subtle)' }}>
                <div style={{ fontSize: 18, fontWeight: 800 }} className="tabular">{fmtDurationMin(durationMin)}</div>
                <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>行驶时长</div>
              </div>
              <div style={{ padding: 12, borderRadius: 10, background: 'var(--bg-subtle)' }}>
                <div style={{ fontSize: 18, fontWeight: 800 }} className="tabular">{fmtNum(avgSpeed, 1)} km/h</div>
                <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>平均速度</div>
              </div>
            </div>
            <div style={{ marginTop: 14 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 6 }}>
                <span style={{ color: 'var(--text-muted)' }}>最高速度</span>
                <b style={{ color: 'var(--brand)' }} className="tabular">{fmtNum(maxSpeed, 0)} km/h</b>
              </div>
              <div style={{ height: 6, borderRadius: 999, background: 'var(--bg-hover)', overflow: 'hidden' }}>
                <div
                  style={{
                    height: '100%',
                    width: `${Math.min(100, (maxSpeed / 160) * 100)}%`,
                    background: 'linear-gradient(90deg, #f59e0b, #ff6900)',
                    borderRadius: 999,
                  }}
                />
              </div>
            </div>
          </div>

          <div className="card card-compact">
            <div className="card-title" style={{ marginBottom: 10 }}>行程路径</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 12px', borderRadius: 10, background: 'var(--bg-subtle)' }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
                  <span className="route-dot start" />
                  <span style={{ color: 'var(--text-muted)' }}>起点</span>
                  <b>{detail?.tripStartLocation || '—'}</b>
                </span>
                <span className="tabular" style={{ fontSize: 12, color: 'var(--text-muted)' }}>{fmtHM(detail?.tripStartTime)}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 12px', borderRadius: 10, background: 'var(--bg-subtle)' }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
                  <span className="route-dot end" />
                  <span style={{ color: 'var(--text-muted)' }}>终点</span>
                  <b>{detail?.tripEndLocation || '—'}</b>
                </span>
                <span className="tabular" style={{ fontSize: 12, color: 'var(--text-muted)' }}>{fmtHM(detail?.tripEndTime)}</span>
              </div>
            </div>
          </div>

          <div className="grid-2">
            <div className="card card-compact">
              <div className="card-title" style={{ marginBottom: 8 }}>驾驶评分</div>
              {perf.length ? (
                <EChart option={radarOption} height={190} />
              ) : (
                <div style={{ padding: 28, textAlign: 'center', fontSize: 12, color: 'var(--text-muted)' }}>暂无驾驶评分</div>
              )}
            </div>

            <div className="card card-compact">
              <div className="card-title" style={{ marginBottom: 8 }}>能耗构成</div>
              {eperf.length ? (
                <>
                  <EChart option={energyDonutOption} height={150} />
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, fontSize: 12, marginTop: 4 }}>
                    {eperf.map((e) => (
                      <div key={e.item} style={{ display: 'flex', justifyContent: 'space-between' }}>
                        <span style={{ color: 'var(--text-muted)' }}>{e.item}</span>
                        <b className="tabular">{e.score}%</b>
                      </div>
                    ))}
                  </div>
                </>
              ) : (
                <div style={{ padding: 28, textAlign: 'center', fontSize: 12, color: 'var(--text-muted)' }}>暂无能耗拆解</div>
              )}
            </div>
          </div>

          <div className="card card-compact">
            <div className="card-title" style={{ marginBottom: 10 }}>更多指标</div>
            <div className="grid-2" style={{ gap: 10 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '10px 12px', borderRadius: 10, background: 'var(--bg-subtle)', fontSize: 13 }}>
                <span style={{ color: 'var(--text-muted)' }}>本次耗电</span>
                <b className="tabular">{fmtNum(detail?.tripEnergyConsumption, 2)} kWh</b>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '10px 12px', borderRadius: 10, background: 'var(--bg-subtle)', fontSize: 13 }}>
                <span style={{ color: 'var(--text-muted)' }}>百公里电耗</span>
                <b className="tabular">{effPer100 != null ? `${fmtNum(effPer100, 1)} kWh/100km` : '—'}</b>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '10px 12px', borderRadius: 10, background: 'var(--bg-subtle)', fontSize: 13 }}>
                <span style={{ color: 'var(--text-muted)' }}>辅助驾驶 (NOA)</span>
                <b className="tabular">{noaKm > 0 ? `${fmtNum(noaKm, 1)} km` : '未使用'}</b>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '10px 12px', borderRadius: 10, background: 'var(--bg-subtle)', fontSize: 13 }}>
                <span style={{ color: 'var(--text-muted)' }}>轨迹采样点数</span>
                <b className="tabular">{trackPoints.length} 点</b>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
