import { Context } from 'koa';
import crypto from 'crypto';
import QRCode from 'qrcode';
import {
  AdminUserModel, generateTotpSecret, verifyTotp, verifyPassword,
  buildOtpAuthUri, generateRecoveryCodes,
} from '../models/AdminUser';
import { SessionModel } from '../models/Session';
import { notify } from '../services/NotificationService';
import logger from '../utils/logger';

const userModel = new AdminUserModel();
const sessionModel = new SessionModel();

/** 登录第一步通过后颁发的临时令牌，5 分钟内用于提交 2FA 验证码 */
interface PendingLogin {
  userId: number;
  username: string;
  ip: string;
  userAgent: string;
  expiresAt: number;
}
const pendingLogins = new Map<string, PendingLogin>();
const PENDING_TTL_MS = 5 * 60 * 1000;

/** 登录失败计数：连续失败 5 次锁定 15 分钟 */
const failedAttempts = new Map<string, { count: number; lockedUntil: number }>();
const MAX_ATTEMPTS = 5;
const LOCK_MS = 15 * 60 * 1000;

function prunePending() {
  const now = Date.now();
  for (const [key, value] of pendingLogins) {
    if (value.expiresAt <= now) pendingLogins.delete(key);
  }
}

function clientIp(ctx: Context): string {
  const forwarded = ctx.get('x-forwarded-for');
  return (forwarded ? forwarded.split(',')[0].trim() : ctx.ip) || '';
}

function checkRateLimit(key: string): { allowed: boolean; retryAfterSeconds: number } {
  const record = failedAttempts.get(key);
  if (!record) return { allowed: true, retryAfterSeconds: 0 };
  if (record.lockedUntil > Date.now()) {
    return { allowed: false, retryAfterSeconds: Math.ceil((record.lockedUntil - Date.now()) / 1000) };
  }
  if (record.lockedUntil !== 0) failedAttempts.delete(key);
  return { allowed: true, retryAfterSeconds: 0 };
}

function recordFailure(key: string): number {
  const record = failedAttempts.get(key) ?? { count: 0, lockedUntil: 0 };
  record.count += 1;
  if (record.count >= MAX_ATTEMPTS) {
    record.lockedUntil = Date.now() + LOCK_MS;
    record.count = 0;
  }
  failedAttempts.set(key, record);
  return record.count;
}

function clearFailures(key: string) {
  failedAttempts.delete(key);
}

export class AuthController {
  /** 系统是否已完成初始化（未初始化时前端展示创建管理员向导） */
  async status(ctx: Context) {
    const initialized = userModel.isInitialized();
    ctx.body = {
      code: 200,
      data: { initialized, authenticated: !!ctx.state.user },
      message: 'ok',
    };
  }

  /** 初始化向导：创建唯一的管理员账号 */
  async setup(ctx: Context) {
    if (userModel.isInitialized()) {
      ctx.status = 409;
      return ctx.body = { code: 409, data: null, message: '系统已完成初始化，无法重复创建管理员' };
    }
    const { username, password } = (ctx.request.body ?? {}) as Record<string, unknown>;
    const name = typeof username === 'string' ? username.trim() : '';
    const pwd = typeof password === 'string' ? password : '';

    if (!/^[a-zA-Z0-9_.-]{3,32}$/.test(name)) {
      ctx.status = 400;
      return ctx.body = { code: 400, data: null, message: '用户名需为 3-32 位字母、数字、下划线或连字符' };
    }
    if (pwd.length < 8) {
      ctx.status = 400;
      return ctx.body = { code: 400, data: null, message: '密码至少 8 位' };
    }

    const user = userModel.create(name, pwd);
    const token = sessionModel.create(user.id, ctx.get('user-agent'), clientIp(ctx));
    userModel.touchLogin(user.id);

    logger.warn(`系统初始化完成，管理员账号已创建: ${name} ip=${clientIp(ctx)}`);
    await notify({
      category: 'security',
      level: 'warning',
      title: '系统初始化完成',
      content: `管理员账号 **${name}** 已创建\n来源 IP：${clientIp(ctx)}\n\n请立即完成 2FA 绑定，未绑定前账号安全性较低。`,
    });

    ctx.body = {
      code: 200,
      data: { token, user: userModel.toPublic(user) },
      message: 'ok',
    };
  }

  /** 登录第一步：用户名 + 密码。已启用 2FA 时返回 needTotp */
  async login(ctx: Context) {
    const { username, password } = (ctx.request.body ?? {}) as Record<string, unknown>;
    const name = typeof username === 'string' ? username.trim() : '';
    const pwd = typeof password === 'string' ? password : '';
    const ip = clientIp(ctx);
    const rateKey = `${ip}:${name}`;

    const rate = checkRateLimit(rateKey);
    if (!rate.allowed) {
      ctx.status = 429;
      return ctx.body = {
        code: 429, data: null,
        message: `登录失败次数过多，请 ${Math.ceil(rate.retryAfterSeconds / 60)} 分钟后再试`,
      };
    }

    const user = userModel.findByUsername(name);
    // 用户不存在时也走一次哈希校验，避免通过响应时间探测用户名是否存在
    const ok = user ? verifyPassword(pwd, user.password_hash) : verifyPassword(pwd, 'scrypt$16384$8$1$00$00');
    if (!user || !ok) {
      const count = recordFailure(rateKey);
      logger.warn(`登录失败: username=${name} ip=${ip} 累计失败=${count}`);
      if (count === 0) {
        await notify({
          category: 'security',
          level: 'error',
          title: '登录失败次数过多，账号已临时锁定',
          content: `用户名：**${name || '(空)'}**\n来源 IP：${ip}\n\n已连续失败 ${MAX_ATTEMPTS} 次，锁定 ${LOCK_MS / 60000} 分钟。`,
          dedupeKey: `lockout-${ip}`,
        });
      }
      ctx.status = 401;
      return ctx.body = { code: 401, data: null, message: '用户名或密码错误' };
    }

    clearFailures(rateKey);

    // 未启用 2FA：直接发会话（前端会引导去绑定）
    if (!user.totp_enabled) {
      const token = sessionModel.create(user.id, ctx.get('user-agent'), ip);
      userModel.touchLogin(user.id);
      await notify({
        category: 'security',
        level: 'warning',
        title: '登录成功（账号尚未绑定 2FA）',
        content: `账号：**${user.username}**\n来源 IP：${ip}\n设备：${ctx.get('user-agent').slice(0, 80) || '未知'}`,
        dedupeKey: `login-${user.id}`,
      });
      return ctx.body = {
        code: 200,
        data: { token, needTotp: false, user: userModel.toPublic(user) },
        message: 'ok',
      };
    }

    // 已启用 2FA：发临时令牌，等第二步验证码
    prunePending();
    const pendingToken = crypto.randomBytes(24).toString('hex');
    pendingLogins.set(pendingToken, {
      userId: user.id,
      username: user.username,
      ip,
      userAgent: ctx.get('user-agent'),
      expiresAt: Date.now() + PENDING_TTL_MS,
    });
    ctx.body = {
      code: 200,
      data: { needTotp: true, pendingToken, username: user.username },
      message: 'ok',
    };
  }

  /** 登录第二步：提交 TOTP 验证码或备用恢复码，换取正式会话 */
  async verifyTotpLogin(ctx: Context) {
    const { pendingToken, code } = (ctx.request.body ?? {}) as Record<string, unknown>;
    const key = typeof pendingToken === 'string' ? pendingToken : '';
    const input = typeof code === 'string' ? code.trim() : '';
    const ip = clientIp(ctx);
    const rateKey = `${ip}:totp`;

    const rate = checkRateLimit(rateKey);
    if (!rate.allowed) {
      ctx.status = 429;
      return ctx.body = { code: 429, data: null, message: '验证码错误次数过多，请稍后再试' };
    }

    prunePending();
    const pending = pendingLogins.get(key);
    if (!pending) {
      ctx.status = 401;
      return ctx.body = { code: 401, data: null, message: '登录会话已过期，请重新输入密码' };
    }

    const user = userModel.findByUsername(pending.username);
    if (!user) {
      pendingLogins.delete(key);
      ctx.status = 401;
      return ctx.body = { code: 401, data: null, message: '账号不存在' };
    }

    let passed = false;
    let usedRecovery = false;
    if (verifyTotp(user.totp_secret, input)) {
      passed = true;
    } else if (userModel.consumeRecoveryCode(user.id, input)) {
      passed = true;
      usedRecovery = true;
    }

    if (!passed) {
      const count = recordFailure(rateKey);
      logger.warn(`2FA 验证失败: username=${user.username} ip=${ip} 累计失败=${count}`);
      ctx.status = 401;
      return ctx.body = { code: 401, data: null, message: '验证码或恢复码错误' };
    }

    clearFailures(rateKey);
    pendingLogins.delete(key);

    const token = sessionModel.create(user.id, pending.userAgent, ip);
    userModel.touchLogin(user.id);

    const remaining = userModel.remainingRecoveryCodes(user.id);
    logger.info(`登录成功: username=${user.username} ip=${ip} 方式=${usedRecovery ? '恢复码' : 'TOTP'}`);
    await notify({
      category: 'security',
      level: usedRecovery ? 'warning' : 'info',
      title: usedRecovery ? '使用备用恢复码登录' : '登录成功',
      content: `账号：**${user.username}**\n来源 IP：${ip}\n设备：${pending.userAgent.slice(0, 80) || '未知'}`
        + (usedRecovery ? `\n\n⚠️ 已消耗一个恢复码，剩余 ${remaining} 个。` : ''),
      dedupeKey: `login-${user.id}`,
    });

    ctx.body = {
      code: 200,
      data: { token, user: userModel.toPublic(user), usedRecovery, remainingRecoveryCodes: remaining },
      message: 'ok',
    };
  }

  /** 退出当前设备 */
  async logout(ctx: Context) {
    const token = ctx.get('Authorization')?.replace('Bearer ', '') || '';
    const session = sessionModel.validate(token);
    if (session) sessionModel.revoke(session.sessionId, session.userId);
    ctx.body = { code: 200, data: { loggedOut: true }, message: 'ok' };
  }

  /** 当前登录账号信息 */
  async me(ctx: Context) {
    const user = ctx.state.user;
    if (!user) {
      ctx.status = 401;
      return ctx.body = { code: 401, data: null, message: '未登录' };
    }
    const row = userModel.findByUsername(user.username);
    ctx.body = {
      code: 200,
      data: {
        user: userModel.toPublic(row!),
        remainingRecoveryCodes: userModel.remainingRecoveryCodes(row!.id),
      },
      message: 'ok',
    };
  }

  /** 生成 TOTP 密钥与二维码（绑定第一步） */
  async totpSetup(ctx: Context) {
    const user = ctx.state.user;
    if (!user) {
      ctx.status = 401;
      return ctx.body = { code: 401, data: null, message: '未登录' };
    }
    const secret = generateTotpSecret();
    userModel.setPendingTotpSecret(user.id, secret);
    const uri = buildOtpAuthUri(secret, user.username);
    const qrCode = await QRCode.toDataURL(uri, { margin: 1, width: 240 });
    ctx.body = {
      code: 200,
      data: { secret, uri, qrCode },
      message: 'ok',
    };
  }

  /** 校验验证码完成绑定，返回一次性恢复码 */
  async totpEnable(ctx: Context) {
    const user = ctx.state.user;
    if (!user) {
      ctx.status = 401;
      return ctx.body = { code: 401, data: null, message: '未登录' };
    }
    const { code } = (ctx.request.body ?? {}) as Record<string, unknown>;
    const row = userModel.findByUsername(user.username);
    if (!row?.totp_secret) {
      ctx.status = 400;
      return ctx.body = { code: 400, data: null, message: '请先生成绑定二维码' };
    }
    if (!verifyTotp(row.totp_secret, typeof code === 'string' ? code : '')) {
      ctx.status = 400;
      return ctx.body = { code: 400, data: null, message: '验证码错误，请确认验证器时间是否准确' };
    }

    const recoveryCodes = generateRecoveryCodes();
    userModel.enableTotp(user.id, recoveryCodes);
    logger.warn(`管理员 ${user.username} 已启用 2FA`);
    await notify({
      category: 'security',
      level: 'info',
      title: '2FA 已启用',
      content: `账号 **${user.username}** 已完成 TOTP 绑定。\n请妥善保存恢复码，恢复码仅显示这一次。`,
    });

    ctx.body = { code: 200, data: { recoveryCodes }, message: 'ok' };
  }

  /** 关闭 2FA（需当前密码确认） */
  async totpDisable(ctx: Context) {
    const user = ctx.state.user;
    if (!user) {
      ctx.status = 401;
      return ctx.body = { code: 401, data: null, message: '未登录' };
    }
    const { password } = (ctx.request.body ?? {}) as Record<string, unknown>;
    const row = userModel.findByUsername(user.username);
    if (!row || !verifyPassword(typeof password === 'string' ? password : '', row.password_hash)) {
      ctx.status = 401;
      return ctx.body = { code: 401, data: null, message: '密码错误' };
    }
    userModel.disableTotp(user.id);
    logger.warn(`管理员 ${user.username} 已关闭 2FA`);
    await notify({
      category: 'security',
      level: 'error',
      title: '2FA 已被关闭',
      content: `账号 **${user.username}** 的两步验证已关闭，来源 IP：${clientIp(ctx)}\n\n若非本人操作，请立即修改密码并重新绑定。`,
    });
    ctx.body = { code: 200, data: { disabled: true }, message: 'ok' };
  }

  /** 修改密码（需当前密码），改后踢出其他设备 */
  async changePassword(ctx: Context) {
    const user = ctx.state.user;
    if (!user) {
      ctx.status = 401;
      return ctx.body = { code: 401, data: null, message: '未登录' };
    }
    const { currentPassword, newPassword } = (ctx.request.body ?? {}) as Record<string, unknown>;
    const row = userModel.findByUsername(user.username);
    if (!row || !verifyPassword(typeof currentPassword === 'string' ? currentPassword : '', row.password_hash)) {
      ctx.status = 401;
      return ctx.body = { code: 401, data: null, message: '当前密码错误' };
    }
    const next = typeof newPassword === 'string' ? newPassword : '';
    if (next.length < 8) {
      ctx.status = 400;
      return ctx.body = { code: 400, data: null, message: '新密码至少 8 位' };
    }
    userModel.changePassword(user.id, next);

    // 改密后其他设备全部失效，防止攻击者已植入的会话继续存活
    const token = ctx.get('Authorization')?.replace('Bearer ', '') || '';
    const kicked = sessionModel.revokeOthers(token, user.id);
    await notify({
      category: 'security',
      level: 'warning',
      title: '管理员密码已修改',
      content: `账号 **${user.username}**\n来源 IP：${clientIp(ctx)}\n\n已踢出其他 ${kicked} 台设备。`,
    });
    ctx.body = { code: 200, data: { changed: true, kickedSessions: kicked }, message: 'ok' };
  }

  // ==================== 设备（Cookie）管理 ====================

  async listSessions(ctx: Context) {
    const user = ctx.state.user;
    if (!user) {
      ctx.status = 401;
      return ctx.body = { code: 401, data: null, message: '未登录' };
    }
    const token = ctx.get('Authorization')?.replace('Bearer ', '') || '';
    ctx.body = { code: 200, data: { sessions: sessionModel.list(user.id, token) }, message: 'ok' };
  }

  /** 踢出指定设备 */
  async revokeSession(ctx: Context) {
    const user = ctx.state.user;
    if (!user) {
      ctx.status = 401;
      return ctx.body = { code: 401, data: null, message: '未登录' };
    }
    const id = parseInt(ctx.params.id, 10);
    if (!Number.isSafeInteger(id)) {
      ctx.status = 400;
      return ctx.body = { code: 400, data: null, message: '无效的会话 ID' };
    }
    const revoked = sessionModel.revoke(id, user.id);
    if (!revoked) {
      ctx.status = 404;
      return ctx.body = { code: 404, data: null, message: '设备不存在或已被踢出' };
    }
    logger.warn(`管理员 ${user.username} 踢出了设备 #${id}`);
    await notify({
      category: 'security',
      level: 'warning',
      title: '设备已被踢下线',
      content: `操作账号：**${user.username}**\n来源 IP：${clientIp(ctx)}\n被踢设备：#${id}`,
    });
    ctx.body = { code: 200, data: { revoked: true }, message: 'ok' };
  }

  /** 踢出除本机外所有设备 */
  async revokeOtherSessions(ctx: Context) {
    const user = ctx.state.user;
    if (!user) {
      ctx.status = 401;
      return ctx.body = { code: 401, data: null, message: '未登录' };
    }
    const token = ctx.get('Authorization')?.replace('Bearer ', '') || '';
    const count = sessionModel.revokeOthers(token, user.id);
    logger.warn(`管理员 ${user.username} 踢出了其他 ${count} 台设备`);
    await notify({
      category: 'security',
      level: 'warning',
      title: '已踢出其他所有设备',
      content: `操作账号：**${user.username}**\n来源 IP：${clientIp(ctx)}\n共踢出 ${count} 台设备。`,
    });
    ctx.body = { code: 200, data: { revoked: count }, message: 'ok' };
  }
}
