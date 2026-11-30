import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildApp } from './app.mjs'

let app

afterEach(async () => {
  vi.restoreAllMocks()
  await app?.close()
  app = undefined
})

describe('Fastify API routes', () => {
  it('does not register removed snapshot routes', async () => {
    app = await buildApp({ database: {}, redis: {}, loginToken: 'test-token' })
    expect(app.hasRoute({ method: 'GET', url: '/api/auth/session' })).toBe(true)
    for (const [method, path] of [['GET', 'session'], ['POST', 'login'], ['POST', 'logout']]) {
      expect(app.hasRoute({ method, url: `/${['cloud', 'api'].join('-')}/${path}` })).toBe(false)
    }
  }, 15000)
})

// 只仿真 app_state / draft_images 相关语句的最小数据库桩，用于验证乐观锁语义
function createFakeAppStateDatabase() {
  let row = null
  const images = new Set()
  const draftImages = new Set()
  const parse = (value) => (typeof value === 'string' ? JSON.parse(value) : value ?? {})
  const query = async (text, values = []) => {
    if (text.startsWith('UPDATE app_state')) {
      if (row && row.version === values[2]) {
        row.settings = parse(values[0])
        row.gallery_draft = parse(values[1])
        row.version += 1
        return { rows: [{ version: row.version }], rowCount: 1 }
      }
      return { rows: [], rowCount: 0 }
    }
    if (text.startsWith('SELECT version FROM app_state')) {
      return row ? { rows: [{ version: row.version }], rowCount: 1 } : { rows: [], rowCount: 0 }
    }
    if (text.startsWith('INSERT INTO app_state')) {
      const legacy = text.includes('ON CONFLICT')
      if (legacy && row) {
        row.settings = parse(values[0])
        row.gallery_draft = parse(values[1])
        row.version += 1
      } else {
        row = { id: 1, settings: parse(values[0]), gallery_draft: parse(values[1]), version: 1 }
      }
      return { rows: [{ version: row.version }], rowCount: 1 }
    }
    if (text.startsWith('SELECT * FROM app_state') || text.startsWith('SELECT settings, gallery_draft, version FROM app_state')) {
      return row ? { rows: [row], rowCount: 1 } : { rows: [], rowCount: 0 }
    }
    if (text.startsWith('DELETE FROM draft_images')) {
      draftImages.clear()
      return { rows: [], rowCount: 0 }
    }
    if (text.startsWith('SELECT id FROM images')) {
      const ids = values[0].filter((id) => images.has(id))
      return { rows: ids.map((id) => ({ id })), rowCount: ids.length }
    }
    if (text.startsWith('INSERT INTO draft_images')) {
      draftImages.add(values[0])
      return { rows: [], rowCount: 1 }
    }
    throw new Error(`fake database 未实现的语句: ${text.slice(0, 60)}`)
  }
  return {
    query,
    transaction: async (callback) => callback({ query }),
    addImage: (id) => images.add(id),
    draftImageIds: () => [...draftImages],
  }
}

const sessionRedis = { hGetAll: async () => ({ csrf: 'test-csrf', expiresAt: String(Date.now() + 60_000) }), del: async () => undefined }
const authedRequest = (app, method, payload) => app.inject({
  method,
  url: '/api/app-state',
  cookies: { gip_session: 'test' },
  ...(method === 'GET' ? {} : { headers: { 'x-csrf-token': 'test-csrf' }, payload }),
})

describe('PUT /api/app-state 乐观锁', () => {
  afterEach(async () => {
    await app?.close()
    app = undefined
  })

  it('两个客户端交错写入：旧版本被 409 拒绝并携带服务端当前状态，合并后重写成功', async () => {
    const database = createFakeAppStateDatabase()
    database.addImage('a'.repeat(32))
    app = await buildApp({ database, redis: sessionRedis, loginToken: 'test-token' })

    // 客户端 A 首次写入（尚无版本），创建 v1
    const first = await authedRequest(app, 'PUT', { settings: { theme: 'light' }, galleryDraft: { inputImages: [{ id: 'a'.repeat(32) }] } })
    expect(first.statusCode).toBe(200)
    expect(first.json()).toEqual({ ok: true, version: 1 })
    expect(database.draftImageIds()).toEqual(['a'.repeat(32)])

    // 客户端 A 基于 v1 再次编辑，服务端推进到 v2；此时客户端 B 仍持有 v1
    const second = await authedRequest(app, 'PUT', { settings: { theme: 'light', quality: 'high' }, galleryDraft: {}, version: 1 })
    expect(second.json()).toEqual({ ok: true, version: 2 })

    // 客户端 B 用过期的 v1 写入 → 409，响应携带服务端当前内容
    const stale = await authedRequest(app, 'PUT', { settings: { theme: 'dark' }, galleryDraft: {}, version: 1 })
    expect(stale.statusCode).toBe(409)
    const conflict = stale.json()
    expect(conflict.error.code).toBe('APP_STATE_CONFLICT')
    expect(conflict.error.details.current).toEqual({ settings: { theme: 'light', quality: 'high' }, galleryDraft: {}, version: 2 })

    // 客户端 B 按字段合并后基于新版本重写：B 的 theme 与 A 的 quality 都得以保留
    const retry = await authedRequest(app, 'PUT', { settings: { theme: 'dark', quality: 'high' }, galleryDraft: {}, version: 2 })
    expect(retry.json()).toEqual({ ok: true, version: 3 })

    const state = await (await authedRequest(app, 'GET')).json()
    expect(state.settings).toEqual({ theme: 'dark', quality: 'high' })
    expect(state.version).toBe(3)
  })

  it('缺少 version 的旧客户端仍可无条件覆盖', async () => {
    const database = createFakeAppStateDatabase()
    app = await buildApp({ database, redis: sessionRedis, loginToken: 'test-token' })

    await authedRequest(app, 'PUT', { settings: { theme: 'light' }, galleryDraft: {} })
    const legacy = await authedRequest(app, 'PUT', { settings: { theme: 'dark' }, galleryDraft: {} })
    expect(legacy.json()).toEqual({ ok: true, version: 2 })

    const state = await (await authedRequest(app, 'GET')).json()
    expect(state.settings).toEqual({ theme: 'dark' })
    expect(state.version).toBe(2)
  })

  it('带版本写入但服务端行不存在时（如库重建）直接插入', async () => {
    const database = createFakeAppStateDatabase()
    app = await buildApp({ database, redis: sessionRedis, loginToken: 'test-token' })

    const created = await authedRequest(app, 'PUT', { settings: { model: 'gpt-image-1' }, galleryDraft: {}, version: 7 })
    expect(created.json()).toEqual({ ok: true, version: 1 })
  })
})

// 收藏关系接口的最小数据库桩：tasks / favorite_collections / 关系表 / app_meta 版本与事件序号
function createFakeFavoritesDatabase() {
  const tasks = new Set(['t1'])
  const collections = new Set(['c1', 'c2'])
  const relations = new Set()
  let revision = 0
  let eventSequence = 0
  let fkErrorConstraint = null
  const query = async (text, values = []) => {
    if (text.startsWith('SELECT id FROM tasks WHERE id = $1')) {
      return tasks.has(values[0]) ? { rows: [{ id: values[0] }], rowCount: 1 } : { rows: [], rowCount: 0 }
    }
    if (text.startsWith('SELECT id FROM favorite_collections')) {
      const ids = values[0].filter((cid) => collections.has(cid))
      return { rows: ids.map((id) => ({ id })), rowCount: ids.length }
    }
    if (text.startsWith('DELETE FROM task_favorite_collections')) {
      for (const key of [...relations]) if (key.startsWith(`${values[0]}:`)) relations.delete(key)
      return { rows: [], rowCount: 0 }
    }
    if (text.startsWith('INSERT INTO task_favorite_collections')) {
      // 模拟校验通过后、插入前关系对象被并发删除（外键异常）
      if (fkErrorConstraint) throw Object.assign(new Error('外键约束失败'), { code: '23503', constraint: fkErrorConstraint })
      for (const cid of values[1]) relations.add(`${values[0]}:${cid}`)
      return { rows: [], rowCount: values[1].length }
    }
    if (text.startsWith('UPDATE app_meta SET task_list_revision')) {
      revision += 1
      return { rows: [], rowCount: 1 }
    }
    if (text.startsWith('UPDATE app_meta SET event_sequence')) {
      eventSequence += 1
      return { rows: [{ event_sequence: eventSequence }], rowCount: 1 }
    }
    throw new Error(`fake database 未实现的语句: ${text.slice(0, 60)}`)
  }
  return {
    query,
    transaction: async (callback) => callback({ query }),
    relationIds: () => [...relations].map((key) => key.split(':')[1]).sort(),
    currentRevision: () => revision,
    addCollection: (id) => collections.add(id),
    simulateConcurrentFkError: (constraint) => { fkErrorConstraint = constraint },
  }
}

const favoritesRedis = { ...sessionRedis, publish: async () => undefined }
const favoritesRequest = (app, payload, taskId = 't1') => app.inject({
  method: 'PUT',
  url: `/api/tasks/${taskId}/favorites`,
  cookies: { gip_session: 'test' },
  headers: { 'x-csrf-token': 'test-csrf' },
  payload,
})

describe('PUT /api/tasks/:id/favorites 收藏关系写入', () => {
  afterEach(async () => {
    await app?.close()
    app = undefined
  })

  it('替换关系时去重并返回结构化结果，重复提交幂等', async () => {
    const database = createFakeFavoritesDatabase()
    app = await buildApp({ database, redis: favoritesRedis, loginToken: 'test-token' })

    const first = await favoritesRequest(app, { collectionIds: ['c1', 'c2', 'c1'] })
    expect(first.statusCode).toBe(200)
    expect(first.json()).toEqual({ taskId: 't1', collectionIds: ['c1', 'c2'], isFavorite: true })
    expect(database.relationIds()).toEqual(['c1', 'c2'])

    const again = await favoritesRequest(app, { collectionIds: ['c2', 'c1'] })
    expect(again.statusCode).toBe(200)
    expect(database.relationIds()).toEqual(['c1', 'c2'])

    const clear = await favoritesRequest(app, { collectionIds: [] })
    expect(clear.statusCode).toBe(200)
    expect(clear.json()).toEqual({ taskId: 't1', collectionIds: [], isFavorite: false })
    expect(database.relationIds()).toEqual([])
    expect(database.currentRevision()).toBe(3)
  })

  it('任务不存在返回 404，且不推进收藏列表版本', async () => {
    const database = createFakeFavoritesDatabase()
    app = await buildApp({ database, redis: favoritesRedis, loginToken: 'test-token' })

    const missing = await favoritesRequest(app, { collectionIds: ['c1'] }, 'no-such-task')
    expect(missing.statusCode).toBe(404)
    expect(missing.json().error.code).toBe('TASK_NOT_FOUND')
    expect(database.currentRevision()).toBe(0)
  })

  it('收藏夹不存在返回 404 并列出缺失 ID，原有关系不被清空', async () => {
    const database = createFakeFavoritesDatabase()
    app = await buildApp({ database, redis: favoritesRedis, loginToken: 'test-token' })
    await favoritesRequest(app, { collectionIds: ['c1'] })

    const missing = await favoritesRequest(app, { collectionIds: ['c1', 'ghost'] })
    expect(missing.statusCode).toBe(404)
    const body = missing.json()
    expect(body.error.code).toBe('COLLECTION_NOT_FOUND')
    expect(body.error.details.collectionIds).toEqual(['ghost'])
    // 校验失败发生在删除旧关系之前
    expect(database.relationIds()).toEqual(['c1'])
    expect(database.currentRevision()).toBe(1)
  })

  it('非法载荷返回 400：数量超限、非字符串、纯空白、超长 ID', async () => {
    const database = createFakeFavoritesDatabase()
    app = await buildApp({ database, redis: favoritesRedis, loginToken: 'test-token' })

    const tooMany = await favoritesRequest(app, { collectionIds: Array.from({ length: 101 }, (_, idx) => `c${idx}`) })
    expect(tooMany.statusCode).toBe(400)
    expect(tooMany.json().error.code).toBe('FAVORITE_PAYLOAD_INVALID')
    expect(database.currentRevision()).toBe(0)

    for (const payload of [{ collectionIds: [123] }, { collectionIds: ['   '] }, { collectionIds: ['x'.repeat(129)] }]) {
      const bad = await favoritesRequest(app, payload)
      expect(bad.statusCode).toBe(400)
      expect(bad.json().error.code).toBe('FAVORITE_PAYLOAD_INVALID')
    }
    expect(database.relationIds()).toEqual([])
  })

  it('校验通过后对象被并发删除时，外键异常转为明确的 404 而非 500', async () => {
    const database = createFakeFavoritesDatabase()
    app = await buildApp({ database, redis: favoritesRedis, loginToken: 'test-token' })

    // 收藏夹在存在性校验之后、插入之前被删除
    database.addCollection('ghost')
    database.simulateConcurrentFkError('task_favorite_collections_collection_id_fkey')
    const collectionGone = await favoritesRequest(app, { collectionIds: ['ghost'] })
    expect(collectionGone.statusCode).toBe(404)
    expect(collectionGone.json().error.code).toBe('COLLECTION_NOT_FOUND')

    database.simulateConcurrentFkError('task_favorite_collections_task_id_fkey')
    const taskGone = await favoritesRequest(app, { collectionIds: ['c1'] })
    expect(taskGone.statusCode).toBe(404)
    expect(taskGone.json().error.code).toBe('TASK_NOT_FOUND')
    expect(database.currentRevision()).toBe(0)
  })
})

function createAuthRedis() {
  const attempts = new Map()
  const sessions = new Map()
  return {
    get: async (key) => attempts.get(key) ?? null,
    incr: async (key) => {
      const next = Number(attempts.get(key) || 0) + 1
      attempts.set(key, String(next))
      return next
    },
    expire: async () => 1,
    del: async (key) => {
      attempts.delete(key)
      sessions.delete(key)
      return 1
    },
    hSet: async (key, value) => {
      sessions.set(key, value)
      return 1
    },
    hGetAll: async (key) => sessions.get(key) ?? {},
  }
}

describe('Cloudflare Turnstile 可选登录人机验证', () => {
  afterEach(async () => {
    vi.restoreAllMocks()
    await app?.close()
    app = undefined
  })

  it('未配置 Turnstile 时保持原有免人机验证登录流程', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch')
    app = await buildApp({ database: {}, redis: createAuthRedis(), loginToken: 'test-token' })

    const sessionRes = await app.inject({ method: 'GET', url: '/api/auth/session' })
    expect(sessionRes.statusCode).toBe(200)
    expect(sessionRes.json()).toEqual({ authenticated: false })

    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { password: 'test-token' },
    })
    expect(loginRes.statusCode).toBe(200)
    expect(loginRes.json().authenticated).toBe(true)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('仅配置了 Site key 或 Secret key 之一时按配置不完整拒绝登录', async () => {
    app = await buildApp({
      database: {},
      redis: createAuthRedis(),
      loginToken: 'test-token',
      turnstileSiteKey: '0x4AAAAAAATESTSITEKEY',
      turnstileSecret: '',
    })

    const sessionRes = await app.inject({ method: 'GET', url: '/api/auth/session' })
    expect(sessionRes.statusCode).toBe(200)
    expect(sessionRes.json()).toEqual({ authenticated: false, turnstileSiteKey: '0x4AAAAAAATESTSITEKEY' })

    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { password: 'test-token', 'cf-turnstile-response': 'tok' },
    })
    expect(loginRes.statusCode).toBe(503)
    expect(loginRes.json().error.code).toBe('TURNSTILE_MISCONFIGURED')
  })

  it('启用 Turnstile 后缺少令牌会被 403 拦截且不触发口令校验', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch')
    app = await buildApp({
      database: {},
      redis: createAuthRedis(),
      loginToken: 'test-token',
      turnstileSiteKey: '0x4AAAAAAATESTSITEKEY',
      turnstileSecret: '0x4AAAAAAATESTSECRET',
      appOrigin: 'https://images.example.com',
    })

    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { password: 'test-token' },
    })
    expect(res.statusCode).toBe(403)
    expect(res.json().error.code).toBe('TURNSTILE_REQUIRED')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('启用 Turnstile 时校验 siteverify 成功、action 与 hostname 均匹配后才允许登录', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ success: true, action: 'login', hostname: 'images.example.com' }), { status: 200 }),
    )
    app = await buildApp({
      database: {},
      redis: createAuthRedis(),
      loginToken: 'test-token',
      turnstileSiteKey: '0x4AAAAAAATESTSITEKEY',
      turnstileSecret: '0x4AAAAAAATESTSECRET',
      appOrigin: 'https://images.example.com',
    })

    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: { 'cf-connecting-ip': '203.0.113.10' },
      payload: { password: 'test-token', 'cf-turnstile-response': 'valid-turnstile-token' },
    })
    expect(res.statusCode).toBe(200)
    expect(res.json().authenticated).toBe(true)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('https://challenges.cloudflare.com/turnstile/v0/siteverify')
    expect(init.method).toBe('POST')
    const sent = new URLSearchParams(String(init.body))
    expect(sent.get('secret')).toBe('0x4AAAAAAATESTSECRET')
    expect(sent.get('response')).toBe('valid-turnstile-token')
    expect(sent.get('remoteip')).toBe('203.0.113.10')
  })

  it('未设置 TURNSTILE_HOSTNAMES 与 APP_ORIGIN 时自动从请求 Origin 回退校验域名', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ success: true, action: 'login', hostname: 'img.666162.xyz' }), { status: 200 }),
    )
    app = await buildApp({
      database: {},
      redis: createAuthRedis(),
      loginToken: 'test-token',
      turnstileSiteKey: '0x4AAAAAAATESTSITEKEY',
      turnstileSecret: '0x4AAAAAAATESTSECRET',
    })

    const ok = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: { origin: 'https://img.666162.xyz' },
      payload: { password: 'test-token', 'cf-turnstile-response': 'valid-token' },
    })
    expect(ok.statusCode).toBe(200)

    const wrongHost = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: { origin: 'https://other.example.com' },
      payload: { password: 'test-token', 'cf-turnstile-response': 'valid-token' },
    })
    expect(wrongHost.statusCode).toBe(403)
    expect(wrongHost.json().error.code).toBe('TURNSTILE_FAILED')
  })

  it('siteverify 返回失败、action 不匹配、域名不匹配或上游异常时返回 403', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch')
    app = await buildApp({
      database: {},
      redis: createAuthRedis(),
      loginToken: 'test-token',
      turnstileSiteKey: '0x4AAAAAAATESTSITEKEY',
      turnstileSecret: '0x4AAAAAAATESTSECRET',
      turnstileHostnames: 'images.example.com',
    })

    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ success: false, 'error-codes': ['timeout-or-duplicate'] }), { status: 200 }),
    )
    const duplicateRes = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { password: 'test-token', 'cf-turnstile-response': 'spent-token' },
    })
    expect(duplicateRes.statusCode).toBe(403)
    expect(duplicateRes.json().error.code).toBe('TURNSTILE_FAILED')

    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true, action: 'signup', hostname: 'images.example.com' }), { status: 200 }),
    )
    const wrongActionRes = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { password: 'test-token', 'cf-turnstile-response': 'tok' },
    })
    expect(wrongActionRes.statusCode).toBe(403)

    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true, action: 'login', hostname: 'evil.example.com' }), { status: 200 }),
    )
    const wrongDomainRes = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { password: 'test-token', 'cf-turnstile-response': 'tok' },
    })
    expect(wrongDomainRes.statusCode).toBe(403)

    fetchMock.mockRejectedValueOnce(new Error('network down'))
    const networkErrRes = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { password: 'test-token', 'cf-turnstile-response': 'tok' },
    })
    expect(networkErrRes.statusCode).toBe(403)
  })

  it('使用 Cloudflare 测试 Secret 时兼容其固定的 example.com 与缺省 action 响应', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ success: true, hostname: 'example.com', 'error-codes': [] }), { status: 200 }),
    )
    app = await buildApp({
      database: {},
      redis: createAuthRedis(),
      loginToken: 'test-token',
      turnstileSiteKey: '1x00000000000000000000AA',
      turnstileSecret: '1x0000000000000000000000000000000AA',
      appOrigin: 'http://localhost:3300',
    })

    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { password: 'test-token', 'cf-turnstile-response': 'XXXX.DUMMY.TOKEN.XXXX' },
    })
    expect(res.statusCode).toBe(200)
    expect(res.json().authenticated).toBe(true)
  })
})
