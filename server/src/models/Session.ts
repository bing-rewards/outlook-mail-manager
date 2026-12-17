import crypto from 'crypto';
import db from '../database';

export interface SessionInfo {
  id: number;
  /** 会话令牌的前 12 位，仅用于展示和定位，不可用于认证 */
  token_prefix: string;
  user_agent: string;
  device_label: string;
  ip: string;
  created_at: number;
  last_active_at: number;
  expires_at: number;
  is_current: boolean;
}

interface SessionRow {
  id: number;
  token_hash: string;
  user_id: number;
  user_agent: string;
  device_label: string;
  ip: string;
  created_at: number;
  last_active_at: number;
  expires_at: number;
}

/** 会话有效期：30 天 */
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
/** 空闲超过 7 天自动失效 */
const IDLE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

/** 从 UA 推断人类可读的设备描述 */
export function describeDevice(userAgent: string): string {
  const ua = userAgent || '';
  const browser = /Edg\/(\d+)/.test(ua) ? `Edge ${RegExp.$1}`
    : /Chrome\/(\d+)/.test(ua) && !/Edg/.test(ua) ? `Chrome ${RegExp.$1}`
    : /Firefox\/(\d+)/.test(ua) ? `Firefox ${RegExp.$1}`
    : /Version\/(\d+).*Safari/.test(ua) ? `Safari ${RegExp.$1}`
    : /MSIE|Trident/.test(ua) ? 'Internet Explorer'
    : '未知浏览器';

  const os = /Windows NT 10/.test(ua) ? 'Windows 10/11'
    : /Windows/.test(ua) ? 'Windows'
    : /iPhone|iPad|iPod/.test(ua) ? 'iOS'
    : /Android/.test(ua) ? 'Android'
    : /Mac OS X/.test(ua) ? 'macOS'
    : /Linux/.test(ua) ? 'Linux'
    : '未知系统';

  const isMobile = /Mobile|Android|iPhone|iPad/.test(ua);
  return `${browser} · ${os}${isMobile ? '（移动端）' : ''}`;
}

export class SessionModel {
  private ensureTable() {
    db.exec(`
      CREATE TABLE IF NOT EXISTS sessions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        token_hash TEXT NOT NULL UNIQUE,
        user_id INTEGER NOT NULL,
        user_agent TEXT NOT NULL DEFAULT '',
        device_label TEXT NOT NULL DEFAULT '',
        ip TEXT NOT NULL DEFAULT '',
        created_at INTEGER NOT NULL,
        last_active_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL,
        FOREIGN KEY (user_id) REFERENCES admin_users(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_sessions_token ON sessions(token_hash);
      CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id, last_active_at DESC);
    `);
  }

  /** 创建会话，返回明文令牌（只在此时返回一次，库里只存哈希） */
  create(userId: number, userAgent: string, ip: string): string {
    this.ensureTable();
    const token = crypto.randomBytes(32).toString('hex');
    const now = Date.now();
    db.prepare(`
      INSERT INTO sessions (token_hash, user_id, user_agent, device_label, ip, created_at, last_active_at, expires_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      hashToken(token), userId, (userAgent || '').slice(0, 500),
      describeDevice(userAgent), (ip || '').slice(0, 100),
      now, now, now + SESSION_TTL_MS,
    );
    return token;
  }

  /** 校验令牌并顺带续期，返回 user_id；无效返回 null */
  validate(token: string): { userId: number; sessionId: number } | null {
    this.ensureTable();
    if (!token) return null;
    const hash = hashToken(token);
    const row = db.prepare('SELECT * FROM sessions WHERE token_hash = ?').get(hash) as SessionRow | undefined;
    if (!row) return null;

    const now = Date.now();
    if (row.expires_at <= now || now - row.last_active_at > IDLE_TTL_MS) {
      db.prepare('DELETE FROM sessions WHERE id = ?').run(row.id);
      return null;
    }

    db.prepare('UPDATE sessions SET last_active_at = ? WHERE id = ?').run(now, row.id);
    return { userId: row.user_id, sessionId: row.id };
  }

  /** 列出某用户的全部有效会话 */
  list(userId: number, currentToken?: string): SessionInfo[] {
    this.ensureTable();
    const now = Date.now();
    // 顺手清理过期会话
    db.prepare('DELETE FROM sessions WHERE expires_at <= ? OR ? - last_active_at > ?')
      .run(now, now, IDLE_TTL_MS);

    const rows = db.prepare(`
      SELECT * FROM sessions WHERE user_id = ? ORDER BY last_active_at DESC, id DESC
    `).all(userId) as SessionRow[];
    const currentHash = currentToken ? hashToken(currentToken) : '';

    return rows.map(row => ({
      id: row.id,
      token_prefix: row.token_hash.slice(0, 12),
      user_agent: row.user_agent,
      device_label: row.device_label,
      ip: row.ip,
      created_at: row.created_at,
      last_active_at: row.last_active_at,
      expires_at: row.expires_at,
      is_current: row.token_hash === currentHash,
    }));
  }

  /** 踢出指定会话 */
  revoke(sessionId: number, userId: number): boolean {
    this.ensureTable();
    return db.prepare('DELETE FROM sessions WHERE id = ? AND user_id = ?')
      .run(sessionId, userId).changes === 1;
  }

  /** 踢出除当前令牌外的所有会话 */
  revokeOthers(currentToken: string, userId: number): number {
    this.ensureTable();
    return db.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?')
      .run(userId, hashToken(currentToken)).changes;
  }

  revokeAll(userId: number): number {
    this.ensureTable();
    return db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId).changes;
  }
}
