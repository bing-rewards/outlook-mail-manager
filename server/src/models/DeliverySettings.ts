import crypto from 'crypto';
import db from '../database';
import { DeliverySettings } from '../types';

interface SettingsRow {
  api_key: string;
  enabled: number;
  separator: string;
}

function generateApiKey(): string {
  return `dk_${crypto.randomBytes(24).toString('hex')}`;
}

export class DeliverySettingsModel {
  private row(): SettingsRow {
    let row = db.prepare('SELECT api_key, enabled, separator FROM delivery_settings WHERE id = 1')
      .get() as SettingsRow | undefined;
    if (!row) {
      db.prepare('INSERT OR IGNORE INTO delivery_settings (id) VALUES (1)').run();
      row = db.prepare('SELECT api_key, enabled, separator FROM delivery_settings WHERE id = 1')
        .get() as SettingsRow;
    }
    // 首次使用时惰性生成密钥
    if (!row.api_key) {
      const key = generateApiKey();
      db.prepare('UPDATE delivery_settings SET api_key = ?, updated_at = CURRENT_TIMESTAMP WHERE id = 1').run(key);
      row.api_key = key;
    }
    return row;
  }

  getApiKey(): string {
    return this.row().api_key;
  }

  isEnabled(): boolean {
    return this.row().enabled === 1;
  }

  getSeparator(): string {
    return this.row().separator || '----';
  }

  /** 展示用设置（endpoint 由路由层补全） */
  get(): Omit<DeliverySettings, 'endpoint'> {
    const row = this.row();
    return {
      enabled: row.enabled === 1,
      apiKey: row.api_key,
      separator: row.separator || '----',
    };
  }

  save(patch: { enabled?: boolean; separator?: string }): Omit<DeliverySettings, 'endpoint'> {
    if (typeof patch.enabled === 'boolean') {
      db.prepare('UPDATE delivery_settings SET enabled = ?, updated_at = CURRENT_TIMESTAMP WHERE id = 1')
        .run(Number(patch.enabled));
    }
    if (typeof patch.separator === 'string' && patch.separator.length > 0 && patch.separator.length <= 16) {
      db.prepare('UPDATE delivery_settings SET separator = ?, updated_at = CURRENT_TIMESTAMP WHERE id = 1')
        .run(patch.separator);
    }
    return this.get();
  }

  rotateApiKey(): string {
    const key = generateApiKey();
    db.prepare('UPDATE delivery_settings SET api_key = ?, updated_at = CURRENT_TIMESTAMP WHERE id = 1').run(key);
    return key;
  }

  /** 常量时间比较，避免密钥被时序攻击逐字节猜测 */
  verifyApiKey(candidate: string): boolean {
    const expected = this.getApiKey();
    const a = Buffer.from(candidate);
    const b = Buffer.from(expected);
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  }
}
