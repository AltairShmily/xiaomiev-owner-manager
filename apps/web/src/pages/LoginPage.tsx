import React, { useState } from 'react';
import { Eye, EyeOff, Lock, User } from 'lucide-react';
import { useApp } from '../context/AppContext';

export function LoginPage() {
  const { login, hasDemoData, toast } = useApp();
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      await login(username, password);
      toast('登录成功', 'success');
    } catch (err) {
      setError(err instanceof Error ? err.message : '登录失败');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="login-screen">
      <div className="login-split-card">
        <div className="login-visual">
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 26 }}>
              <div
                style={{
                  width: 34,
                  height: 34,
                  borderRadius: 10,
                  background: 'linear-gradient(135deg, #ff7a1a, #ff5500)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontWeight: 800,
                  fontSize: 16,
                }}
              >
                M
              </div>
              <span style={{ fontSize: 15, fontWeight: 700, letterSpacing: '-0.2px' }}>
                Xiaomi <span style={{ color: '#ff7a1a' }}>EV</span> Owner Manager
              </span>
            </div>

            <h1 style={{ margin: 0, fontSize: 28, fontWeight: 800, letterSpacing: '-0.5px' }}>
              车辆数据控制中心
            </h1>
            <p style={{ margin: '10px 0 0', fontSize: 13, color: 'rgba(255,255,255,0.65)', lineHeight: 1.6 }}>
              私有化多账户小米汽车数据台账，统一记录行程轨迹、全国足迹、充电电费、能效月报与车况健康。
            </p>
          </div>

          <div className="login-visual-art" style={{ marginTop: 28 }}>
            <svg viewBox="0 0 360 110" width="100%" style={{ opacity: 0.88 }}>
              <defs>
                <linearGradient id="carLine" x1="0" y1="0" x2="1" y2="0">
                  <stop offset="0%" stopColor="rgba(255,255,255,0.12)" />
                  <stop offset="45%" stopColor="rgba(255,155,80,0.85)" />
                  <stop offset="80%" stopColor="rgba(255,255,255,0.6)" />
                  <stop offset="100%" stopColor="rgba(255,255,255,0.08)" />
                </linearGradient>
              </defs>
              <path
                d="M 28 74 C 55 72, 82 54, 126 42 C 166 31, 212 31, 248 45 C 276 55, 304 59, 328 65 C 334 67, 336 74, 326 76 L 284 76 C 278 65, 256 65, 250 76 L 116 76 C 110 65, 88 65, 82 76 L 34 76"
                fill="none"
                stroke="url(#carLine)"
                strokeWidth="2.4"
                strokeLinecap="round"
              />
              <path
                d="M 118 46 C 156 36, 200 36, 236 47"
                fill="none"
                stroke="rgba(255,255,255,0.28)"
                strokeWidth="1.4"
                strokeLinecap="round"
              />
              <ellipse cx="99" cy="76" rx="14" ry="14" fill="none" stroke="rgba(255,255,255,0.25)" strokeWidth="1.8" />
              <ellipse cx="267" cy="76" rx="14" ry="14" fill="none" stroke="rgba(255,255,255,0.25)" strokeWidth="1.8" />
              <line x1="16" y1="92" x2="344" y2="92" stroke="rgba(255,105,0,0.22)" strokeWidth="1" />
            </svg>
            <div style={{ display: 'flex', gap: 10, marginTop: 10, flexWrap: 'wrap' }}>
              <span className="hero-pill">PostgreSQL 持久化</span>
              <span className="hero-pill">多账号切换</span>
              <span className="hero-pill">GPL-3.0 开源</span>
            </div>
          </div>
        </div>

        <div className="login-form-pane">
          <h2 style={{ margin: 0, fontSize: 24, fontWeight: 800 }}>登录</h2>
          <p style={{ margin: '6px 0 26px', fontSize: 13, color: 'var(--text-muted)' }}>
            请输入本地账号信息继续访问控制中心
          </p>

          <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div style={{ position: 'relative' }}>
              <User
                size={16}
                style={{ position: 'absolute', left: 13, top: 13, color: 'var(--text-muted)' }}
              />
              <input
                id="login-username"
                className="input"
                style={{ width: '100%', height: 42, paddingLeft: 38 }}
                placeholder="用户名"
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
              />
            </div>

            <div style={{ position: 'relative' }}>
              <Lock
                size={16}
                style={{ position: 'absolute', left: 13, top: 13, color: 'var(--text-muted)' }}
              />
              <input
                id="login-password"
                type={showPwd ? 'text' : 'password'}
                className="input"
                style={{ width: '100%', height: 42, paddingLeft: 38, paddingRight: 38 }}
                placeholder="密码"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
              <button
                type="button"
                onClick={() => setShowPwd((s) => !s)}
                style={{
                  position: 'absolute',
                  right: 10,
                  top: 9,
                  border: 'none',
                  background: 'transparent',
                  color: 'var(--text-muted)',
                  cursor: 'pointer',
                  padding: 4,
                }}
              >
                {showPwd ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>

            {error && (
              <div
                style={{
                  padding: '9px 12px',
                  borderRadius: 10,
                  background: 'var(--red-soft)',
                  color: 'var(--red)',
                  fontSize: 13,
                }}
              >
                {error}
              </div>
            )}

            <button
              id="login-submit"
              type="submit"
              className="btn btn-primary"
              style={{ height: 44, fontSize: 15, marginTop: 4 }}
              disabled={submitting}
            >
              {submitting ? '正在验证...' : '登 录'}
            </button>
          </form>

          {hasDemoData && (
            <div
              style={{
                marginTop: 22,
                padding: '12px 14px',
                borderRadius: 12,
                background: 'var(--bg-subtle)',
                border: '1px solid var(--border)',
                fontSize: 12,
                color: 'var(--text-secondary)',
                lineHeight: 1.6,
              }}
            >
              <div style={{ fontWeight: 700, color: 'var(--text-primary)', marginBottom: 4 }}>
                已启用内置演示模式
              </div>
              <div>管理员（全账号权限）：<code>admin</code> / 初始配置密码</div>
              <div>家人只读演示（仅杭州 YU7）：<code>family</code> / <code>family123</code></div>
            </div>
          )}

          <div style={{ marginTop: 26, fontSize: 12, color: 'var(--text-muted)', textAlign: 'center' }}>
            私有化自托管部署 · 数据仅存于你的本地 PostgreSQL
          </div>
        </div>
      </div>
    </div>
  );
}
