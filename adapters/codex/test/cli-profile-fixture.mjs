import {EventEmitter} from 'node:events'
import {PassThrough} from 'node:stream'

export const empty='No MCP servers configured yet. Try `codex mcp add my-tool -- my-command`.'
export function mcpList(text=empty,code=0){
  const child=new EventEmitter()
  child.stdout=new PassThrough()
  child.kill=()=>{child.stopped=true}
  setImmediate(()=>{
    child.stdout.end(text)
    child.emit('close',code)
  })
  return child
}
