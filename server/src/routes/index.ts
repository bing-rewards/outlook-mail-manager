import Router from 'koa-router';
import { accountRoutes } from './accounts';
import { mailRoutes } from './mails';
import { proxyRoutes } from './proxies';
import { dashboardRoutes } from './dashboard';
import { authRoutes, notificationRoutes } from './auth';
import { tagRoutes } from './tags';
import { backupRoutes } from './backup';
import { deliveryAdminRoutes, deliveryPublicRoutes } from './delivery';

const router = new Router({ prefix: '/api' });

router.use('/accounts', accountRoutes.routes(), accountRoutes.allowedMethods());
router.use('/mails', mailRoutes.routes(), mailRoutes.allowedMethods());
router.use('/proxies', proxyRoutes.routes(), proxyRoutes.allowedMethods());
router.use('/dashboard', dashboardRoutes.routes(), dashboardRoutes.allowedMethods());
router.use('/auth', authRoutes.routes(), authRoutes.allowedMethods());
router.use('/notifications', notificationRoutes.routes(), notificationRoutes.allowedMethods());
router.use('/tags', tagRoutes.routes(), tagRoutes.allowedMethods());
router.use('/backup', backupRoutes.routes(), backupRoutes.allowedMethods());
router.use('/delivery', deliveryPublicRoutes.routes(), deliveryPublicRoutes.allowedMethods());
router.use('/delivery', deliveryAdminRoutes.routes(), deliveryAdminRoutes.allowedMethods());

export default router;
