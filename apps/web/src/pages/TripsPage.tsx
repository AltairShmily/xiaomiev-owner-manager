import { useEffect, useMemo, useState } from 'react';
import { ChevronRight, Search, Clock, Gauge, Route } from 'lucide-react';
import { apiRequest, buildVehicleQuery } from '../api/client';
import { useApp } from '../context/AppContext';
import { fmtDateKey, fmtDurationMin, fmtHM, fmtNum, fmtShortDate, fmtWeekday } from '../utils/format';
import { MiniTrackSvg } from '../components/MiniTrackSvg';
import { TripDetailDrawer } from '../components/TripDetailDrawer';

export function TripsPage() {
  const { views, activeAccountId, activeVid, pendingTripId, clearPendingTrip } = useApp();
  const [filterType, setFilterType] = useState<'all' | 'long' | 'short'>('all');
  const [search, setSearch] = useState('');
  const [monthFilter, setMonthFilter] = useState('all');
  const [sortBy, setSortBy] = useState<'time' | 'distance'>('time');
  const [trackMap, setTrackMap] = useState<Map<string, Array<[number, number]>>>(new Map());
  const [selectedTrip, setSelectedTrip] = useState<any | null>(null);

  const trips: any[] = views?.trips || [];

  useEffect(() => {
    if (!activeAccountId || !activeVid) return;
    const qs = buildVehicleQuery(activeAccountId, activeVid);
    apiRequest<{ tracks: Array<{ tripId: string; points: Array<[number, number]> }> }>(`/api/geo?${qs}`)
      .then((res) => {
        const m = new Map<string, Array<[number, number]>>();
        for (const t of res.tracks || []) m.set(String(t.tripId), t.points || []);
        setTrackMap(m);
      })
      .catch(() => {});
  }, [activeAccountId, activeVid]);

  useEffect(() => {
    if (pendingTripId && trips.length > 0) {
      const found = trips.find((t) => String(t.tripId) === String(pendingTripId));
      if (found) setSelectedTrip(found);
      clearPendingTrip();
    }
  }, [pendingTripId, trips, clearPendingTrip]);

  const months = useMemo(() => {
    const s = new Set<string>();
    for (const t of trips) {
      const dk = fmtDateKey(t.tripStartTime);
      if (dk) s.add(dk.slice(0, 7));
    }
    return [...s].sort().reverse();
  }, [trips]);

  const filtered = useMemo(() => {
    const kw = search.trim().toLowerCase();
    return trips
      .filter((t) => {
        const km = Number(t.drivingMileage || 0) / 1000;
        if (filterType === 'long' && km < 10) return false;
        if (filterType === 'short' && km >= 10) return false;
        if (monthFilter !== 'all') {
          const dk = fmtDateKey(t.tripStartTime);
          if (!dk.startsWith(monthFilter)) return false;
        }
        if (kw) {
          const from = String(t.tripStartLocation || t.startLocation || '').toLowerCase();
          const to = String(t.tripEndLocation || t.endLocation || '').toLowerCase();
          if (!from.includes(kw) && !to.includes(kw)) return false;
        }
        return true;
      })
      .slice()
      .sort((a, b) =>
        sortBy === 'distance'
          ? Number(b.drivingMileage || 0) - Number(a.drivingMileage || 0)
          : 0
      );
  }, [trips, filterType, monthFilter, search, sortBy]);

  const summary = useMemo(() => {
    const totalKm = filtered.reduce((s, t) => s + Number(t.drivingMileage || 0) / 1000, 0);
    const totalMin = filtered.reduce((s, t) => s + Number(t.drivingDuration || 0) / 60000, 0);
    const avgSpd = totalMin > 0 ? totalKm / (totalMin / 60) : 0;
    return { count: filtered.length, totalKm, totalMin, avgSpd };
  }, [filtered]);

  return (
    <>
      <div className="page-header">
        <div>
          <h1>行程记录</h1>
          <p>筛选历史行程、查看汇总统计与单次轨迹详情</p>
        </div>
        <div className="page-actions">
          <select className="select" value={monthFilter} onChange={(e) => setMonthFilter(e.target.value)}>
            <option value="all">全部月份</option>
            {months.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
          <div style={{ position: 'relative' }}>
            <Search size={14} style={{ position: 'absolute', left: 11, top: 11, color: 'var(--text-muted)' }} />
            <input
              className="input"
              style={{ paddingLeft: 32, width: 210 }}
              placeholder="搜索起终点地点..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>
      </div>

      <div className="grid-4">
        <div className="kpi-tile">
          <div className="kpi-label">行程总次数</div>
          <div className="kpi-value">{summary.count}<small>次</small></div>
        </div>
        <div className="kpi-tile">
          <div className="kpi-label">筛选总里程</div>
          <div className="kpi-value">{fmtNum(summary.totalKm, 1)}<small>km</small></div>
        </div>
        <div className="kpi-tile">
          <div className="kpi-label">筛选总时长</div>
          <div className="kpi-value" style={{ fontSize: 20, paddingTop: 4 }}>{fmtDurationMin(summary.totalMin)}</div>
        </div>
        <div className="kpi-tile">
          <div className="kpi-label">平均速度</div>
          <div className="kpi-value">{fmtNum(summary.avgSpd, 1)}<small>km/h</small></div>
        </div>
      </div>

      <div className="card">
        <div className="card-header" style={{ marginBottom: 8 }}>
          <div className="tab-strip" style={{ marginBottom: 0, borderBottom: 'none' }}>
            {[
              ['all', '全部行程'],
              ['long', '长途行程 (≥10km)'],
              ['short', '短途行程 (<10km)'],
            ].map(([k, label]) => (
              <button
                key={k}
                type="button"
                className={`tab-btn ${filterType === k ? 'active' : ''}`}
                onClick={() => setFilterType(k as 'all' | 'long' | 'short')}
              >
                {label}
              </button>
            ))}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>共 {filtered.length} 条</span>
            <select
              className="select"
              style={{ height: 32, fontSize: 12 }}
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as 'time' | 'distance')}
            >
              <option value="time">按时间倒序</option>
              <option value="distance">按里程由远到近</option>
            </select>
          </div>
        </div>

        {filtered.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '42px 0', color: 'var(--text-muted)', fontSize: 13 }}>
            当前筛选条件下暂无行程记录
          </div>
        ) : (
          <div className="timeline-list" style={{ marginTop: 14 }}>
            {filtered.map((t) => {
              const km = Number(t.drivingMileage || 0) / 1000;
              const min = Number(t.drivingDuration || 0) / 60000;
              const avgSpd = Number(t.avgSpeed || (min > 0 ? km / (min / 60) : 0));
              const isLong = km >= 10;
              return (
                <div key={t.tripId} className="timeline-row">
                  <div className="timeline-date">
                    <div className="md">{fmtShortDate(t.tripStartTime)}</div>
                    <div className="wd">{fmtWeekday(t.tripStartTime)}</div>
                  </div>
                  <div className="timeline-card" onClick={() => setSelectedTrip(t)}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 22, minWidth: 0, flex: 1, flexWrap: 'wrap' }}>
                      <div style={{ minWidth: 104 }}>
                        <div style={{ fontSize: 15, fontWeight: 700 }} className="tabular">
                          {fmtHM(t.tripStartTime)} - {fmtHM(t.tripEndTime)}
                        </div>
                        <div style={{ marginTop: 6 }}>
                          <span className={`badge ${isLong ? 'badge-orange' : 'badge-blue'}`}>
                            {isLong ? '长途行程' : '短途行程'}
                          </span>
                        </div>
                      </div>

                      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 180, flex: 1 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
                          <span className="route-dot start" />
                          <span style={{ fontWeight: 500 }}>{t.tripStartLocation || t.startLocation || '—'}</span>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
                          <span className="route-dot end" />
                          <span style={{ fontWeight: 500 }}>{t.tripEndLocation || t.endLocation || '—'}</span>
                        </div>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: 16, fontSize: 13, color: 'var(--text-secondary)' }} className="tabular">
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                          <Route size={14} /> <b>{fmtNum(km, 1)}</b> km
                        </span>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                          <Clock size={14} /> {fmtDurationMin(min)}
                        </span>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                          <Gauge size={14} /> {fmtNum(avgSpd, 0)} km/h
                        </span>
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <MiniTrackSvg points={trackMap.get(String(t.tripId))} />
                      <ChevronRight size={16} color="var(--brand)" />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <TripDetailDrawer
        tripId={selectedTrip ? String(selectedTrip.tripId) : null}
        fallbackTrip={selectedTrip}
        onClose={() => setSelectedTrip(null)}
      />
    </>
  );
}
