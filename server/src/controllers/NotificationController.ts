import { Context } from 'koa';
import { NotificationSettingsModel } from '../models/NotificationSettings';
import { sendTestNotification } from '../services/NotificationService';
import logger from '../utils/logger';

const model = new NotificationSettingsModel();

export class NotificationController {
  async get(ctx: Context) {
    ctx.body = { code: 200, data: model.get(), message: 'ok' };
  }

  async save(ctx: Context) {
    const body = (ctx.request.body ?? {}) as Record<string, unknown>;
    try {
      const saved = model.save({
        enabled: typeof body.enabled === 'boolean' ? body.enabled : undefined,
        webhookUrl: typeof body.webhookUrl === 'string' ? body.webhookUrl : undefined,
        notifyDelivery: typeof body.notifyDelivery === 'boolean' ? body.notifyDelivery : undefined,
        notifyAccount: typeof body.notifyAccount === 'boolean' ? body.notifyAccount : undefined,
        notifySecurity: typeof body.notifySecurity === 'boolean' ? body.notifySecurity : undefined,
        throttleSeconds: typeof body.throttleSeconds === 'number' ? body.throttleSeconds : undefined,
      });
      logger.info('通知设置已更新');
      ctx.body = { code: 200, data: saved, message: 'ok' };
    } catch (err: any) {
      ctx.status = 400;
      ctx.body = { code: 400, data: null, message: err.message || '保存失败' };
    }
  }

  async test(ctx: Context) {
    const result = await sendTestNotification();
    ctx.status = result.ok ? 200 : 400;
    ctx.body = { code: result.ok ? 200 : 400, data: result, message: result.message };
  }
}
