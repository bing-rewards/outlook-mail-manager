import { NotificationSettingsModel, NotifyCategory } from '../models/NotificationSettings';
import logger from '../utils/logger';

const settingsModel = new NotificationSettingsModel();

/** 记录最近一次发送时间，用于同类通知节流 */
const lastSentAt = new Map<string, number>();

export type NotifyLevel = 'info' | 'warning' | 'error';

export interface NotifyOptions {
  category: NotifyCategory;
  /** 节流键；相同键在 throttleSeconds 内只发一次。不传则不节流 */
  dedupeKey?: string;
  level?: NotifyLevel;
  title: string;
  /** markdown 正文 */
  content: string;
}

const LEVEL_MARK: Record<NotifyLevel, string> = {
  info: '🔵',
  warning: '🟡',
  error: '🔴',
};

/**
 * 企业微信机器人通知。
 * 失败只记日志，绝不抛出——通知本身不能影响主业务流程。
 */
export async function notify(options: NotifyOptions): Promise<boolean> {
  try {
    const settings = settingsModel.get();
    if (!settings.enabled || !settings.webhookUrl) return false;

    const categoryOn = {
      delivery: settings.notifyDelivery,
      account: settings.notifyAccount,
      security: settings.notifySecurity,
    }[options.category];
    if (!categoryOn) return false;

    // 节流：库存耗尽这类可能每秒触发的问题不要刷屏
    if (options.dedupeKey && settings.throttleSeconds > 0) {
      const key = `${options.category}:${options.dedupeKey}`;
      const last = lastSentAt.get(key);
      if (last && Date.now() - last < settings.throttleSeconds * 1000) return false;
      lastSentAt.set(key, Date.now());
    }

    const level = options.level ?? 'info';
    const now = new Date().toLocaleString('zh-CN', { hour12: false });
    const body = {
      msgtype: 'markdown',
      markdown: {
        content: `${LEVEL_MARK[level]} **${options.title}**\n${options.content}\n\n<font color="comment">${now}</font>`,
      },
    };

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch(settings.webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      const result = await res.json().catch(() => ({})) as { errcode?: number; errmsg?: string };
      if (!res.ok || (result.errcode !== undefined && result.errcode !== 0)) {
        logger.error(`企业微信通知发送失败: http=${res.status} errcode=${result.errcode} errmsg=${result.errmsg}`);
        return false;
      }
      logger.info(`企业微信通知已发送: [${options.category}] ${options.title}`);
      return true;
    } finally {
      clearTimeout(timer);
    }
  } catch (err: any) {
    logger.error(`企业微信通知异常: ${err?.message || err}`);
    return false;
  }
}

/** 发一条测试通知，用于控制台验证配置是否正确 */
export async function sendTestNotification(): Promise<{ ok: boolean; message: string }> {
  const settings = settingsModel.get();
  if (!settings.webhookUrl) {
    return { ok: false, message: '请先填写企业微信机器人 Webhook 地址' };
  }
  // 测试通知绕过开关与节流，直接验证地址可用性
  try {
    const res = await fetch(settings.webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        msgtype: 'markdown',
        markdown: {
          content: `🔵 **Outlook 邮箱管理器 · 测试通知**\n配置正确，机器人可以正常接收消息。\n\n<font color="comment">${new Date().toLocaleString('zh-CN', { hour12: false })}</font>`,
        },
      }),
    });
    const result = await res.json().catch(() => ({})) as { errcode?: number; errmsg?: string };
    if (!res.ok || (result.errcode !== undefined && result.errcode !== 0)) {
      return { ok: false, message: `企业微信返回错误：${result.errmsg || res.status}` };
    }
    return { ok: true, message: '测试通知已发送，请到企业微信群查看' };
  } catch (err: any) {
    return { ok: false, message: `发送失败：${err?.message || err}` };
  }
}
