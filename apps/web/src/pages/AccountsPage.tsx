import React, { useEffect, useState } from 'react';
import {
  QrCode,
  RefreshCw,
  Archive,
  Trash2,
  Download,
  Upload,
  Sparkles,
  Users,
  Settings,
  Database,
  Plus,
  KeyRound,
  CheckCircle2,
  FileText,
  Smartphone,
} from 'lucide-react';
import { apiRequest, type TariffConfig } from '../api/client';
import { useApp } from '../context/AppContext';
import { fmtDateTime } from '../utils/format';
import { QrBindModal } from '../components/QrBindModal';

type TabKey = 'xiaomi' | 'users' | 'backup' | 'settings';

interface LocalUserRow {
  id: number;
  username: string;
  displayName: string;
  role: 'admin' | 'viewer';
  isActive: boolean;
  lastLoginAt: string | null;
  accountIds: string[];
}

export function AccountsPage() {
  const {
    user,
    accounts,
    activeAccountId,
    activeVid,
    selectVehicle,
    mapConfig,
    refreshAll,
    triggerSync,
    toast,
  } = useApp();

  const isAdmin = user?.role === 'admin';
  const [tab, setTab] = useState<TabKey>('xiaomi');
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [rebindTarget, setRebindTarget] = useState<{
    id: string;
    displayName: string;
    deviceId?: string | null;
  } | null>(null);
  const [deviceOnlyTarget, setDeviceOnlyTarget] = useState<{
    id: string;
    displayName: string;
    deviceId?: string | null;
  } | null>(null);

  // 本地用户管理
  const [localUsers, setLocalUsers] = useState<LocalUserRow[]>([]);
  const [newUserForm, setNewUserForm] = useState({
    username: '',
    displayName: '',
    password: '',
    role: 'viewer' as 'admin' | 'viewer',
    accountIds: [] as string[],
  });

  // 修改本人密码
  const [pwdForm, setPwdForm] = useState({ oldPassword: '', newPassword: '', displayName: user?.displayName || '' });

  // 备份与原始记录
  const [importTargetId, setImportTargetId] = useState(activeAccountId);
  const [rawRecords, setRawRecords] = useState<any[]>([]);
  const [rawSource, setRawSource] = useState('');
  const [rawTotal, setRawTotal] = useState(0);

  // 系统设置与电价
  const [mapForm, setMapForm] = useState({
    mapEnabled: mapConfig.mapEnabled,
    mapProvider: mapConfig.mapProvider,
    replayEnabled: mapConfig.replayEnabled,
  });
  const [tariffAccountId, setTariffAccountId] = useState(activeAccountId);
  const [tariff, setTariff] = useState<TariffConfig>({
    mode: 'tou',
    fixedPrice: 0.58,
    dcFixedPrice: 1.35,
    touRules: [
      { label: '谷电', startHour: 22, endHour: 7, price: 0.35 },
      { label: '平峰', startHour: 7, endHour: 22, price: 0.62 },
    ],
  });

  const [logsAccountId, setLogsAccountId] = useState('');
  const [logsList, setLogsList] = useState<any[]>([]);

  useEffect(() => {
    setMapForm({
      mapEnabled: mapConfig.mapEnabled,
      mapProvider: mapConfig.mapProvider,
      replayEnabled: mapConfig.replayEnabled,
    });
  }, [mapConfig]);

  useEffect(() => {
    if (activeAccountId && !importTargetId) setImportTargetId(activeAccountId);
    if (activeAccountId && !tariffAccountId) setTariffAccountId(activeAccountId);
  }, [activeAccountId, importTargetId, tariffAccountId]);

  const loadLocalUsers = async () => {
    if (!isAdmin) return;
    try {
      const res = await apiRequest<{ users: LocalUserRow[] }>('/api/users');
      setLocalUsers(res.users || []);
    } catch (err) {
      toast(err instanceof Error ? err.message : '加载用户列表失败', 'error');
    }
  };

  const loadRawRecords = async (sourceFilter = rawSource) => {
    if (!activeAccountId) return;
    try {
      const qs = new URLSearchParams({
        accountId: activeAccountId,
        vid: activeVid,
        limit: '30',
        ...(sourceFilter ? { source: sourceFilter } : {}),
      });
      const res = await apiRequest<{ total: number; rows: any[] }>(`/api/records?${qs}`);
      setRawTotal(res.total || 0);
      setRawRecords(res.rows || []);
    } catch (err) {
      toast(err instanceof Error ? err.message : '读取原始记录失败', 'error');
    }
  };

  const loadTariff = async (acctId: string) => {
    if (!acctId) return;
    try {
      const res = await apiRequest<{ tariff: TariffConfig }>(`/api/tariffs?accountId=${encodeURIComponent(acctId)}`);
      if (res.tariff) setTariff(res.tariff);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    if (tab === 'users' && isAdmin) void loadLocalUsers();
    if (tab === 'backup') void loadRawRecords();
    if (tab === 'settings' && tariffAccountId) void loadTariff(tariffAccountId);
  }, [tab, isAdmin, activeAccountId, activeVid, tariffAccountId]);

  const handleSeedDemo = async () => {
    try {
      await apiRequest('/api/accounts/demo/seed', { method: 'POST' });
      toast('内置双账号演示数据（SU7 Max + YU7 Pro）与只读家人演示账号已就绪', 'success');
      await refreshAll();
      if (isAdmin) void loadLocalUsers();
    } catch (err) {
      toast(err instanceof Error ? err.message : '生成演示数据失败', 'error');
    }
  };

  const handleClearDemo = async () => {
    if (!window.confirm('确定清理全部内置演示账号及其模拟数据吗？真实小米账号不受影响。')) return;
    try {
      await apiRequest('/api/accounts/demo', { method: 'DELETE' });
      toast('已清理全部演示数据', 'success');
      await refreshAll();
    } catch (err) {
      toast(err instanceof Error ? err.message : '清理失败', 'error');
    }
  };

  const handleCreateArchivedAccount = async () => {
    const name = window.prompt('输入离线归档账号备注名称（可用于导入 xiaomiev-cf 备份）：', '历史导入账号');
    if (!name?.trim()) return;
    try {
      const res = await apiRequest<{ id: string }>('/api/accounts', {
        method: 'POST',
        body: JSON.stringify({ displayName: name.trim() }),
      });
      toast('已创建离线归档账号，可在「数据备份与迁移」中导入备份', 'success');
      setImportTargetId(res.id);
      await refreshAll();
    } catch (err) {
      toast(err instanceof Error ? err.message : '创建失败', 'error');
    }
  };

  const handleArchiveAccount = async (id: string, name: string) => {
    if (!window.confirm(`确定解绑「${name}」的小米凭据并转为归档只读模式吗？历史行程、充电和月报数据会完整保留。`)) {
      return;
    }
    try {
      await apiRequest(`/api/accounts/${id}/archive`, { method: 'POST' });
      toast('已解绑凭据并保留历史数据（归档模式）', 'success');
      await refreshAll();
    } catch (err) {
      toast(err instanceof Error ? err.message : '操作失败', 'error');
    }
  };

  const handleDeleteAccount = async (id: string, name: string) => {
    const confirmText = window.prompt(`危险操作：删除「${name}」将永久清除该账号下的全部行程、轨迹和充电记录。\n请输入账号名称「${name}」确认删除：`);
    if (confirmText !== name) return;
    try {
      await apiRequest(`/api/accounts/${id}`, { method: 'DELETE' });
      toast('已彻底删除该账号及其全部数据', 'success');
      await refreshAll();
    } catch (err) {
      toast(err instanceof Error ? err.message : '删除失败', 'error');
    }
  };

  const handleViewLogs = async (acctId: string) => {
    setLogsAccountId(acctId);
    try {
      const res = await apiRequest<{ logs: any[] }>(`/api/accounts/${acctId}/logs`);
      setLogsList(res.logs || []);
    } catch (err) {
      toast(err instanceof Error ? err.message : '获取同步日志失败', 'error');
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/users', {
        method: 'POST',
        body: JSON.stringify(newUserForm),
      });
      toast(`已创建本地用户 ${newUserForm.username}`, 'success');
      setNewUserForm({ username: '', displayName: '', password: '', role: 'viewer', accountIds: [] });
      await loadLocalUsers();
    } catch (err) {
      toast(err instanceof Error ? err.message : '创建用户失败', 'error');
    }
  };

  const handleToggleUserPermission = async (u: LocalUserRow, accountId: string) => {
    const nextIds = u.accountIds.includes(accountId)
      ? u.accountIds.filter((x) => x !== accountId)
      : [...u.accountIds, accountId];
    try {
      await apiRequest(`/api/users/${u.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ accountIds: nextIds }),
      });
      toast('权限已更新', 'success');
      await loadLocalUsers();
    } catch (err) {
      toast(err instanceof Error ? err.message : '更新权限失败', 'error');
    }
  };

  const handleToggleUserActive = async (u: LocalUserRow) => {
    try {
      await apiRequest(`/api/users/${u.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !u.isActive }),
      });
      toast(u.isActive ? '已禁用该用户' : '已启用该用户', 'success');
      await loadLocalUsers();
    } catch (err) {
      toast(err instanceof Error ? err.message : '操作失败', 'error');
    }
  };

  const handleDeleteUser = async (u: LocalUserRow) => {
    if (!window.confirm(`确定删除本地用户 ${u.username} 吗？`)) return;
    try {
      await apiRequest(`/api/users/${u.id}`, { method: 'DELETE' });
      toast('已删除用户', 'success');
      await loadLocalUsers();
    } catch (err) {
      toast(err instanceof Error ? err.message : '删除失败', 'error');
    }
  };

  const handleChangeMyPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/auth/password', {
        method: 'POST',
        body: JSON.stringify(pwdForm),
      });
      toast('密码修改成功', 'success');
      setPwdForm({ oldPassword: '', newPassword: '', displayName: pwdForm.displayName });
    } catch (err) {
      toast(err instanceof Error ? err.message : '修改密码失败', 'error');
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !importTargetId) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const res = await apiRequest<{ imported: number; vehiclesDetected: number }>(
        `/api/accounts/${importTargetId}/import`,
        { method: 'POST', body: JSON.stringify(parsed) }
      );
      toast(`成功导入 ${res.imported} 条原始记录（识别 ${res.vehiclesDetected} 辆车）`, 'success');
      await refreshAll();
      void loadRawRecords();
    } catch (err) {
      toast(err instanceof Error ? err.message : '导入失败，请确认 JSON 备份格式有效', 'error');
    } finally {
      e.target.value = '';
    }
  };

  const handleSaveSettings = async () => {
    try {
      await apiRequest('/api/settings', { method: 'POST', body: JSON.stringify(mapForm) });
      toast('系统地图设置已保存', 'success');
      await refreshAll();
    } catch (err) {
      toast(err instanceof Error ? err.message : '保存失败', 'error');
    }
  };

  const handleSaveTariff = async () => {
    if (!tariffAccountId) return;
    try {
      await apiRequest(`/api/tariffs/${tariffAccountId}`, {
        method: 'PUT',
        body: JSON.stringify(tariff),
      });
      toast('充电电价方案已保存，费用统计已实时重算', 'success');
      await refreshAll();
    } catch (err) {
      toast(err instanceof Error ? err.message : '保存电价失败', 'error');
    }
  };

  const hasDemo = accounts.some((a) => a.isDemo);

  return (
    <>
      <div className="page-header">
        <div>
          <h1>账户与系统中心</h1>
          <p>管理多小米汽车账号切换、本地用户角色权限（RBAC）、数据备份迁移与电价配置</p>
        </div>
        {isAdmin && (
          <div className="page-actions">
            <button
              id="seed-demo-btn"
              type="button"
              className="btn"
              onClick={handleSeedDemo}
            >
              <Sparkles size={15} color="var(--brand)" />
              {hasDemo ? '重建演示数据' : '一键开启演示模式'}
            </button>
            <button
              id="bind-xiaomi-btn"
              type="button"
              className="btn btn-primary"
              onClick={() => {
                setRebindTarget(null);
                setQrModalOpen(true);
              }}
            >
              <QrCode size={15} /> 扫码绑定小米账号
            </button>
          </div>
        )}
      </div>

      <div className="tab-strip">
        <button type="button" className={`tab-btn ${tab === 'xiaomi' ? 'active' : ''}`} onClick={() => setTab('xiaomi')}>
          小米账号管理 ({accounts.length})
        </button>
        <button type="button" className={`tab-btn ${tab === 'users' ? 'active' : ''}`} onClick={() => setTab('users')}>
          本地用户与权限
        </button>
        <button type="button" className={`tab-btn ${tab === 'backup' ? 'active' : ''}`} onClick={() => setTab('backup')}>
          数据备份与原始记录
        </button>
        <button type="button" className={`tab-btn ${tab === 'settings' ? 'active' : ''}`} onClick={() => setTab('settings')}>
          地图与家充电价设置
        </button>
      </div>

      {tab === 'xiaomi' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {isAdmin && hasDemo && (
            <div
              className="card card-compact"
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
                flexWrap: 'wrap',
                background: 'var(--brand-soft)',
                borderColor: 'rgba(255,105,0,0.25)',
              }}
            >
              <div style={{ fontSize: 13 }}>
                <b>内置演示模式已开启：</b>包含「北京通勤 · SU7 Max」与「杭州家庭 · YU7 Pro」两个独立演示账号，可在顶栏随时切换体验。
              </div>
              <button type="button" className="btn btn-sm btn-danger" onClick={handleClearDemo}>
                清理全部演示数据
              </button>
            </div>
          )}

          {accounts.length === 0 ? (
            <div className="card" style={{ textAlign: 'center', padding: '48px 24px' }}>
              <QrCode size={38} color="var(--brand)" style={{ marginBottom: 12 }} />
              <h3 style={{ margin: '0 0 8px' }}>尚未绑定小米汽车账号</h3>
              <p style={{ margin: '0 0 20px', fontSize: 13, color: 'var(--text-muted)' }}>
                {isAdmin
                  ? '你可以扫码绑定真实小米账号，或点击上方「一键开启演示模式」立即预览完整功能。'
                  : '请联系管理员为你的账号分配可查看的小米汽车数据权限。'}
              </p>
              {isAdmin && (
                <div style={{ display: 'flex', justifyContent: 'center', gap: 10 }}>
                  <button type="button" className="btn btn-primary" onClick={() => setQrModalOpen(true)}>
                    扫码绑定小米账号
                  </button>
                  <button type="button" className="btn" onClick={handleSeedDemo}>
                    一键生成演示数据
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="grid-2">
              {accounts.map((acct) => {
                const isCurrent = acct.id === activeAccountId;
                return (
                  <div key={acct.id} className="card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 10 }}>
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                          <span className={`status-dot ${acct.status}`} />
                          <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>{acct.displayName}</h3>
                          {acct.isDemo && <span className="badge badge-blue">演示数据</span>}
                          {acct.status === 'expired' && <span className="badge badge-amber">Token 失效</span>}
                          {acct.status === 'archived' && <span className="badge badge-gray">归档只读</span>}
                          {isCurrent && <span className="badge badge-orange">当前视图</span>}
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4, wordBreak: 'break-word' }}>
                          小米 UID：{acct.xiaomiUid || '—'} · 已存原始记录 {acct.recordCount} 条 · 最后同步{' '}
                          {fmtDateTime(acct.lastSyncOkAt)}
                        </div>
                      </div>
                      {!isCurrent && (
                        <button
                          type="button"
                          className="btn btn-sm btn-primary"
                          onClick={() => {
                            selectVehicle(acct.id, acct.vehicles[0]?.vid || '');
                            toast(`已切换至「${acct.displayName}」`, 'success');
                          }}
                        >
                          切换查看
                        </button>
                      )}
                    </div>

                    {acct.lastError && (
                      <div style={{ fontSize: 12, padding: '8px 10px', borderRadius: 8, background: 'var(--red-soft)', color: 'var(--red)', wordBreak: 'break-word' }}>
                        最近同步异常：{acct.lastError}
                      </div>
                    )}

                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-muted)' }}>名下车辆</div>
                      {acct.vehicles.length === 0 ? (
                        <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>暂无已同步车辆</div>
                      ) : (
                        acct.vehicles.map((v) => (
                          <div
                            key={v.vid}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              flexWrap: 'wrap',
                              gap: 8,
                              padding: '8px 12px',
                              borderRadius: 10,
                              background: 'var(--bg-subtle)',
                              border: '1px solid var(--border)',
                              fontSize: 13,
                            }}
                          >
                            <div style={{ minWidth: 0 }}>
                              <b>{v.carName}</b>{' '}
                              <span style={{ color: 'var(--text-muted)', fontSize: 12 }}>
                                {v.carModel} {v.carPlate ? `· ${v.carPlate}` : ''}
                              </span>
                            </div>
                            <button
                              type="button"
                              className="btn btn-sm"
                              onClick={() => {
                                selectVehicle(acct.id, v.vid);
                                toast(`已切换至 ${v.carName}`, 'success');
                              }}
                            >
                              {acct.id === activeAccountId && v.vid === activeVid ? (
                                <>
                                  <CheckCircle2 size={13} color="var(--brand)" /> 当前选中
                                </>
                              ) : (
                                '查看此车'
                              )}
                            </button>
                          </div>
                        ))
                      )}
                    </div>

                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, paddingTop: 6, borderTop: '1px solid var(--border)' }}>
                      {isAdmin && (
                        <>
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() => void triggerSync(acct.id)}
                            disabled={acct.syncing || acct.status === 'archived'}
                          >
                            <RefreshCw size={13} /> {acct.syncing ? '同步中...' : '立即同步'}
                          </button>
                          {!acct.isDemo && acct.status !== 'archived' && (
                            <button
                              type="button"
                              className={`btn btn-sm ${acct.status === 'expired' ? 'btn-primary' : ''}`}
                              onClick={() => {
                                setRebindTarget(null);
                                setDeviceOnlyTarget({ id: acct.id, displayName: acct.displayName, deviceId: acct.deviceId });
                                setQrModalOpen(true);
                              }}
                            >
                              <Smartphone size={13} /> 选择设备
                            </button>
                          )}
                          {!acct.isDemo && (
                            <button
                              type="button"
                              className="btn btn-sm"
                              onClick={() => {
                                setDeviceOnlyTarget(null);
                                setRebindTarget({ id: acct.id, displayName: acct.displayName, deviceId: acct.deviceId });
                                setQrModalOpen(true);
                              }}
                            >
                              <QrCode size={13} /> 重新扫码
                            </button>
                          )}
                          {!acct.isDemo && acct.status !== 'archived' && (
                            <button
                              type="button"
                              className="btn btn-sm"
                              onClick={() => void handleArchiveAccount(acct.id, acct.displayName)}
                            >
                              <Archive size={13} /> 归档解绑
                            </button>
                          )}
                          <button
                            type="button"
                            className="btn btn-sm btn-danger"
                            onClick={() => void handleDeleteAccount(acct.id, acct.displayName)}
                          >
                            <Trash2 size={13} /> 删除
                          </button>
                        </>
                      )}
                      <button type="button" className="btn btn-sm" onClick={() => void handleViewLogs(acct.id)}>
                        <FileText size={13} /> 同步日志
                      </button>
                      <a
                        className="btn btn-sm"
                        style={{ textDecoration: 'none' }}
                        href={`/api/accounts/${acct.id}/export`}
                      >
                        <Download size={13} /> 导出备份
                      </a>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {isAdmin && (
            <div style={{ display: 'flex', justifyContent: 'flex-start' }}>
              <button type="button" className="btn btn-sm" onClick={handleCreateArchivedAccount}>
                <Plus size={14} /> 新建离线归档账号（用于导入历史备份）
              </button>
            </div>
          )}

          {logsAccountId && (
            <div className="card">
              <div className="card-header">
                <h3 className="card-title">最近同步日志</h3>
                <button type="button" className="btn btn-sm" onClick={() => setLogsAccountId('')}>
                  收起
                </button>
              </div>
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>时间</th>
                      <th>触发方式</th>
                      <th>状态</th>
                      <th>更新记录数</th>
                      <th>说明</th>
                    </tr>
                  </thead>
                  <tbody>
                    {logsList.length === 0 ? (
                      <tr>
                        <td colSpan={5} style={{ textAlign: 'center', color: 'var(--text-muted)' }}>
                          暂无日志记录
                        </td>
                      </tr>
                    ) : (
                      logsList.map((l) => (
                        <tr key={l.id}>
                          <td className="tabular">{fmtDateTime(l.startedAt)}</td>
                          <td>{l.triggerType}</td>
                          <td>
                            <span
                              className={`badge ${
                                l.status === 'success' ? 'badge-green' : l.status === 'error' ? 'badge-red' : 'badge-amber'
                              }`}
                            >
                              {l.status}
                            </span>
                          </td>
                          <td className="tabular">{l.recordsSynced}</td>
                          <td>{l.message || '—'}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {tab === 'users' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div className="card">
            <div className="card-header">
              <h3 className="card-title">
                <KeyRound size={16} color="var(--brand)" /> 修改我的登录密码
              </h3>
              <span className="card-subtitle">当前登录：{user?.displayName} (@{user?.username})</span>
            </div>
            <form onSubmit={handleChangeMyPassword} className="form-row-grid">
              <input
                className="input"
                placeholder="显示名称"
                value={pwdForm.displayName}
                onChange={(e) => setPwdForm({ ...pwdForm, displayName: e.target.value })}
              />
              <input
                type="password"
                className="input"
                placeholder="当前密码"
                value={pwdForm.oldPassword}
                onChange={(e) => setPwdForm({ ...pwdForm, oldPassword: e.target.value })}
              />
              <input
                type="password"
                className="input"
                placeholder="新密码（至少 6 位）"
                value={pwdForm.newPassword}
                onChange={(e) => setPwdForm({ ...pwdForm, newPassword: e.target.value })}
              />
              <button type="submit" className="btn btn-primary">
                保存新密码
              </button>
            </form>
          </div>

          {isAdmin && (
            <>
              <div className="card">
                <div className="card-header">
                  <h3 className="card-title">
                    <Users size={16} color="var(--brand)" /> 新增本地用户（RBAC 权限分配）
                  </h3>
                  <span className="card-subtitle">管理员拥有全部权限；只读成员仅能访问被勾选的小米账号</span>
                </div>
                <form onSubmit={handleCreateUser} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <div className="form-row-grid">
                    <input
                      className="input"
                      placeholder="用户名（英文/数字）"
                      value={newUserForm.username}
                      onChange={(e) => setNewUserForm({ ...newUserForm, username: e.target.value })}
                      required
                    />
                    <input
                      className="input"
                      placeholder="昵称（如：家人）"
                      value={newUserForm.displayName}
                      onChange={(e) => setNewUserForm({ ...newUserForm, displayName: e.target.value })}
                    />
                    <input
                      type="password"
                      className="input"
                      placeholder="初始密码（至少6位）"
                      value={newUserForm.password}
                      onChange={(e) => setNewUserForm({ ...newUserForm, password: e.target.value })}
                      required
                    />
                    <select
                      className="select"
                      value={newUserForm.role}
                      onChange={(e) =>
                        setNewUserForm({ ...newUserForm, role: e.target.value as 'admin' | 'viewer' })
                      }
                    >
                      <option value="viewer">只读成员（Viewer）</option>
                      <option value="admin">系统管理员（Admin）</option>
                    </select>
                  </div>

                  {newUserForm.role === 'viewer' && accounts.length > 0 && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', fontSize: 13 }}>
                      <span style={{ color: 'var(--text-muted)' }}>授权可见的小米账号：</span>
                      {accounts.map((a) => (
                        <label key={a.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                          <input
                            type="checkbox"
                            checked={newUserForm.accountIds.includes(a.id)}
                            onChange={(e) => {
                              const next = e.target.checked
                                ? [...newUserForm.accountIds, a.id]
                                : newUserForm.accountIds.filter((x) => x !== a.id);
                              setNewUserForm({ ...newUserForm, accountIds: next });
                            }}
                          />
                          {a.displayName}
                        </label>
                      ))}
                    </div>
                  )}

                  <div>
                    <button type="submit" className="btn btn-primary">
                      <Plus size={14} /> 创建用户
                    </button>
                  </div>
                </form>
              </div>

              <div className="card">
                <div className="card-header">
                  <h3 className="card-title">本地用户列表 ({localUsers.length})</h3>
                </div>
                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>用户</th>
                        <th>角色</th>
                        <th>状态</th>
                        <th>可访问的小米账号权限</th>
                        <th>操作</th>
                      </tr>
                    </thead>
                    <tbody>
                      {localUsers.map((u) => (
                        <tr key={u.id}>
                          <td>
                            <b>{u.displayName}</b>
                            <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>@{u.username}</div>
                          </td>
                          <td>
                            <span className={`badge ${u.role === 'admin' ? 'badge-orange' : 'badge-blue'}`}>
                              {u.role === 'admin' ? '管理员' : '只读成员'}
                            </span>
                          </td>
                          <td>
                            <span className={`badge ${u.isActive ? 'badge-green' : 'badge-gray'}`}>
                              {u.isActive ? '启用' : '禁用'}
                            </span>
                          </td>
                          <td>
                            {u.role === 'admin' ? (
                              <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>全部账号（完全控制）</span>
                            ) : (
                              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                                {accounts.map((a) => (
                                  <label
                                    key={a.id}
                                    style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 12, cursor: 'pointer' }}
                                  >
                                    <input
                                      type="checkbox"
                                      checked={u.accountIds.includes(a.id)}
                                      onChange={() => void handleToggleUserPermission(u, a.id)}
                                    />
                                    {a.displayName}
                                  </label>
                                ))}
                              </div>
                            )}
                          </td>
                          <td>
                            {u.id !== user?.id && (
                              <div style={{ display: 'flex', gap: 6 }}>
                                <button type="button" className="btn btn-sm" onClick={() => void handleToggleUserActive(u)}>
                                  {u.isActive ? '禁用' : '启用'}
                                </button>
                                <button type="button" className="btn btn-sm btn-danger" onClick={() => void handleDeleteUser(u)}>
                                  删除
                                </button>
                              </div>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {tab === 'backup' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div className="grid-2">
            <div className="card">
              <div className="card-header">
                <h3 className="card-title">
                  <Download size={16} color="var(--brand)" /> 导出原格式 JSON 备份
                </h3>
              </div>
              <p style={{ fontSize: 13, color: 'var(--text-secondary)', marginTop: 0 }}>
                导出小米接口完整原始 JSON（兼容 <code>xiaomiev-cf</code> 备份结构），随时可离线保存或跨服务器迁移。
              </p>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {accounts.map((a) => (
                  <a
                    key={a.id}
                    href={`/api/accounts/${a.id}/export`}
                    className="btn btn-sm"
                    style={{ textDecoration: 'none' }}
                  >
                    <Download size={13} /> 导出「{a.displayName}」
                  </a>
                ))}
              </div>
            </div>

            {isAdmin && (
              <div className="card">
                <div className="card-header">
                  <h3 className="card-title">
                    <Upload size={16} color="var(--brand)" /> 导入备份（支持 xiaomiev-cf 迁移）
                  </h3>
                </div>
                <p style={{ fontSize: 13, color: 'var(--text-secondary)', marginTop: 0 }}>
                  选择目标小米账号并上传 JSON 备份文件，系统将按主键幂等合并写入 PostgreSQL，不重复、不覆盖无关账号。
                </p>
                <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                  <select
                    className="select"
                    value={importTargetId}
                    onChange={(e) => setImportTargetId(e.target.value)}
                  >
                    {accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        导入到：{a.displayName}
                      </option>
                    ))}
                  </select>
                  <label className="btn btn-primary btn-sm" style={{ cursor: 'pointer' }}>
                    <Upload size={13} /> 选择 JSON 备份文件
                    <input type="file" accept=".json,application/json" style={{ display: 'none' }} onChange={handleImportFile} />
                  </label>
                </div>
              </div>
            )}
          </div>

          <div className="card">
            <div className="card-header">
              <h3 className="card-title">
                <Database size={16} color="var(--brand)" /> 原始记录浏览器（共 {rawTotal} 条）
              </h3>
              <div style={{ display: 'flex', gap: 8 }}>
                <select
                  className="select"
                  value={rawSource}
                  onChange={(e) => {
                    setRawSource(e.target.value);
                    void loadRawRecords(e.target.value);
                  }}
                >
                  <option value="">全部接口来源</option>
                  <option value="getUserCarListV3">车辆列表 (getUserCarListV3)</option>
                  <option value="queryMonthStats">月度统计 (queryMonthStats)</option>
                  <option value="trip/detail">行程详情 (trip/detail)</option>
                  <option value="trip/track">行程轨迹 (trip/track)</option>
                  <option value="charge/record">充电记录 (charge/record)</option>
                  <option value="refreshResults">实时车况 (refreshResults)</option>
                </select>
              </div>
            </div>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>来源接口</th>
                    <th>业务主键</th>
                    <th>业务日期</th>
                    <th>更新时间</th>
                    <th>原始 JSON 预览</th>
                  </tr>
                </thead>
                <tbody>
                  {rawRecords.map((r) => (
                    <tr key={r.id}>
                      <td>
                        <span className="badge badge-gray">{r.source}</span>
                      </td>
                      <td className="tabular">{r.biz_key}</td>
                      <td className="tabular">{r.occurred_on || '—'}</td>
                      <td className="tabular">{fmtDateTime(r.updated_at)}</td>
                      <td style={{ maxWidth: 360, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 12, color: 'var(--text-muted)' }}>
                        {JSON.stringify(r.raw_json).slice(0, 120)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'settings' && (
        <div className="grid-2">
          <div className="card">
            <div className="card-header">
              <h3 className="card-title">
                <Settings size={16} color="var(--brand)" /> 地图引擎与显示配置
              </h3>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14, fontSize: 13 }}>
              <label className="setting-row">
                <span>启用行程与足迹地图渲染</span>
                <input
                  type="checkbox"
                  checked={mapForm.mapEnabled}
                  disabled={!isAdmin}
                  onChange={(e) => setMapForm({ ...mapForm, mapEnabled: e.target.checked })}
                />
              </label>

              <label className="setting-row setting-row-stack">
                <span>地图引擎（默认免 Key 高德公开瓦片）</span>
                <select
                  className="select"
                  value={mapForm.mapProvider}
                  disabled={!isAdmin}
                  onChange={(e) => setMapForm({ ...mapForm, mapProvider: e.target.value as 'tiles' | 'amap' })}
                >
                  <option value="tiles">Leaflet + 高德免 Key 瓦片（推荐）</option>
                  <option value="amap" disabled={!mapConfig.amapKeyConfigured}>
                    高德官方 JS API 2.0 {mapConfig.amapKeyConfigured ? '' : '（需配置 AMAP_KEY）'}
                  </option>
                </select>
              </label>

              <label className="setting-row">
                <span>启用行程详情轨迹动态回放</span>
                <input
                  type="checkbox"
                  checked={mapForm.replayEnabled}
                  disabled={!isAdmin}
                  onChange={(e) => setMapForm({ ...mapForm, replayEnabled: e.target.checked })}
                />
              </label>

              {isAdmin && (
                <div>
                  <button type="button" className="btn btn-primary" onClick={handleSaveSettings}>
                    保存地图配置
                  </button>
                </div>
              )}
            </div>
          </div>

          <div className="card">
            <div className="card-header">
              <h3 className="card-title">家充峰谷电价与费用估算配置</h3>
              <select
                className="select"
                value={tariffAccountId}
                onChange={(e) => setTariffAccountId(e.target.value)}
              >
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.displayName}
                  </option>
                ))}
              </select>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12, fontSize: 13 }}>
              <label className="setting-row setting-row-stack">
                <span>家充计费模式</span>
                <select
                  className="select"
                  disabled={!isAdmin}
                  value={tariff.mode}
                  onChange={(e) => setTariff({ ...tariff, mode: e.target.value as 'fixed' | 'tou' })}
                >
                  <option value="tou">峰谷分时电价（按充电时段自动切片计算）</option>
                  <option value="fixed">固定单价</option>
                </select>
              </label>

              <div className="grid-2">
                <div>
                  <label style={{ display: 'block', fontSize: 12, color: 'var(--text-muted)', marginBottom: 4 }}>
                    家充平段/固定单价（元/kWh）
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    className="input"
                    style={{ width: '100%' }}
                    disabled={!isAdmin}
                    value={tariff.fixedPrice}
                    onChange={(e) => setTariff({ ...tariff, fixedPrice: Number(e.target.value) })}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: 12, color: 'var(--text-muted)', marginBottom: 4 }}>
                    外部快充估算单价（元/kWh）
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    className="input"
                    style={{ width: '100%' }}
                    disabled={!isAdmin}
                    value={tariff.dcFixedPrice}
                    onChange={(e) => setTariff({ ...tariff, dcFixedPrice: Number(e.target.value) })}
                  />
                </div>
              </div>

              {tariff.mode === 'tou' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>分时电价规则（24 小时制）</div>
                  <div className="tou-rule-grid" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                    <span>时段名称</span>
                    <span>起(时)</span>
                    <span>止(时)</span>
                    <span>元/度</span>
                  </div>
                  {tariff.touRules.map((rule, idx) => (
                    <div key={idx} className="tou-rule-grid">
                      <input
                        className="input"
                        disabled={!isAdmin}
                        value={rule.label}
                        onChange={(e) => {
                          const next = [...tariff.touRules];
                          next[idx] = { ...rule, label: e.target.value };
                          setTariff({ ...tariff, touRules: next });
                        }}
                      />
                      <input
                        type="number"
                        min={0}
                        max={23}
                        className="input"
                        disabled={!isAdmin}
                        value={rule.startHour}
                        onChange={(e) => {
                          const next = [...tariff.touRules];
                          next[idx] = { ...rule, startHour: Number(e.target.value) };
                          setTariff({ ...tariff, touRules: next });
                        }}
                      />
                      <input
                        type="number"
                        min={0}
                        max={24}
                        className="input"
                        disabled={!isAdmin}
                        value={rule.endHour}
                        onChange={(e) => {
                          const next = [...tariff.touRules];
                          next[idx] = { ...rule, endHour: Number(e.target.value) };
                          setTariff({ ...tariff, touRules: next });
                        }}
                      />
                      <input
                        type="number"
                        step="0.01"
                        className="input"
                        disabled={!isAdmin}
                        value={rule.price}
                        onChange={(e) => {
                          const next = [...tariff.touRules];
                          next[idx] = { ...rule, price: Number(e.target.value) };
                          setTariff({ ...tariff, touRules: next });
                        }}
                      />
                    </div>
                  ))}
                </div>
              )}

              {isAdmin && (
                <div>
                  <button type="button" className="btn btn-primary" onClick={handleSaveTariff}>
                    保存电价方案
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      <QrBindModal
        open={qrModalOpen}
        rebindAccount={rebindTarget}
        deviceOnlyAccount={deviceOnlyTarget}
        onClose={() => {
          setQrModalOpen(false);
          setDeviceOnlyTarget(null);
          setRebindTarget(null);
        }}
        onSuccess={() => void refreshAll()}
      />
    </>
  );
}
