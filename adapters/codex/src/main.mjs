import { readFile } from 'node:fs/promises'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { readConfig } from './config.mjs'
import { createHost } from './host.mjs'
import { createServer } from './server.mjs'
import { createDesktopTasks } from './desktop-tasks.mjs'
import {checkCliLogin,runAi} from './ai-runner.mjs'
import {cliModels,checkCliChoice} from './cli-models.mjs'
import {cliUsage} from './cli-usage.mjs'

try {
  const config = await readConfig()
  const desktopTasks=createDesktopTasks(config)
  const studio = await createHost({...config,desktopTasks,chatRunner:desktopTasks.runner('recognition'),
    recognitionCli:{login:checkCliLogin,run:runAi,verify:settings=>checkCliChoice(settings),usage:cliUsage},
    aiRunner:desktopTasks.runner('analysis'),implementationRunner:desktopTasks.runner('implementation')}, () => import('./vendor/index.js'))
  const html = await readFile(new URL('./panel.html', import.meta.url), 'utf8')
  const icon = await readFile(new URL('./assets/cards.svg', import.meta.url))
  const icons = [{ src: 'data:image/svg+xml;base64,' + icon.toString('base64'), mimeType: 'image/svg+xml', sizes: ['256x256'] }]
  await createServer({ studio, html, icons, desktopTasks, modelCatalog:cliModels,usageProvider:cliUsage }).connect(new StdioServerTransport())
} catch (error) {
  console.error('[creation-studio]', error.message)
  process.exitCode = 1
}
