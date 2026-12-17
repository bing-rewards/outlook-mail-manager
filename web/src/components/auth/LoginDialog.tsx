import { useState } from 'react';
import { authApi } from '../../lib/api';

interface Props {
  onSuccess: () => void;
}

type Step = 'password' | 'totp';

const inputClass = 'w-full px-3 py-2.5 rounded-lg border border-zinc-300 dark:border-zinc-600 bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 placeholder:text-zinc-400';

/** 首次访问：创建唯一的管理员账号 */
export function SetupWizard({ onSuccess }: Props) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSetup = async () => {
    if (!username.trim() || !password) return;
    if (password !== confirm) {
      setError('两次输入的密码不一致');
      return;
    }
    if (password.length < 8) {
      setError('密码至少 8 位');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const res = await authApi.setup(username.trim(), password);
      localStorage.setItem('auth_token', res.token);
      onSuccess();
    } catch (e: any) {
      setError(e.message || '创建失败');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 backdrop-blur-sm">
      <div className="bg-white dark:bg-zinc-900 rounded-xl shadow-2xl w-full max-w-md mx-4 p-6">
        <div className="text-center mb-6">
          <div className="w-12 h-12 mx-auto mb-3 rounded-full bg-blue-100 dark:bg-blue-900/30 flex items-center justify-center">
            <svg className="w-6 h-6 text-blue-600 dark:text-blue-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
            </svg>
          </div>
          <h2 className="text-lg font-semibold text-zinc-900 dark:text-zinc-100">初始化系统</h2>
          <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-1">
            首次使用，请创建管理员账号
          </p>
        </div>

        <div className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-zinc-700 dark:text-zinc-300 mb-1">用户名</label>
            <input
              className={inputClass}
              value={username}
              onChange={e => { setUsername(e.target.value); setError(''); }}
              placeholder="3-32 位字母、数字、下划线"
              autoFocus
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-zinc-700 dark:text-zinc-300 mb-1">密码</label>
            <input
              type="password"
              className={inputClass}
              value={password}
              onChange={e => { setPassword(e.target.value); setError(''); }}
              placeholder="至少 8 位"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-zinc-700 dark:text-zinc-300 mb-1">确认密码</label>
            <input
              type="password"
              className={inputClass}
              value={confirm}
              onChange={e => { setConfirm(e.target.value); setError(''); }}
              onKeyDown={e => { if (e.key === 'Enter') handleSetup(); }}
              placeholder="再次输入密码"
            />
          </div>
          {error && <p className="text-red-500 text-xs">{error}</p>}
          <button
            onClick={handleSetup}
            disabled={loading || !username.trim() || !password}
            className="w-full py-2.5 text-sm rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors font-medium"
          >
            {loading ? '创建中...' : '创建管理员账号'}
          </button>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 text-center">
            创建后需立即绑定两步验证（2FA），以保护邮箱凭据安全
          </p>
        </div>
      </div>
    </div>
  );
}

/** 登录：用户名 + 密码 →（已启用 2FA）→ TOTP 或恢复码 */
export function LoginDialog({ onSuccess }: Props) {
  const [step, setStep] = useState<Step>('password');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [pendingToken, setPendingToken] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleLogin = async () => {
    if (!username.trim() || !password) return;
    setLoading(true);
    setError('');
    try {
      const res = await authApi.login(username.trim(), password);
      if (res.needTotp && res.pendingToken) {
        setPendingToken(res.pendingToken);
        setStep('totp');
        setPassword('');
        return;
      }
      if (res.token) {
        localStorage.setItem('auth_token', res.token);
        onSuccess();
      }
    } catch (e: any) {
      setError(e.message || '登录失败');
    } finally {
      setLoading(false);
    }
  };

  const handleTotp = async () => {
    if (!code.trim()) return;
    setLoading(true);
    setError('');
    try {
      const res = await authApi.verifyTotp(pendingToken, code.trim());
      if (res.token) {
        localStorage.setItem('auth_token', res.token);
        onSuccess();
      }
    } catch (e: any) {
      setError(e.message || '验证失败');
    } finally {
      setLoading(false);
    }
  };

  if (step === 'totp') {
    return (
      <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 backdrop-blur-sm">
        <div className="bg-white dark:bg-zinc-900 rounded-xl shadow-2xl w-full max-w-sm mx-4 p-6">
          <div className="text-center mb-6">
            <div className="w-12 h-12 mx-auto mb-3 rounded-full bg-blue-100 dark:bg-blue-900/30 flex items-center justify-center">
              <svg className="w-6 h-6 text-blue-600 dark:text-blue-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 18h.01M8 21h8a2 2 0 002-2V5a2 2 0 00-2-2H8a2 2 0 00-2 2v14a2 2 0 002 2z" />
              </svg>
            </div>
            <h2 className="text-lg font-semibold text-zinc-900 dark:text-zinc-100">两步验证</h2>
            <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-1">
              输入验证器上的 6 位验证码
            </p>
          </div>
          <div className="space-y-4">
            <input
              type="text"
              inputMode="numeric"
              maxLength={12}
              value={code}
              onChange={e => { setCode(e.target.value); setError(''); }}
              onKeyDown={e => { if (e.key === 'Enter') handleTotp(); }}
              className={`${inputClass} text-center text-lg tracking-widest font-mono`}
              placeholder="000000"
              autoFocus
            />
            {error && <p className="text-red-500 text-xs text-center">{error}</p>}
            <button
              onClick={handleTotp}
              disabled={loading || !code.trim()}
              className="w-full py-2.5 text-sm rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors font-medium"
            >
              {loading ? '验证中...' : '验证并登录'}
            </button>
            <div className="flex items-center justify-between text-xs">
              <button
                onClick={() => { setStep('password'); setCode(''); setError(''); }}
                className="text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-300"
              >
                ← 返回
              </button>
              <span className="text-zinc-400">验证器丢失可用恢复码</span>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 backdrop-blur-sm">
      <div className="bg-white dark:bg-zinc-900 rounded-xl shadow-2xl w-full max-w-sm mx-4 p-6">
        <div className="text-center mb-6">
          <div className="w-12 h-12 mx-auto mb-3 rounded-full bg-blue-100 dark:bg-blue-900/30 flex items-center justify-center">
            <svg className="w-6 h-6 text-blue-600 dark:text-blue-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
            </svg>
          </div>
          <h2 className="text-lg font-semibold text-zinc-900 dark:text-zinc-100">登录</h2>
          <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-1">Outlook 邮箱管理器</p>
        </div>
        <div className="space-y-4">
          <div>
            <input
              className={inputClass}
              value={username}
              onChange={e => { setUsername(e.target.value); setError(''); }}
              placeholder="用户名"
              autoFocus
            />
          </div>
          <div>
            <input
              type="password"
              className={inputClass}
              value={password}
              onChange={e => { setPassword(e.target.value); setError(''); }}
              onKeyDown={e => { if (e.key === 'Enter') handleLogin(); }}
              placeholder="密码"
            />
          </div>
          {error && <p className="text-red-500 text-xs">{error}</p>}
          <button
            onClick={handleLogin}
            disabled={loading || !username.trim() || !password}
            className="w-full py-2.5 text-sm rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors font-medium"
          >
            {loading ? '登录中...' : '登录'}
          </button>
        </div>
      </div>
    </div>
  );
}
