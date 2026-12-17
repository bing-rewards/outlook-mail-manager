import { useEffect, useState, useCallback } from 'react';
import { toast } from 'sonner';
import { deliveryApi } from '../../lib/api';
import type { SaleOrder, SaleOrderStats, DeliverySettings } from '../../types';

const fieldClass = 'rounded-md border border-zinc-300 bg-transparent px-2 py-1.5 dark:border-zinc-700';

function fmtTime(value: string | null) {
  return value ? new Date(value).toLocaleString('zh-CN') : '—';
}

/** 闲鱼卡券 POST 请求体模板示例 */
const BODY_TEMPLATE = JSON.stringify(
  {
    order_id: '{order_id}',
    item_id: '{item_id}',
    buyer_id: '{buyer_id}',
    buyer_name: '{buyer_name}',
    cookie_id: '{cookie_id}',
    spec_name: '{spec_name}',
    spec_value: '{spec_value}',
    order_amount: '{order_amount}',
    order_quantity: '{order_quantity}',
  },
  null,
  2,
);

export default function SalesPanel({ onChanged }: { onChanged: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [stats, setStats] = useState<SaleOrderStats | null>(null);
  const [settings, setSettings] = useState<DeliverySettings | null>(null);
  const [orders, setOrders] = useState<SaleOrder[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<'all' | 'delivered' | 'revoked'>('all');
  const [detail, setDetail] = useState<SaleOrder | null>(null);
  const [busy, setBusy] = useState(false);
  const pageSize = 20;

  const loadStats = useCallback(() => {
    deliveryApi.stats().then(setStats).catch(() => {});
  }, []);

  useEffect(() => {
    deliveryApi.settings().then(setSettings).catch(() => {});
    loadStats();
  }, [loadStats]);

  const loadOrders = useCallback(() => {
    if (!open) return;
    deliveryApi.orders({ page, pageSize, search, status })
      .then(data => { setOrders(data.list); setTotal(data.total); })
      .catch(() => toast.error('加载出售记录失败'));
  }, [open, page, pageSize, search, status]);

  useEffect(() => { loadOrders(); }, [loadOrders]);

  // 面板打开时轮询，新订单自动出现
  useEffect(() => {
    if (!open) return;
    const timer = window.setInterval(() => { loadOrders(); loadStats(); }, 10_000);
    return () => window.clearInterval(timer);
  }, [open, loadOrders, loadStats]);

  const copy = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(`${label}已复制`);
    } catch {
      toast.error('复制失败');
    }
  };

  const handleRevoke = async (order: SaleOrder) => {
    const count = order.delivered_count || 1;
    const who = count > 1 ? `${count} 个邮箱` : `邮箱 ${order.account_email}`;
    if (!confirm(`确定撤销订单 ${order.order_id} 的发卡记录吗？\n${who} 会回到未售出库存。`)) return;
    setBusy(true);
    try {
      await deliveryApi.revoke(order.id);
      toast.success(`已撤销，${count} 个邮箱回到库存`);
      loadOrders();
      loadStats();
      await onChanged();
    } catch (e: any) {
      toast.error(e.message || '撤销失败');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleEnabled = async (enabled: boolean) => {
    setBusy(true);
    try {
      setSettings(await deliveryApi.saveSettings({ enabled }));
      toast.success(enabled ? '自动发货接口已启用' : '自动发货接口已停用');
    } catch (e: any) {
      toast.error(e.message || '保存失败');
    } finally {
      setBusy(false);
    }
  };

  const handleRotateKey = async () => {
    if (!confirm('重置 API Key 后，闲鱼卡券里的请求头需要同步更新，否则取卡会失败。确定重置吗？')) return;
    setBusy(true);
    try {
      setSettings(await deliveryApi.rotateKey());
      toast.success('API Key 已重置，请同步更新闲鱼卡券配置');
    } catch (e: any) {
      toast.error(e.message || '重置失败');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="glass-card p-4 space-y-3 text-sm" aria-label="自动发货">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="font-medium text-zinc-900 dark:text-zinc-100">闲鱼自动发货</h2>
        {stats && (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="px-2 py-1 rounded-full bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400">
              可发货库存 {stats.availableAccounts}
            </span>
            <span className="px-2 py-1 rounded-full bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400">
              已售出 {stats.soldAccounts}
            </span>
            <span className="px-2 py-1 rounded-full bg-zinc-100 text-zinc-600 dark:bg-zinc-700 dark:text-zinc-300">
              今日成交 {stats.today}
            </span>
          </div>
        )}
        <button
          type="button"
          onClick={() => setOpen(!open)}
          className="ml-auto rounded-md border border-zinc-300 dark:border-zinc-700 px-3 py-1.5 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
        >
          {open ? '收起' : '展开配置与记录'}
        </button>
      </div>

      {open && (
        <div className="space-y-4 pt-2 border-t border-zinc-200 dark:border-zinc-800">
          {/* ============ 对接配置 ============ */}
          {settings && (
            <div className="space-y-3">
              <label className="inline-flex items-center gap-2 font-medium">
                <input
                  type="checkbox"
                  checked={settings.enabled}
                  disabled={busy}
                  onChange={e => handleToggleEnabled(e.target.checked)}
                />
                启用取卡接口
              </label>

              <div className="grid gap-2 md:grid-cols-[auto_1fr_auto] md:items-center">
                <span className="text-zinc-500 dark:text-zinc-400">接口地址</span>
                <code className="px-2 py-1.5 rounded bg-zinc-100 dark:bg-zinc-800 text-xs font-mono break-all">
                  POST {settings.endpoint}
                </code>
                <button className={fieldClass} onClick={() => copy(settings.endpoint, '接口地址')}>复制</button>

                <span className="text-zinc-500 dark:text-zinc-400">API Key</span>
                <code className="px-2 py-1.5 rounded bg-zinc-100 dark:bg-zinc-800 text-xs font-mono break-all">
                  {settings.apiKey}
                </code>
                <div className="flex gap-1.5">
                  <button className={fieldClass} onClick={() => copy(settings.apiKey, 'API Key')}>复制</button>
                  <button className={`${fieldClass} text-red-600 dark:text-red-400`} disabled={busy} onClick={handleRotateKey}>
                    重置
                  </button>
                </div>
              </div>

              <div className="rounded-lg bg-zinc-50 dark:bg-zinc-800/50 p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium">闲鱼卡券配置示例</span>
                  <button className={fieldClass} onClick={() => copy(BODY_TEMPLATE, '请求体模板')}>复制请求体</button>
                </div>
                <ol className="list-decimal list-inside space-y-1 text-xs text-zinc-600 dark:text-zinc-400">
                  <li>卡券类型选 <b>API接口</b>，请求方法选 <b>POST</b>，地址填上面的接口地址</li>
                  <li>请求头（headers）加一条：<code className="px-1 rounded bg-zinc-200 dark:bg-zinc-700">X-API-Key</code> = 上面的 API Key</li>
                  <li>请求体（params/body）粘贴上面的模板，<b>order_id 必须保留</b>——它是防重复发号的幂等键</li>
                  <li><code className="px-1 rounded bg-zinc-200 dark:bg-zinc-700">order_quantity</code> 决定发几个邮箱：买 3 个就返回 3 行，库存不足整单拒绝（409）</li>
                  <li>响应取值字段（response_field）填 <code className="px-1 rounded bg-zinc-200 dark:bg-zinc-700">data</code></li>
                  <li>超时建议 10 秒以上；库存耗尽会返回 409，闲鱼不会重试</li>
                </ol>
              </div>
            </div>
          )}

          {/* ============ 出售记录 ============ */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium">出售记录</span>
              <input
                type="text"
                value={search}
                onChange={e => { setSearch(e.target.value); setPage(1); }}
                placeholder="搜索订单号 / 邮箱 / 买家 / 商品"
                className={`${fieldClass} w-56`}
              />
              <select
                aria-label="记录状态"
                className={fieldClass}
                value={status}
                onChange={e => { setStatus(e.target.value as any); setPage(1); }}
              >
                <option value="all">全部状态</option>
                <option value="delivered">已发卡</option>
                <option value="revoked">已撤销</option>
              </select>
              <button className={fieldClass} onClick={() => { loadOrders(); loadStats(); }}>刷新</button>
            </div>

            {orders.length === 0 ? (
              <p className="text-zinc-400 py-6 text-center">暂无出售记录</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="text-zinc-500 dark:text-zinc-400">
                      <th className="pr-3 py-2">时间</th>
                      <th className="pr-3 py-2">订单号</th>
                      <th className="pr-3 py-2">邮箱</th>
                      <th className="pr-3 py-2">买家</th>
                      <th className="pr-3 py-2">商品 / 规格</th>
                      <th className="pr-3 py-2">金额</th>
                      <th className="pr-3 py-2">请求</th>
                      <th className="pr-3 py-2">状态</th>
                      <th className="py-2"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {orders.map(order => (
                      <tr key={order.id} className="border-t border-zinc-200 dark:border-zinc-800">
                        <td className="pr-3 py-2 whitespace-nowrap tabular-nums">{fmtTime(order.created_at)}</td>
                        <td className="pr-3 py-2 font-mono max-w-[160px] truncate" title={order.order_id}>{order.order_id}</td>
                        <td className="pr-3 py-2 max-w-[180px] truncate" title={order.account_email}>
                          {order.delivered_count > 1 ? (
                            <span title={order.account_email}>
                              {order.account_email}
                              <span className="ml-1 px-1.5 py-0.5 rounded-full bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400">
                                共 {order.delivered_count} 个
                              </span>
                            </span>
                          ) : order.account_email}
                        </td>
                        <td className="pr-3 py-2 max-w-[160px] truncate" title={order.buyer_name || order.buyer_id}>
                          {order.buyer_name || order.buyer_id || '—'}
                        </td>
                        <td className="pr-3 py-2 max-w-[180px] truncate" title={order.item_detail || order.item_id}>
                          {order.item_id || '—'}
                          {order.spec_name && <span className="text-zinc-400"> · {order.spec_name}:{order.spec_value}</span>}
                        </td>
                        <td className="pr-3 py-2 whitespace-nowrap">
                          {order.order_amount ? `¥${order.order_amount}` : '—'}
                          <span className="text-zinc-400"> ×{order.delivered_count || order.order_quantity || 1}</span>
                        </td>
                        <td className="pr-3 py-2 whitespace-nowrap">
                          {order.request_count > 1 ? (
                            <span className="text-amber-600 dark:text-amber-400" title="闲鱼重试次数，幂等返回同一份卡券">
                              {order.request_count} 次
                            </span>
                          ) : '1 次'}
                        </td>
                        <td className="pr-3 py-2 whitespace-nowrap">
                          {order.status === 'delivered' ? (
                            <span className="px-1.5 py-0.5 rounded-full bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400">已发卡</span>
                          ) : (
                            <span className="px-1.5 py-0.5 rounded-full bg-zinc-100 text-zinc-500 dark:bg-zinc-700 dark:text-zinc-400">已撤销</span>
                          )}
                        </td>
                        <td className="py-2 whitespace-nowrap text-right">
                          <button className="text-blue-600 dark:text-blue-400 hover:underline mr-2" onClick={() => setDetail(order)}>详情</button>
                          {order.status === 'delivered' && (
                            <button className="text-red-600 dark:text-red-400 hover:underline" disabled={busy} onClick={() => handleRevoke(order)}>撤销</button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {total > pageSize && (
              <div className="flex items-center gap-3">
                <button className={fieldClass} disabled={page <= 1} onClick={() => setPage(page - 1)}>上一页</button>
                <span>{page} / {Math.ceil(total / pageSize)}</span>
                <button className={fieldClass} disabled={page * pageSize >= total} onClick={() => setPage(page + 1)}>下一页</button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ============ 订单详情 ============ */}
      {detail && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50"
          onClick={() => setDetail(null)}
        >
          <div
            className="bg-white dark:bg-zinc-900 rounded-xl shadow-2xl w-full max-w-2xl mx-4 p-6 max-h-[85vh] overflow-y-auto"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-semibold">出售记录详情</h3>
              <button onClick={() => setDetail(null)} className="text-zinc-400 hover:text-zinc-600">✕</button>
            </div>
            <dl className="grid grid-cols-[110px_1fr] gap-y-2 gap-x-3 text-sm">
              {[
                ['订单号', detail.order_id],
                ['买家昵称', detail.buyer_name || '—'],
                ['买家 ID', detail.buyer_id || '—'],
                ['闲鱼账号', detail.cookie_id || '—'],
                ['商品 ID', detail.item_id || '—'],
                ['商品详情', detail.item_detail || '—'],
                ['规格', detail.spec_name ? `${detail.spec_name}: ${detail.spec_value}` : '—'],
                ['金额', detail.order_amount ? `¥${detail.order_amount}` : '—'],
                ['购买数量', detail.order_quantity || String(detail.requested_quantity || 1)],
                ['实发数量', `${detail.delivered_count || 1} 个`],
                ['请求次数', `${detail.request_count} 次`],
                ['来源 IP', detail.request_ip || '—'],
                ['发卡时间', fmtTime(detail.created_at)],
              ].map(([label, value]) => (
                <div key={label as string} className="contents">
                  <dt className="text-zinc-500 dark:text-zinc-400">{label}</dt>
                  <dd className="break-all">{value}</dd>
                </div>
              ))}
              {detail.items && detail.items.length > 0 && (
                <>
                  <dt className="text-zinc-500 dark:text-zinc-400">发放邮箱</dt>
                  <dd>
                    <ol className="space-y-1">
                      {detail.items.map((item, index) => (
                        <li key={item.id} className="flex items-center gap-2 text-xs">
                          <span className="shrink-0 w-5 text-zinc-400 tabular-nums">{index + 1}.</span>
                          <code className="px-1.5 py-0.5 rounded bg-zinc-100 dark:bg-zinc-800 font-mono break-all">
                            {item.account_email}
                          </code>
                          {item.account_id == null && (
                            <span className="text-zinc-400" title="邮箱已被删除">已删除</span>
                          )}
                        </li>
                      ))}
                    </ol>
                  </dd>
                </>
              )}
              <dt className="text-zinc-500 dark:text-zinc-400">卡券内容</dt>
              <dd>
                <pre className="p-2 rounded bg-zinc-100 dark:bg-zinc-800 text-xs font-mono whitespace-pre-wrap break-all">{detail.delivery_content || '—'}</pre>
              </dd>
              <dt className="text-zinc-500 dark:text-zinc-400">原始请求</dt>
              <dd>
                <pre className="p-2 rounded bg-zinc-100 dark:bg-zinc-800 text-xs font-mono whitespace-pre-wrap break-all max-h-48 overflow-y-auto">{detail.request_raw || '—'}</pre>
              </dd>
            </dl>
          </div>
        </div>
      )}
    </section>
  );
}
