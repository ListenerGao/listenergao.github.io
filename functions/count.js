// Cloudflare Pages Functions — 全站 PV / UV 与文章阅读数计数接口
// 公开路径：POST /count（刻意避开 /api/*，以免被 Cloudflare Access 拦截）
// 依赖 Pages 项目侧配置：D1 绑定 STATS_DB → D1 数据库（如 blog-stats）
//
// 表结构（首次请求会自动创建，也可在 D1 控制台提前执行）：
//   CREATE TABLE IF NOT EXISTS page_stats (
//     key TEXT PRIMARY KEY,
//     count INTEGER NOT NULL DEFAULT 0
//   );

const ALLOWED_ORIGINS = new Set([
  'https://www.listenergao.com',
  'http://localhost:4000',
  'http://localhost:8788',
  'http://127.0.0.1:4000',
  'http://127.0.0.1:8788',
])

const BOT_UA_RE = /bot|spider|crawl|slurp|lighthouse|headless|bytespider|ahrefs|semrush|bingpreview|facebookexternalhit|curl|wget|python-requests/i

const MAX_PATH_LEN = 200
let tableReady = false

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json;charset=UTF-8',
      'cache-control': 'no-store',
    },
  })

function normalizePath(raw) {
  if (typeof raw !== 'string') return null
  let p = raw.trim()
  // 去掉查询串和锚点
  p = p.split(/[?#]/)[0]
  if (!p.startsWith('/') || p.length > MAX_PATH_LEN) return null
  if (p.includes('..') || /[\x00-\x1f\s\\]/.test(p)) return null
  // 归一化：去掉末尾 index.html，统一以 / 结尾，压缩连续斜杠
  p = p.replace(/\/index\.html$/i, '/').replace(/\/{2,}/g, '/')
  if (!p.endsWith('/')) p += '/'
  // 屏蔽内部管理页与接口路径
  if (p.startsWith('/upload-img/') || p.startsWith('/api/') || p.startsWith('/count/')) return null
  return p
}

async function ensureTable(db) {
  if (tableReady) return
  await db
    .prepare(
      'CREATE TABLE IF NOT EXISTS page_stats (key TEXT PRIMARY KEY, count INTEGER NOT NULL DEFAULT 0)'
    )
    .run()
  tableReady = true
}

export async function onRequestPost({ request, env }) {
  if (!env.STATS_DB) {
    return json({ error: '服务端未绑定 STATS_DB' }, 500)
  }

  const origin = request.headers.get('origin')
  if (origin && !ALLOWED_ORIGINS.has(origin)) {
    return json({ error: '禁止跨站调用' }, 403)
  }

  let body
  try {
    body = await request.json()
  } catch {
    return json({ error: '请求格式错误' }, 400)
  }

  const normalizedPath = normalizePath(body?.path)
  if (!normalizedPath) {
    return json({ error: '无效路径' }, 400)
  }

  const ua = request.headers.get('user-agent') || ''
  const isBot = !ua || BOT_UA_RE.test(ua)
  const readonly = Boolean(body?.readonly) || isBot
  const countUv = !readonly && Boolean(body?.isNewUv)
  const wantPage = Boolean(body?.needPage)

  const db = env.STATS_DB
  try {
    await ensureTable(db)

    const pageKey = `page:${normalizedPath}`
    const upsertSql =
      'INSERT INTO page_stats (key, count) VALUES (?, 1) ON CONFLICT(key) DO UPDATE SET count = count + 1 RETURNING count'
    const selectSql = 'SELECT count FROM page_stats WHERE key = ?'

    const stmts = [
      // [0] site:pv
      readonly ? db.prepare(selectSql).bind('site:pv') : db.prepare(upsertSql).bind('site:pv'),
      // [1] site:uv
      countUv ? db.prepare(upsertSql).bind('site:uv') : db.prepare(selectSql).bind('site:uv'),
    ]

    if (wantPage) {
      // [2] page:<path>
      stmts.push(
        readonly ? db.prepare(selectSql).bind(pageKey) : db.prepare(upsertSql).bind(pageKey)
      )
    }

    const results = await db.batch(stmts)
    const getCount = idx => results[idx]?.results?.[0]?.count ?? 0

    const payload = {
      site_pv: getCount(0),
      site_uv: getCount(1),
    }
    if (wantPage) {
      payload.page_pv = getCount(2)
    }

    return json(payload)
  } catch (err) {
    return json({ error: '统计读写失败', detail: String(err?.message || err) }, 500)
  }
}
