import Router from 'koa-router';
import { AuthController } from '../controllers/AuthController';
import { NotificationController } from '../controllers/NotificationController';

export const authRoutes = new Router();
export const notificationRoutes = new Router();
const ctrl = new AuthController();
const notifyCtrl = new NotificationController();

// ---- 免登录 ----
authRoutes.get('/status', ctrl.status);
authRoutes.post('/setup', ctrl.setup);
authRoutes.post('/login', ctrl.login);
authRoutes.post('/verify-totp', ctrl.verifyTotpLogin);

// ---- 需登录 ----
authRoutes.post('/logout', ctrl.logout);
authRoutes.get('/me', ctrl.me);
authRoutes.post('/totp/setup', ctrl.totpSetup);
authRoutes.post('/totp/enable', ctrl.totpEnable);
authRoutes.post('/totp/disable', ctrl.totpDisable);
authRoutes.post('/change-password', ctrl.changePassword);

// ---- 设备（Cookie）管理 ----
authRoutes.get('/sessions', ctrl.listSessions);
authRoutes.delete('/sessions/:id', ctrl.revokeSession);
authRoutes.post('/sessions/revoke-others', ctrl.revokeOtherSessions);

// ---- 企业微信通知配置 ----
notificationRoutes.get('/', notifyCtrl.get);
notificationRoutes.put('/', notifyCtrl.save);
notificationRoutes.post('/test', notifyCtrl.test);
