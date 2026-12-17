import type { ApiResponse, PaginatedResponse, Account, MailMessage, Proxy, ImportRequest, ImportResult, ExportRequest, DashboardStats, ProxyTestResult, FetchMailsResult, Tag, ImportPreviewResult } from '../types';
import type { TokenRefreshLogEntry, TokenRefreshSettings } from '../types';
import type {
  SaleOrder, SaleOrderStats, DeliverySettings, AdminUser, AuthStatus,
  LoginResult, SessionInfo, NotificationSettings,
} from '../types';

const API_BASE = '/api';

function qs(params?: Record<string, any>): string {
  if (!params) return '';
  return Object.entries(params).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
}

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const token = localStorage.getItem('auth_token');
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options?.headers as Record<string, string>),
  };
  if (token) headers['Authorization'] = `Bearer ${token}`;

  const res = await fetch(`${API_BASE}${url}`, { ...options, headers });

  if (res.status === 401) {
    // 登录流程本身的 401（密码错误、验证码错误）不触发全局登出
    const isAuthFlow = url.startsWith('/auth/login') || url.startsWith('/auth/verify-totp')
      || url.startsWith('/auth/setup');
    if (!isAuthFlow) {
      localStorage.removeItem('auth_token');
      window.dispatchEvent(new Event('auth-required'));
    }
    const body = await res.json().catch(() => ({}));
    throw new Error(body.message || '登录已失效');
  }

  const json: ApiResponse<T> = await res.json();
  if (json.code !== 200) throw new Error(json.message || `Request failed: ${json.code}`);
  return json.data;
}

export const accountApi = {
  list: (params?: { page?: number; pageSize?: number; search?: string; soldStatus?: 'all' | 'available' | 'sold' }) =>
    request<PaginatedResponse<Account>>(`/accounts?${qs(params)}`),
  create: (data: Partial<Account>) =>
    request<Account>('/accounts', { method: 'POST', body: JSON.stringify(data) }),
  update: (id: number, data: Partial<Account>) =>
    request<Account>(`/accounts/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  delete: (id: number) =>
    request<{ deleted: boolean }>(`/accounts/${id}`, { method: 'DELETE' }),
  batchDelete: (ids: number[]) =>
    request<{ deleted: number }>('/accounts/batch-delete', { method: 'POST', body: JSON.stringify({ ids }) }),
  import: (data: ImportRequest) =>
    request<ImportResult>('/accounts/import', { method: 'POST', body: JSON.stringify(data) }),
  importPreview: (data: ImportRequest) =>
    request<ImportPreviewResult>('/accounts/import-preview', { method: 'POST', body: JSON.stringify(data) }),
  importConfirm: (data: ImportRequest & { mode: 'skip' | 'overwrite' }) =>
    request<ImportResult>('/accounts/import-confirm', { method: 'POST', body: JSON.stringify(data) }),
  export: (data: ExportRequest) =>
    request<{ content: string; count: number }>('/accounts/export', { method: 'POST', body: JSON.stringify(data) }),
};

export const tokenRefreshApi = {
  settings: () => request<TokenRefreshSettings>('/accounts/token-refresh/settings'),
  save: (settings: TokenRefreshSettings) => request<TokenRefreshSettings>('/accounts/token-refresh/settings', {
    method: 'PUT',
    body: JSON.stringify(settings),
  }),
  log: (start: number, end: number, page: number, signal: AbortSignal) =>
    request<{ entries: TokenRefreshLogEntry[]; total: number; pageSize: number }>(
      `/accounts/token-refresh/log?${qs({ start, end, page })}`, { signal },
    ),
};

export const mailApi = {
  fetch: (data: { account_id: number; mailbox: string; proxy_id?: number }) =>
    request<FetchMailsResult>('/mails/fetch', { method: 'POST', body: JSON.stringify(data) }),
  fetchNew: (data: { account_id: number; mailbox: string; proxy_id?: number }) =>
    request<MailMessage | null>('/mails/fetch-new', { method: 'POST', body: JSON.stringify(data) }),
  cached: (params: { account_id: number; mailbox: string; page?: number; pageSize?: number }) =>
    request<PaginatedResponse<MailMessage>>(`/mails/cached?${qs(params)}`),
  clear: (data: { account_id: number; mailbox: string; proxy_id?: number }) =>
    request<{ message: string }>('/mails/clear', { method: 'DELETE', body: JSON.stringify(data) }),
};

export const proxyApi = {
  list: () => request<Proxy[]>('/proxies'),
  create: (data: Partial<Proxy>) =>
    request<Proxy>('/proxies', { method: 'POST', body: JSON.stringify(data) }),
  update: (id: number, data: Partial<Proxy>) =>
    request<Proxy>(`/proxies/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  delete: (id: number) =>
    request<{ deleted: boolean }>(`/proxies/${id}`, { method: 'DELETE' }),
  test: (id: number) =>
    request<ProxyTestResult>(`/proxies/${id}/test`, { method: 'POST' }),
  setDefault: (id: number) =>
    request<Proxy>(`/proxies/${id}/default`, { method: 'PUT' }),
};

export const dashboardApi = {
  stats: () => request<DashboardStats>('/dashboard/stats'),
};

export const authApi = {
  status: () => request<AuthStatus>('/auth/status'),
  setup: (username: string, password: string) =>
    request<{ token: string; user: AdminUser }>('/auth/setup', {
      method: 'POST', body: JSON.stringify({ username, password }),
    }),
  login: (username: string, password: string) =>
    request<LoginResult>('/auth/login', { method: 'POST', body: JSON.stringify({ username, password }) }),
  verifyTotp: (pendingToken: string, code: string) =>
    request<LoginResult>('/auth/verify-totp', {
      method: 'POST', body: JSON.stringify({ pendingToken, code }),
    }),
  logout: () => request<{ loggedOut: boolean }>('/auth/logout', { method: 'POST' }),
  me: () => request<{ user: AdminUser; remainingRecoveryCodes: number }>('/auth/me'),
  totpSetup: () => request<{ secret: string; uri: string; qrCode: string }>('/auth/totp/setup', { method: 'POST' }),
  totpEnable: (code: string) =>
    request<{ recoveryCodes: string[] }>('/auth/totp/enable', { method: 'POST', body: JSON.stringify({ code }) }),
  totpDisable: (password: string) =>
    request<{ disabled: boolean }>('/auth/totp/disable', { method: 'POST', body: JSON.stringify({ password }) }),
  changePassword: (currentPassword: string, newPassword: string) =>
    request<{ changed: boolean; kickedSessions: number }>('/auth/change-password', {
      method: 'POST', body: JSON.stringify({ currentPassword, newPassword }),
    }),
  sessions: () => request<{ sessions: SessionInfo[] }>('/auth/sessions'),
  revokeSession: (id: number) =>
    request<{ revoked: boolean }>(`/auth/sessions/${id}`, { method: 'DELETE' }),
  revokeOtherSessions: () =>
    request<{ revoked: number }>('/auth/sessions/revoke-others', { method: 'POST' }),
};

export const notificationApi = {
  get: () => request<NotificationSettings>('/notifications'),
  save: (data: Partial<NotificationSettings>) =>
    request<NotificationSettings>('/notifications', { method: 'PUT', body: JSON.stringify(data) }),
  test: () => request<{ ok: boolean; message: string }>('/notifications/test', { method: 'POST' }),
};


export const tagApi = {
  list: () => request<Tag[]>('/tags'),
  create: (data: { name: string; color?: string }) =>
    request<Tag>('/tags', { method: 'POST', body: JSON.stringify(data) }),
  update: (id: number, data: { name?: string; color?: string }) =>
    request<Tag>(`/tags/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  delete: (id: number) =>
    request<{ deleted: boolean }>(`/tags/${id}`, { method: 'DELETE' }),
  setAccountTags: (accountId: number, tagIds: number[]) =>
    request<{ account_id: number; tag_ids: number[] }>(
      `/accounts/${accountId}/tags`,
      { method: 'POST', body: JSON.stringify({ tag_ids: tagIds }) }
    ),
};

export const deliveryApi = {
  orders: (params?: { page?: number; pageSize?: number; search?: string; status?: 'all' | 'delivered' | 'revoked' }) =>
    request<PaginatedResponse<SaleOrder>>(`/delivery/orders?${qs(params)}`),
  stats: () => request<SaleOrderStats>('/delivery/stats'),
  revoke: (id: number) =>
    request<{ revoked: boolean; accountIds: number[] }>(`/delivery/orders/${id}/revoke`, { method: 'POST' }),
  markSold: (accountId: number, data: Record<string, string>) =>
    request<SaleOrder>(`/delivery/accounts/${accountId}/mark-sold`, { method: 'POST', body: JSON.stringify(data) }),
  markAvailable: (accountId: number) =>
    request<{ changed: boolean }>(`/delivery/accounts/${accountId}/mark-available`, { method: 'POST' }),
  settings: () => request<DeliverySettings>('/delivery/settings'),
  saveSettings: (data: { enabled?: boolean; separator?: string }) =>
    request<DeliverySettings>('/delivery/settings', { method: 'PUT', body: JSON.stringify(data) }),
  rotateKey: () => request<DeliverySettings>('/delivery/settings/rotate-key', { method: 'POST' }),
};

