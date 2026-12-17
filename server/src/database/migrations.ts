import db from './index';

export function runMigrations() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS accounts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL,
      password TEXT DEFAULT '',
      client_id TEXT NOT NULL,
      refresh_token TEXT NOT NULL,
      status TEXT DEFAULT 'active' CHECK(status IN ('active','inactive','error')),
      last_synced_at DATETIME,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE UNIQUE INDEX IF NOT EXISTS idx_accounts_email ON accounts(email);

    CREATE TABLE IF NOT EXISTS proxies (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL DEFAULT '',
      type TEXT NOT NULL CHECK(type IN ('socks5','http')),
      host TEXT NOT NULL,
      port INTEGER NOT NULL,
      username TEXT DEFAULT '',
      password TEXT DEFAULT '',
      is_default INTEGER DEFAULT 0,
      last_tested_at DATETIME,
      last_test_ip TEXT DEFAULT '',
      status TEXT DEFAULT 'untested' CHECK(status IN ('untested','active','failed')),
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS mail_cache (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      account_id INTEGER NOT NULL,
      mailbox TEXT NOT NULL DEFAULT 'INBOX' CHECK(mailbox IN ('INBOX','Junk')),
      mail_id TEXT DEFAULT '',
      sender TEXT DEFAULT '',
      sender_name TEXT DEFAULT '',
      subject TEXT DEFAULT '',
      text_content TEXT DEFAULT '',
      html_content TEXT DEFAULT '',
      mail_date DATETIME,
      is_read INTEGER DEFAULT 0,
      cached_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_mail_cache_account ON mail_cache(account_id, mailbox);
    CREATE INDEX IF NOT EXISTS idx_mail_cache_date ON mail_cache(mail_date DESC);

    CREATE TABLE IF NOT EXISTS token_refresh_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      enabled INTEGER NOT NULL DEFAULT 0,
      interval_minutes INTEGER NOT NULL DEFAULT 360
    );
    INSERT OR IGNORE INTO token_refresh_settings (id) VALUES (1);

    CREATE TABLE IF NOT EXISTS token_refresh_log (
      id INTEGER PRIMARY KEY,
      account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      attempted_at INTEGER NOT NULL,
      finished_at INTEGER NOT NULL,
      outcome TEXT NOT NULL CHECK(outcome IN ('rotated', 'refreshed', 'failed', 'superseded'))
    );
    CREATE INDEX IF NOT EXISTS idx_token_refresh_log_finished ON token_refresh_log(finished_at DESC, id DESC);
  `);

  const accountColumns = db.pragma('table_info(accounts)') as { name: string }[];
  if (!accountColumns.some(column => column.name === 'last_auto_token_attempt_at')) {
    db.exec('ALTER TABLE accounts ADD COLUMN last_auto_token_attempt_at INTEGER');
  }

  // 新增 token_refreshed_at 字段（兼容已有数据库）
  try {
    db.exec(`ALTER TABLE accounts ADD COLUMN token_refreshed_at DATETIME`);
  } catch {
    // 字段已存在则忽略
  }

  // 新增 remark 备注字段
  try {
    db.exec(`ALTER TABLE accounts ADD COLUMN remark TEXT DEFAULT ''`);
  } catch {
    // 字段已存在则忽略
  }

  // 标签系统
  db.exec(`
    CREATE TABLE IF NOT EXISTS tags (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      color TEXT NOT NULL DEFAULT '#3B82F6',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  db.exec(`
    CREATE TABLE IF NOT EXISTS account_tags (
      account_id INTEGER NOT NULL,
      tag_id INTEGER NOT NULL,
      PRIMARY KEY (account_id, tag_id),
      FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE,
      FOREIGN KEY (tag_id) REFERENCES tags(id) ON DELETE CASCADE
    )
  `);

  // ============ 自动发货（闲鱼卡券对接） ============

  // 账户出售状态：available 未售出 / sold 已售出
  try {
    db.exec(`ALTER TABLE accounts ADD COLUMN sold_status TEXT NOT NULL DEFAULT 'available'`);
  } catch {
    // 字段已存在则忽略
  }
  try {
    db.exec(`ALTER TABLE accounts ADD COLUMN sold_at DATETIME`);
  } catch {
    // 字段已存在则忽略
  }
  try {
    db.exec(`ALTER TABLE accounts ADD COLUMN sale_order_id INTEGER`);
  } catch {
    // 字段已存在则忽略
  }

  // 出售记录：order_id 为幂等键，闲鱼重试时返回同一份卡券内容
  db.exec(`
    CREATE TABLE IF NOT EXISTS sale_orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id TEXT NOT NULL,
      account_id INTEGER,
      account_email TEXT NOT NULL DEFAULT '',
      buyer_id TEXT NOT NULL DEFAULT '',
      buyer_name TEXT NOT NULL DEFAULT '',
      cookie_id TEXT NOT NULL DEFAULT '',
      item_id TEXT NOT NULL DEFAULT '',
      item_detail TEXT NOT NULL DEFAULT '',
      spec_name TEXT NOT NULL DEFAULT '',
      spec_value TEXT NOT NULL DEFAULT '',
      order_amount TEXT NOT NULL DEFAULT '',
      order_quantity TEXT NOT NULL DEFAULT '',
      delivery_content TEXT NOT NULL DEFAULT '',
      request_raw TEXT NOT NULL DEFAULT '',
      request_ip TEXT NOT NULL DEFAULT '',
      request_count INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'delivered' CHECK(status IN ('delivered','revoked')),
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE SET NULL
    );

    CREATE UNIQUE INDEX IF NOT EXISTS idx_sale_orders_order_id ON sale_orders(order_id);
    CREATE INDEX IF NOT EXISTS idx_sale_orders_account ON sale_orders(account_id);
    CREATE INDEX IF NOT EXISTS idx_sale_orders_created ON sale_orders(created_at DESC, id DESC);

    -- 订单明细：一个订单可含多个邮箱（买家一次买 N 个）
    CREATE TABLE IF NOT EXISTS sale_order_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sale_order_id INTEGER NOT NULL,
      account_id INTEGER,
      account_email TEXT NOT NULL DEFAULT '',
      seq INTEGER NOT NULL DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (sale_order_id) REFERENCES sale_orders(id) ON DELETE CASCADE,
      FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE SET NULL
    );

    CREATE INDEX IF NOT EXISTS idx_sale_order_items_order ON sale_order_items(sale_order_id, seq);
    CREATE INDEX IF NOT EXISTS idx_sale_order_items_account ON sale_order_items(account_id);

    CREATE TABLE IF NOT EXISTS delivery_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      api_key TEXT NOT NULL DEFAULT '',
      enabled INTEGER NOT NULL DEFAULT 1,
      separator TEXT NOT NULL DEFAULT '----',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    INSERT OR IGNORE INTO delivery_settings (id) VALUES (1);

    CREATE INDEX IF NOT EXISTS idx_accounts_sold ON accounts(sold_status, id);
  `);

  // 兼容已存在的库：补齐数量字段
  for (const ddl of [
    `ALTER TABLE sale_orders ADD COLUMN requested_quantity INTEGER NOT NULL DEFAULT 1`,
    `ALTER TABLE sale_orders ADD COLUMN delivered_count INTEGER NOT NULL DEFAULT 1`,
  ]) {
    try { db.exec(ddl); } catch { /* 字段已存在则忽略 */ }
  }

  // 把历史单邮箱订单回填进明细表（仅在明细表为空时执行一次）
  const itemCount = (db.prepare('SELECT COUNT(*) AS c FROM sale_order_items').get() as { c: number }).c;
  if (itemCount === 0) {
    db.exec(`
      INSERT INTO sale_order_items (sale_order_id, account_id, account_email, seq)
      SELECT id, account_id, account_email, 0 FROM sale_orders WHERE account_id IS NOT NULL
    `);
  }
}
