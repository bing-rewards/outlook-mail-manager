import crypto from 'crypto';
import db from '../database';

// ============ TOTP (RFC 6238 / RFC 4226)，仅用 Node 内置 crypto ============

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function base32Encode(buffer: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = '';
  for (const byte of buffer) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  return output;
}

function base32Decode(input: string): Buffer {
  const cleaned = input.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const char of cleaned) {
    const index = BASE32_ALPHABET.indexOf(char);
    if (index === -1) continue;
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

/** 生成 20 字节随机密钥（Base32），兼容所有主流验证器 */
export function generateTotpSecret(): string {
  return base32Encode(crypto.randomBytes(20));
}

/** 计算指定时间步的 6 位 TOTP 码 */
function generateTotpCode(secret: string, counter: number): string {
  const key = base32Decode(secret);
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(counter));
  const hmac = crypto.createHmac('sha1', key).update(buf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const code = ((hmac[offset] & 0x7f) << 24)
    | ((hmac[offset + 1] & 0xff) << 16)
    | ((hmac[offset + 2] & 0xff) << 8)
    | (hmac[offset + 3] & 0xff);
  return String(code % 1_000_000).padStart(6, '0');
}

/**
 * 校验 TOTP 码，允许前后各 1 个时间步（30 秒）的时钟漂移。
 */
export function verifyTotp(secret: string, token: string, window = 1): boolean {
  const cleaned = (token || '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(cleaned)) return false;
  const counter = Math.floor(Date.now() / 1000 / 30);
  for (let offset = -window; offset <= window; offset++) {
    const candidate = generateTotpCode(secret, counter + offset);
    // 常量时间比较
    if (crypto.timingSafeEqual(Buffer.from(candidate), Buffer.from(cleaned))) return true;
  }
  return false;
}

/** 生成 otpauth:// URI，供验证器扫码绑定 */
export function buildOtpAuthUri(secret: string, account: string, issuer = 'Outlook Mail Manager'): string {
  const label = encodeURIComponent(`${issuer}:${account}`);
  const params = new URLSearchParams({ secret, issuer, algorithm: 'SHA1', digits: '6', period: '30' });
  return `otpauth://totp/${label}?${params.toString()}`;
}

// ============ 密码哈希（scrypt，内置 crypto，无外部依赖） ============

const SCRYPT_PARAMS = { N: 16384, r: 8, p: 1, keylen: 64 };

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16);
  const derived = crypto.scryptSync(password, salt, SCRYPT_PARAMS.keylen, {
    N: SCRYPT_PARAMS.N, r: SCRYPT_PARAMS.r, p: SCRYPT_PARAMS.p,
  });
  return `scrypt$${SCRYPT_PARAMS.N}$${SCRYPT_PARAMS.r}$${SCRYPT_PARAMS.p}$${salt.toString('hex')}$${derived.toString('hex')}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  try {
    const [algo, n, r, p, saltHex, hashHex] = stored.split('$');
    if (algo !== 'scrypt') return false;
    const salt = Buffer.from(saltHex, 'hex');
    const expected = Buffer.from(hashHex, 'hex');
    const derived = crypto.scryptSync(password, salt, expected.length, {
      N: Number(n), r: Number(r), p: Number(p),
    });
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

// ============ 管理员账号 ============

export interface AdminUser {
  id: number;
  username: string;
  totp_enabled: boolean;
  created_at: string;
  last_login_at: string | null;
}

interface AdminRow {
  id: number;
  username: string;
  password_hash: string;
  totp_secret: string;
  totp_enabled: number;
  recovery_codes: string;
  created_at: string;
  last_login_at: string | null;
}

export class AdminUserModel {
  private ensureTable() {
    db.exec(`
      CREATE TABLE IF NOT EXISTS admin_users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        totp_secret TEXT NOT NULL DEFAULT '',
        totp_enabled INTEGER NOT NULL DEFAULT 0,
        recovery_codes TEXT NOT NULL DEFAULT '',
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        last_login_at DATETIME
      );
    `);
  }

  /** 是否已完成初始化（存在至少一个管理员） */
  isInitialized(): boolean {
    this.ensureTable();
    return (db.prepare('SELECT COUNT(*) AS c FROM admin_users').get() as any).c > 0;
  }

  findByUsername(username: string): AdminRow | undefined {
    this.ensureTable();
    return db.prepare('SELECT * FROM admin_users WHERE username = ?').get(username) as AdminRow | undefined;
  }

  findById(id: number): AdminRow | undefined {
    this.ensureTable();
    return db.prepare('SELECT * FROM admin_users WHERE id = ?').get(id) as AdminRow | undefined;
  }

  getFirst(): AdminRow | undefined {
    this.ensureTable();
    return db.prepare('SELECT * FROM admin_users ORDER BY id LIMIT 1').get() as AdminRow | undefined;
  }

  /** 创建管理员（初始化向导调用）。仅在未初始化时允许。 */
  create(username: string, password: string): AdminRow {
    this.ensureTable();
    if (this.isInitialized()) throw new Error('ALREADY_INITIALIZED');
    const hash = hashPassword(password);
    db.prepare(`
      INSERT INTO admin_users (username, password_hash, totp_secret, totp_enabled)
      VALUES (?, ?, '', 0)
    `).run(username, hash);
    return this.findByUsername(username)!;
  }

  /** 保存待绑定的 TOTP 密钥（绑定验证通过后才置 totp_enabled） */
  setPendingTotpSecret(userId: number, secret: string) {
    db.prepare('UPDATE admin_users SET totp_secret = ? WHERE id = ?').run(secret, userId);
  }

  enableTotp(userId: number, recoveryCodes: string[]) {
    db.prepare(`
      UPDATE admin_users SET totp_enabled = 1, recovery_codes = ? WHERE id = ?
    `).run(JSON.stringify(recoveryCodes), userId);
  }

  /** 关闭 2FA（需已通过身份验证，调用方负责） */
  disableTotp(userId: number) {
    db.prepare('UPDATE admin_users SET totp_enabled = 0, totp_secret = \'\', recovery_codes = \'\' WHERE id = ?')
      .run(userId);
  }

  /** 用备用恢复码登录，成功后消耗掉该码 */
  consumeRecoveryCode(userId: number, code: string): boolean {
    const row = db.prepare('SELECT recovery_codes FROM admin_users WHERE id = ?')
      .get(userId) as { recovery_codes: string } | undefined;
    if (!row?.recovery_codes) return false;
    let codes: string[] = [];
    try { codes = JSON.parse(row.recovery_codes); } catch { return false; }
    const normalized = code.replace(/[\s-]/g, '').toUpperCase();
    const index = codes.findIndex(c => c.replace(/[\s-]/g, '').toUpperCase() === normalized);
    if (index === -1) return false;
    codes.splice(index, 1);
    db.prepare('UPDATE admin_users SET recovery_codes = ? WHERE id = ?').run(JSON.stringify(codes), userId);
    return true;
  }

  remainingRecoveryCodes(userId: number): number {
    const row = db.prepare('SELECT recovery_codes FROM admin_users WHERE id = ?')
      .get(userId) as { recovery_codes: string } | undefined;
    if (!row?.recovery_codes) return 0;
    try { return (JSON.parse(row.recovery_codes) as string[]).length; } catch { return 0; }
  }

  changePassword(userId: number, newPassword: string) {
    db.prepare('UPDATE admin_users SET password_hash = ? WHERE id = ?')
      .run(hashPassword(newPassword), userId);
  }

  touchLogin(userId: number) {
    db.prepare('UPDATE admin_users SET last_login_at = CURRENT_TIMESTAMP WHERE id = ?').run(userId);
  }

  toPublic(row: AdminRow): AdminUser {
    return {
      id: row.id,
      username: row.username,
      totp_enabled: row.totp_enabled === 1,
      created_at: row.created_at,
      last_login_at: row.last_login_at,
    };
  }
}

/** 生成 10 个一次性恢复码（形如 A1B2-C3D4-E5F6） */
export function generateRecoveryCodes(count = 10): string[] {
  const codes: string[] = [];
  for (let i = 0; i < count; i++) {
    const raw = crypto.randomBytes(5).toString('hex').toUpperCase();
    codes.push(`${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 10)}`);
  }
  return codes;
}
