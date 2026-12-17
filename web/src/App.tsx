import { useCallback, useEffect, useState } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { Toaster } from 'sonner';
import { AppLayout } from './components/layout/AppLayout';
import Dashboard from './pages/Dashboard';
import Accounts from './pages/Accounts';
import ProxySettings from './pages/ProxySettings';
import SecuritySettings from './pages/SecuritySettings';
import { LoginDialog, SetupWizard } from './components/auth/LoginDialog';
import { authApi } from './lib/api';
import type { AdminUser } from './types';

type AuthState = 'checking' | 'setup' | 'login' | 'ready';

export default function App() {
  const [authState, setAuthState] = useState<AuthState>('checking');
  const [user, setUser] = useState<AdminUser | null>(null);

  const loadUser = useCallback(() => {
    authApi.me()
      .then(data => setUser(data.user))
      .catch(() => setUser(null));
  }, []);

  const checkAuth = useCallback(async () => {
    try {
      const status = await authApi.status();
      if (!status.initialized) {
        setUser(null);
        setAuthState('setup');
      } else if (status.authenticated) {
        setAuthState('ready');
      } else {
        setUser(null);
        setAuthState('login');
      }
    } catch {
      // 后端不可达或返回异常时，退回登录页由用户自行重试
      setUser(null);
      setAuthState('login');
    }
  }, []);

  useEffect(() => { checkAuth(); }, [checkAuth]);

  // 任意接口返回 401 时（会话被踢、令牌过期），立刻退回登录页
  useEffect(() => {
    const onAuthRequired = () => {
      setUser(null);
      setAuthState('login');
    };
    window.addEventListener('auth-required', onAuthRequired);
    return () => window.removeEventListener('auth-required', onAuthRequired);
  }, []);

  useEffect(() => {
    if (authState === 'ready') loadUser();
  }, [authState, loadUser]);

  const handleLogout = async () => {
    try {
      await authApi.logout();
    } catch {
      // 令牌本就失效时忽略
    }
    localStorage.removeItem('auth_token');
    setUser(null);
    setAuthState('login');
  };

  if (authState === 'checking') {
    return (
      <div className="flex h-screen items-center justify-center bg-background">
        <div className="flex items-center gap-3 text-sm text-muted-foreground">
          <span className="h-4 w-4 animate-spin rounded-full border-2 border-primary border-t-transparent" />
          正在检查登录状态...
        </div>
      </div>
    );
  }

  if (authState === 'setup') {
    return (
      <>
        <Toaster position="top-right" richColors closeButton />
        <SetupWizard onSuccess={() => setAuthState('ready')} />
      </>
    );
  }

  if (authState === 'login') {
    return (
      <>
        <Toaster position="top-right" richColors closeButton />
        <LoginDialog onSuccess={() => setAuthState('ready')} />
      </>
    );
  }

  return (
    <BrowserRouter>
      <Toaster position="top-right" richColors closeButton />
      <Routes>
        <Route element={<AppLayout user={user} onLogout={handleLogout} />}>
          <Route path="/dashboard" element={<Dashboard />} />
          <Route path="/accounts" element={<Accounts />} />
          <Route path="/proxy" element={<ProxySettings />} />
          <Route path="/security" element={<SecuritySettings onUserChanged={loadUser} />} />
          <Route path="/" element={<Navigate to="/dashboard" replace />} />
          <Route path="*" element={<Navigate to="/dashboard" replace />} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
}
