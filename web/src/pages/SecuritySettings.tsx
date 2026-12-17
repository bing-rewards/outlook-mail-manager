import { useEffect, useState, useCallback } from 'react';
import { toast } from 'sonner';
import { authApi, notificationApi } from '../lib/api';
import type { AdminUser, SessionInfo, NotificationSettings } from '../types';

const fieldClass = 'rounded-md border border-zinc-300 bg-transparent px-3 py-2 dark:border-zinc-700 text-sm';
const btnClass = 'rounded-md bg-blue-600 px-4 py-2 text-sm text-white hover:bg-blue-700 disabled:opacity-50 transition-colors';
const btnGhost = 'rounded-md border border-zinc-300 dark:border-zinc-700 px-4 py-2 text-sm hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors';

function fmtTime(ms: number) {
  return new Date(ms).toLocaleString('zh-CN', { hour12: false });
}

function relativeTime(ms: number) {
  const diff = Date.now() - ms;
  if (diff < 60_000) return '刚刚';
  if (diff < 3600_000) return `${Math.floor(diff / 60_000)} 分钟前`;
  if (diff < 86400_000) return `${Math.floor(diff / 3600_000)} 小时前`;
  return `${Math.floor(diff / 86400_000)} 天前`;
}

/** 两步验证绑定 / 管理 */
function TwoFactorSection({ user, onChanged }: { user: AdminUser; onChanged: () => void }) {
  const [setup, setSetup] = useState<{ secret: string; qrCode: string } | null>(null);
  const [code, setCode] = useState('');
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [disablePassword, setDisablePassword] = useState('');
  const [showDisable, setShowDisable] = useState(false);

  const startSetup = async () => {
    setBusy(true);
    try {
      const data = await authApi.totpSetup();
      setSetup(data);
      setCode('');
    } catch (e: any) {
      toast.error(e.message || '生成二维码失败');
    } finally {
      setBusy(false);
    }
  };

  const confirmEnable = async () => {
    setBusy(true);
    try {
      const data = await authApi.totpEnable(code.trim());
      setRecoveryCodes(data.recoveryCodes);
      setSetup(null);
      setCode('');
      toast.success('两步验证已启用');
      onChanged();
    } catch (e: any) {
      toast.error(e.message || '验证码错误');
    } finally {
      setBusy(false);
    }
  };

  const handleDisable = async () => {
    if (!disablePassword) return;
    setBusy(true);
    try {
      await authApi.totpDisable(disablePassword);
      toast.success('两步验证已关闭');
      setShowDisable(false);
      setDisablePassword('');
      onChanged();
    } catch (e: any) {
      toast.error(e.message || '密码错误');
    } finally {
      setBusy(false);
    }
  };

  const copyCodes = () => {
    if (!recoveryCodes) return;
    navigator.clipboard.writeText(recoveryCodes.join('\n'));
    toast.success('恢复码已复制');
  };

  return (
    <section className="bg-white dark:bg-zinc-900 rounded-xl border border-zinc-200 dark:border-zinc-800 p-5 space-y-4">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">两步验证（2FA）</h2>
          <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-1">
            {user.totp_enabled
              ? '已启用 TOTP 验证器登录保护'
              : '尚未启用。强烈建议立即绑定，邮箱凭据一旦泄露后果严重。'}
          </p>
        </div>
        <span className={`shrink-0 px-2.5 py-1 rounded-full text-xs font-medium ${
          user.totp_enabled
            ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400'
            : 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400'
        }`}>
          {user.totp_enabled ? '已启用' : '未启用'}
        </span>
      </div>

      {!user.totp_enabled && !setup && (
        <button className={btnClass} disabled={busy} onClick={startSetup}>
          {busy ? '生成中...' : '开始绑定'}
        </button>
      )}

      {setup && (
        <div className="space-y-4 pt-3 border-t border-zinc-200 dark:border-zinc-800">
          <ol className="list-decimal list-inside space-y-2 text-sm text-zinc-600 dark:text-zinc-400">
            <li>用 Google / Microsoft Authenticator、1Password 等验证器扫描下方二维码</li>
            <li>输入验证器显示的 6 位数字完成绑定</li>
          </ol>
          <div className="flex flex-col sm:flex-row gap-4 items-start">
            <img src={setup.qrCode} alt="TOTP 二维码" className="w-48 h-48 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white" />
            <div className="space-y-3 flex-1 min-w-0">
              <div>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mb-1">扫码失败可手动输入密钥：</p>
                <code className="block px-2 py-1.5 rounded bg-zinc-100 dark:bg-zinc-800 text-xs font-mono break-all">
                  {setup.secret}
                </code>
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={code}
                  onChange={e => setCode(e.target.value)}
                  onKeyDown={e => { if (e.key === 'Enter') confirmEnable(); }}
                  placeholder="6 位验证码"
                  className={`${fieldClass} w-36 font-mono tracking-widest text-center`}
                />
                <button className={btnClass} disabled={busy || code.length < 6} onClick={confirmEnable}>
                  {busy ? '验证中...' : '确认绑定'}
                </button>
                <button className={btnGhost} onClick={() => setSetup(null)}>取消</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {recoveryCodes && (
        <div className="space-y-3 pt-3 border-t border-zinc-200 dark:border-zinc-800">
          <div className="rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 p-3">
            <p className="text-sm font-medium text-amber-800 dark:text-amber-300">
              备用恢复码（仅显示这一次）
            </p>
            <p className="text-xs text-amber-700 dark:text-amber-400 mt-1">
              验证器丢失时可用恢复码登录，每个码只能用一次。请离线保存，不要截图存在电脑上。
            </p>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {recoveryCodes.map(c => (
              <code key={c} className="px-2 py-1.5 rounded bg-zinc-100 dark:bg-zinc-800 text-xs font-mono text-center">
                {c}
              </code>
            ))}
          </div>
          <div className="flex gap-2">
            <button className={btnGhost} onClick={copyCodes}>复制全部</button>
            <button className={btnGhost} onClick={() => setRecoveryCodes(null)}>我已保存</button>
          </div>
        </div>
      )}

      {user.totp_enabled && !showDisable && (
        <button className="text-sm text-red-600 dark:text-red-400 hover:underline" onClick={() => setShowDisable(true)}>
          关闭两步验证
        </button>
      )}

      {showDisable && (
        <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-zinc-200 dark:border-zinc-800">
          <input
            type="password"
            value={disablePassword}
            onChange={e => setDisablePassword(e.target.value)}
            placeholder="输入当前密码确认"
            className={`${fieldClass} w-48`}
          />
          <button
            className="rounded-md bg-red-600 px-4 py-2 text-sm text-white hover:bg-red-700 disabled:opacity-50"
            disabled={busy || !disablePassword}
            onClick={handleDisable}
          >
            确认关闭
          </button>
          <button className={btnGhost} onClick={() => { setShowDisable(false); setDisablePassword(''); }}>取消</button>
        </div>
      )}
    </section>
  );
}

/** 登录设备（Cookie）管理 */
function SessionsSection() {
  const [sessions, setSessions] = useState<SessionInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    setLoading(true);
    authApi.sessions()
      .then(data => setSessions(data.sessions))
      .catch(() => toast.error('加载设备列表失败'))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => { load(); }, [load]);

  const handleKick = async (session: SessionInfo) => {
    if (session.is_current) {
      if (!confirm('这是你当前使用的设备，踢出后需要重新登录。确定吗？')) return;
    } else if (!confirm(`确定踢出「${session.device_label}」吗？\n该设备会立即退出登录。`)) {
      return;
    }
    setBusy(true);
    try {
      await authApi.revokeSession(session.id);
      toast.success('设备已踢下线');
      load();
      // 踢掉了自己当前设备，跳转到登录
      if (session.is_current) {
        localStorage.removeItem('auth_token');
        window.dispatchEvent(new Event('auth-required'));
      }
    } catch (e: any) {
      toast.error(e.message || '操作失败');
    } finally {
      setBusy(false);
    }
  };

  const handleKickOthers = async () => {
    if (!confirm('确定踢出除当前设备外的所有设备吗？')) return;
    setBusy(true);
    try {
      const data = await authApi.revokeOtherSessions();
      toast.success(`已踢出 ${data.revoked} 台设备`);
      load();
    } catch (e: any) {
      toast.error(e.message || '操作失败');
    } finally {
      setBusy(false);
    }
  };

  const othersCount = sessions.filter(s => !s.is_current).length;

  return (
    <section className="bg-white dark:bg-zinc-900 rounded-xl border border-zinc-200 dark:border-zinc-800 p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">登录设备管理</h2>
          <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-1">
            共 {sessions.length} 台设备登录中。发现陌生设备请立即踢出并修改密码。
          </p>
        </div>
        <div className="flex gap-2">
          <button className={btnGhost} onClick={load}>刷新</button>
          <button
            className="rounded-md border border-red-200 dark:border-red-800 text-red-600 dark:text-red-400 px-4 py-2 text-sm hover:bg-red-50 dark:hover:bg-red-900/20 disabled:opacity-40 transition-colors"
            disabled={busy || othersCount === 0}
            onClick={handleKickOthers}
          >
            踢出其他设备{othersCount > 0 && ` (${othersCount})`}
          </button>
        </div>
      </div>

      {loading ? (
        <p className="text-sm text-zinc-400 py-6 text-center">加载中...</p>
      ) : sessions.length === 0 ? (
        <p className="text-sm text-zinc-400 py-6 text-center">暂无登录设备</p>
      ) : (
        <div className="divide-y divide-zinc-200 dark:divide-zinc-800">
          {sessions.map(session => (
            <div key={session.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
                    {session.device_label}
                  </span>
                  {session.is_current && (
                    <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400">
                      当前设备
                    </span>
                  )}
                </div>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
                  IP {session.ip || '未知'} · 最后活跃 {relativeTime(session.last_active_at)}
                  · 登录于 {fmtTime(session.created_at)}
                </p>
                <p className="text-xs text-zinc-400 dark:text-zinc-500 mt-0.5 truncate" title={session.user_agent}>
                  {session.user_agent || '未知 User-Agent'}
                </p>
              </div>
              <button
                className="shrink-0 text-sm text-red-600 dark:text-red-400 hover:underline disabled:opacity-40"
                disabled={busy}
                onClick={() => handleKick(session)}
              >
                {session.is_current ? '退出登录' : '踢出'}
              </button>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

/** 企业微信机器人通知配置 */
function NotificationSection() {
  const [settings, setSettings] = useState<NotificationSettings | null>(null);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);

  useEffect(() => {
    notificationApi.get().then(setSettings).catch(() => toast.error('加载通知设置失败'));
  }, []);

  const save = async () => {
    if (!settings) return;
    setSaving(true);
    try {
      setSettings(await notificationApi.save(settings));
      toast.success('通知设置已保存');
    } catch (e: any) {
      toast.error(e.message || '保存失败');
    } finally {
      setSaving(false);
    }
  };

  const test = async () => {
    setTesting(true);
    try {
      const result = await notificationApi.test();
      if (result.ok) toast.success(result.message);
      else toast.error(result.message);
    } catch (e: any) {
      toast.error(e.message || '测试失败');
    } finally {
      setTesting(false);
    }
  };

  if (!settings) {
    return (
      <section className="bg-white dark:bg-zinc-900 rounded-xl border border-zinc-200 dark:border-zinc-800 p-5">
        <p className="text-sm text-zinc-400">加载中...</p>
      </section>
    );
  }

  const toggle = (key: keyof NotificationSettings, value: boolean) =>
    setSettings({ ...settings, [key]: value });

  return (
    <section className="bg-white dark:bg-zinc-900 rounded-xl border border-zinc-200 dark:border-zinc-800 p-5 space-y-4">
      <div>
        <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">企业微信机器人通知</h2>
        <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-1">
          发货失败、邮箱异常、登录安全事件会推送到企业微信群
        </p>
      </div>

      <label className="inline-flex items-center gap-2 text-sm font-medium">
        <input
          type="checkbox"
          checked={settings.enabled}
          onChange={e => toggle('enabled', e.target.checked)}
        />
        启用通知
      </label>

      <div>
        <label className="block text-sm font-medium text-zinc-700 dark:text-zinc-300 mb-1">
          Webhook 地址
        </label>
        <input
          type="url"
          value={settings.webhookUrl}
          onChange={e => setSettings({ ...settings, webhookUrl: e.target.value })}
          placeholder="https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=..."
          className={`${fieldClass} w-full font-mono text-xs`}
        />
        <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
          在企业微信群 → 群机器人 → 添加机器人 → 复制 Webhook 地址
        </p>
      </div>

      <div className="space-y-2">
        <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">通知事件</p>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={settings.notifyDelivery}
            onChange={e => toggle('notifyDelivery', e.target.checked)}
          />
          发货失败 / 库存耗尽 / 库存告急
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={settings.notifyAccount}
            onChange={e => toggle('notifyAccount', e.target.checked)}
          />
          邮箱异常 / Token 失效
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={settings.notifySecurity}
            onChange={e => toggle('notifySecurity', e.target.checked)}
          />
          登录安全事件（新设备、踢出、锁定、2FA 变更）
        </label>
      </div>

      <div>
        <label className="block text-sm font-medium text-zinc-700 dark:text-zinc-300 mb-1">
          同类通知最小间隔（秒）
        </label>
        <input
          type="number"
          min={0}
          max={3600}
          value={settings.throttleSeconds}
          onChange={e => setSettings({ ...settings, throttleSeconds: Number(e.target.value) })}
          className={`${fieldClass} w-32`}
        />
        <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
          防止库存耗尽这类高频问题刷屏，0 表示不限制
        </p>
      </div>

      <div className="flex gap-2">
        <button className={btnClass} disabled={saving} onClick={save}>
          {saving ? '保存中...' : '保存设置'}
        </button>
        <button className={btnGhost} disabled={testing} onClick={test}>
          {testing ? '发送中...' : '发送测试通知'}
        </button>
      </div>
    </section>
  );
}

/** 修改密码 */
function PasswordSection() {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (next !== confirm) {
      toast.error('两次输入的新密码不一致');
      return;
    }
    if (next.length < 8) {
      toast.error('新密码至少 8 位');
      return;
    }
    setBusy(true);
    try {
      const data = await authApi.changePassword(current, next);
      toast.success(`密码已修改，已踢出其他 ${data.kickedSessions} 台设备`);
      setCurrent(''); setNext(''); setConfirm('');
    } catch (e: any) {
      toast.error(e.message || '修改失败');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="bg-white dark:bg-zinc-900 rounded-xl border border-zinc-200 dark:border-zinc-800 p-5 space-y-4">
      <div>
        <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">修改密码</h2>
        <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-1">
          修改后其他设备会自动退出登录
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <input
          type="password"
          value={current}
          onChange={e => setCurrent(e.target.value)}
          placeholder="当前密码"
          className={fieldClass}
        />
        <input
          type="password"
          value={next}
          onChange={e => setNext(e.target.value)}
          placeholder="新密码（至少 8 位）"
          className={fieldClass}
        />
        <input
          type="password"
          value={confirm}
          onChange={e => setConfirm(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') submit(); }}
          placeholder="确认新密码"
          className={fieldClass}
        />
      </div>
      <button className={btnClass} disabled={busy || !current || !next} onClick={submit}>
        {busy ? '提交中...' : '修改密码'}
      </button>
    </section>
  );
}

export default function SecuritySettings({ onUserChanged }: { onUserChanged?: () => void }) {
  const [user, setUser] = useState<AdminUser | null>(null);

  const loadUser = useCallback(() => {
    authApi.me()
      .then(data => setUser(data.user))
      .catch(() => {});
    onUserChanged?.();
  }, [onUserChanged]);

  useEffect(() => { loadUser(); }, [loadUser]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-zinc-900 dark:text-zinc-100">安全与通知</h1>
        <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-1">
          登录保护、设备管理、消息通知
        </p>
      </div>

      {user && <TwoFactorSection user={user} onChanged={loadUser} />}
      <SessionsSection />
      <NotificationSection />
      <PasswordSection />
    </div>
  );
}
