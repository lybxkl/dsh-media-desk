// index.json 里版本条目的规则：GitHub-only 分发，版本固定到仓库的一个提交。
// 结构不合格就在这里报错；格式是否合规由 scripts/build-index.mjs 用官方校验器兜底。
const COMMIT = /^[0-9a-f]{40}$/
const VERSION = /^\d+\.\d+\.\d+(?:-[0-9a-z.-]+)?(?:\+[0-9a-z.-]+)?$/i

export function gitMarketVersion({ version, engines, commit, publishTimestamp, repo }) {
  if (typeof version !== 'string' || !VERSION.test(version)) {
    throw new Error(`版本号不是精确 SemVer：${JSON.stringify(version)}`)
  }
  if (typeof commit !== 'string' || !COMMIT.test(commit)) {
    throw new Error(`commit 必须是 40 位小写十六进制：${JSON.stringify(commit)}`)
  }
  if (!Number.isInteger(publishTimestamp) || publishTimestamp < 0) {
    throw new Error(`发布时间无效：${JSON.stringify(publishTimestamp)}`)
  }

  const range = engines?.dsh
  if (typeof range !== 'string' || range.trim() === '') {
    throw new Error('package.json 没有 engines.dsh，插件市场要求每个列出的版本都声明它')
  }

  let url
  try {
    url = new URL(repo)
  } catch {
    throw new Error(`仓库地址无效：${JSON.stringify(repo)}`)
  }
  if (url.protocol !== 'https:') throw new Error(`仓库地址必须是 https：${repo}`)

  return {
    version,
    publishTimestamp,
    source: { type: 'git', url: url.href.replace(/\/$/, ''), commit },
    engines: { dsh: range.trim() },
  }
}

/** 让已写的 dist-tags 只指向列出的版本；指空了的标签丢掉并提示。 */
export function reconcileDistTags(plugin, versions, warn = console.warn) {
  const tags = plugin['dist-tags']
  if (tags === undefined) return
  const listed = new Set(versions.map(entry => entry.version))
  const kept = {}
  for (const [tag, target] of Object.entries(tags)) {
    if (listed.has(target)) kept[tag] = target
    else warn(`index.json 的 dist-tags.${tag} 指向未列出的 ${target}，已丢弃`)
  }
  if (Object.keys(kept).length === 0) delete plugin['dist-tags']
  else plugin['dist-tags'] = kept
}
