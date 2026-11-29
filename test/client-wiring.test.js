// 客户端接线：用到的版本 API 必须真的 import 进来。
// esbuild 不会对未定义变量报错（它按全局变量处理），少了 import 只会在渲染时 ReferenceError。
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

const DIR = new URL('../client/', import.meta.url)

for (const file of readdirSync(DIR)) {
  if (!file.endsWith('.jsx')) continue
  const source = readFileSync(new URL(file, DIR), 'utf8')
  const imported = /import\s*\{([^}]*)\}\s*from\s*'\.\/version\.js'/.exec(source)?.[1] ?? ''
  for (const name of ['useVersionInfo', 'updateUrl']) {
    if (!source.includes(`${name}(`)) continue
    test(`${file}：用 ${name}() 之前先从 ./version.js import`, () => {
      assert.ok(imported.includes(name), `${file} 用了 ${name}()，却没从 ./version.js import`)
    })
  }
}

test('创作中心抓取：Host、客户端和脚本接线完整', () => {
  const host = readFileSync(new URL('../src/host.js', import.meta.url), 'utf8')
  const desk = readFileSync(new URL('../client/desk.js', import.meta.url), 'utf8')
  const insights = readFileSync(new URL('../client/insights.jsx', import.meta.url), 'utf8')
  const scriptPath = new URL('../scripts/scrape-creator-centers.mjs', import.meta.url)
  const script = readFileSync(scriptPath, 'utf8')
  assert.match(host, /case 'scrape'/)
  assert.match(host, /SCRAPE_SCRIPT/)
  assert.match(host, /store\.mutate/)
  assert.match(desk, /export async function runScrape/)
  assert.match(insights, /runScrape/)
  assert.match(insights, /抓取后台数据/)
  assert.match(script, /creator\.xiaohongshu\.com/)
  assert.match(script, /member\.bilibili\.com/)
  assert.match(script, /creator\.douyin\.com/)
  assert.match(script, /SCRAPE_RESULT/)
  assert.match(script, /rows, cache/)
  assert.doesNotMatch(script, /\/media-desk\/ops/)
  const checked = spawnSync(process.execPath, ['--check', fileURLToPath(scriptPath)], { encoding: 'utf8' })
  assert.equal(checked.status, 0, checked.stderr)
})
