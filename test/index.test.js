import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { marketInstallTarget, parseMarketIndex } from '@deepseek-ai/dsh-plugin-market-index'
import { gitMarketVersion, reconcileDistTags } from '../scripts/index-entry.mjs'

const INDEX_URL = 'https://raw.githubusercontent.com/lybxkl/dsh-media-desk/main/index.json'
const REPO_URL = 'https://github.com/lybxkl/dsh-media-desk'
const COMMIT = '0123456789abcdef0123456789abcdef01234567'

const version = (overrides = {}) => ({
  version: '2.7.3',
  engines: { dsh: '>=0.2.1-rc.5 <0.3.0' },
  commit: COMMIT,
  publishTimestamp: 1794762732,
  repo: REPO_URL,
  ...overrides,
})

test('index.json：官方校验器接受，安装地址固定到 fork 的 Git 提交', () => {
  const index = JSON.parse(readFileSync(new URL('../index.json', import.meta.url), 'utf8'))
  const parsed = parseMarketIndex(index, INDEX_URL)
  assert.equal(parsed.plugins.length, 1)
  const [plugin] = parsed.plugins
  assert.equal(plugin.name, 'dsh-media-desk')
  const [entry] = plugin.versions
  assert.equal(entry.source.type, 'git')
  assert.match(entry.source.commit, /^[0-9a-f]{40}$/)
  assert.match(
    marketInstallTarget(plugin.name, entry).spec,
    /^git\+https:\/\/github\.com\/lybxkl\/dsh-media-desk\.git#[0-9a-f]{40}$/,
  )
})

test('index.json：列表里的版本、engines 和仓库与 package.json 一致', () => {
  const index = JSON.parse(readFileSync(new URL('../index.json', import.meta.url), 'utf8'))
  const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  const plugin = index.plugins.find(entry => entry.name === manifest.name)
  assert.ok(plugin, 'index.json 里没有当前包名')
  assert.equal(plugin.versions[0].version, manifest.version)
  assert.equal(plugin.versions[0].engines.dsh, manifest.engines.dsh)
  assert.equal(plugin.versions[0].source.type, 'git')
  assert.equal(plugin.versions[0].source.url, REPO_URL)
})

test('gitMarketVersion：生成固定到 Git 提交的版本条目', () => {
  assert.deepEqual(gitMarketVersion(version()), {
    version: '2.7.3',
    publishTimestamp: 1794762732,
    source: { type: 'git', url: REPO_URL, commit: COMMIT },
    engines: { dsh: '>=0.2.1-rc.5 <0.3.0' },
  })
})

test('gitMarketVersion：commit 不是 40 位小写十六进制就报错', () => {
  assert.throws(() => gitMarketVersion(version({ commit: 'abc' })), /commit/)
  assert.throws(() => gitMarketVersion(version({ commit: COMMIT.toUpperCase() })), /commit/)
})

test('gitMarketVersion：版本号不是精确 SemVer 就报错', () => {
  assert.throws(() => gitMarketVersion(version({ version: 'latest' })), /SemVer/)
})

test('gitMarketVersion：发布版没有 engines.dsh 就报错', () => {
  assert.throws(() => gitMarketVersion(version({ engines: {} })), /engines\.dsh/)
})

test('gitMarketVersion：发布时间缺失或读不出就报错', () => {
  assert.throws(() => gitMarketVersion(version({ publishTimestamp: Number.NaN })), /发布时间/)
  assert.throws(() => gitMarketVersion(version({ publishTimestamp: -1 })), /发布时间/)
})

test('官方校验器：engines.dsh 不是 SemVer 区间时整份索引被拒', () => {
  const index = {
    format: 1,
    title: { en: 'Media Desk', zh: '自媒体工作台' },
    metadata: {},
    plugins: [{
      name: 'dsh-media-desk',
      metadata: {},
      versions: [{ version: '2.6.2', publishTimestamp: 1794111213, source: { type: 'npm' }, engines: { dsh: 'not a range at all' } }],
    }],
  }
  assert.throws(() => parseMarketIndex(index, INDEX_URL), /\$\.plugins\[0\]\.versions\[0\]\.engines\.dsh/)
})

test('官方校验器：分类没在 metadata 里声明时整份索引被拒', () => {
  const index = {
    format: 1,
    title: 'Media Desk',
    metadata: {},
    plugins: [{
      name: 'dsh-media-desk',
      metadata: { category: 'content-creation' },
      versions: [{ version: '2.6.2', publishTimestamp: 1794111213, source: { type: 'npm' }, engines: { dsh: '>=0.2.1-rc.5 <0.3.0' } }],
    }],
  }
  assert.throws(() => parseMarketIndex(index, INDEX_URL), /category/)
})

test('reconcileDistTags：保留指向已列出版本的标签，丢掉指空的', () => {
  const warned = []
  const plugin = { 'dist-tags': { latest: '2.6.2', next: '2.7.0-rc.1' } }
  reconcileDistTags(plugin, [{ version: '2.6.2' }], message => warned.push(message))
  assert.deepEqual(plugin['dist-tags'], { latest: '2.6.2' })
  assert.equal(warned.length, 1)
  assert.match(warned[0], /2\.7\.0-rc\.1/)
})

test('reconcileDistTags：全都不指向列出的版本时删掉整个字段', () => {
  const plugin = { 'dist-tags': { next: '2.7.0-rc.1' } }
  reconcileDistTags(plugin, [{ version: '2.6.2' }], () => {})
  assert.equal('dist-tags' in plugin, false)
})

test('reconcileDistTags：没有 dist-tags 时什么都不做', () => {
  const plugin = {}
  reconcileDistTags(plugin, [{ version: '2.6.2' }], () => {})
  assert.deepEqual(plugin, {})
})
