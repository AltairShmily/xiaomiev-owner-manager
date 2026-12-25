import { useEffect, useMemo, useState } from 'react';
import { MapPin, Route, Sparkles } from 'lucide-react';
import { apiRequest, buildVehicleQuery } from '../api/client';
import { useApp } from '../context/AppContext';
import { fmtDateKey, fmtDurationMin, fmtNum } from '../utils/format';
import { MapView, type MapTrackItem } from '../components/MapView';

export function FootprintPage() {
  const { activeAccountId, activeVid, jumpToTrip } = useApp();
  const [geo, setGeo] = useState<{ details: any[]; tracks: Array<{ tripId: string; points: Array<[number, number]> }> }>({
    details: [],
    tracks: [],
  });
  const [mode, setMode] = useState<'all' | 'frequent' | 'endpoints'>('all');
  const [yearFilter, setYearFilter] = useState('all');
  const [selectedPlace, setSelectedPlace] = useState('');

  useEffect(() => {
    if (!activeAccountId || !activeVid) {
      setGeo({ details: [], tracks: [] });
      return;
    }
    const qs = buildVehicleQuery(activeAccountId, activeVid);
    apiRequest<{ details: any[]; tracks: Array<{ tripId: string; points: Array<[number, number]> }> }>(`/api/geo?${qs}`)
      .then((res) => setGeo({ details: res.details || [], tracks: res.tracks || [] }))
      .catch(() => setGeo({ details: [], tracks: [] }));
  }, [activeAccountId, activeVid]);

  const years = useMemo(() => {
    const s = new Set<string>();
    for (const d of geo.details) {
      const dk = fmtDateKey(d.tripStartTime);
      if (dk) s.add(dk.slice(0, 4));
    }
    return [...s].sort().reverse();
  }, [geo.details]);

  const filteredDetails = useMemo(() => {
    return geo.details.filter((d) => {
      if (yearFilter !== 'all' && !fmtDateKey(d.tripStartTime).startsWith(yearFilter)) return false;
      if (selectedPlace) {
        if (d.tripStartLocation !== selectedPlace && d.tripEndLocation !== selectedPlace) return false;
      }
      return true;
    });
  }, [geo.details, yearFilter, selectedPlace]);

  const trackById = useMemo(() => {
    const m = new Map<string, Array<[number, number]>>();
    for (const t of geo.tracks) m.set(String(t.tripId), t.points || []);
    return m;
  }, [geo.tracks]);

  const routeFreq = useMemo(() => {
    const counts = new Map<string, number>();
    for (const d of filteredDetails) {
      const k = `${d.tripStartLocation || ''}->${d.tripEndLocation || ''}`;
      counts.set(k, (counts.get(k) || 0) + 1);
    }
    return counts;
  }, [filteredDetails]);

  const mapTracks: MapTrackItem[] = useMemo(() => {
    const out: MapTrackItem[] = [];
    for (const d of filteredDetails) {
      const pts = trackById.get(String(d.tripId));
      if (!pts || pts.length < 2) continue;
      const freq = routeFreq.get(`${d.tripStartLocation || ''}->${d.tripEndLocation || ''}`) || 1;
      if (mode === 'frequent' && freq < 2) continue;
      out.push({
        id: String(d.tripId),
        points: pts,
        startLabel: d.tripStartLocation,
        endLabel: d.tripEndLocation,
        color: mode === 'frequent' ? '#ff6900' : '#3b82f6',
        weight: mode === 'frequent' ? Math.min(5, 2 + freq) : 2.5,
        opacity: mode === 'frequent' ? 0.9 : 0.72,
      });
    }
    return out;
  }, [filteredDetails, trackById, mode, routeFreq]);

  const stats = useMemo(() => {
    let km = 0;
    let min = 0;
    let maxSpd = 0;
    let totalKwh = 0;
    let longest: any = null;
    const placeCounts = new Map<string, number>();

    for (const d of filteredDetails) {
      const dKm = Number(d.drivingMileage || 0) / 1000;
      km += dKm;
      min += Number(d.drivingDuration || 0) / 60000;
      maxSpd = Math.max(maxSpd, Number(d.maxSpeed || 0));
      const pKwh =
        d.totalPowerConsumption != null && d.totalPowerConsumption !== ''
          ? Number(d.totalPowerConsumption)
          : (Number(d.tripEnergyConsumption || 0) * dKm) / 100;
      totalKwh += Number.isFinite(pKwh) ? pKwh : 0;
      if (!longest || dKm > Number(longest.drivingMileage || 0) / 1000) longest = d;
      for (const p of [d.tripStartLocation, d.tripEndLocation]) {
        if (p) placeCounts.set(p, (placeCounts.get(p) || 0) + 1);
      }
    }
    const topPlaces = [...placeCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10);
    return {
      count: filteredDetails.length,
      km,
      min,
      avgSpd: min > 0 ? km / (min / 60) : 0,
      maxSpd,
      totalKwh,
      avgTripKm: filteredDetails.length > 0 ? km / filteredDetails.length : 0,
      longest,
      topPlaces,
    };
  }, [filteredDetails]);

  return (
    <>
      <div className="page-header">
        <div>
          <h1>足迹地图</h1>
          <p>查看车辆全部路线轨迹、高频通勤路线与常去地点分布</p>
        </div>
        <div className="page-actions">
          {selectedPlace && (
            <button type="button" className="btn btn-sm" onClick={() => setSelectedPlace('')}>
              取消地点筛选：{selectedPlace} ×
            </button>
          )}
          <select className="select" value={yearFilter} onChange={(e) => setYearFilter(e.target.value)}>
            <option value="all">全部年份</option>
            {years.map((y) => (
              <option key={y} value={y}>
                {y} 年
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="card" style={{ padding: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14, flexWrap: 'wrap', gap: 10 }}>
          <div className="segmented">
            <button type="button" className={mode === 'all' ? 'active' : ''} onClick={() => setMode('all')}>
              全部路线
            </button>
            <button type="button" className={mode === 'frequent' ? 'active' : ''} onClick={() => setMode('frequent')}>
              高频路线
            </button>
            <button type="button" className={mode === 'endpoints' ? 'active' : ''} onClick={() => setMode('endpoints')}>
              起终点分布
            </button>
          </div>
          <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
            当前渲染 {mapTracks.length} 条轨迹 · 点击地图标记可查看地点名称
          </span>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.85fr) minmax(290px, 1fr)', gap: 16 }}>
          <MapView height={560} tracks={mapTracks} showEndpointsOnly={mode === 'endpoints'} />

          <div style={{ display: 'flex', flexDirection: 'column', gap: 12, maxHeight: 560, overflowY: 'auto' }}>
            <div className="grid-2" style={{ gap: 10 }}>
              <div style={{ padding: 14, borderRadius: 12, background: 'var(--bg-subtle)', border: '1px solid var(--border)' }}>
                <div className="kpi-label">轨迹里程</div>
                <div style={{ fontSize: 20, fontWeight: 800, marginTop: 4 }} className="tabular">{fmtNum(stats.km, 1)} km</div>
              </div>
              <div style={{ padding: 14, borderRadius: 12, background: 'var(--bg-subtle)', border: '1px solid var(--border)' }}>
                <div className="kpi-label">行驶时长</div>
                <div style={{ fontSize: 18, fontWeight: 800, marginTop: 4 }} className="tabular">{fmtDurationMin(stats.min)}</div>
              </div>
              <div style={{ padding: 14, borderRadius: 12, background: 'var(--bg-subtle)', border: '1px solid var(--border)' }}>
                <div className="kpi-label">平均速度</div>
                <div style={{ fontSize: 20, fontWeight: 800, marginTop: 4 }} className="tabular">{fmtNum(stats.avgSpd, 1)} km/h</div>
              </div>
              <div style={{ padding: 14, borderRadius: 12, background: 'var(--bg-subtle)', border: '1px solid var(--border)' }}>
                <div className="kpi-label">最高速度</div>
                <div style={{ fontSize: 20, fontWeight: 800, marginTop: 4 }} className="tabular">{fmtNum(stats.maxSpd, 0)} km/h</div>
              </div>
            </div>

            <div style={{ padding: 14, borderRadius: 14, background: 'var(--bg-subtle)', border: '1px solid var(--border)' }}>
              <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 10, display: 'flex', alignItems: 'center', gap: 6 }}>
                <Route size={15} color="var(--brand)" /> 行驶概览
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 13 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--text-muted)' }}>轨迹行程</span>
                  <b className="tabular">{stats.count} 次</b>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--text-muted)' }}>平均单程里程</span>
                  <b className="tabular">{fmtNum(stats.avgTripKm, 1)} km</b>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--text-muted)' }}>耗电合计</span>
                  <b className="tabular">{fmtNum(stats.totalKwh, 1)} kWh</b>
                </div>
              </div>

              {stats.longest && (
                <div
                  onClick={() => jumpToTrip(String(stats.longest.tripId))}
                  style={{
                    marginTop: 12,
                    padding: '10px 12px',
                    borderRadius: 10,
                    background: 'var(--brand-soft)',
                    cursor: 'pointer',
                  }}
                >
                  <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--brand)', display: 'flex', alignItems: 'center', gap: 4 }}>
                    <Sparkles size={13} /> 最长单程路线 ({fmtNum(Number(stats.longest.drivingMileage || 0) / 1000, 1)} km)
                  </div>
                  <div style={{ fontSize: 12, marginTop: 4, color: 'var(--text-primary)' }}>
                    {stats.longest.tripStartLocation} → {stats.longest.tripEndLocation}
                  </div>
                </div>
              )}
            </div>

            <div style={{ padding: 14, borderRadius: 14, background: 'var(--bg-subtle)', border: '1px solid var(--border)' }}>
              <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 10, display: 'flex', alignItems: 'center', gap: 6 }}>
                <MapPin size={15} color="var(--blue)" /> 常去地点 Top {stats.topPlaces.length}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {stats.topPlaces.map(([place, cnt], idx) => (
                  <button
                    key={place}
                    type="button"
                    onClick={() => setSelectedPlace((p) => (p === place ? '' : place))}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                      padding: '8px 10px',
                      borderRadius: 8,
                      border: selectedPlace === place ? '1px solid var(--brand)' : '1px solid transparent',
                      background: selectedPlace === place ? 'var(--brand-soft)' : 'var(--bg-card)',
                      color: 'var(--text-primary)',
                      cursor: 'pointer',
                      fontSize: 12,
                      textAlign: 'left',
                    }}
                  >
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      <b style={{ color: 'var(--brand)', marginRight: 6 }}>{idx + 1}</b>
                      {place}
                    </span>
                    <b className="tabular">{cnt} 次</b>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
