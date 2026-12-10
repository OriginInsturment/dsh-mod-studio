import { readFile, writeFile, mkdir } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = fileURLToPath(new URL('./', import.meta.url))
const root = path.resolve(process.argv[2] || path.join(here, '../../../../docs/knowledge/sts2-tutorials'))
const read = async file => (await readFile(path.join(root, file), 'utf8')).replace(/\r\n/g, '\n')
const { sources, source_commit } = JSON.parse(await read('sources.json'))
const topics = new Map()
for (const item of sources) {
  if (!/^T\d{3}$/.test(item.id) || item.reading_level !== 'full_text_and_code' ||
      !item.note_path || !path.resolve(root, item.note_path).startsWith(root + path.sep) ||
      item.source_commit !== source_commit) throw Error('Check source: ' + item.id)
  topics.set(item.note_path, 'sts2-' + item.id.toLowerCase())
}
if (topics.size !== sources.length || new Set(topics.values()).size !== sources.length) throw Error('Duplicate topic')
const notice = '依据 [STS2 Mod 制作教程](https://tutorials.sts2modding.com/)（Reme 等，各篇署名见原页），按 [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/deed.zh) 分享整理与补充说明。源版本 ' + source_commit.slice(0, 8) + '，静态研读，示例未实测。'
function portable(file, text) {
  return text.replace(/\[([^\]]+)\]\((?!https?:)([^)]+)\)/g, (_, label, link) => {
    const [target, anchor] = decodeURIComponent(link).split('#')
    const key = path.posix.normalize(path.posix.join(path.posix.dirname(file), target))
    let topic = topics.get(key)
    if (key === 'tutorial-index.md' || key === '迁移/README.md') topic = 'sts2-index'
    if (file === 'README.md' && !target && anchor !== '按教程分类阅读') return label
    if (key.endsWith('README.md') || !target) topic = anchor && anchor !== '按教程分类阅读' ? 'sts2-guide' : 'sts2-index'
    if (key === 'scope.md' || key === 'evidence-rules.md') return label
    if (!topic) throw Error(file + ': unresolved link ' + link)
    return '[' + (label === '返回本类目录' ? '返回教程目录' : label) + '](' + topic + '.md)'
  })
}
const pages = new Map()
const catalog = ['# STS2 Mod 基本知识库', '', '[新手导读、常用词和问题速查](sts2-guide.md)', '', notice]
let group
for (const item of sources) {
  const topic = topics.get(item.note_path)
  const category = item.category_path || '首页'
  if (category !== group) catalog.push('', '## ' + category, '')
  group = category
  catalog.push('- [' + item.id + ' ' + item.title + '](' + topic + '.md)')
  const body = await read(item.note_path)
  if (!body.includes(item.source_url) || !body.includes(item.web_url)) throw Error('Source missing: ' + item.id)
  pages.set(topic, portable(item.note_path, body).trimEnd() + '\n\n' + notice)
}
const guide = (await read('README.md')).split('## 按教程分类阅读')[0]
pages.set('sts2-guide', portable('README.md', guide).trimEnd() + '\n\n[返回教程目录](sts2-index.md)\n\n' + notice)
pages.set('sts2-index', catalog.join('\n'))
const out = path.join(here, 'knowledge')
await mkdir(out, { recursive: true })
for (const [topic, text] of pages) {
  if (/(\b[A-Z]:[\\/]|\b(?:Users|Documents|AppData)[\\/]|\.codex[\\/]|\bfile:\/\/|\.reference-sources)/i.test(text.replaceAll('https://', '').replaceAll('http://', ''))) throw Error('Review local data: ' + topic)
  await writeFile(path.join(out, topic + '.md'), text + '\n')
}
console.log('Prepared ' + pages.size + ' knowledge topics.')
