import { useEffect, useRef, useState } from 'react';
import { QrCode, RefreshCw, Smartphone, CheckCircle2, X } from 'lucide-react';
import { apiRequest } from '../api/client';
import { useApp } from '../context/AppContext';

export interface XiaomiDeviceOption {
  deviceId: string;
  modelName: string;
  deviceName: string;
  isBrowser: boolean;
}

interface QrBindModalProps {
  open: boolean;
  rebindAccount?: { id: string; displayName: string; deviceId?: string | null } | null;
  deviceOnlyAccount?: { id: string; displayName: string; deviceId?: string | null } | null;
  onClose: () => void;
  onSuccess: () => void;
}

export function QrBindModal({
  open,
  rebindAccount,
  deviceOnlyAccount,
  onClose,
  onSuccess,
}: QrBindModalProps) {
  const { toast } = useApp();
  const [step, setStep] = useState<'qr' | 'device'>('qr');
  const [displayName, setDisplayName] = useState('');
  const [deviceId, setDeviceId] = useState('');
  const [qrUrl, setQrUrl] = useState('');
  const [sessionId, setSessionId] = useState('');
  const [statusText, setStatusText] = useState('');
  const [loading, setLoading] = useState(false);

  // Step 2: 设备选择状态
  const [boundAccountId, setBoundAccountId] = useState('');
  const [devices, setDevices] = useState<XiaomiDeviceOption[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState('');
  const [manualDeviceId, setManualDeviceId] = useState('');
  const [showBrowsers, setShowBrowsers] = useState(false);
  const [loadingDevices, setLoadingDevices] = useState(false);
  const [submittingDevice, setSubmittingDevice] = useState(false);

  const cancelledRef = useRef(false);

  useEffect(() => {
    if (!open) {
      cancelledRef.current = true;
      return;
    }
    cancelledRef.current = false;
    setQrUrl('');
    setSessionId('');
    setStatusText('');
    setShowBrowsers(false);
    setManualDeviceId('');

    if (deviceOnlyAccount) {
      setStep('device');
      setBoundAccountId(deviceOnlyAccount.id);
      setDisplayName(deviceOnlyAccount.displayName);
      setSelectedDeviceId(deviceOnlyAccount.deviceId || '');
      setDevices([]);
      setLoadingDevices(true);
      apiRequest<{ currentDeviceId: string; devices: XiaomiDeviceOption[] }>(
        `/api/accounts/${deviceOnlyAccount.id}/devices`
      )
        .then((res) => {
          const list = res.devices || [];
          setDevices(list);
          const firstPhone = list.find((d) => !d.isBrowser);
          const matched = list.find((d) => d.deviceId === res.currentDeviceId);
          setSelectedDeviceId(matched?.deviceId || firstPhone?.deviceId || res.currentDeviceId || '');
        })
        .catch((err) => {
          toast(err instanceof Error ? err.message : '拉取设备列表失败，可尝试重新扫码或手动输入 deviceId', 'error');
        })
        .finally(() => setLoadingDevices(false));
    } else {
      setStep('qr');
      setBoundAccountId(rebindAccount?.id || '');
      setDisplayName(rebindAccount?.displayName || '');
      setDeviceId(rebindAccount?.deviceId && !rebindAccount.deviceId.startsWith('an_') ? rebindAccount.deviceId : '');
      setDevices([]);
      setSelectedDeviceId('');
    }
  }, [open, rebindAccount, deviceOnlyAccount, toast]);

  const startPoll = async (sid: string) => {
    setStatusText('请使用小米汽车 App 扫描二维码并确认登录...');
    for (let attempt = 0; attempt < 15; attempt++) {
      if (cancelledRef.current) return;
      try {
        const res = await apiRequest<{
          scanned: boolean;
          accountId?: string;
          xiaomiUid?: string;
          needsDeviceSelection?: boolean;
          devices?: XiaomiDeviceOption[];
        }>('/api/accounts/qr-poll', {
          method: 'POST',
          body: JSON.stringify({ sessionId: sid }),
        });
        if (res.scanned) {
          if (res.needsDeviceSelection && res.accountId && res.devices && res.devices.length > 0) {
            setBoundAccountId(res.accountId);
            setDevices(res.devices);
            const firstPhone = res.devices.find((d) => !d.isBrowser);
            setSelectedDeviceId(firstPhone?.deviceId || res.devices[0]?.deviceId || '');
            setStep('device');
            toast('扫码成功！请选择当前登录小米汽车 App 的手机设备', 'success');
            onSuccess();
            return;
          }
          toast('小米账号扫码绑定成功，已自动启动后台数据同步', 'success');
          onSuccess();
          onClose();
          return;
        }
      } catch (err) {
        if (cancelledRef.current) return;
        setStatusText(err instanceof Error ? err.message : '二维码已过期，请重新生成');
        return;
      }
    }
    setStatusText('等待超时，请点击重新生成二维码');
  };

  const generateQr = async () => {
    setLoading(true);
    setStatusText('');
    try {
      const res = await apiRequest<{
        sessionId: string;
        qr: string;
        deviceId: string;
      }>('/api/accounts/qr-init', {
        method: 'POST',
        body: JSON.stringify({
          displayName: displayName.trim() || '我的小米账号',
          deviceId: deviceId.trim() || undefined,
          rebindAccountId: rebindAccount?.id,
        }),
      });
      setSessionId(res.sessionId);
      setQrUrl(res.qr);
      void startPoll(res.sessionId);
    } catch (err) {
      toast(err instanceof Error ? err.message : '生成二维码失败', 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleConfirmDevice = async () => {
    const finalDeviceId = manualDeviceId.trim() || selectedDeviceId.trim();
    if (!finalDeviceId || !boundAccountId) {
      toast('请先选择一个手机设备或手动填写 deviceId', 'error');
      return;
    }
    setSubmittingDevice(true);
    try {
      const res = await apiRequest<{ message?: string }>(`/api/accounts/${boundAccountId}/select-device`, {
        method: 'POST',
        body: JSON.stringify({ deviceId: finalDeviceId }),
      });
      toast(res.message || '设备已绑定，正在同步数据', 'success');
      onSuccess();
      onClose();
    } catch (err) {
      toast(err instanceof Error ? err.message : '绑定设备失败，请尝试重新扫码', 'error');
    } finally {
      setSubmittingDevice(false);
    }
  };

  if (!open) return null;

  const visibleDevices = showBrowsers ? devices : devices.filter((d) => !d.isBrowser);
  const browserCount = devices.filter((d) => d.isBrowser).length;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" style={{ width: 'min(560px, 100%)' }} onClick={(e) => e.stopPropagation()}>
        <div className="card-header">
          <h3 className="card-title">
            {step === 'device' ? (
              <>
                <Smartphone size={18} color="var(--brand)" />
                选择登录设备 · {displayName || '小米账号'}
              </>
            ) : (
              <>
                <QrCode size={18} color="var(--brand)" />
                {rebindAccount ? `重新扫码续期 · ${rebindAccount.displayName}` : '扫码绑定新小米账号'}
              </>
            )}
          </h3>
          <button type="button" className="icon-btn" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        {step === 'qr' ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {!rebindAccount && (
              <div>
                <label style={{ display: 'block', fontSize: 12, color: 'var(--text-muted)', marginBottom: 6 }}>
                  账号备注名称（便于多账号切换识别）
                </label>
                <input
                  className="input"
                  style={{ width: '100%' }}
                  placeholder="例如：我的主号 / 家人 YU7 账号"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                />
              </div>
            )}

            <div>
              <label style={{ display: 'block', fontSize: 12, color: 'var(--text-muted)', marginBottom: 6 }}>
                自定义 Device ID（可选；小米手机建议留空，扫码后直接从设备列表一键选择；iPhone 可填抓包 deviceId）
              </label>
              <input
                className="input"
                style={{ width: '100%' }}
                placeholder="小米手机留空即可，扫码后自动列出你的手机设备"
                value={deviceId}
                onChange={(e) => setDeviceId(e.target.value)}
              />
            </div>

            {qrUrl ? (
              <div style={{ textAlign: 'center', padding: '12px 0' }}>
                <img
                  src={qrUrl}
                  alt="小米账号登录二维码"
                  style={{
                    width: 'min(220px, 65vw)',
                    height: 'auto',
                    aspectRatio: '1 / 1',
                    borderRadius: 14,
                    border: '1px solid var(--border)',
                    background: '#fff',
                    padding: 8,
                  }}
                />
                <p style={{ fontSize: 13, color: 'var(--text-secondary)', marginTop: 12 }}>{statusText}</p>
                <button type="button" className="btn btn-sm" onClick={generateQr} disabled={loading}>
                  <RefreshCw size={14} /> 刷新二维码
                </button>
              </div>
            ) : (
              <div style={{ display: 'flex', justifyContent: 'flex-end', flexWrap: 'wrap', gap: 10, marginTop: 6 }}>
                <button type="button" className="btn" onClick={onClose}>
                  取消
                </button>
                <button type="button" className="btn btn-primary" onClick={generateQr} disabled={loading}>
                  <QrCode size={15} />
                  {loading ? '正在生成...' : '生成登录二维码'}
                </button>
              </div>
            )}

            {sessionId && (
              <p style={{ fontSize: 11, color: 'var(--text-muted)', margin: 0 }}>
                安全说明：小米凭据（passToken / serviceToken）经 AES-256-GCM 加密后仅保存在你的本地 PostgreSQL 数据库中。
              </p>
            )}
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div
              style={{
                padding: '10px 12px',
                borderRadius: 10,
                background: 'var(--brand-soft)',
                fontSize: 12,
                color: 'var(--text-primary)',
                lineHeight: 1.6,
              }}
            >
              <b>为什么要选择手机设备？</b>小米车联接口采用单设备会话校验，选择<b>你当前登录小米汽车 App 的同一台手机</b>后，系统会复用该设备 ID 刷新 <code>serviceToken</code>，既避免 <code>code=1003</code> 登录冲突，也不会把手机端顶下线。
            </div>

            {loadingDevices ? (
              <div style={{ padding: 24, textAlign: 'center', fontSize: 13, color: 'var(--text-muted)' }}>
                正在从小米账号拉取已登录设备列表...
              </div>
            ) : visibleDevices.length > 0 ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 260, overflowY: 'auto' }}>
                {visibleDevices.map((d) => {
                  const isSel = !manualDeviceId.trim() && selectedDeviceId === d.deviceId;
                  return (
                    <button
                      key={d.deviceId}
                      type="button"
                      onClick={() => {
                        setManualDeviceId('');
                        setSelectedDeviceId(d.deviceId);
                      }}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 10,
                        padding: '11px 14px',
                        borderRadius: 12,
                        border: isSel ? '1.5px solid var(--brand)' : '1px solid var(--border)',
                        background: isSel ? 'var(--brand-soft)' : 'var(--bg-subtle)',
                        color: 'var(--text-primary)',
                        cursor: 'pointer',
                        textAlign: 'left',
                      }}
                    >
                      <div>
                        <div style={{ fontSize: 14, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 6 }}>
                          <Smartphone size={14} color={isSel ? 'var(--brand)' : 'var(--text-muted)'} />
                          {d.modelName}
                          {d.isBrowser && <span className="badge badge-gray">浏览器</span>}
                        </div>
                        <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 3 }}>
                          deviceId: <code>{d.deviceId.slice(0, 12)}...</code>
                        </div>
                      </div>
                      {isSel && <CheckCircle2 size={18} color="var(--brand)" />}
                    </button>
                  );
                })}
              </div>
            ) : (
              <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                未找到实体手机设备，请在下方手动输入通过抓包获取的 <code>deviceId</code>（iPhone / 非小米安卓）。
              </div>
            )}

            {browserCount > 0 && (
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--text-muted)', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={showBrowsers}
                  onChange={(e) => setShowBrowsers(e.target.checked)}
                />
                同时显示 {browserCount} 个浏览器会话记录
              </label>
            )}

            <div>
              <label style={{ display: 'block', fontSize: 12, color: 'var(--text-muted)', marginBottom: 6 }}>
                或手动填写 deviceId（iPhone / 非小米安卓专用，留空则使用上方选中设备）
              </label>
              <input
                className="input"
                style={{ width: '100%' }}
                placeholder="例如：抓包获取的 iPhone / 安卓 deviceId"
                value={manualDeviceId}
                onChange={(e) => setManualDeviceId(e.target.value)}
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 4 }}>
              <button type="button" className="btn" onClick={onClose}>
                取消
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={handleConfirmDevice}
                disabled={submittingDevice || (!selectedDeviceId && !manualDeviceId.trim())}
              >
                {submittingDevice ? '正在绑定并刷新 Token...' : '确认设备并立即同步'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
