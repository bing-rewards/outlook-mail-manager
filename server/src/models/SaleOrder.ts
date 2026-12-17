import db from '../database';
import { SaleOrder, SaleOrderItem, SaleOrderStats, PaginatedResponse } from '../types';

export interface SaleOrderListFilter {
  page?: number;
  pageSize?: number;
  search?: string;
  status?: 'all' | 'delivered' | 'revoked';
  accountId?: number;
}

export interface MarkSoldInput {
  /** 仅手动标记时使用；自动分配库存时由 FIFO 选出，不需要传 */
  accountId?: number;
  orderId?: string;
  buyerId?: string;
  buyerName?: string;
  cookieId?: string;
  itemId?: string;
  itemDetail?: string;
  specName?: string;
  specValue?: string;
  orderAmount?: string;
  orderQuantity?: string;
  /** 需要分配的邮箱个数；缺省 1 */
  quantity?: number;
  requestRaw?: string;
  requestIp?: string;
  /** 四段式分隔符 */
  separator?: string;
}

/** 单笔分配上限，防止误传超大数量把库存一次抽干 */
export const MAX_QUANTITY = 100;

const ORDER_COLUMNS = `
  id, order_id, account_id, account_email, buyer_id, buyer_name, cookie_id,
  item_id, item_detail, spec_name, spec_value, order_amount, order_quantity,
  requested_quantity, delivered_count, delivery_content, request_raw, request_ip,
  request_count, status, created_at, updated_at
`;

interface RawAccount {
  id: number;
  email: string;
  password: string;
  client_id: string;
  refresh_token: string;
}

/** 四段式：邮箱----密码----客户端ID----刷新令牌 */
function formatAccount(account: RawAccount, separator: string): string {
  return [account.email, account.password, account.client_id, account.refresh_token].join(separator);
}

export class SaleOrderModel {
  /** 按闲鱼订单号查已发放记录（幂等键） */
  findByOrderId(orderId: string): SaleOrder | undefined {
    const order = db.prepare(`SELECT ${ORDER_COLUMNS} FROM sale_orders WHERE order_id = ?`)
      .get(orderId) as SaleOrder | undefined;
    return order ? this.withItems(order) : undefined;
  }

  getById(id: number): SaleOrder | undefined {
    const order = db.prepare(`SELECT ${ORDER_COLUMNS} FROM sale_orders WHERE id = ?`)
      .get(id) as SaleOrder | undefined;
    return order ? this.withItems(order) : undefined;
  }

  private withItems(order: SaleOrder): SaleOrder {
    const items = db.prepare(`
      SELECT id, sale_order_id, account_id, account_email, seq, created_at
      FROM sale_order_items WHERE sale_order_id = ? ORDER BY seq, id
    `).all(order.id) as SaleOrderItem[];
    return { ...order, items };
  }

  /** 记录一次重复请求，返回累计请求次数 */
  touchRepeat(orderId: string): number {
    db.prepare(`
      UPDATE sale_orders SET request_count = request_count + 1, updated_at = CURRENT_TIMESTAMP
      WHERE order_id = ?
    `).run(orderId);
    const row = db.prepare('SELECT request_count FROM sale_orders WHERE order_id = ?')
      .get(orderId) as { request_count: number } | undefined;
    return row?.request_count ?? 0;
  }

  /**
   * 原子地为一个订单分配 N 个未售出邮箱并写入出售记录。
   * 整个操作在单个事务内完成：库存不足或并发抢号失败时整单回滚，不会发出部分邮箱。
   */
  allocate(input: MarkSoldInput): SaleOrder {
    const quantity = Math.min(MAX_QUANTITY, Math.max(1, Math.floor(input.quantity ?? 1)));

    const tx = db.transaction((payload: MarkSoldInput): SaleOrder => {
      // 1. 按 FIFO 取出 N 个「未售出 + 状态正常」的邮箱
      //    只取 status = 'active'：inactive 是手动停用，error 是令牌刷新失败，
      //    这两类都不应发给买家。
      const accounts = db.prepare(`
        SELECT id, email, password, client_id, refresh_token
        FROM accounts
        WHERE sold_status = 'available' AND status = 'active'
        ORDER BY id ASC LIMIT ?
      `).all(quantity) as RawAccount[];

      // 2. 库存不足整单拒绝：宁可不发，也不能少发——买家付了 N 份钱只拿到一部分更难处理
      if (accounts.length < quantity) {
        throw new Error('NO_STOCK');
      }

      // 3. 逐个条件更新抢号，任一失败即抛错让事务整体回滚
      const claim = db.prepare(`
        UPDATE accounts SET sold_status = 'sold', sold_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
        WHERE id = ? AND sold_status = 'available'
      `);
      for (const account of accounts) {
        if (claim.run(account.id).changes !== 1) {
          throw new Error('RACE_CONFLICT');
        }
      }

      const orderId = payload.orderId || `manual-${accounts[0].id}-${Date.now()}`;
      const separator = payload.separator || '----';
      // 每行一个邮箱，买家复制即可直接导入
      const deliveryContent = accounts.map(a => formatAccount(a, separator)).join('\n');

      // 4. 写入订单主记录（account_id/account_email 保留首个，用于列表快速展示）
      const result = db.prepare(`
        INSERT INTO sale_orders (
          order_id, account_id, account_email, buyer_id, buyer_name, cookie_id,
          item_id, item_detail, spec_name, spec_value, order_amount, order_quantity,
          requested_quantity, delivered_count, delivery_content, request_raw, request_ip, status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'delivered')
      `).run(
        orderId, accounts[0].id, accounts[0].email,
        payload.buyerId || '', payload.buyerName || '', payload.cookieId || '',
        payload.itemId || '', payload.itemDetail || '', payload.specName || '', payload.specValue || '',
        payload.orderAmount || '', payload.orderQuantity || '',
        quantity, accounts.length, deliveryContent,
        payload.requestRaw || '', payload.requestIp || '',
      );
      const saleOrderId = result.lastInsertRowid as number;

      // 5. 写入明细并回填账户关联
      const insertItem = db.prepare(`
        INSERT INTO sale_order_items (sale_order_id, account_id, account_email, seq)
        VALUES (?, ?, ?, ?)
      `);
      const linkAccount = db.prepare('UPDATE accounts SET sale_order_id = ? WHERE id = ?');
      accounts.forEach((account, index) => {
        insertItem.run(saleOrderId, account.id, account.email, index);
        linkAccount.run(saleOrderId, account.id);
      });

      return this.getById(saleOrderId)!;
    });

    return tx(input);
  }

  /** 撤销一条出售记录，订单下所有邮箱回到未售出库存 */
  revoke(id: number): { revoked: boolean; accountIds: number[] } {
    const tx = db.transaction((saleOrderId: number) => {
      const order = this.getById(saleOrderId);
      if (!order || order.status === 'revoked') {
        return { revoked: false, accountIds: [] };
      }

      const items = db.prepare('SELECT account_id FROM sale_order_items WHERE sale_order_id = ?')
        .all(saleOrderId) as { account_id: number | null }[];
      // 兼容迁移前只有主表 account_id 的老记录
      const accountIds = items.map(i => i.account_id).filter((v): v is number => v != null);
      if (accountIds.length === 0 && order.account_id != null) accountIds.push(order.account_id);

      db.prepare(`
        UPDATE sale_orders SET status = 'revoked', updated_at = CURRENT_TIMESTAMP WHERE id = ?
      `).run(saleOrderId);

      const release = db.prepare(`
        UPDATE accounts SET sold_status = 'available', sold_at = NULL, sale_order_id = NULL,
          updated_at = CURRENT_TIMESTAMP WHERE id = ?
      `);
      for (const accountId of accountIds) release.run(accountId);

      return { revoked: true, accountIds };
    });
    return tx(id);
  }

  /** 手动把指定邮箱标记为已售出（不分配新库存） */
  markAccountSold(accountId: number, input: Partial<MarkSoldInput>): SaleOrder {
    const tx = db.transaction((): SaleOrder => {
      const account = db.prepare(`
        SELECT id, email, password, client_id, refresh_token, sold_status FROM accounts WHERE id = ?
      `).get(accountId) as (RawAccount & { sold_status: string }) | undefined;
      if (!account) throw new Error('ACCOUNT_NOT_FOUND');
      if (account.sold_status === 'sold') throw new Error('ALREADY_SOLD');

      const orderId = input.orderId?.trim() || `manual-${account.id}-${Date.now()}`;
      const separator = input.separator || '----';
      const result = db.prepare(`
        INSERT INTO sale_orders (
          order_id, account_id, account_email, buyer_id, buyer_name, cookie_id,
          item_id, item_detail, spec_name, spec_value, order_amount, order_quantity,
          requested_quantity, delivered_count, delivery_content, request_raw, request_ip, status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', '', 'delivered')
      `).run(
        orderId, account.id, account.email,
        input.buyerId || '', input.buyerName || '', input.cookieId || '',
        input.itemId || '', input.itemDetail || '', input.specName || '', input.specValue || '',
        input.orderAmount || '', input.orderQuantity || '',
        1, 1, formatAccount(account, separator),
      );
      const saleOrderId = result.lastInsertRowid as number;

      db.prepare(`
        INSERT INTO sale_order_items (sale_order_id, account_id, account_email, seq)
        VALUES (?, ?, ?, 0)
      `).run(saleOrderId, account.id, account.email);
      db.prepare(`
        UPDATE accounts SET sold_status = 'sold', sold_at = CURRENT_TIMESTAMP, sale_order_id = ?,
          updated_at = CURRENT_TIMESTAMP WHERE id = ?
      `).run(saleOrderId, account.id);

      return this.getById(saleOrderId)!;
    });
    return tx();
  }

  /** 手动把邮箱改回未售出（关联的出售记录标为已撤销） */
  markAccountAvailable(accountId: number): boolean {
    const tx = db.transaction((): boolean => {
      const changes = db.prepare(`
        UPDATE accounts SET sold_status = 'available', sold_at = NULL, sale_order_id = NULL,
          updated_at = CURRENT_TIMESTAMP WHERE id = ?
      `).run(accountId).changes;
      db.prepare(`
        UPDATE sale_orders SET status = 'revoked', updated_at = CURRENT_TIMESTAMP
        WHERE id IN (
          SELECT sale_order_id FROM sale_order_items WHERE account_id = ?
        ) AND status = 'delivered'
      `).run(accountId);
      return changes === 1;
    });
    return tx();
  }

  list(filter: SaleOrderListFilter = {}): PaginatedResponse<SaleOrder> {
    const page = Math.max(1, filter.page ?? 1);
    const pageSize = Math.min(200, Math.max(1, filter.pageSize ?? 20));
    const conditions: string[] = [];
    const params: any[] = [];

    if (filter.status && filter.status !== 'all') {
      conditions.push('status = ?');
      params.push(filter.status);
    }
    if (filter.accountId != null) {
      conditions.push('id IN (SELECT sale_order_id FROM sale_order_items WHERE account_id = ?)');
      params.push(filter.accountId);
    }
    if (filter.search) {
      conditions.push(`(
        order_id LIKE ? OR account_email LIKE ? OR buyer_name LIKE ? OR buyer_id LIKE ? OR item_id LIKE ?
        OR id IN (SELECT sale_order_id FROM sale_order_items WHERE account_email LIKE ?)
      )`);
      const like = `%${filter.search}%`;
      params.push(like, like, like, like, like, like);
    }

    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const total = (db.prepare(`SELECT COUNT(*) AS c FROM sale_orders ${where}`).get(...params) as any).c;
    const list = db.prepare(`
      SELECT ${ORDER_COLUMNS} FROM sale_orders ${where}
      ORDER BY id DESC LIMIT ? OFFSET ?
    `).all(...params, pageSize, (page - 1) * pageSize) as SaleOrder[];

    return { list: list.map(order => this.withItems(order)), total, page, pageSize };
  }

  stats(): SaleOrderStats {
    const total = (db.prepare("SELECT COUNT(*) AS c FROM sale_orders WHERE status = 'delivered'").get() as any).c;
    const today = (db.prepare(`
      SELECT COUNT(*) AS c FROM sale_orders
      WHERE status = 'delivered' AND date(created_at) = date('now', 'localtime')
    `).get() as any).c;
    const revoked = (db.prepare("SELECT COUNT(*) AS c FROM sale_orders WHERE status = 'revoked'").get() as any).c;
    const soldAccounts = (db.prepare("SELECT COUNT(*) AS c FROM accounts WHERE sold_status = 'sold'").get() as any).c;
    const availableAccounts = (db.prepare(`
      SELECT COUNT(*) AS c FROM accounts WHERE sold_status = 'available' AND status = 'active'
    `).get() as any).c;
    return { total, today, revoked, soldAccounts, availableAccounts };
  }

  /** 可发货库存数量（未售出 + 状态正常） */
  availableCount(): number {
    return (db.prepare(`
      SELECT COUNT(*) AS c FROM accounts WHERE sold_status = 'available' AND status = 'active'
    `).get() as any).c;
  }
}
