// ============ 账户 ============
export interface Account {
  id: number;
  email: string;
  password: string;
  client_id: string;
  refresh_token: string;
  remark: string;
  status: 'active' | 'inactive' | 'error';
  sold_status: 'available' | 'sold';
  sold_at: string | null;
  sale_order_id: number | null;
  buyer_name: string | null;
  buyer_id: string | null;
  last_synced_at: string | null;
  token_refreshed_at: string | null;
  next_token_refresh_at?: number | null;
  created_at: string;
  updated_at: string;
  tags: Tag[];
}

export interface TokenRefreshSettings {
  enabled: boolean;
  intervalMinutes: number;
}

export interface TokenRefreshLogEntry {
  id: number;
  email: string;
  finished_at: number;
  outcome: 'rotated' | 'refreshed' | 'failed' | 'superseded';
}

// ============ 标签 ============
export interface Tag {
  id: number;
  name: string;
  color: string;
  created_at: string;
}

// ============ 邮件 ============
export interface MailMessage {
  id: number;
  account_id: number;
  mailbox: 'INBOX' | 'Junk';
  mail_id: string;
  sender: string;
  sender_name: string;
  subject: string;
  text_content: string;
  html_content: string;
  mail_date: string;
  is_read: boolean;
  cached_at: string;
}

// ============ 代理 ============
export interface Proxy {
  id: number;
  name: string;
  type: 'socks5' | 'http';
  host: string;
  port: number;
  username: string;
  password: string;
  is_default: boolean;
  last_tested_at: string | null;
  last_test_ip: string;
  status: 'untested' | 'active' | 'failed';
  created_at: string;
}

// ============ API ============
export interface ApiResponse<T> {
  code: number;
  data: T;
  message?: string;
}

export interface PaginatedResponse<T> {
  list: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface ImportRequest {
  content: string;
  separator: string;
  format: string[];
}

export interface ImportResult {
  imported: number;
  skipped: number;
  errors: string[];
}

export interface ImportPreviewResult {
  newItems: { line: number; email: string; [key: string]: any }[];
  duplicates: { line: number; email: string; [key: string]: any }[];
  errors: string[];
}

export interface ExportRequest {
  ids?: number[];
  separator?: string;
  format?: string[];
}

export interface DashboardStats {
  totalAccounts: number;
  activeAccounts: number;
  totalInboxMails: number;
  totalJunkMails: number;
  totalProxies: number;
  activeProxies: number;
  recentMails: MailMessage[];
  accountStats: {
    account_id: number;
    email: string;
    inbox_count: number;
    junk_count: number;
  }[];
  expiringTokens: number;
  errorAccounts: number;
  unusedAccounts: number;
}

export interface ProxyTestResult {
  ip: string;
  latency: number;
  status: 'active' | 'failed';
}

// ============ 自动发货（闲鱼卡券对接） ============
export interface SaleOrderItem {
  id: number;
  sale_order_id: number;
  account_id: number | null;
  account_email: string;
  seq: number;
  created_at: string;
}

export interface SaleOrder {
  id: number;
  order_id: string;
  account_id: number | null;
  account_email: string;
  buyer_id: string;
  buyer_name: string;
  cookie_id: string;
  item_id: string;
  item_detail: string;
  spec_name: string;
  spec_value: string;
  order_amount: string;
  order_quantity: string;
  requested_quantity: number;
  delivered_count: number;
  delivery_content: string;
  request_raw: string;
  request_ip: string;
  request_count: number;
  status: 'delivered' | 'revoked';
  created_at: string;
  updated_at: string;
  items?: SaleOrderItem[];
}

export interface SaleOrderStats {
  total: number;
  today: number;
  revoked: number;
  soldAccounts: number;
  availableAccounts: number;
}

export interface DeliverySettings {
  enabled: boolean;
  apiKey: string;
  separator: string;
  endpoint: string;
}

// ============ 登录与安全 ============
export interface AdminUser {
  id: number;
  username: string;
  totp_enabled: boolean;
  created_at: string;
  last_login_at: string | null;
}

export interface AuthStatus {
  initialized: boolean;
  authenticated: boolean;
}

export interface LoginResult {
  token?: string;
  needTotp?: boolean;
  pendingToken?: string;
  username?: string;
  user?: AdminUser;
  usedRecovery?: boolean;
  remainingRecoveryCodes?: number;
}

export interface SessionInfo {
  id: number;
  token_prefix: string;
  user_agent: string;
  device_label: string;
  ip: string;
  created_at: number;
  last_active_at: number;
  expires_at: number;
  is_current: boolean;
}

export interface NotificationSettings {
  enabled: boolean;
  webhookUrl: string;
  notifyDelivery: boolean;
  notifyAccount: boolean;
  notifySecurity: boolean;
  throttleSeconds: number;
}

export interface FetchMailsResult {
  mails: MailMessage[];
  total: number;
  protocol: 'graph' | 'imap';
  cached: boolean;
}
