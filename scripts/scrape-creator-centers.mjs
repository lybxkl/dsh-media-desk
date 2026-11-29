// 创作中心数据抓取：小红书逐笔记累计转增量，B站/抖音读取昨日汇总。
// 用法：ego-browser nodejs < scripts/scrape-creator-centers.mjs
import fs from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { homedir } from 'node:os'

const CACHE_FILE = join(process.env.MEDIA_DESK_HOME ?? join(homedir(), '.dsh', 'media-desk'), 'scrape-cache.json')
const GUI_URL = process.env.MEDIA_DESK_GUI ?? 'http://127.0.0.1:3080'
const RUN_DATE = new Date().toLocaleDateString('sv-SE')

const summary = { date: RUN_DATE, written: 0, platforms: {}, errors: [] }
const num = value => Number(String(value ?? '').replace(/,/g, '')) || 0
const iso = date => new Date(`${date}T12:00:00+08:00`).toISOString()

async function readCache() {
  try {
    const saved = JSON.parse(await fs.readFile(CACHE_FILE, 'utf8'))
    return { notes: {}, days: {}, ...saved, notes: saved.notes ?? {}, days: saved.days ?? {} }
  } catch {
    return { notes: {}, days: {} }
  }
}

function isLoginWall(text) {
  return /扫码登录|登录后|手机号登录|验证码登录/.test(text.slice(0, 2000))
}

async function scrapeXhs(page, cache, rows) {
  await page.goto('https://creator.xiaohongshu.com/statistics/data-analysis', { timeout: 45000 }).catch(() => {})
  await new Promise(resolve => setTimeout(resolve, 6000))
  for (const label of ['10 条/页', '50 条/页']) {
    await page.evaluate((text) => {
      const leaf = [...document.querySelectorAll('li, div, span')].find(element => element.children.length === 0 && (element.textContent || '').trim() === text)
      leaf?.click()
    }, label)
    await new Promise(resolve => setTimeout(resolve, label === '10 条/页' ? 1500 : 4000))
  }
  const notes = await page.evaluate(() => {
    const out = []
    for (const row of document.querySelectorAll('table tbody tr')) {
      const text = (row.innerText || '').replace(/\s+/g, ' ').trim()
      const match = /(.+?)发布于(\d{4}-\d{2}-\d{2}) \d{2}:\d{2}\s+([\d,]+)\s+([\d,]+)\s+[\d.]+%\s+([\d,]+)\s+([\d,]+)\s+([\d,]+)\s+([\d,]+)\s+([\d,]+)/.exec(text)
      if (!match) continue
      out.push({ title: match[1].trim().slice(0, 60), date: match[2], exposure: match[3], views: match[4], likes: match[5], comments: match[6], saves: match[7], shares: match[9] })
    }
    const total = Number(/共 (\d+) 条/.exec(document.body.innerText)?.[1]) || 0
    return { total, rows: out }
  })
  if (!notes.rows.length) {
    const text = await page.evaluate(() => document.body.innerText)
    if (isLoginWall(text)) throw new Error('小红书登录失效，需要在 ego 浏览器里重新登录')
    throw new Error('小红书内容分析页没解析到笔记表格（页面结构可能变了）')
  }
  let baseline = 0
  let increments = 0
  for (const note of notes.rows) {
    const current = { views: num(note.views), likes: num(note.likes), comments: num(note.comments), saves: num(note.saves), shares: num(note.shares) }
    const key = `xhs:${note.date}:${note.title}:${num(note.exposure)}`
    const previous = cache.notes[key]
    if (!previous) {
      rows.push({ platform: '小红书', date: iso(note.date), ...current })
      cache.notes[key] = current
      baseline++
    } else {
      const delta = Object.fromEntries(Object.entries(current).map(([field, value]) => [field, Math.max(0, value - (previous[field] || 0))]))
      if (Object.values(delta).some(value => value > 0)) {
        rows.push({ platform: '小红书', date: iso(RUN_DATE), ...delta })
        increments++
      }
      cache.notes[key] = current
    }
  }
  summary.platforms['小红书'] = { notes: notes.rows.length, of: notes.total, baseline, increments, partial: notes.rows.length < notes.total || undefined }
}

async function scrapeBili(page, cache, rows) {
  await page.goto('https://member.bilibili.com/platform/home', { timeout: 45000 }).catch(() => {})
  await new Promise(resolve => setTimeout(resolve, 6000))
  const data = await page.evaluate(() => {
    const text = document.body.innerText.replace(/\s+/g, ' ')
    const cut = /统计截至：(\d{4}-\d{2}-\d{2})/.exec(text)?.[1]
    const start = text.indexOf('视频数据')
    const end = text.indexOf('粉丝概览')
    const segment = text.slice(start, end > start ? end : undefined)
    const grab = label => new RegExp(label + ' ([\\d,]+)').exec(segment)?.[1] ?? null
    return { cut, views: grab('播放量'), comments: grab('评论'), likes: grab('点赞'), shares: grab('分享'), saves: grab('收藏') }
  })
  if (!data.cut || data.views === null || data.likes === null) {
    const text = await page.evaluate(() => document.body.innerText)
    if (isLoginWall(text)) throw new Error('B站登录失效，需要在 ego 浏览器里重新登录')
    throw new Error('B站首页没解析到昨日增量（页面结构可能变了）')
  }
  const key = `bili:${data.cut}`
  if (cache.days[key]) {
    summary.platforms['B站'] = { date: data.cut, skipped: '已写过' }
    return
  }
  rows.push({ platform: 'B站', date: iso(data.cut), views: num(data.views), likes: num(data.likes), comments: num(data.comments), shares: num(data.shares), saves: num(data.saves) })
  cache.days[key] = true
  summary.platforms['B站'] = { date: data.cut, views: num(data.views) }
}

async function scrapeDouyin(page, cache, rows) {
  await page.goto('https://creator.douyin.com/creator-micro/data-center/operation', { timeout: 60000 }).catch(() => {})
  await page.waitForLoadState('load').catch(() => {})
  await new Promise(resolve => setTimeout(resolve, 8000))
  await page.evaluate(() => {
    const hit = [...document.querySelectorAll('div, span, button, a')].find(element => element.children.length === 0 && (element.textContent || '').trim() === '昨天')
    hit?.click()
  })
  await new Promise(resolve => setTimeout(resolve, 4000))
  const data = await page.evaluate(() => {
    const text = document.body.innerText.replace(/\s+/g, ' ')
    const start = text.indexOf('作品数据')
    const end = text.indexOf('粉丝数据')
    const segment = text.slice(start, end > start ? end : undefined)
    const day = /统计周期：(\d{4}-\d{2}-\d{2})/.exec(segment)?.[1]
    const grab = label => new RegExp(label + ' ([\\d,]+)').exec(segment)?.[1] ?? null
    return { day, views: grab('总播放量'), likes: grab('总点赞量'), comments: grab('总评论量'), shares: grab('总分享量'), saves: grab('总收藏量') }
  })
  if (!data.day || data.views === null) {
    const text = await page.evaluate(() => document.body.innerText)
    if (isLoginWall(text)) throw new Error('抖音登录失效，需要在 ego 浏览器里重新登录')
    throw new Error('抖音数据中心没解析到「昨天」数据（页面结构可能变了）')
  }
  const key = `douyin:${data.day}`
  if (cache.days[key]) {
    summary.platforms['抖音'] = { date: data.day, skipped: '已写过' }
    return
  }
  rows.push({ platform: '抖音', date: iso(data.day), views: num(data.views), likes: num(data.likes), comments: num(data.comments), shares: num(data.shares), saves: num(data.saves) })
  cache.days[key] = true
  summary.platforms['抖音'] = { date: data.day, views: num(data.views) }
}

const cache = await readCache()
const rows = []
const task = await taskSpace('creator-center scrape')
const page = task.page('p1')

for (const [name, scrape] of [['小红书', scrapeXhs], ['B站', scrapeBili], ['抖音', scrapeDouyin]]) {
  try {
    await scrape(page, cache, rows)
  } catch (error) {
    summary.errors.push(`${name}：${error.message}`)
  }
}

if (rows.length) {
  const gui = await task.newPage()
  try {
    await gui.goto(GUI_URL, { timeout: 30000 }).catch(() => {})
    await new Promise(resolve => setTimeout(resolve, 4000))
    const write = await gui.evaluate(async (payload) => {
      const response = await fetch('/media-desk/ops', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-media-desk-lang': 'zh' },
        body: JSON.stringify({ ops: payload.ops, label: payload.label }),
      })
      return { status: response.status, ...(await response.json().catch(() => ({}))) }
    }, { ops: rows.map(row => ({ op: 'add_metric', itemId: null, ...row })), label: `创作中心数据 ${RUN_DATE}` })
    if (write.status !== 200 || write.errors?.length) throw new Error(`写入工作台失败：${JSON.stringify(write).slice(0, 200)}`)
    summary.written = rows.length
    await fs.mkdir(dirname(CACHE_FILE), { recursive: true })
    await fs.writeFile(CACHE_FILE, JSON.stringify(cache, null, 2), { mode: 0o600 })
  } finally {
    // 遗留的 DSH 页面长连接会占满同主机连接配额。
    await gui.close().catch(() => {})
  }
}

console.log('SCRAPE_RESULT ' + JSON.stringify(summary))
