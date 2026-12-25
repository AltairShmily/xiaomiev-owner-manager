import { useMemo, useState } from 'react';
import { Zap, Search, Sliders } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { fmtDurationMin, fmtHM, fmtNum, fmtShortDate, fmtWeekday, parseTimeMs } from '../utils/format';
import { EChart } from '../components/EChart';
import { ChargeDetailDrawer } from '../components/ChargeDetailDrawer';

export function ChargingPage() {
  const { views, setPage, theme } = useApp();
  const [filterType, setFilterType] = useState<'all' | 'DC' | 'AC'>('all');
  const [search, setSearch] = useState('');
  const [selectedCharge, setSelectedCharge] = useState<any | null>(null);

  const charges: any[] = views?.charges || [];
  const isDark = theme === 'dark';
  const axisColor = isDark ? '#7c8799' : '#8b95a5';
  const splitColor = isDark ? 'rgba(255,255,255,0.06)' : 'rgba(15,23,42,0.06)';

  const filtered = useMemo(() => {
    const kw = search.trim().toLowerCase();
    return charges.filter((c) => {
      if (filterType === 'DC' && c.type !== 'DC') return false;
      if (filterType === 'AC' && c.type === 'DC') return false;
      if (kw && !String(c.location || '').toLowerCase().includes(kw)) return false;
      return true;
    });
  }, [charges, filterType, search]);

  const stats = useMemo(() => {
    const totalEnergy = filtered.reduce((s, x) => s + Number(x.energy || 0), 0);
    const totalBattery = filtered.reduce((s, x) => s + Number(x.batteryEnergy || 0), 0);
    const totalSec = filtered.reduce((s, x) => s + Number(x.duration || 0), 0);
    const totalCost = filtered.reduce((s, x) => s + Number(x.estimatedCost || 0), 0);
    const dcCount = filtered.filter((x) => x.type === 'DC').length;
    return {
      count: filtered.length,
      dcCount,
      acCount: filtered.length - dcCount,
      totalEnergy,
      totalBattery,
      totalMin: totalSec / 60,
      totalCost,
    };
  }, [filtered]);

  const monthlyBarOption = useMemo(() => {
    const byMonth = new Map<string, number>();
    for (const c of filtered) {
      const m = String(c.date || '').slice(0, 7);
      if (!m) continue;
      byMonth.set(m, (byMonth.get(m) || 0) + Number(c.energy || 0));
    }
    const entries = [...byMonth.entries()].sort((a, b) => a[0].localeCompare(b[0])).slice(-12);
    return {
      tooltip: { trigger: 'axis', valueFormatter: (v: any) => `${Number(v).toFixed(1)} kWh` },
      grid: { left: 46, right: 16, top: 18, bottom: 26 },
      xAxis: {
        type: 'category',
        data: entries.map(([m]) => m.slice(2)),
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
          barMaxWidth: 28,
          itemStyle: {
            borderRadius: [8, 8, 2, 2],
            color: {
              type: 'linear',
              x: 0,
              y: 0,
              x2: 0,
              y2: 1,
              colorStops: [
                { offset: 0, color: '#10b981' },
                { offset: 1, color: 'rgba(16, 185, 129, 0.25)' },
              ],
            },
          },
          data: entries.map(([, val]) => Math.round(val * 10) / 10),
        },
      ],
    };
  }, [filtered, axisColor, splitColor]);

  return (
    <>
      <div className="page-header">
        <div>
          <h1>充电记录</h1>
          <p>记录每一次快充与家充补能过程，按峰谷分时电价自动估算费用</p>
        </div>
        <div className="page-actions">
          <div style={{ position: 'relative' }}>
            <Search size={14} style={{ position: 'absolute', left: 11, top: 11, color: 'var(--text-muted)' }} />
            <input
              className="input"
              style={{ paddingLeft: 32, width: 200 }}
              placeholder="搜索充电地点..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <button type="button" className="btn" onClick={() => setPage('accounts')}>
            <Sliders size={14} /> 峰谷电价配置
          </button>
        </div>
      </div>

      <div className="grid-4">
        <div className="kpi-tile">
          <div className="kpi-label">充电次数</div>
          <div className="kpi-value">{stats.count}<small>次</small></div>
          <div className="kpi-sub">快充 {stats.dcCount} 次 · 慢充 {stats.acCount} 次</div>
        </div>
        <div className="kpi-tile">
          <div className="kpi-label">总充电电量</div>
          <div className="kpi-value">{fmtNum(stats.totalEnergy, 1)}<small>kWh</small></div>
          <div className="kpi-sub">入电池 {fmtNum(stats.totalBattery, 1)} kWh</div>
        </div>
        <div className="kpi-tile">
          <div className="kpi-label">累计充电时长</div>
          <div className="kpi-value" style={{ fontSize: 20, paddingTop: 4 }}>{fmtDurationMin(stats.totalMin)}</div>
        </div>
        <div className="kpi-tile">
          <div className="kpi-label">估算总电费</div>
          <div className="kpi-value" style={{ color: 'var(--brand)' }}>¥{fmtNum(stats.totalCost, 1)}</div>
          <div className="kpi-sub">
            均价 {stats.totalEnergy > 0 ? `¥${fmtNum(stats.totalCost / stats.totalEnergy, 2)}/度` : '—'}
          </div>
        </div>
      </div>

      <div className="card">
        <div className="card-header">
          <h2 className="card-title">月度充电电量趋势 (kWh)</h2>
        </div>
        <EChart option={monthlyBarOption} height={200} />
      </div>

      <div className="card">
        <div className="card-header" style={{ marginBottom: 8 }}>
          <div className="tab-strip" style={{ marginBottom: 0, borderBottom: 'none' }}>
            {[
              ['all', '全部记录'],
              ['DC', '直流快充'],
              ['AC', '交流慢充'],
            ].map(([k, label]) => (
              <button
                key={k}
                type="button"
                className={`tab-btn ${filterType === k ? 'active' : ''}`}
                onClick={() => setFilterType(k as 'all' | 'DC' | 'AC')}
              >
                {label}
              </button>
            ))}
          </div>
          <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>共 {filtered.length} 条补能记录</span>
        </div>

        {filtered.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '42px 0', color: 'var(--text-muted)', fontSize: 13 }}>
            暂无充电记录
          </div>
        ) : (
          <div className="timeline-list" style={{ marginTop: 14 }}>
            {filtered.map((c) => {
              const startMs = parseTimeMs(c.startTime);
              const durSec = Number(c.duration || 0);
              const endMs = startMs != null ? startMs + durSec * 1000 : null;
              const isDC = c.type === 'DC';
              const eff = Number(c.energy) > 0 ? Math.round((Number(c.batteryEnergy || 0) / Number(c.energy)) * 100) : 0;
              const ringPct = c.endSoc != null ? Number(c.endSoc) : Math.min(100, eff || 85);
              const circ = 2 * Math.PI * 18;
              const dashOffset = circ * (1 - ringPct / 100);

              return (
                <div key={c.key || c.chargeId} className="timeline-row">
                  <div className="timeline-date">
                    <div className="md">{fmtShortDate(c.startTime)}</div>
                    <div className="wd">{fmtWeekday(c.startTime)}</div>
                  </div>
                  <div className="timeline-card" onClick={() => setSelectedCharge(c)}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 24, flex: 1, flexWrap: 'wrap' }}>
                      <div style={{ minWidth: 112 }}>
                        <div style={{ fontSize: 16, fontWeight: 800 }} className="tabular">{fmtHM(startMs)}</div>
                        <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2 }}>
                          {fmtDurationMin(durSec / 60)}
                        </div>
                        <div style={{ fontSize: 11, color: 'var(--text-muted)' }} className="tabular">
                          {fmtHM(startMs)} - {endMs ? fmtHM(endMs) : '—'}
                        </div>
                      </div>

                      <div style={{ minWidth: 110 }}>
                        <div style={{ fontSize: 20, fontWeight: 800, color: 'var(--green)' }} className="tabular">
                          {fmtNum(c.energy, 2)} <small style={{ fontSize: 12 }}>kWh</small>
                        </div>
                        <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>充电电量</div>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <svg width="44" height="44" viewBox="0 0 44 44">
                          <circle cx="22" cy="22" r="18" fill="none" stroke="var(--bg-hover)" strokeWidth="4" />
                          <circle
                            cx="22"
                            cy="22"
                            r="18"
                            fill="none"
                            stroke="#10b981"
                            strokeWidth="4"
                            strokeDasharray={circ}
                            strokeDashoffset={dashOffset}
                            strokeLinecap="round"
                            transform="rotate(-90 22 22)"
                          />
                          <text
                            x="22"
                            y="26"
                            textAnchor="middle"
                            fontSize="11"
                            fontWeight="700"
                            fill="var(--text-primary)"
                          >
                            {ringPct}%
                          </text>
                        </svg>
                        <div style={{ fontSize: 12 }}>
                          <div style={{ color: 'var(--text-muted)' }}>
                            {c.startSoc != null ? '电量变化' : '充入效率'}
                          </div>
                          <b className="tabular">
                            {c.startSoc != null && c.endSoc != null
                              ? `${c.startSoc}% → ${c.endSoc}%`
                              : `${eff}% (${fmtNum(c.batteryEnergy, 1)} kWh)`}
                          </b>
                        </div>
                      </div>

                      <div style={{ flex: 1, minWidth: 160 }}>
                        <div style={{ fontSize: 13, fontWeight: 600 }}>
                          {c.location || (isDC ? '直流快速充电站' : '交流慢充桩')}
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 6 }}>
                          <span className={`badge ${isDC ? 'badge-orange' : 'badge-green'}`}>
                            <Zap size={11} /> {isDC ? '快充' : '慢充'}
                          </span>
                          <span className="badge badge-gray">{c.priceLabel || '估价'}</span>
                        </div>
                      </div>

                      <div style={{ textAlign: 'right', minWidth: 80 }}>
                        <div style={{ fontSize: 16, fontWeight: 800, color: 'var(--brand)' }} className="tabular">
                          ¥{fmtNum(c.estimatedCost, 2)}
                        </div>
                        <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>估算费用</div>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <ChargeDetailDrawer charge={selectedCharge} onClose={() => setSelectedCharge(null)} />
    </>
  );
}
