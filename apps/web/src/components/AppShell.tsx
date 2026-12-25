import React, { useEffect, useRef, useState } from 'react';
import {
  Gauge,
  Route,
  MapPin,
  Zap,
  BarChart3,
  ShieldCheck,
  UserCog,
  Sun,
  Moon,
  RefreshCw,
  ChevronDown,
  LogOut,
  Check,
  Car,
} from 'lucide-react';
import { useApp, type NavPage } from '../context/AppContext';

const NAV_ITEMS: Array<{ key: NavPage; label: string; icon: React.ComponentType<{ size?: number }> }> = [
  { key: 'console', label: '控制台', icon: Gauge },
  { key: 'trips', label: '行程', icon: Route },
  { key: 'footprint', label: '足迹', icon: MapPin },
  { key: 'charging', label: '充电', icon: Zap },
  { key: 'efficiency', label: '能效', icon: BarChart3 },
  { key: 'status', label: '车况', icon: ShieldCheck },
  { key: 'accounts', label: '我的', icon: UserCog },
];

const STATUS_LABELS: Record<string, string> = {
  active: '在线',
  demo: '演示',
  expired: '待续期',
  archived: '已归档',
};

export function AppShell({ children }: { children: React.ReactNode }) {
  const {
    user,
    theme,
    toggleTheme,
    page,
    setPage,
    accounts,
    activeAccountId,
    activeVid,
    selectVehicle,
    triggerSync,
    logout,
  } = useApp();

  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const switcherRef = useRef<HTMLDivElement | null>(null);
  const userMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (switcherRef.current && !switcherRef.current.contains(e.target as Node)) {
        setSwitcherOpen(false);
      }
      if (userMenuRef.current && !userMenuRef.current.contains(e.target as Node)) {
        setUserMenuOpen(false);
      }
    };
    document.addEventListener('click', onDocClick);
    return () => document.removeEventListener('click', onDocClick);
  }, []);

  const currentAccount = accounts.find((a) => a.id === activeAccountId) || accounts[0] || null;
  const currentVehicle =
    currentAccount?.vehicles.find((v) => v.vid === activeVid) || currentAccount?.vehicles[0] || null;

  return (
    <div className="app-shell">
      <aside className="sidebar" aria-label="主导航">
        <div className="brand-mark" title="Xiaomi EV Owner Manager">
          M
        </div>
        <nav className="sidebar-nav">
          {NAV_ITEMS.map(({ key, label, icon: Icon }) => (
            <button
              key={key}
              id={`nav-${key}`}
              type="button"
              className={`nav-item ${page === key ? 'active' : ''}`}
              onClick={() => setPage(key)}
            >
              <Icon size={20} />
              <span>{label}</span>
            </button>
          ))}
        </nav>
        <div className="sidebar-footer">
          <div>EV Owner</div>
          <div>v0.1.0</div>
        </div>
      </aside>

      <div className="main-area">
        <header className="topbar">
          <div className="topbar-left">
            <div className="topbar-brand-badge" aria-hidden="true">
              M
            </div>
            <div className="topbar-title">
              Xiaomi <span className="ev-accent">EV</span> Owner
            </div>

            <div className="switcher-wrap" ref={switcherRef}>
              <button
                id="account-vehicle-switcher"
                type="button"
                className="switcher-btn"
                onClick={() => setSwitcherOpen((o) => !o)}
              >
                <span className={`status-dot ${currentAccount?.status || 'archived'}`} />
                <span className="switcher-label">
                  {currentVehicle?.carName || currentAccount?.displayName || '未绑定车辆'}
                </span>
                {currentAccount && (
                  <span className="switcher-sub">· {currentAccount.displayName}</span>
                )}
                <ChevronDown size={15} style={{ marginLeft: 'auto', opacity: 0.6, flexShrink: 0 }} />
              </button>

              {switcherOpen && (
                <div className="switcher-menu">
                  {accounts.length === 0 ? (
                    <div style={{ padding: 14, textAlign: 'center', fontSize: 13, color: 'var(--text-muted)' }}>
                      暂无可访问的小米账号
                      {user?.role === 'admin' && (
                        <div style={{ marginTop: 10 }}>
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            onClick={() => {
                              setSwitcherOpen(false);
                              setPage('accounts');
                            }}
                          >
                            去绑定或开启演示数据
                          </button>
                        </div>
                      )}
                    </div>
                  ) : (
                    accounts.map((acct) => (
                      <div key={acct.id} style={{ marginBottom: 8 }}>
                        <div className="switcher-group-title">
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                            <span className={`status-dot ${acct.status}`} />
                            {acct.displayName}
                          </span>
                          <span className="badge badge-gray">{STATUS_LABELS[acct.status] || acct.status}</span>
                        </div>
                        {acct.vehicles.length === 0 ? (
                          <button
                            type="button"
                            className={`switcher-option ${acct.id === activeAccountId ? 'active' : ''}`}
                            onClick={() => {
                              selectVehicle(acct.id, '');
                              setSwitcherOpen(false);
                            }}
                          >
                            <span>暂无车辆数据（等待同步）</span>
                            {acct.id === activeAccountId && <Check size={15} />}
                          </button>
                        ) : (
                          acct.vehicles.map((veh) => {
                            const isSel = acct.id === activeAccountId && veh.vid === activeVid;
                            return (
                              <button
                                key={veh.vid}
                                type="button"
                                className={`switcher-option ${isSel ? 'active' : ''}`}
                                onClick={() => {
                                  selectVehicle(acct.id, veh.vid);
                                  setSwitcherOpen(false);
                                }}
                              >
                                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                                  <Car size={15} />
                                  <span>
                                    {veh.carName || veh.carModel}
                                    {veh.carPlate && (
                                      <span style={{ marginLeft: 6, fontSize: 11, opacity: 0.7 }}>
                                        {veh.carPlate}
                                      </span>
                                    )}
                                  </span>
                                </span>
                                {isSel && <Check size={15} />}
                              </button>
                            );
                          })
                        )}
                      </div>
                    ))
                  )}
                  <div style={{ borderTop: '1px solid var(--border)', paddingTop: 6, marginTop: 4 }}>
                    <button
                      type="button"
                      className="switcher-option"
                      onClick={() => {
                        setSwitcherOpen(false);
                        setPage('accounts');
                      }}
                    >
                      <span style={{ color: 'var(--brand)', fontWeight: 600 }}>管理全部小米账号与切换权限 →</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="topbar-right">
            <button
              id="theme-toggle-btn"
              type="button"
              className="icon-btn"
              onClick={toggleTheme}
              title={theme === 'light' ? '切换深色主题' : '切换浅色主题'}
            >
              {theme === 'light' ? <Moon size={16} /> : <Sun size={16} />}
            </button>

            {user?.role === 'admin' && currentAccount && (
              <button
                id="sync-now-btn"
                type="button"
                className={`icon-btn ${currentAccount.syncing ? 'spinning' : ''}`}
                onClick={() => void triggerSync(currentAccount.id)}
                title={currentAccount.syncing ? '正在后台同步...' : '立即同步当前账号数据'}
              >
                <RefreshCw size={16} />
              </button>
            )}

            <div className="switcher-wrap" ref={userMenuRef}>
              <button
                id="user-menu-btn"
                type="button"
                className="user-pill"
                onClick={() => setUserMenuOpen((o) => !o)}
              >
                <span className="user-avatar">
                  {(user?.displayName || user?.username || 'U').slice(0, 1).toUpperCase()}
                </span>
                <span className="user-pill-name">{user?.displayName || user?.username}</span>
                <span className={`badge user-pill-role ${user?.role === 'admin' ? 'badge-orange' : 'badge-blue'}`}>
                  {user?.role === 'admin' ? '管理员' : '只读'}
                </span>
              </button>

              {userMenuOpen && (
                <div className="switcher-menu switcher-menu-right">
                  <div style={{ padding: '8px 10px', borderBottom: '1px solid var(--border)', marginBottom: 4 }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                      <span style={{ fontSize: 13, fontWeight: 700 }}>{user?.displayName}</span>
                      <span className={`badge ${user?.role === 'admin' ? 'badge-orange' : 'badge-blue'}`}>
                        {user?.role === 'admin' ? '管理员' : '只读'}
                      </span>
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>@{user?.username}</div>
                  </div>
                  <button
                    type="button"
                    className="switcher-option"
                    onClick={() => {
                      setUserMenuOpen(false);
                      setPage('accounts');
                    }}
                  >
                    <span>账户与系统设置</span>
                  </button>
                  <button
                    type="button"
                    className="switcher-option"
                    style={{ color: 'var(--red)' }}
                    onClick={() => void logout()}
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <LogOut size={14} /> 退出登录
                    </span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        <main className="page-container">{children}</main>
      </div>
    </div>
  );
}
