import { Context, Next } from 'koa';
import { AdminUserModel } from '../models/AdminUser';
import { SessionModel } from '../models/Session';

const userModel = new AdminUserModel();
const sessionModel = new SessionModel();

/** 免登录路径：登录流程本身与对外取卡接口（后者用 X-API-Key 自鉴权） */
const PUBLIC_PATHS = new Set([
  '/api/auth/status',
  '/api/auth/setup',
  '/api/auth/login',
  '/api/auth/verify-totp',
]);

export interface AuthUser {
  id: number;
  username: string;
}

declare module 'koa' {
  interface DefaultState {
    user?: AuthUser;
  }
}

export async function authMiddleware(ctx: Context, next: Next) {
  // 前端静态资源直接放行
  if (!ctx.path.startsWith('/api')) return next();

  // 对外取卡接口走自己的 API Key 校验
  if (ctx.path === '/api/delivery/card' && ctx.method === 'POST') return next();

  const initialized = userModel.isInitialized();

  // 未初始化：只放行初始化相关接口，其余一律 403 引导去创建管理员
  if (!initialized) {
    if (ctx.path === '/api/auth/status' || ctx.path === '/api/auth/setup') return next();
    ctx.status = 403;
    ctx.body = { code: 403, data: null, message: '系统尚未初始化，请先创建管理员账号' };
    return;
  }

  if (PUBLIC_PATHS.has(ctx.path)) return next();

  const token = ctx.get('Authorization')?.replace(/^Bearer\s+/i, '') || '';
  const session = sessionModel.validate(token);
  if (!session) {
    ctx.status = 401;
    ctx.body = { code: 401, data: null, message: '登录已失效，请重新登录' };
    return;
  }

  const user = userModel.findById(session.userId);
  if (!user) {
    ctx.status = 401;
    ctx.body = { code: 401, data: null, message: '账号不存在' };
    return;
  }
  ctx.state.user = { id: user.id, username: user.username };
  return next();
}
