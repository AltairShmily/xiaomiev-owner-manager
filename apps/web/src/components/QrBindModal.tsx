import { useEffect, useRef, useState } from 'react';
import { QrCode, RefreshCw, X } from 'lucide-react';
import { apiRequest } from '../api/client';
import { useApp } from '../context/AppContext';

interface QrBindModalProps {
  open: boolean;
  rebindAccount?: { id: string; displayName: string; deviceId?: string | null } | null;
  onClose: () => void;
  onSuccess: () => void;
}

export function QrBindModal({ open, rebindAccount, onClose, onSuccess }: QrBindModalProps) {
  const { toast } = useApp();
  const [displayName, setDisplayName] = useState('');
  const [deviceId, setDeviceId] = useState('');
  const [qrUrl, setQrUrl] = useState('');
  const [sessionId, setSessionId] = useState('');
  const [statusText, setStatusText] = useState('');
  const [loading, setLoading] = useState(false);
  const cancelledRef = useRef(false);

  useEffect(() => {
    if (open) {
      setDisplayName(rebindAccount?.displayName || '');
      setDeviceId(rebindAccount?.deviceId || '');
      setQrUrl('');
      setSessionId('');
      setStatusText('');
      cancelledRef.current = false;
    } else {
      cancelledRef.current = true;
    }
  }, [open, rebindAccount]);

  const startPoll = async (sid: string) => {
    setStatusText('请使用小米汽车 App 扫描二维码并确认登录...');
    for (let attempt = 0; attempt < 15; attempt++) {
      if (cancelledRef.current) return;
      try {
        const res = await apiRequest<{ scanned: boolean; xiaomiUid?: string }>('/api/accounts/qr-poll', {
          method: 'POST',
          body: JSON.stringify({ sessionId: sid }),
        });
        if (res.scanned) {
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
      setDeviceId(res.deviceId);
      void startPoll(res.sessionId);
    } catch (err) {
      toast(err instanceof Error ? err.message : '生成二维码失败', 'error');
    } finally {
      setLoading(false);
    }
  };

  if (!open) return null;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="card-header">
          <h3 className="card-title">
            <QrCode size={18} color="var(--brand)" />
            {rebindAccount ? `重新扫码续期 · ${rebindAccount.displayName}` : '扫码绑定新小米账号'}
          </h3>
          <button type="button" className="icon-btn" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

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
              自定义 Device ID（可选；小米手机留空自动生成，iPhone / 非小米安卓可填入抓包 deviceId）
            </label>
            <input
              className="input"
              style={{ width: '100%' }}
              placeholder="留空自动生成 an_xxxxxxxx"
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
                  width: 220,
                  height: 220,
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
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 6 }}>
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
              安全说明：小米凭据（passToken / serviceToken）经 AES-256-GCM 加密后仅保存在你的本地 PostgreSQL 数据库中，不会上传任何第三方服务器。
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
