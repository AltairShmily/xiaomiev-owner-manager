import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  apiRequest,
  buildVehicleQuery,
  type AppMapConfig,
  type UserInfo,
  type XiaomiAccountItem,
} from '../api/client';

export type NavPage =
  | 'console'
  | 'trips'
  | 'footprint'
  | 'charging'
  | 'efficiency'
  | 'status'
  | 'accounts';

interface ToastMsg {
  id: number;
  text: string;
  tone: 'info' | 'success' | 'error';
}

interface AppContextValue {
  loadingAuth: boolean;
  user: UserInfo | null;
  hasDemoData: boolean;
  theme: 'light' | 'dark';
  toggleTheme: () => void;
  page: NavPage;
  setPage: (p: NavPage) => void;
  accounts: XiaomiAccountItem[];
  activeAccountId: string;
  activeVid: string;
  selectVehicle: (accountId: string, vid: string) => void;
  views: any | null;
  loadingViews: boolean;
  mapConfig: AppMapConfig;
  refreshAll: () => Promise<void>;
  refreshViews: () => Promise<void>;
  triggerSync: (accountId?: string) => Promise<void>;
  login: (username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  toast: (text: string, tone?: 'info' | 'success' | 'error') => void;
  pendingTripId: string;
  jumpToTrip: (tripId: string) => void;
  clearPendingTrip: () => void;
}

const AppContext = createContext<AppContextValue | null>(null);

const DEFAULT_MAP_CFG: AppMapConfig = {
  mapEnabled: true,
  mapProvider: 'tiles',
  replayEnabled: false,
  amapKeyConfigured: false,
  amapKey: '',
  amapSecurityCode: '',
};

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [loadingAuth, setLoadingAuth] = useState(true);
  const [user, setUser] = useState<UserInfo | null>(null);
  const [hasDemoData, setHasDemoData] = useState(false);
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    const saved = localStorage.getItem('xev_theme');
    return saved === 'dark' ? 'dark' : 'light';
  });
  const [page, setPage] = useState<NavPage>('console');
  const [accounts, setAccounts] = useState<XiaomiAccountItem[]>([]);
  const [activeAccountId, setActiveAccountId] = useState<string>(
    () => localStorage.getItem('xev_active_account') || ''
  );
  const [activeVid, setActiveVid] = useState<string>(
    () => localStorage.getItem('xev_active_vid') || ''
  );
  const [views, setViews] = useState<any | null>(null);
  const [loadingViews, setLoadingViews] = useState(false);
  const [mapConfig, setMapConfig] = useState<AppMapConfig>(DEFAULT_MAP_CFG);
  const [toasts, setToasts] = useState<ToastMsg[]>([]);
  const [pendingTripId, setPendingTripId] = useState('');

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('xev_theme', theme);
  }, [theme]);

  const toast = useCallback((text: string, tone: 'info' | 'success' | 'error' = 'info') => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev, { id, text, tone }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((x) => x.id !== id));
    }, 3200);
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme((t) => (t === 'light' ? 'dark' : 'light'));
  }, []);

  const selectVehicle = useCallback((accountId: string, vid: string) => {
    setActiveAccountId(accountId);
    setActiveVid(vid);
    localStorage.setItem('xev_active_account', accountId);
    localStorage.setItem('xev_active_vid', vid);
  }, []);

  const fetchViewsFor = useCallback(async (acctId: string, vid: string) => {
    if (!acctId) {
      setViews(null);
      return;
    }
    setLoadingViews(true);
    try {
      const qs = buildVehicleQuery(acctId, vid);
      const v = await apiRequest(`/api/views?${qs}`);
      setViews(v);
    } catch (err) {
      toast(err instanceof Error ? err.message : '加载车辆数据失败', 'error');
    } finally {
      setLoadingViews(false);
    }
  }, [toast]);

  const refreshAll = useCallback(async () => {
    try {
      const [acctRes, cfgRes] = await Promise.all([
        apiRequest<{ accounts: XiaomiAccountItem[] }>('/api/accounts'),
        apiRequest<AppMapConfig>('/api/config'),
      ]);
      const list = acctRes.accounts || [];
      setAccounts(list);
      setMapConfig(cfgRes);

      if (list.length === 0) {
        setActiveAccountId('');
        setActiveVid('');
        setViews(null);
        return;
      }

      const savedAcct = localStorage.getItem('xev_active_account') || '';
      const savedVid = localStorage.getItem('xev_active_vid') || '';
      const matchedAcct = list.find((a) => a.id === savedAcct) || list[0];
      const matchedVeh =
        matchedAcct.vehicles.find((v) => v.vid === savedVid) || matchedAcct.vehicles[0];
      const nextAcctId = matchedAcct.id;
      const nextVid = matchedVeh?.vid || '';

      setActiveAccountId(nextAcctId);
      setActiveVid(nextVid);
      localStorage.setItem('xev_active_account', nextAcctId);
      localStorage.setItem('xev_active_vid', nextVid);
      await fetchViewsFor(nextAcctId, nextVid);
    } catch (err) {
      toast(err instanceof Error ? err.message : '加载账号列表失败', 'error');
    }
  }, [fetchViewsFor, toast]);

  const refreshViews = useCallback(async () => {
    if (!activeAccountId) return;
    await fetchViewsFor(activeAccountId, activeVid);
  }, [activeAccountId, activeVid, fetchViewsFor]);

  useEffect(() => {
    (async () => {
      try {
        const me = await apiRequest<{
          authenticated: boolean;
          user: UserInfo | null;
          hasDemoData: boolean;
        }>('/api/auth/me');
        setHasDemoData(!!me.hasDemoData);
        if (me.authenticated && me.user) {
          setUser(me.user);
        }
      } catch {
        // ignore
      } finally {
        setLoadingAuth(false);
      }
    })();
  }, []);

  useEffect(() => {
    if (user) {
      void refreshAll();
    } else {
      setAccounts([]);
      setViews(null);
    }
  }, [user, refreshAll]);

  useEffect(() => {
    if (user && activeAccountId) {
      void fetchViewsFor(activeAccountId, activeVid);
    }
  }, [user, activeAccountId, activeVid, fetchViewsFor]);

  const login = useCallback(async (username: string, password: string) => {
    const res = await apiRequest<{ ok: boolean; user: UserInfo }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    });
    setUser(res.user);
  }, []);

  const logout = useCallback(async () => {
    await apiRequest('/api/auth/logout', { method: 'POST' });
    setUser(null);
    setPage('console');
  }, []);

  const triggerSync = useCallback(
    async (targetAccountId?: string) => {
      const id = targetAccountId || activeAccountId;
      if (!id) {
        toast('请先绑定或选择一个小米账号', 'error');
        return;
      }
      try {
        const res = await apiRequest<{ message?: string }>(`/api/accounts/${id}/sync`, {
          method: 'POST',
        });
        toast(res.message || '已触发同步', 'success');
        await refreshAll();
      } catch (err) {
        toast(err instanceof Error ? err.message : '同步触发失败', 'error');
      }
    },
    [activeAccountId, refreshAll, toast]
  );

  const jumpToTrip = useCallback((tripId: string) => {
    setPendingTripId(tripId);
    setPage('trips');
  }, []);

  const clearPendingTrip = useCallback(() => setPendingTripId(''), []);

  return (
    <AppContext.Provider
      value={{
        loadingAuth,
        user,
        hasDemoData,
        theme,
        toggleTheme,
        page,
        setPage,
        accounts,
        activeAccountId,
        activeVid,
        selectVehicle,
        views,
        loadingViews,
        mapConfig,
        refreshAll,
        refreshViews,
        triggerSync,
        login,
        logout,
        toast,
        pendingTripId,
        jumpToTrip,
        clearPendingTrip,
      }}
    >
      {children}
      <div className="toast-container">
        {toasts.map((t) => (
          <div key={t.id} className={`toast-item ${t.tone}`}>
            {t.text}
          </div>
        ))}
      </div>
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
