import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { applyScrapeResult } from '../src/host.js'
import { Store } from '../src/store.js'

const beijingNow = new Date(Date.now() + 8 * 60 * 60 * 1000)
const beijingToday = beijingNow.toISOString().slice(0, 10)
const yesterday = new Date(beijingNow.getTime() - 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
let runId = 0

async function runScript({ home, xhs, biliDate = yesterday, douyinDate = yesterday, cache }) {
  if (cache) await writeFile(join(home, 'scrape-cache.json'), JSON.stringify(cache))
  const saved = {
    setTimeout: globalThis.setTimeout,
    log: console.log,
    document: globalThis.document,
    taskSpace: globalThis.taskSpace,
    fetch: globalThis.fetch,
    mediaDeskHome: process.env.MEDIA_DESK_HOME,
  }
  const output = []
  let platform = ''
  globalThis.setTimeout = fn => { fn(); return 0 }
  console.log = (...args) => { output.push(args.join(' ')) }
  globalThis.fetch = async () => { throw new Error('抓取脚本不应直接回写工作台') }
  process.env.MEDIA_DESK_HOME = home
  globalThis.document = {
    body: { innerText: '' },
    querySelectorAll(selector) {
      if (selector !== 'table tbody tr' || platform !== 'xhs') return []
      const note = xhs ?? { title: '测试笔记', date: '2026-11-01', exposure: '1,000', views: '500', likes: '20', comments: '3', saves: '4', shares: '6' }
      return [{ innerText: `${note.title}发布于${note.date} 12:00 ${note.exposure} ${note.views} 12.5% ${note.likes} ${note.comments} ${note.saves} 5 ${note.shares}` }]
    },
  }
  globalThis.taskSpace = async () => ({
    page: () => ({
      async goto(url) {
        platform = url.includes('xiaohongshu') ? 'xhs' : url.includes('bilibili') ? 'bili' : 'douyin'
        if (platform === 'xhs') document.body.innerText = '共 1 条'
        if (platform === 'bili') document.body.innerText = `统计截至：${biliDate} 视频数据 播放量 1,234 评论 12 点赞 34 分享 5 收藏 6 粉丝概览`
        if (platform === 'douyin') document.body.innerText = `作品数据 统计周期：${douyinDate} 总播放量 2,000 总点赞量 100 总评论量 10 总分享量 20 总收藏量 30 粉丝数据`
      },
      async waitForLoadState() {},
      async evaluate(fn, arg) { return fn(arg) },
    }),
  })
  try {
    await import(`../scripts/scrape-creator-centers.mjs?test=${++runId}`)
    const line = output.find(value => value.startsWith('SCRAPE_RESULT '))
    assert.ok(line, '脚本应输出 SCRAPE_RESULT')
    return JSON.parse(line.slice('SCRAPE_RESULT '.length))
  } finally {
    globalThis.setTimeout = saved.setTimeout
    console.log = saved.log
    globalThis.document = saved.document
    globalThis.taskSpace = saved.taskSpace
    globalThis.fetch = saved.fetch
    if (saved.mediaDeskHome === undefined) delete process.env.MEDIA_DESK_HOME
    else process.env.MEDIA_DESK_HOME = saved.mediaDeskHome
  }
}

test('创作中心抓取返回三平台数据，使用北京日期且不直接回写', async () => {
  const home = await mkdtemp(join(tmpdir(), 'media-desk-scrape-'))
  try {
    const result = await runScript({ home })
    assert.equal(result.date, beijingToday)
    assert.equal(result.written, 0)
    assert.deepEqual(result.errors, [])
    assert.equal(result.rows.length, 3)
    assert.equal(result.cache.version, 2)
    assert.ok(result.cache.notes['xhs:2026-11-01:测试笔记'])
    assert.ok(result.cache.days[`bili:${yesterday}`])
    assert.ok(result.cache.days[`douyin:${yesterday}`])
    await assert.rejects(readFile(join(home, 'scrape-cache.json')), { code: 'ENOENT' })
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

test('小红书曝光量变化仍按稳定键计算增量，并迁移旧缓存', async () => {
  const home = await mkdtemp(join(tmpdir(), 'media-desk-scrape-'))
  try {
    const cache = {
      notes: { 'xhs:2026-11-01:测试笔记:1000': { views: 500, likes: 20, comments: 3, shares: 6, saves: 4 } },
      days: { [`bili:${yesterday}`]: true, [`douyin:${yesterday}`]: true },
    }
    const result = await runScript({
      home,
      cache,
      xhs: { title: '测试笔记', date: '2026-11-01', exposure: '1,200', views: '600', likes: '20', comments: '3', saves: '4', shares: '6' },
    })
    assert.equal(result.rows.length, 1)
    assert.equal(result.cache.version, 2)
    assert.equal(result.rows[0].views, 100)
    assert.equal(result.platforms['小红书'].baseline, 0)
    assert.equal(result.platforms['小红书'].increments, 1)
    assert.equal(result.cache.notes['xhs:2026-11-01:测试笔记'].views, 600)
    assert.equal(result.cache.notes['xhs:2026-11-01:测试笔记:1000'], undefined)
    assert.equal(result.platforms['B站'].skipped, '已写过')
    assert.equal(result.platforms['抖音'].skipped, '已写过')
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

test('新版缓存不会重复迁移标题末尾的数字', async () => {
  const home = await mkdtemp(join(tmpdir(), 'media-desk-scrape-'))
  try {
    const cache = {
      version: 2,
      notes: { 'xhs:2026-11-01:标题:123': { views: 500, likes: 20, comments: 3, shares: 6, saves: 4 } },
      days: { [`bili:${yesterday}`]: true, [`douyin:${yesterday}`]: true },
    }
    const result = await runScript({
      home,
      cache,
      xhs: { title: '标题:123', date: '2026-11-01', exposure: '1,200', views: '600', likes: '20', comments: '3', saves: '4', shares: '6' },
    })
    assert.equal(result.rows.length, 1)
    assert.equal(result.rows[0].views, 100)
    assert.equal(result.cache.notes['xhs:2026-11-01:标题:123'].views, 600)
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

test('抖音统计日期不是昨天时拒绝写入缓存', async () => {
  const home = await mkdtemp(join(tmpdir(), 'media-desk-scrape-'))
  try {
    const result = await runScript({ home, douyinDate: beijingToday })
    assert.equal(result.rows.length, 2)
    assert.equal(result.errors.length, 1)
    assert.match(result.errors[0], /抖音统计日期/)
    assert.equal(result.cache.days[`douyin:${beijingToday}`], undefined)
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

test('Host 直接持久化抓取结果并写入缓存', async () => {
  const home = await mkdtemp(join(tmpdir(), 'media-desk-scrape-host-'))
  try {
    const store = new Store(home)
    const before = (await store.read()).metrics.length
    const result = {
      date: beijingToday,
      rows: [{ platform: '小红书', date: `${yesterday}T04:00:00.000Z`, views: 100, likes: 2, comments: 1, shares: 3, saves: 4 }],
      cache: { notes: { 'xhs:2026-11-01:测试笔记': { views: 600 } }, days: {} },
      platforms: { 小红书: { increments: 1 } },
      errors: [],
    }
    const summary = await applyScrapeResult(store, { storeRoot: home }, result)
    const state = await store.read()
    assert.equal(summary.written, 1)
    assert.equal(state.metrics.length, before + 1)
    assert.equal(state.metrics.at(-1).views, 100)
    assert.equal(state.metrics.at(-1).platform, '小红书')
    assert.deepEqual(JSON.parse(await readFile(join(home, 'scrape-cache.json'), 'utf8')), result.cache)
    await assert.rejects(applyScrapeResult(store, { storeRoot: home }, { rows: [{ platform: '', date: 'bad' }], cache: { notes: {}, days: {} } }), /无效数据/)
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})
