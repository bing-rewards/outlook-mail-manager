import { Context } from 'koa';
import { SaleOrderModel, MAX_QUANTITY } from '../models/SaleOrder';
import { DeliverySettingsModel } from '../models/DeliverySettings';
import { notify } from '../services/NotificationService';
import logger from '../utils/logger';
import type { DeliveryCardRequest } from '../types';

const saleOrderModel = new SaleOrderModel();
const settingsModel = new DeliverySettingsModel();

/**
 * 闲鱼侧行为备忘（common/services/card_api.py）：
 * - POST，Content-Type: application/json，body 是卡券里配的 JSON 模板
 * - 模板里的 {order_id} {buyer_id} {buyer_name} 等占位符由闲鱼递归替换后发来
 * - 查不到订单/商品时占位符不会被替换，原样保留字面量 "{order_amount}" 发过来
 * - 只认 2xx；5xx / 408 / 超时 / 连接失败会重试，最多 4 次（退避 2/4/6 秒）
 * - 取值：配了 response_field 按路径取，否则依次取 data → content → card → 整个响应体
 * - 取到的内容会直接通过闲鱼 IM 发给买家
 * - 一个订单只调一次接口，买家买 N 个就必须在请求体里传 order_quantity=N
 */

// 闲鱼未替换的占位符形如 {order_amount}，需当作空值处理
const PLACEHOLDER = /\{[a-zA-Z_][a-zA-Z0-9_]*\}/g;

/** 把请求字段规整成字符串；未替换的占位符、未定义值一律当作空 */
function field(value: unknown, maxLength = 500): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (typeof value !== 'string') return '';
  const cleaned = value.replace(PLACEHOLDER, '').trim();
  return cleaned.length > maxLength ? cleaned.slice(0, maxLength) : cleaned;
}

/**
 * 解析买家购买数量。缺省或未替换的占位符按 1 处理；
 * 非正整数直接拒绝，避免误传把库存抽干或发 0 个。
 */
function parseQuantity(value: unknown): { ok: true; quantity: number } | { ok: false; reason: string } {
  const raw = field(value, 32);
  if (!raw) return { ok: true, quantity: 1 };
  if (!/^\d+$/.test(raw)) {
    return { ok: false, reason: `order_quantity 必须是正整数，收到 "${raw}"` };
  }
  const quantity = parseInt(raw, 10);
  if (quantity < 1) return { ok: false, reason: 'order_quantity 必须大于 0' };
  if (quantity > MAX_QUANTITY) {
    return { ok: false, reason: `单笔最多支持 ${MAX_QUANTITY} 个，收到 ${quantity}` };
  }
  return { ok: true, quantity };
}

function clientIp(ctx: Context): string {
  const forwarded = ctx.get('x-forwarded-for');
  return (forwarded ? forwarded.split(',')[0].trim() : ctx.ip) || '';
}

/** 闲鱼接口统一返回 JSON；data 字段即发货内容 */
function respond(ctx: Context, status: number, code: number, data: unknown, message: string) {
  ctx.status = status;
  ctx.body = { code, data, message };
}

export class DeliveryController {
  /**
   * POST /api/delivery/card
   * 闲鱼卡券取卡入口。必须带 order_id 作为幂等键：闲鱼失败会重试最多 4 次，
   * 没有幂等键会导致同一买家拿到 4 个邮箱。
   */
  async claimCard(ctx: Context) {
    const body = (ctx.request.body ?? {}) as DeliveryCardRequest;
    const ip = clientIp(ctx);

    // ---- 1. 鉴权 ----
    if (!settingsModel.isEnabled()) {
      return respond(ctx, 503, 503, null, '自动发货接口已停用');
    }
    const providedKey = ctx.get('x-api-key') || ctx.get('authorization')?.replace(/^Bearer\s+/i, '') || '';
    if (!providedKey || !settingsModel.verifyApiKey(providedKey)) {
      logger.warn(`取卡请求鉴权失败 ip=${ip}`);
      await notify({
        category: 'delivery',
        level: 'warning',
        title: '取卡请求鉴权失败',
        content: `来源 IP：${ip}\n\nAPI Key 不正确。若刚重置过密钥，请同步更新闲鱼卡券的请求头。`,
        dedupeKey: 'auth-fail',
      });
      return respond(ctx, 401, 401, null, 'API Key 无效');
    }

    // ---- 2. 幂等：同一订单重试直接返回首次发放的内容 ----
    const orderId = field(body.order_id, 128);
    if (!orderId) {
      // 4xx 不会触发闲鱼重试，避免无幂等键时重复发号
      logger.error('取卡请求缺少 order_id，已拒绝（防止重试导致重复发号）');
      await notify({
        category: 'delivery',
        level: 'error',
        title: '取卡请求缺少 order_id',
        content: `来源 IP：${ip}\n\n闲鱼卡券的 POST 请求体里没有 order_id。\n缺少幂等键会导致重试时重复发号，请立即修正卡券配置。`,
      });
      return respond(ctx, 400, 400, null,
        '缺少 order_id：请在闲鱼卡券的 POST 请求体中加入 {"order_id":"{order_id}"}，否则重试会导致重复发号');
    }

    const existing = saleOrderModel.findByOrderId(orderId);
    if (existing) {
      if (existing.status === 'revoked') {
        logger.warn(`订单 ${orderId} 的发放记录已撤销，拒绝重复发放`);
        return respond(ctx, 409, 409, null, '该订单的卡券已被撤销，请人工核实');
      }
      const count = saleOrderModel.touchRepeat(orderId);
      logger.info(`订单 ${orderId} 重复请求（第 ${count} 次），返回首次发放内容`);
      return respond(ctx, 200, 200, existing.delivery_content, 'ok');
    }

    // ---- 3. 解析数量 ----
    const parsed = parseQuantity(body.order_quantity);
    if (!parsed.ok) {
      logger.error(`订单 ${orderId} 数量非法: ${parsed.reason}`);
      await notify({
        category: 'delivery',
        level: 'error',
        title: '订单数量参数非法',
        content: `订单号：${orderId}\n原因：${parsed.reason}\n\n请检查闲鱼卡券请求体中的 order_quantity 字段。`,
      });
      return respond(ctx, 400, 400, null, parsed.reason);
    }
    const quantity = parsed.quantity;

    // ---- 4. 分配库存（内容生成在同一事务内完成） ----
    const separator = settingsModel.getSeparator();
    let saleOrder;
    try {
      saleOrder = saleOrderModel.allocate({
        orderId,
        quantity,
        buyerId: field(body.buyer_id, 128),
        buyerName: field(body.buyer_name, 128),
        cookieId: field(body.cookie_id, 128),
        itemId: field(body.item_id, 128),
        itemDetail: field(body.item_detail, 2000),
        specName: field(body.spec_name, 128),
        specValue: field(body.spec_value, 256),
        orderAmount: field(body.order_amount, 32),
        orderQuantity: field(body.order_quantity, 32),
        requestRaw: JSON.stringify(body).slice(0, 8000),
        requestIp: ip,
        separator,
      });
    } catch (err: any) {
      if (err.message === 'NO_STOCK') {
        // 409 不触发闲鱼重试，库存耗尽时快速失败
        const available = saleOrderModel.availableCount();
        logger.warn(`订单 ${orderId} 取卡失败：需要 ${quantity} 个，可用 ${available} 个`);
        await notify({
          category: 'delivery',
          level: 'error',
          title: '发货失败：库存不足',
          content: `订单号：${orderId}\n买家：${field(body.buyer_name, 128) || field(body.buyer_id, 128) || '未知'}\n\n需要 **${quantity}** 个，当前可用 **${available}** 个。\n整单已拒绝，未发出任何邮箱。请尽快补充库存。`,
          dedupeKey: 'no-stock',
        });
        return respond(ctx, 409, 409, null,
          `库存不足：需要 ${quantity} 个，当前可用 ${available} 个（整单未发货）`);
      }
      if (err.message === 'RACE_CONFLICT') {
        logger.warn(`订单 ${orderId} 取卡失败：并发抢号冲突`);
        return respond(ctx, 409, 409, null, '并发抢号冲突，请重试');
      }
      logger.error(`订单 ${orderId} 分配库存异常: ${err.message}`);
      await notify({
        category: 'delivery',
        level: 'error',
        title: '发货失败：系统异常',
        content: `订单号：${orderId}\n错误：${err.message}\n\n请检查服务日志。`,
        dedupeKey: 'alloc-error',
      });
      return respond(ctx, 500, 500, null, '服务器内部错误');
    }

    logger.info(
      `订单 ${orderId} 发卡成功: 数量=${saleOrder.delivered_count} email=${saleOrder.account_email}${saleOrder.delivered_count > 1 ? ' 等' : ''} ` +
      `buyer=${saleOrder.buyer_name || '-'}(${saleOrder.buyer_id || '-'}) ` +
      `item=${saleOrder.item_id || '-'} amount=${saleOrder.order_amount || '-'} ip=${ip}`,
    );

    // 库存告急：剩余不足 10 个时提醒补货
    const remaining = saleOrderModel.availableCount();
    if (remaining <= 10) {
      await notify({
        category: 'delivery',
        level: 'warning',
        title: '库存告急',
        content: `当前可发货库存仅剩 **${remaining}** 个，请及时补充。`,
        dedupeKey: 'low-stock',
      });
    }

    return respond(ctx, 200, 200, saleOrder.delivery_content, 'ok');
  }

  // ==================== 管理端 ====================

  async listOrders(ctx: Context) {
    const { page = '1', pageSize = '20', search = '', status = 'all', accountId } = ctx.query as Record<string, string>;
    const data = saleOrderModel.list({
      page: parseInt(page, 10) || 1,
      pageSize: parseInt(pageSize, 10) || 20,
      search,
      status: status as any,
      accountId: accountId ? parseInt(accountId, 10) : undefined,
    });
    ctx.body = { code: 200, data, message: 'ok' };
  }

  async stats(ctx: Context) {
    ctx.body = { code: 200, data: saleOrderModel.stats(), message: 'ok' };
  }

  async revokeOrder(ctx: Context) {
    const id = parseInt(ctx.params.id, 10);
    if (!Number.isSafeInteger(id)) {
      ctx.status = 400;
      return ctx.body = { code: 400, data: null, message: '无效的记录 ID' };
    }
    const result = saleOrderModel.revoke(id);
    if (!result.revoked) {
      ctx.status = 404;
      return ctx.body = { code: 404, data: null, message: '记录不存在或已撤销' };
    }
    logger.info(`出售记录 ${id} 已撤销，${result.accountIds.length} 个邮箱回到库存`);
    ctx.body = { code: 200, data: result, message: 'ok' };
  }

  async markSold(ctx: Context) {
    const accountId = parseInt(ctx.params.id, 10);
    if (!Number.isSafeInteger(accountId)) {
      ctx.status = 400;
      return ctx.body = { code: 400, data: null, message: '无效的邮箱 ID' };
    }
    const body = (ctx.request.body ?? {}) as Record<string, unknown>;
    try {
      const order = saleOrderModel.markAccountSold(accountId, {
        orderId: field(body.order_id, 128),
        buyerId: field(body.buyer_id, 128),
        buyerName: field(body.buyer_name, 128),
        cookieId: field(body.cookie_id, 128),
        itemId: field(body.item_id, 128),
        itemDetail: field(body.item_detail, 2000),
        specName: field(body.spec_name, 128),
        specValue: field(body.spec_value, 256),
        orderAmount: field(body.order_amount, 32),
        orderQuantity: field(body.order_quantity, 32),
        separator: settingsModel.getSeparator(),
      });
      ctx.body = { code: 200, data: order, message: 'ok' };
    } catch (err: any) {
      if (err.message === 'ACCOUNT_NOT_FOUND') {
        ctx.status = 404;
        return ctx.body = { code: 404, data: null, message: '邮箱不存在' };
      }
      if (err.message === 'ALREADY_SOLD') {
        ctx.status = 409;
        return ctx.body = { code: 409, data: null, message: '该邮箱已标记为已售出' };
      }
      throw err;
    }
  }

  async markAvailable(ctx: Context) {
    const accountId = parseInt(ctx.params.id, 10);
    if (!Number.isSafeInteger(accountId)) {
      ctx.status = 400;
      return ctx.body = { code: 400, data: null, message: '无效的邮箱 ID' };
    }
    const changed = saleOrderModel.markAccountAvailable(accountId);
    ctx.body = { code: 200, data: { changed }, message: 'ok' };
  }

  async getSettings(ctx: Context) {
    const settings = settingsModel.get();
    const origin = `${ctx.protocol}://${ctx.host}`;
    ctx.body = {
      code: 200,
      data: { ...settings, endpoint: `${origin}/api/delivery/card` },
      message: 'ok',
    };
  }

  async saveSettings(ctx: Context) {
    const body = (ctx.request.body ?? {}) as Record<string, unknown>;
    const patch: { enabled?: boolean; separator?: string } = {};
    if (typeof body.enabled === 'boolean') patch.enabled = body.enabled;
    if (typeof body.separator === 'string') patch.separator = body.separator;
    const settings = settingsModel.save(patch);
    const origin = `${ctx.protocol}://${ctx.host}`;
    ctx.body = {
      code: 200,
      data: { ...settings, endpoint: `${origin}/api/delivery/card` },
      message: 'ok',
    };
  }

  async rotateKey(ctx: Context) {
    settingsModel.rotateApiKey();
    const settings = settingsModel.get();
    const origin = `${ctx.protocol}://${ctx.host}`;
    logger.warn('自动发货 API Key 已重置，闲鱼卡券中的请求头需要同步更新');
    ctx.body = {
      code: 200,
      data: { ...settings, endpoint: `${origin}/api/delivery/card` },
      message: 'ok',
    };
  }
}
