import test from 'node:test'
import assert from 'node:assert/strict'
import { compareSemverVersions, dependencyRepoURL } from '../src/version-check.mjs'

test('dependency repositories accept public HTTPS and SSH Git remotes', () => {
  for (const url of [
    'https://github.com/example/mod-dependency.git',
    'ssh://git@github.com/example/mod-dependency.git',
    'git@github.com:example/mod-dependency.git',
  ]) {
    assert.equal(dependencyRepoURL(url), url)
  }
})

test('dependency repositories reject local paths, unsupported schemes and embedded credentials', () => {
  for (const url of [
    'C:\\mods\\dependency',
    'file:///tmp/dependency.git',
    'http://github.com/example/dependency.git',
    'https://user:password@github.com/example/dependency.git',
  ]) {
    assert.throws(() => dependencyRepoURL(url), /无效|不支持|无凭据|仓库地址/)
  }
})

test('prerelease dependency versions sort below stable versions and compare numeric identifiers', () => {
  assert.ok(compareSemverVersions('1.2.3-beta.1', '1.2.3') < 0)
  assert.ok(compareSemverVersions('1.2.3-beta.2', '1.2.3-beta.10') < 0)
  assert.ok(compareSemverVersions('1.2.3', '1.2.3+build.4') === 0)
})
