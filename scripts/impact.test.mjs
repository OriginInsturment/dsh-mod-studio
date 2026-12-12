import test from 'node:test'
import assert from 'node:assert/strict'
import { planUpdate } from './impact.mjs'

const a = 'a'.repeat(64), b = 'b'.repeat(64), c = 'c'.repeat(64)
const both = ['dsh', 'codex']
const files = (...paths) => Object.fromEntries(paths.map(path => [path, a]))
const plan = (...paths) => planUpdate({}, files(...paths))

test('普通差异包括工作树新增、修改、删除与改名两侧，输出确定且不改快照', () => {
  const base = Object.freeze({ 'semantic.js': a, 'before.md': b, removed: a, keep: c })
  const current = Object.freeze({ 'after.md': b, keep: c, 'semantic.js': b, untracked: c })
  const result = planUpdate(base, current)
  assert.deepEqual(result.changed, ['after.md', 'before.md', 'removed', 'semantic.js', 'untracked'])
  assert.deepEqual(result.local, result.changed)
  assert.deepEqual(result.incoming, [])
  assert.deepEqual(result.conflicts, [])
  assert.equal(result.blocked, false)
  const reverse = obj => Object.fromEntries(Object.entries(obj).reverse())
  assert.equal(JSON.stringify(planUpdate(reverse(base), reverse(current))), JSON.stringify(result))
})

test('三方比较覆盖增、删、改的每种组合，包括空目标快照和原型同名文件', () => {
  const key = 'constructor'
  const snapshot = digest => digest ? { [key]: digest } : {}
  for (const base of [undefined, a]) {
    for (const disk of [undefined, a, b]) {
      for (const target of [undefined, a, b, c]) {
        const result = planUpdate(snapshot(base), snapshot(disk), { incoming: snapshot(target) })
        const status = base === disk && disk === target ? null
          : disk === target ? 'applied' : base === disk ? 'incoming' : base === target ? 'local' : 'conflicts'
        for (const group of ['local', 'incoming', 'applied', 'conflicts']) {
          assert.deepEqual(result[group], group === status ? [key] : [], [base, disk, target, group].join(','))
        }
        assert.deepEqual(result.changed, status && status !== 'applied' ? [key] : [])
        assert.equal(result.blocked, status === 'conflicts')
      }
    }
  }
})

test('三方更新保留本机修复；仅已同改的高风险项不重复移植或验证', () => {
  const localPath = 'adapters/codex/src/main.mjs'
  const targetPath = 'adapters/dsh-native/src/client-template.js'
  const base = files('index.js', 'obsolete', 'README.md')
  const current = { 'index.js': b, 'README.md': a, [localPath]: a }
  const incoming = { 'index.js': b, 'README.md': c, [targetPath]: a }
  const result = planUpdate(base, current, { incoming })
  assert.deepEqual(result.local, [localPath])
  assert.deepEqual(result.incoming, ['README.md', targetPath])
  assert.deepEqual(result.applied, ['index.js', 'obsolete'])
  assert.deepEqual(result.targets, both)
  assert.equal(result.level, 'L1')
  assert.equal(result.blocked, false)
  const done = planUpdate(base, incoming, { incoming })
  assert.deepEqual(done.changed, [])
  assert.deepEqual(done.targets, [])
  assert.deepEqual(done.checks, [])
})

test('改删及同名新增冲突均须阻止覆盖，不吞掉无关差异', () => {
  const result = planUpdate({ x: a, y: a }, { x: b, z: b, mine: a }, { incoming: { z: c, y: c, theirs: b } })
  assert.deepEqual(result.conflicts, ['x', 'y', 'z'])
  assert.deepEqual(result.local, ['mine'])
  assert.deepEqual(result.incoming, ['theirs'])
  assert.ok(result.blocked)
  assert.match(result.checks[0], /冲突/)
})

test('不能把 Windows 同名文件或父子路径碰撞算成独立可移植项', () => {
  for (const [left, right] of [['README.md', 'readme.md'], ['src', 'src/main.mjs'], ['p/q/r', 'P/Q']]) {
    const result = planUpdate({}, files(left), { incoming: files(right) })
    assert.ok(result.blocked)
    assert.deepEqual(result.conflicts, [left, right].sort())
    assert.deepEqual(result.incoming, [])
    assert.deepEqual(result.local, [])
  }
})

test('仅目标把文件替换为目录或相反时，按删加规划；本机编辑旧文件则阻断', () => {
  for (const [before, after] of [['src', 'src/main.mjs'], ['src/main.mjs', 'src']]) {
    const base = files(before)
    const incoming = files(after)
    const result = planUpdate(base, base, { incoming })
    assert.equal(result.blocked, false)
    assert.deepEqual(result.incoming, [before, after].sort())
    const conflict = planUpdate(base, { [before]: b }, { incoming })
    assert.equal(conflict.blocked, true)
    assert.deepEqual(conflict.conflicts, [before, after].sort())
  }
})

test('损坏的指纹和歧义路径不能变成正常的增删计划', () => {
  for (const bad of [null, [], 'abc', { file: 'sha256' }, { file: undefined }, { file: Array(65) }]) {
    assert.throws(() => planUpdate({}, {}, { incoming: bad }))
    assert.throws(() => planUpdate(bad, {}))
    assert.throws(() => planUpdate({}, bad))
  }
  for (const path of ['', './file', 'foo/../bar', 'C:/file', '/file', 'foo//bar', 'x\\y', 'bad.', 'file:fork']) {
    assert.throws(() => plan(path))
  }
  assert.deepEqual(planUpdate({ file: a }, { file: a.toUpperCase() }).changed, [])
})

test('L0 只认未进入插件包的文档；知识、声明和随包说明不能免验', () => {
  const result = plan('README.md', 'docs/AGENT-API.md', 'AI-START.md', 'AI-RULES.md',
    'CHANGELOG-DUAL.md', 'adapters/dsh-native/AI-DSH.md', 'adapters/codex/AI-Codex.md')
  assert.deepEqual(result.targets, [])
  assert.equal(result.level, 'L0')
  assert.match(result.checks.join(' '), /链接/)
  assert.deepEqual(plan('adapters/dsh-native/docs/DETAIL.md').targets, ['dsh'])
  assert.deepEqual(plan('adapters/codex/release/README-zh.md').targets, ['codex'])
  for (const path of ['NOTICE.md', 'adapters/codex/release/THIRD-PARTY-NOTICES.txt',
    'knowledge/example.md', 'adapters/codex/knowledge/sts2-index.md']) {
    assert.deepEqual(plan(path).targets, both, path)
  }
})

test('L1 仅针对已核对的宿主专用入口；单端权限与协议仍须高风险检查', () => {
  for (const [target, entry, boundary] of [
    ['dsh', 'adapters/dsh-native/src/client-template.js', 'adapters/dsh-native/src/entry.mjs'],
    ['codex', 'adapters/codex/src/main.mjs', 'adapters/codex/src/server.mjs'],
  ]) {
    assert.equal(plan(entry).level, 'L1')
    assert.deepEqual(plan(entry).targets, [target])
    assert.equal(plan(boundary).level, 'L4')
    assert.deepEqual(plan(boundary).targets, [target])
  }
})

test('L2 只认确实由两端加载的 CSS，L3 共享页面及普通业务要做公共回归', () => {
  const style = plan('adapters/codex/src/theme.css', 'adapters/codex/src/shell/proto-new.css',
    'adapters/codex/src/shell/layout.css')
  assert.equal(style.level, 'L2')
  assert.deepEqual(style.targets, both)
  assert.match(style.checks.join(' '), /明暗/)
  assert.doesNotMatch(style.checks.join(' '), /全量/)
  for (const path of ['semantic.js', 'design.js', 'client.js', 'adapters/codex/src/panel.mjs',
    'adapters/codex/src/branding.mjs', 'adapters/codex/src/shell/overview.mjs']) {
    const result = plan(path)
    assert.equal(result.level, 'L3', path)
    assert.deepEqual(result.targets, both, path)
    assert.match(result.checks.join(' '), /全量/)
    assert.match(result.checks.join(' '), /输入.*一致.*复用/)
  }
})

test('L4 共用写入、数据、转换、构建依赖及未知路径一律双端', () => {
  for (const path of ['index.js', 'scaffold.js', 'version.json', 'compatibility.json', 'shared/build.mjs',
    'scripts/update.mjs', 'adapters/codex/package-lock.json', 'adapters/dsh-native/build-native.mjs',
    'adapters/codex/src/host.mjs', 'adapters/codex/src/local-data.mjs', 'adapters/codex/src/transform-server.mjs',
    'adapters/codex/src/transform-client.mjs', 'adapters/codex/src/client-bridge.mjs',
    'adapters/codex/src/shell/new-migration.mjs', 'adapters/dsh-native/unknown.css', 'unknown.md']) {
    const result = plan(path)
    assert.equal(result.level, 'L4', path)
    assert.deepEqual(result.targets, both, path)
    assert.match(result.checks.join(' '), /隔离/)
  }
})

test('混合变更取最高等级，同时保留各类检查和两端独立验收', () => {
  const paths = ['README.md', 'adapters/dsh-native/src/client-template.js', 'adapters/codex/plugin.json',
    'adapters/codex/src/shell/layout.css', 'semantic.js', 'index.js']
  const result = plan(...paths)
  assert.equal(result.level, 'L4')
  assert.deepEqual(result.targets, both)
  assert.equal(new Set(result.checks).size, result.checks.length)
  for (const path of paths) {
    for (const check of plan(path).checks) assert.ok(result.checks.includes(check), check)
  }
})
