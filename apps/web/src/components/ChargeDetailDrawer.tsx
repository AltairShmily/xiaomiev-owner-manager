import { X, Zap } from 'lucide-react';
import { fmtDateTime, fmtDurationMin, fmtHM, fmtNum, parseTimeMs } from '../utils/format';

interface ChargeDetailDrawerProps {
  charge: any | null;
  onClose: () => void;
}

export function ChargeDetailDrawer({ charge, onClose }: ChargeDetailDrawerProps) {
  if (!charge) return null;

  const startMs = parseTimeMs(charge.startTime);
  const durSec = Number(charge.duration || 0);
  const endMs = startMs != null ? startMs + durSec * 1000 : null;
  const isDC = charge.type === 'DC';
  const energy = Number(charge.energy || 0);
  const batteryEnergy = Number(charge.batteryEnergy || 0);
  const efficiency = energy > 0 && batteryEnergy > 0 ? Math.round((batteryEnergy / energy) * 1000) / 10 : null;
  const startSoc = charge.startSoc != null ? Number(charge.startSoc) : null;
  const endSoc = charge.endSoc != null ? Number(charge.endSoc) : null;

  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <div className="drawer-panel" style={{ width: 'min(540px, 95vw)' }} onClick={(e) => e.stopPropagation()}>
        <div className="drawer-head">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <button type="button" className="icon-btn" onClick={onClose}>
              <X size={16} />
            </button>
            <div>
              <div style={{ fontSize: 16, fontWeight: 700 }}>充电记录详情</div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                {fmtDateTime(startMs)} 至 {endMs ? fmtHM(endMs) : '—'}
              </div>
            </div>
          </div>
          <span className={`badge ${isDC ? 'badge-orange' : 'badge-green'}`}>
            <Zap size={12} /> {isDC ? '直流快充' : '交流慢充'}
          </span>
        </div>

        <div className="drawer-body">
          {charge.location && (
            <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
              充电地点：<b>{charge.location}</b>
            </div>
          )}

          <div className="grid-3" style={{ gap: 10 }}>
            <div className="card card-compact">
              <div className="kpi-label">已充电量</div>
              <div style={{ fontSize: 20, fontWeight: 800, color: 'var(--green)' }} className="tabular">
                {fmtNum(energy, 1)} <small style={{ fontSize: 12 }}>kWh</small>
              </div>
            </div>
            <div className="card card-compact">
              <div className="kpi-label">充电时长</div>
              <div style={{ fontSize: 18, fontWeight: 800 }} className="tabular">
                {fmtDurationMin(durSec / 60)}
              </div>
            </div>
            <div className="card card-compact">
              <div className="kpi-label">估算费用</div>
              <div style={{ fontSize: 20, fontWeight: 800, color: 'var(--brand)' }} className="tabular">
                ¥{fmtNum(charge.estimatedCost, 2)}
              </div>
            </div>
          </div>

          {startSoc != null && endSoc != null && (
            <div className="card card-compact">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                <div>
                  <div style={{ fontSize: 18, fontWeight: 800 }} className="tabular">{startSoc}%</div>
                  <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>初始电量</div>
                </div>
                <span className="badge badge-green">已补电 +{Math.max(0, endSoc - startSoc)}%</span>
                <div style={{ textAlign: 'right' }}>
                  <div style={{ fontSize: 18, fontWeight: 800 }} className="tabular">{endSoc}%</div>
                  <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>结束电量</div>
                </div>
              </div>
              <div style={{ height: 8, borderRadius: 999, background: 'var(--bg-hover)', overflow: 'hidden', position: 'relative' }}>
                <div
                  style={{
                    position: 'absolute',
                    left: `${startSoc}%`,
                    width: `${Math.max(2, endSoc - startSoc)}%`,
                    height: '100%',
                    borderRadius: 999,
                    background: 'linear-gradient(90deg, #10b981, #3b82f6)',
                  }}
                />
              </div>
            </div>
          )}

          <div className="card card-compact">
            <div className="card-title" style={{ marginBottom: 12 }}>补能效率与电费拆解</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: 13 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: 'var(--text-muted)' }}>充电桩输出电量 (energy)</span>
                <b className="tabular">{fmtNum(energy, 2)} kWh</b>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: 'var(--text-muted)' }}>进入电池电量 (batteryEnergy)</span>
                <b className="tabular">{fmtNum(batteryEnergy, 2)} kWh</b>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: 'var(--text-muted)' }}>综合充电效率</span>
                <b className="tabular">{efficiency != null ? `${efficiency}%` : '—'}</b>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: 'var(--text-muted)' }}>计费策略 ({charge.priceLabel || '默认'})</span>
                <b className="tabular">¥{fmtNum(charge.unitPrice, 3)} / kWh</b>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', paddingTop: 8, borderTop: '1px solid var(--border)' }}>
                <span style={{ fontWeight: 600 }}>本次估算电费</span>
                <b style={{ color: 'var(--brand)', fontSize: 15 }} className="tabular">¥{fmtNum(charge.estimatedCost, 2)}</b>
              </div>
            </div>
          </div>

          <div style={{ fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.6 }}>
            提示：电费根据「账户与设置 → 地图与家充电价设置」中的固定电价或峰谷分时电价自动按充电时段切片估算，随时调整电价后将实时重算全部历史记录。
          </div>
        </div>
      </div>
    </div>
  );
}
