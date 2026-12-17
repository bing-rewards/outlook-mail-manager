import Router from 'koa-router';
import { DeliveryController } from '../controllers/DeliveryController';

export const deliveryPublicRoutes = new Router();
export const deliveryAdminRoutes = new Router();
const ctrl = new DeliveryController();

// 对外：闲鱼卡券取卡入口，用独立 API Key 鉴权（在 auth 中间件中白名单放行）
deliveryPublicRoutes.post('/card', ctrl.claimCard);

// 管理端：需要登录态
deliveryAdminRoutes.get('/orders', ctrl.listOrders);
deliveryAdminRoutes.get('/stats', ctrl.stats);
deliveryAdminRoutes.post('/orders/:id/revoke', ctrl.revokeOrder);
deliveryAdminRoutes.post('/accounts/:id/mark-sold', ctrl.markSold);
deliveryAdminRoutes.post('/accounts/:id/mark-available', ctrl.markAvailable);
deliveryAdminRoutes.get('/settings', ctrl.getSettings);
deliveryAdminRoutes.put('/settings', ctrl.saveSettings);
deliveryAdminRoutes.post('/settings/rotate-key', ctrl.rotateKey);
