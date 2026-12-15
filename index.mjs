import {start} from './server.mjs'
import {inputSchema} from './mcp.mjs'
import {readFileSync} from 'node:fs'

export const name='ai-bridge'
export const inject=['tools']
export function apply(ctx){
  ctx.inject(['skills'],scoped=>scoped.effect(()=>scoped.skills.register({
    name:'bridge-to-codex',source:'runtime',
    description:'用户明确要求向本机 Codex 委派单项任务、查看状态、等待或请求取消时使用。',
    content:readFileSync(new URL('dsh-skills/bridge-to-codex/SKILL.md',import.meta.url),'utf8')
      .replace(/^---[\s\S]*?\r?\n---\r?\n/,'')
  })))
  ctx.effect(()=>{
    let ready
    const unregister=ctx.tools.register({
      name:'bridge_to_codex',
      description:'按用户要求向 Codex 提交单轮任务或查询进度。先查 status；submit 后从本机 AI Bridge 面板批准。禁止再次委派。',
      parameters:inputSchema,
      isConcurrencySafe:()=>false,
      output:{
        schema:{type:'object',properties:{text:{type:'string'}},required:['text'],additionalProperties:false},
        render:(_args,value)=>[{type:'text',text:value.text}]
      },
      async execute(args,exec){
        exec.signal?.throwIfAborted()
        if(!exec.agent?.id||process.env.AI_BRIDGE_DEPTH)throw Error('需要原始 DSH 会话')
        const {queue}=await ready
        return {text:JSON.stringify(await queue.rpc('dsh',args,String(exec.agent.id)))}
      }
    })
    ready=start(ctx)
    ready.catch(()=>console.error('[AI Bridge] 无法启动，请检查本机配置和数据目录。'))
    return async()=>{
      try { unregister() }
      finally { await ready.then(service=>service.close(),()=>{}) }
    }
  })
}
