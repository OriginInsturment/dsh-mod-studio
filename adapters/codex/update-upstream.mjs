import { readFile, writeFile } from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const here = fileURLToPath(new URL('./', import.meta.url))
const execute = promisify(execFile)
const git = async (repo, ...args) => (await execute('git', ['-c', 'credential.interactive=never', '-C', repo, ...args], { timeout: 30000, maxBuffer: 4 * 1024 * 1024 })).stdout.trim()
const sourceFiles = ['index.js', 'client.js', 'semantic.js', 'design.js', 'scaffold.js', 'docx.js']
const canonical = text => text.replace(/\r\n/g, '\n')

export async function checkUpstream({ repo = path.resolve(here, '../..'), pinnedCommit } = {}) {
  if (await git(repo, 'status', '--porcelain')) throw new Error('Commit or save uncommitted source changes before checking an update.')
  if (!pinnedCommit) pinnedCommit = JSON.parse(await readFile(path.join(here, 'upstream.json'), 'utf8')).commit
  if (!/^[a-f0-9]{40}$/i.test(pinnedCommit)) throw new Error('Invalid pinned source commit.')
  const currentCommit = await git(repo, 'rev-parse', 'HEAD')
  await git(repo, 'fetch', '--prune', 'origin')
  const branch = await git(repo, 'symbolic-ref', '--short', 'refs/remotes/origin/HEAD')
  const upstreamCommit = await git(repo, 'rev-parse', branch)
  const changed = await git(repo, 'diff', '--name-only', pinnedCommit, upstreamCommit)
  return {
    mode: 'check-only', currentCommit, pinnedCommit, upstreamCommit, upstreamBranch: branch,
    upToDate: pinnedCommit === upstreamCommit,
    changedFiles: changed ? changed.split('\n') : [],
    nextStep: 'Review changes, explicitly merge the upstream branch, run --record, rebuild and verify before installing.',
  }
}

export async function recordUpstream({ repo = path.resolve(here, '../..'), revision = 'origin/main' } = {}) {
  const commit = await git(repo, 'rev-parse', '--verify', revision + '^{commit}')
  await git(repo, 'merge-base', '--is-ancestor', commit, 'HEAD')
  const files = {}
  for (const file of sourceFiles) {
    const expected = canonical((await execute('git', ['-C', repo, 'show', commit + ':' + file], { maxBuffer: 4 * 1024 * 1024 })).stdout)
    const actual = canonical(await readFile(path.join(repo, file), 'utf8'))
    if (expected !== actual) throw new Error('Working source does not match the reviewed revision: ' + file)
    files[file] = createHash('sha256').update(actual).digest('hex')
  }
  const version = JSON.parse(await git(repo, 'show', commit + ':package.json')).version
  return { repository: 'https://github.com/OriginInsturment/dsh-mod-studio.git', commit, version, files }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (process.argv[2] === '--check') console.log(JSON.stringify(await checkUpstream(), null, 2))
    else if (process.argv[2] === '--record') {
      const data = await recordUpstream({ revision: process.argv[3] || 'origin/main' })
      await writeFile(path.join(here, 'upstream.json'), JSON.stringify(data, null, 2) + '\n')
      console.log('Recorded reviewed upstream ' + data.commit + '. Build and test before installing.')
    } else throw new Error('Usage: node update-upstream.mjs --check | --record [merged-revision]')
  } catch (error) { console.error(error.message); process.exitCode = 1 }
}

