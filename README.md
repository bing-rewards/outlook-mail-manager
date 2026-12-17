# Outlook 邮箱管理器

一个用于批量管理 Microsoft Outlook 邮箱账户的全栈 Web 应用。支持 OAuth2 双协议（Graph API + IMAP）收取邮件，内置代理管理，提供现代化的 Glassmorphism 风格界面。

## 界面预览

| 仪表盘 | 邮箱管理 |
|:---:|:---:|
| ![仪表盘页面](docs/screenshots/仪表盘页面.png) | ![邮箱管理页面](docs/screenshots/邮箱管理页面.png) |

| 邮件查看 | 移动端 |
|:---:|:---:|
| ![邮件查看弹窗](docs/screenshots/邮件查看弹窗.png) | ![移动端效果](docs/screenshots/移动端效果.png) |

## 技术栈

| 层级 | 技术 |
|------|------|
| 后端 | Koa 3 + TypeScript + SQLite (better-sqlite3) |
| 前端 | React 19 + Tailwind CSS 3 + Zustand 5 + Framer Motion 11 |
| UI 组件 | Radix UI 原语 + 自定义 Glassmorphism 组件 |
| 邮件协议 | Microsoft Graph API / IMAP (XOAUTH2) |
| 代理 | SOCKS5 (socks-proxy-agent) / HTTP (undici ProxyAgent) |

## 功能概览

- **仪表盘** — 账户统计、最近邮件、快捷操作
- **账户管理** — 批量导入/导出、搜索、分页、多选操作、列排序与显隐
- **标签系统** — 创建/编辑/删除标签，为账户分配标签，右键快速切换
- **邮件查看** — 三栏布局（账户列表 → 邮件列表 → 邮件正文），支持收件箱/垃圾邮件切换
- **代理设置** — SOCKS5/HTTP 代理管理、连通性测试、默认代理设置
- **双协议收信** — Graph API 优先，IMAP 自动降级，本地缓存兜底
- **闲鱼自动发货** — 作为卡券 API 端点，按订单分配邮箱、标记已售出、记录买家信息
- **登录安全** — 管理员账号 + 密码 + TOTP 两步验证，登录失败锁定、备用恢复码
- **设备管理** — 查看所有登录设备、单独踢出或一键踢出其他设备
- **企业微信通知** — 发货失败、邮箱异常、登录安全事件推送到企业微信群
- **数据备份** — 一键备份/恢复 SQLite 数据库
- **导入去重** — 两步导入流程（预览 → 确认），支持跳过/覆盖重复项
- **深色/浅色主题** — 跟随系统或手动切换
- **响应式布局** — 移动端适配，侧边栏抽屉模式

## 项目结构

```
outlook-mail-manager/
├── server/                  # 后端服务
│   └── src/
│       ├── config/          # 环境配置
│       ├── controllers/     # 请求处理器
│       ├── database/        # SQLite 连接 & 迁移
│       ├── middlewares/      # 日志 & 错误处理
│       ├── models/          # 数据访问层
│       ├── routes/          # API 路由
│       ├── services/        # 业务逻辑（OAuth、Graph、IMAP、代理）
│       ├── types/           # TypeScript 类型定义
│       └── utils/           # 工具函数
├── web/                     # 前端应用
│   └── src/
│       ├── components/      # UI 组件（按模块分组）
│       ├── lib/             # API 客户端 & 工具函数
│       ├── pages/           # 页面组件
│       ├── stores/          # Zustand 状态管理
│       └── types/           # 前端类型定义
├── .env.example             # 环境变量模板
└── package.json             # 根 monorepo 配置
```

## 快速开始

### 环境要求

- Node.js >= 18
- npm >= 9

### 安装

```bash
# 克隆项目后，一键安装所有依赖
npm run install:all
```

### 配置

复制环境变量模板并按需修改：

```bash
cp .env.example .env
```

| 变量 | 默认值 | 说明 |
|------|--------|------|
| `PORT` | `3000` | 服务端口 |
| `LOG_LEVEL` | `info` | 日志级别 |
| `DB_PATH` | `./data/outlook.db` | SQLite 数据库路径（相对于 server/） |

> 控制台登录采用「管理员账号 + 密码 + TOTP 两步验证」，首次访问页面会引导创建管理员账号，
> 无需在环境变量里配置密码。

### 开发模式

```bash
# 同时启动前后端（热重载）
npm run dev
```

- 前端：http://localhost:5173（Vite dev server，自动代理 `/api` 到后端）
- 后端：http://localhost:3000

### 生产构建

```bash
# 构建前端
npm run build

# 启动后端（同时托管前端静态文件）
npm start
```

访问 http://localhost:3000 即可使用。

## API 端点

### 账户 `/api/accounts`

| 方法 | 路径 | 说明 |
|------|------|------|
| GET | `/` | 获取账户列表（支持分页、搜索） |
| GET | `/:id` | 获取单个账户 |
| POST | `/` | 创建账户 |
| PUT | `/:id` | 更新账户 |
| DELETE | `/:id` | 删除账户 |
| POST | `/batch-delete` | 批量删除 |
| POST | `/import` | 批量导入 |
| GET | `/export/all` | 导出全部 |

### 邮件 `/api/mails`

| 方法 | 路径 | 说明 |
|------|------|------|
| POST | `/fetch` | 拉取邮件（Graph API → IMAP 降级） |
| POST | `/fetch-new` | 仅拉取新邮件 |
| GET | `/cached/:accountId` | 获取缓存邮件 |
| DELETE | `/clear/:accountId` | 清除缓存 |

### 代理 `/api/proxies`

| 方法 | 路径 | 说明 |
|------|------|------|
| GET | `/` | 获取代理列表 |
| POST | `/` | 创建代理 |
| PUT | `/:id` | 更新代理 |
| DELETE | `/:id` | 删除代理 |
| POST | `/:id/test` | 测试连通性 |
| PUT | `/:id/set-default` | 设为默认 |

### 仪表盘 `/api/dashboard`

| 方法 | 路径 | 说明 |
|------|------|------|
| GET | `/stats` | 获取统计数据 |

## 闲鱼自动发货对接

本系统可作为「闲鱼自动回复」项目的卡券 API 端点：买家付款后，闲鱼自动发货流程会
POST 到本系统，系统按入库顺序分配未售出邮箱、标记为已售出，并返回四段式卡券内容。

### 闲鱼卡券配置

卡券类型选 **API接口**，请求方法 **POST**：

| 配置项 | 值 |
|--------|-----|
| 地址 | `http://<本系统地址>/api/delivery/card` |
| 请求头 headers | `{"X-API-Key": "<API Key>"}` |
| 请求体 params/body | 见下方模板 |
| 响应取值字段 response_field | `data` |
| 超时 | 建议 10 秒以上 |

请求体模板（`order_id` 必须保留，它是防重复发号的幂等键）：

```json
{
  "order_id": "{order_id}",
  "item_id": "{item_id}",
  "buyer_id": "{buyer_id}",
  "buyer_name": "{buyer_name}",
  "cookie_id": "{cookie_id}",
  "spec_name": "{spec_name}",
  "spec_value": "{spec_value}",
  "order_amount": "{order_amount}",
  "order_quantity": "{order_quantity}",
  "item_detail": "{item_detail}"
}
```

接口地址与 API Key 可在「邮箱管理 → 闲鱼自动发货」面板中查看、复制与重置。

### 分配与幂等规则

- **FIFO**：从「未售出 + 状态正常」的邮箱里取 id 最小的。状态为异常或未激活的账号不会被发出。
- **多数量**：`order_quantity` 决定发几个邮箱（1–100）。买 3 个就返回 3 行，每行一个四段式邮箱；
  库存不足时**整单拒绝**返回 409，绝不部分发货——买家付了 3 份钱只拿到 2 个更难处理。
- **幂等**：闲鱼取卡失败会重试最多 4 次，同一 `order_id` 重复请求返回首次发放的同一份内容，不会多发号。
- **缺 order_id 直接拒绝**：返回 400 且不发号，避免无幂等键时重试导致重复发号。
- **库存耗尽**返回 409（闲鱼不会重试 4xx），买家侧会收到取卡失败提示。
- **撤销**：在出售记录里撤销后，该订单下所有邮箱回到未售出库存；该订单号再次请求会返回 409 需人工核实。
- **通知**：发货失败、库存耗尽、库存告急会推送企业微信机器人（需在「安全与通知」页配置）。

### 响应格式

```json
{ "code": 200, "data": "邮箱1----密码----客户端ID----刷新令牌\n邮箱2----密码----客户端ID----刷新令牌", "message": "ok" }
```

多个邮箱时用换行分隔，闲鱼会把整段内容原样发给买家。

### 接口 `/api/delivery`

| 方法 | 路径 | 鉴权 | 说明 |
|------|------|------|------|
| POST | `/card` | X-API-Key | 闲鱼取卡入口（幂等） |
| GET | `/orders` | 登录态 | 出售记录列表 |
| GET | `/stats` | 登录态 | 出售统计 |
| POST | `/orders/:id/revoke` | 登录态 | 撤销发卡，邮箱回库存 |
| POST | `/accounts/:id/mark-sold` | 登录态 | 手动标记已售出 |
| POST | `/accounts/:id/mark-available` | 登录态 | 手动改回未售出 |
| GET/PUT | `/settings` | 登录态 | 接口开关与分隔符 |
| POST | `/settings/rotate-key` | 登录态 | 重置 API Key |

## 登录与安全

首次访问系统会进入**初始化向导**，创建唯一的管理员账号（用户名 3–32 位，密码至少 8 位）。
创建后请立即在「安全与通知」页绑定两步验证。

| 能力 | 说明 |
|------|------|
| 两步验证 | TOTP 验证器（Google / Microsoft Authenticator 等），扫码绑定 |
| 备用恢复码 | 绑定时一次性生成 10 个，每个只能用一次，验证器丢失时应急 |
| 登录锁定 | 同一 IP + 用户名连续失败 5 次锁定 15 分钟 |
| 设备管理 | 列出所有登录设备（浏览器 + 系统 + IP + 最后活跃），可单独踢出或踢出其他全部 |
| 会话有效期 | 30 天，空闲超过 7 天自动失效；修改密码后其他设备全部下线 |

### 接口 `/api/auth`

| 方法 | 路径 | 鉴权 | 说明 |
|------|------|------|------|
| GET | `/status` | 公开 | 是否已初始化、当前是否已登录 |
| POST | `/setup` | 公开 | 创建管理员（仅未初始化时） |
| POST | `/login` | 公开 | 用户名 + 密码；已启用 2FA 时返回 `needTotp` |
| POST | `/verify-totp` | 公开 | 提交 TOTP 验证码或恢复码，换取会话令牌 |
| POST | `/logout` | 登录态 | 退出当前设备 |
| GET | `/me` | 登录态 | 当前账号信息与剩余恢复码数量 |
| POST | `/totp/setup` | 登录态 | 生成绑定二维码与密钥 |
| POST | `/totp/enable` | 登录态 | 校验验证码完成绑定，返回恢复码 |
| POST | `/totp/disable` | 登录态 | 关闭 2FA（需当前密码） |
| POST | `/change-password` | 登录态 | 修改密码（改后踢出其他设备） |
| GET | `/sessions` | 登录态 | 登录设备列表 |
| DELETE | `/sessions/:id` | 登录态 | 踢出指定设备 |
| POST | `/sessions/revoke-others` | 登录态 | 踢出除本机外所有设备 |

## 企业微信通知

在「安全与通知」页填入企业微信群机器人的 Webhook 地址并启用，之后以下事件会推送到群里：

| 类别 | 触发事件 |
|------|----------|
| 发货 | 取卡鉴权失败、缺 `order_id`、数量非法、库存耗尽、系统异常、库存告急（≤10） |
| 邮箱 | 邮件拉取失败、OAuth Token 刷新失败（含「仍在可发货库存中」警告） |
| 安全 | 系统初始化、登录成功/失败锁定、2FA 启用与关闭、修改密码、踢出设备 |

通知失败只写日志，不会影响发货等主流程。可配置同类通知的最小间隔，避免库存耗尽这类高频问题刷屏。
页面上提供「发送测试通知」按钮，绕过开关与节流直接验证地址是否可用。

### 接口 `/api/notifications`

| 方法 | 路径 | 鉴权 | 说明 |
|------|------|------|------|
| GET | `/` | 登录态 | 读取通知配置 |
| PUT | `/` | 登录态 | 保存通知配置 |
| POST | `/test` | 登录态 | 发送测试通知 |

## 账户导入格式

支持文本批量导入，每行一个账户，字段用分隔符分隔：

```
邮箱----密码----客户端ID----刷新令牌
```

分隔符可自定义（默认 `----`）。

## 致谢

本项目的 OAuth2 认证流程参考了 [MS_OAuth2API_Next](https://github.com/HChaoHui/MS_OAuth2API_Next)，感谢原作者 [@HChaoHui](https://github.com/HChaoHui) 的开源贡献。

## License

MIT
