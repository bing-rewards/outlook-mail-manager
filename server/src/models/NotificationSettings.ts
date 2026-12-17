import db from '../database';

export interface NotificationSettings {
  enabled: boolean;
  webhookUrl: string;
  notifyDelivery: boolean;
  notifyAccount: boolean;
  notifySecurity: boolean;
  /** 同一类通知的最小间隔（秒），防止刷屏 */
  throttleSeconds: number;
}

interface SettingsRow {
  enabled: number;
  webhook_url: string;
  notify_delivery: number;
  notify_account: number;
  notify_security: number;
  throttle_seconds: number;
}

export type NotifyCategory = 'delivery' | 'account' | 'security';

export class NotificationSettingsModel {
  private row(): SettingsRow {
    db.exec(`
      CREATE TABLE IF NOT EXISTS notification_settings (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        enabled INTEGER NOT NULL DEFAULT 0,
        webhook_url TEXT NOT NULL DEFAULT '',
        notify_delivery INTEGER NOT NULL DEFAULT 1,
        notify_account INTEGER NOT NULL DEFAULT 1,
        notify_security INTEGER NOT NULL DEFAULT 1,
        throttle_seconds INTEGER NOT NULL DEFAULT 60,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );
      INSERT OR IGNORE INTO notification_settings (id) VALUES (1);
    `);
    return db.prepare(`
      SELECT enabled, webhook_url, notify_delivery, notify_account, notify_security, throttle_seconds
      FROM notification_settings WHERE id = 1
    `).get() as SettingsRow;
  }

  get(): NotificationSettings {
    const row = this.row();
    return {
      enabled: row.enabled === 1,
      webhookUrl: row.webhook_url,
      notifyDelivery: row.notify_delivery === 1,
      notifyAccount: row.notify_account === 1,
      notifySecurity: row.notify_security === 1,
      throttleSeconds: row.throttle_seconds,
    };
  }

  save(patch: Partial<NotificationSettings>): NotificationSettings {
    const current = this.get();
    // 注意：spread 会让显式的 undefined 覆盖已有值（controller 对未传字段就是传 undefined），
    // 必须先剔除 undefined 键，只合并本次真正要改的字段。
    const defined = Object.fromEntries(
      Object.entries(patch).filter(([, value]) => value !== undefined),
    ) as Partial<NotificationSettings>;
    const next = { ...current, ...defined };

    // 企业微信机器人地址校验
    if (next.webhookUrl && !/^https:\/\/qyapi\.weixin\.qq\.com\/cgi-bin\/webhook\/send\?key=/.test(next.webhookUrl)) {
      throw new Error('企业微信机器人地址格式不正确，应形如 https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=xxx');
    }
    const throttle = Math.min(3600, Math.max(0, Math.floor(Number(next.throttleSeconds) || 0)));

    db.prepare(`
      UPDATE notification_settings SET
        enabled = ?, webhook_url = ?, notify_delivery = ?, notify_account = ?,
        notify_security = ?, throttle_seconds = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = 1
    `).run(
      Number(next.enabled), next.webhookUrl.trim(),
      Number(next.notifyDelivery), Number(next.notifyAccount), Number(next.notifySecurity),
      throttle,
    );
    return this.get();
  }
}
