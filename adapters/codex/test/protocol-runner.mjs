import { createServer } from '../src/server.mjs'
import { createHost } from '../src/host.mjs'
import {createDesktopTasks} from '../src/desktop-tasks.mjs'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
const workspace = process.env.STUDIO_WORKSPACE
const studio = await createHost({ workspace, data: workspace + '/data' }, () => import('../../../index.js'))
const server = createServer({ studio, desktopTasks:createDesktopTasks({workspace,data:workspace+'/data'}), html: '<html><body>Studio test</body></html>' })
await server.connect(new StdioServerTransport())
