import { lstat, readFile, writeFile, rename, mkdir, realpath, rm } from 'node:fs/promises'
import path from 'node:path'

export const RECORD_KINDS = ['design', 'records']
const NAME = /^[a-z0-9][a-z0-9-]{0,63}$/
const MAX_ENTRY_BYTES = 64 * 1024

function within(root, candidate) {
  const relative = path.relative(root, candidate)
  return relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative)
}
async function closestReal(candidate) {
  try { return await realpath(candidate) }
  catch (error) {
    if (error.code !== 'ENOENT' || path.dirname(candidate) === candidate) throw error
    return path.join(await closestReal(path.dirname(candidate)), path.basename(candidate))
  }
}
function fail(code, message) {
  return Object.assign(new Error(message), { code })
}

export async function recordFile(projectRoot, kind, name) {
  if (!RECORD_KINDS.includes(kind)) throw fail('studio-codex/record-path', `Unknown record kind: ${kind}`)
  if (typeof name !== 'string' || !NAME.test(name)) throw fail('studio-codex/record-path', `Invalid record name: ${name}`)
  const dir = path.join(await realpath(projectRoot), '.modstudio', kind)
  const file = path.join(dir, `${name}.json`)
  const info = await lstat(file).catch(error => { if (error.code !== "ENOENT") throw error })
  if (info?.isSymbolicLink() || info?.nlink > 1 || !within(dir, await closestReal(dir)) || !within(dir, await closestReal(file))) {
    throw fail('studio-codex/record-path', `Record path leaves the project: ${kind}/${name}`)
  }
  return file
}

export async function readRecord(projectRoot, kind, name, missing = null) {
  const file = await recordFile(projectRoot, kind, name)
  try { return JSON.parse((await readFile(file, 'utf8')).replace(/^\uFEFF/, '')) }
  catch (error) { if (error.code === 'ENOENT') return missing; throw error }
}

export async function writeRecord(projectRoot, kind, name, value) {
  const file = await recordFile(projectRoot, kind, name)
  await mkdir(path.dirname(file), { recursive: true })
  const temp = file + "." + crypto.randomUUID() + ".tmp"
  await writeFile(temp, JSON.stringify(value, null, 2), { flag: 'wx' })
  // Never leave an orphan temp file when the atomic rename is refused.
  try { await rename(temp, file) } finally { await rm(temp, { force: true }).catch(() => {}) }
}

export async function appendRecord(projectRoot, kind, name, entry, { limit = 500 } = {}) {
  if (!Number.isSafeInteger(limit) || limit < 1) throw new RangeError("Invalid record limit")
  if (Buffer.byteLength(JSON.stringify(entry)) > MAX_ENTRY_BYTES) {
    throw fail('studio-codex/record-too-large', `Record entry is larger than ${MAX_ENTRY_BYTES} bytes`)
  }
  const existing = await readRecord(projectRoot, kind, name, { version: 1, entries: [] })
  if (existing?.version !== 1 || !Array.isArray(existing.entries)) throw fail('studio-codex/record-format', 'Unsupported record format')
  const previous = existing.entries
  const entries = [...previous, entry].slice(-limit)
  await writeRecord(projectRoot, kind, name, { ...existing, entries })
  return { entries: entries.length }
}
