import {readFile,writeFile,realpath,stat} from 'node:fs/promises'
import path from 'node:path'
const input=process.argv[2]
if(process.argv.length!==3||!input||!path.isAbsolute(input))throw Error('请提供一个已存在的工作区绝对路径。')
const root=await realpath(input)
if(!(await stat(root)).isDirectory()||path.parse(root).root===root)throw Error('请选择普通文件夹，不要选择磁盘根目录。')
const file=new URL('./plugin/mcp.json',import.meta.url)
const data=JSON.parse(await readFile(file,'utf8'))
const server=data.mcpServers['creation-studio']
if(server.command!=='node'||server.args.length!==1||server.args[0]!=='${PLUGIN_ROOT}/server.mjs')throw Error('已配置或清单已更改，请先核对 plugin/mcp.json，未覆盖。')
server.args.push('--workspace',root)
await writeFile(file,JSON.stringify(data,null,2)+'\n')
console.log('已配置本机工作区。下一步请按 README-zh.md 注册插件。')
