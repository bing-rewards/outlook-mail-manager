import { Moon, Sun, Monitor, Menu, LogOut, ShieldCheck, ShieldAlert } from 'lucide-react';
import { useThemeStore } from '../../stores/theme';
import type { AdminUser } from '../../types';

interface Props {
  user: AdminUser | null;
  onLogout: () => void;
  onMenuClick: () => void;
}

export function Header({ user, onLogout, onMenuClick }: Props) {
  const { theme, setTheme } = useThemeStore();

  const cycleTheme = () => {
    const next = theme === 'dark' ? 'light' : theme === 'light' ? 'system' : 'dark';
    setTheme(next);
  };

  const ThemeIcon = theme === 'dark' ? Moon : theme === 'light' ? Sun : Monitor;

  return (
    <header className="flex h-14 items-center justify-between border-b border-border bg-card px-4 md:px-6">
      <button onClick={onMenuClick} className="md:hidden flex h-9 w-9 items-center justify-center rounded-md border border-border hover:bg-secondary transition-colors">
        <Menu className="h-4 w-4 text-muted-foreground" />
      </button>
      <div className="hidden md:block" />
      <div className="flex items-center gap-2">
        {user && (
          <div className="hidden sm:flex items-center gap-2 px-2.5 h-9 rounded-md border border-border text-xs">
            {user.totp_enabled ? (
              <ShieldCheck className="h-3.5 w-3.5 text-green-600 dark:text-green-400" />
            ) : (
              <ShieldAlert className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
            )}
            <span className="text-foreground font-medium">{user.username}</span>
            {!user.totp_enabled && (
              <span className="text-amber-600 dark:text-amber-400">未绑定 2FA</span>
            )}
          </div>
        )}
        <button
          onClick={cycleTheme}
          className="flex h-9 w-9 items-center justify-center rounded-md border border-border hover:bg-secondary transition-colors"
          title={`当前: ${theme === 'dark' ? '暗色' : theme === 'light' ? '亮色' : '跟随系统'}`}
        >
          <ThemeIcon className="h-4 w-4 text-muted-foreground" />
        </button>
        <button
          onClick={onLogout}
          className="flex h-9 items-center gap-1.5 rounded-md border border-border px-2.5 text-xs text-muted-foreground hover:bg-secondary hover:text-foreground transition-colors"
          title="退出当前设备的登录"
        >
          <LogOut className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">退出</span>
        </button>
      </div>
    </header>
  );
}
