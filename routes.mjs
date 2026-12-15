import {mkdtemp,readFile,rmdir,realpath,stat} from 'node:fs/promises'
import {isAbsolute,join} from 'node:path'
import {tmpdir} from 'node:os'
import {runCodex,codexStatus} from './codex.mjs'
import {runDsh,dshStatus} from './dsh.mjs'
import {invokeTool,parseArguments} from './external.mjs'
import {prepareWorkspace} from './workspace.mjs'
import {loadDshSkill} from './core.mjs'

const review = '审查用户给出的材料。按影响排序列出具体问题、证据和建议，标明无法验证的内容。没有发现问题时明确说明。'
const get=(obj,k)=>obj && Object.hasOwn(obj,k) ? obj[k] : undefined
export const validName=s=>typeof s==='string' && /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,79}$/.test(s)

export async function fileSkill(file){
  if (!isAbsolute(file) || (await stat(file)).size>65536) throw Error('技能路径无效或文件太大')
  const doc=(await readFile(file,'utf8')).replace(/^\uFEFF/,'').replaceAll('\r\n','\n')
  const match=/^---\n([\s\S]*?)\n---\n([\s\S]+)$/.exec(doc)
  if(!match || !match[2].trim() || /disable-model-invocation|allowed-tools|user-invocable|hooks\s*:|modelInvocable/i.test(match[1]))
    throw Error('仅接受显式授权、无特殊调用策略的纯文本技能')
  return match[2].trim()
}

export function routes(ctx, config={}, overrides={}){
  const inspect = overrides.inspect ?? (async()=>({codex:await codexStatus(),dsh:await dshStatus(ctx)}))
  const hosts={}
  for(const to of ['codex','dsh']){
    const tools=Object.keys(config[to]?.tools??{}).filter(validName)
    const skills=Object.keys(config[to]?.skills??{}).filter(validName)
    hosts[to]={tools:['bridge_status',...tools.filter(x=>x!=='bridge_status')],
      skills:['review',...skills.filter(x=>x!=='review')]}
  }
  function scope(task){
    const {project,to,mode,layer,target}=task
    if(!validName(project)||!validName(target)) throw Error('工程别名或目标无效')
    if(layer==='chat' && target!=='default') throw Error('聊天目标须为 default')
    if(layer!=='chat' && !hosts[to][layer+'s']?.includes(target)) throw Error('未开放这项能力')
    if(layer==='tool'){
      parseArguments(task.request)
      return target==='bridge_status'?'查询接收端状态':JSON.stringify(get(config[to].tools,target))
    }
    const info=[]
    if(layer==='skill') info.push(target==='review'?'内置文本审查':JSON.stringify(get(config[to].skills,target)))
    if(mode==='agent'){
      const spec=get(config.projects,project)
      if(!spec || !Array.isArray(spec.files) || !spec.files.length || !isAbsolute(spec.root))
        throw Error('请先配置项目根目录和文件清单')
      info.push('发送文件全文，变更需再次确认',spec.root,...spec.files)
    }
    return info.join('\n')
  }
  async function execute(task,signal,onSession){
    const {to,project,layer,display,mode,target,request}=task
    scope(task)
    signal.throwIfAborted()
    if(layer==='tool'){
      if(target==='bridge_status') return {text:JSON.stringify((await inspect())[to])}
      return {text:await invokeTool(get(config[to].tools,target),request,signal)}
    }
    let prompt=request
    if(layer==='skill'){
      const spec=get(config[to]?.skills,target)
      let skill
      if(target==='review')skill=review
      else if(typeof spec==='string')skill=await fileSkill(spec)
      else if(to==='dsh' && validName(spec?.name) && spec.provider && spec.source && spec.textOnly===true){
        const service=ctx.get?.('skills')??ctx.skills
        if(!service)throw Error('DSH 技能目录不可用')
        skill=await loadDshSkill(service,{signal},spec,row=>row.name!=='bridge-to-codex')
      }else throw Error('技能需要明确来源及纯文本授权')
      if(skill.length>65536)throw Error('技能正文超长')
      prompt='本轮采用以下技能说明，遵守宿主的工具限制。\n'+skill+'\n\n用户材料\n'+request
    }
    const workspace=mode==='agent'?await prepareWorkspace(get(config.projects,project),prompt):null
    const cwd=await realpath(await mkdtemp(join(tmpdir(),'ai-bridge-job-')))
    try {
      // File scope is enforced by the broker. The model never gets a shell.
      const opts={profile:task.profile,prompt:workspace?.prompt??prompt,mode:'text',display,cwd,signal,onSession}
      const text=await (overrides.run ?? ((to,opts)=>to==='codex'?runCodex(opts):runDsh(ctx,opts)))(to,opts)
      signal.throwIfAborted()
      if (!workspace) return {text}
      const parsed=await workspace.parse(text)
      return {text:parsed.summary,preview:parsed.preview,apply:parsed.apply}
    } finally {
      if (display!=='visible'||to!=='dsh') await rmdir(cwd).catch(()=>{})
    }
  }
  return {inspect,hosts,scope,execute}
}
