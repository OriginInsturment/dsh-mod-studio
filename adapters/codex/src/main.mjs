import { readFile } from 'node:fs/promises'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { readConfig } from './config.mjs'
import { createHost } from './host.mjs'
import { createServer } from './server.mjs'
import { runChat, runTextReceipt, runImplementationChat } from './recognition-thread.mjs'
import { recognitionProject, implementationProject } from './recognition-project.mjs'

try {
  const config = await readConfig()
  const receiptRunner = args => runTextReceipt({...args, placement:request=>recognitionProject(request,config,args.root)})
  const implementationRunner = args => runImplementationChat({...args, placement:request=>implementationProject(request,config,args.root)})
  const studio = await createHost({...config,chatRunner:runChat,receiptRunner,implementationRunner}, () => import('./vendor/index.js'))
  const html = await readFile(new URL('./panel.html', import.meta.url), 'utf8')
  const icon = await readFile(new URL('./assets/cards.svg', import.meta.url))
  const icons = [{ src: 'data:image/svg+xml;base64,' + icon.toString('base64'), mimeType: 'image/svg+xml', sizes: ['256x256'] }]
  await createServer({ studio, html, icons }).connect(new StdioServerTransport())
} catch (error) {
  console.error('[creation-studio]', error.message)
  process.exitCode = 1
}
