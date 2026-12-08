import { readFile } from 'node:fs/promises'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { readConfig } from './config.mjs'
import { createHost } from './host.mjs'
import { createServer } from './server.mjs'

try {
  const config = await readConfig()
  const studio = await createHost(config, () => import('./vendor/index.js'))
  const html = await readFile(new URL('./panel.html', import.meta.url), 'utf8')
  await createServer({ studio, html }).connect(new StdioServerTransport())
} catch (error) {
  console.error('[creation-studio]', error.message)
  process.exitCode = 1
}
