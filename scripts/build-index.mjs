// 生成 index.json：GitHub-only 插件市场索引，地址是
// https://raw.githubusercontent.com/lybxkl/dsh-media-desk/main/index.json
//
// 每次发版先提交要发布的代码，再运行 npm run index，最后提交 index.json。
// 索引里的 Git source 固定到当前 HEAD；DSH 用索引版本和已安装版本比较来提供更新。
// 写文件前用 DSH 自己的校验器过一遍：不合规就报错退出，不让坏索引发出去。
import { execFileSync } from 'node:child_process'
import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { parseMarketIndex } from '@deepseek-ai/dsh-plugin-market-index'
import { gitMarketVersion, reconcileDistTags } from './index-entry.mjs'

const INDEX_URL = 'https://raw.githubusercontent.com/lybxkl/dsh-media-desk/main/index.json'
const REPO_URL = 'https://github.com/lybxkl/dsh-media-desk'
const root = new URL('..', import.meta.url)
const rootPath = fileURLToPath(root)
const indexPath = new URL('index.json', root)
const manifest = JSON.parse(readFileSync(new URL('package.json', root), 'utf8'))
const index = JSON.parse(readFileSync(indexPath, 'utf8'))

const plugin = index.plugins?.find(entry => entry.name === manifest.name)
if (!plugin) throw new Error(`index.json 里没有名为 ${manifest.name} 的插件`)

const commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: rootPath, encoding: 'utf8' }).trim()
const publishTimestamp = Number(execFileSync('git', ['show', '-s', '--format=%ct', 'HEAD'], { cwd: rootPath, encoding: 'utf8' }).trim())
plugin.versions = [gitMarketVersion({
  version: manifest.version,
  engines: manifest.engines,
  commit,
  publishTimestamp,
  repo: REPO_URL,
})]
reconcileDistTags(plugin, plugin.versions)

// 官方校验器是格式的唯一判据：分类、图标、区间、时间戳任何一项不合规都会在这里抛错。
parseMarketIndex(index, INDEX_URL)

// 先写临时文件再改名：中途出错也不会留下写了一半的 index.json 被市场读到。
const temporary = new URL('index.json.tmp', root)
writeFileSync(temporary, JSON.stringify(index, null, 2) + '\n')
renameSync(temporary, indexPath)

console.log(`index.json：${manifest.name}@${plugin.versions[0].version}，提交 ${commit.slice(0, 7)}`)
