import {mkdtemp,rmdir} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createDshRunner} from './session-runner.mjs'
import {checkCliLogin,cliPath,runAi,AiRunnerError} from '../../codex/src/ai-runner.mjs'
import {checkCliChoice} from '../../codex/src/cli-models.mjs'
import {cliProfile,checkProfile} from '../../codex/src/cli-profile.mjs'
import {cliUsage} from '../../codex/src/cli-usage.mjs'
import {matchesTeam} from '../../codex/src/recognition-stages.mjs'
export {createHost,READ_ACTIONS,WRITE_ACTIONS} from '../../codex/src/host.mjs'
export {cliModels} from '../../codex/src/cli-models.mjs'
export {cliUsage}

// The controller creates a new agent from the current default. Recheck its
// actual selection at admission, without calling selectModel (which saves defaults).
const route=value=>{
  if(![value?.provider,value?.model,value?.reasoningEffort].every(v=>typeof v==='string'&&v.trim()))return null
  const {provider,model,reasoningEffort}=value
  return {provider,model,reasoningEffort}
}
function defaultSelection(ctx){
  try{
    const service=ctx.get?.('agentDefaultModel')??Object.getOwnPropertyDescriptor(ctx,'agentDefaultModel')?.value
    return route(service?.currentSelection?.())
  }catch{return null}
}

export function recognitionProviders(ctx) {
  const send = createDshRunner(ctx)
  return {
    check(executor){
      if(executor==='cli'){cliPath();return}
      const api=ctx.get?.('sessionController')??ctx.sessionController
      const agents=ctx.get?.('agents')??ctx.agents
      if(executor!=='dsh'||!['create','prompt','wait','events'].every(k=>typeof api?.[k]==='function')||
          typeof agents?.get!=='function')throw new AiRunnerError('普通 DSH 会话接口不可用，请核对宿主或手动选择本机 Codex CLI。')
    },
    login:checkCliLogin, run:runAi, verify:settings=>checkCliChoice(settings), usage:cliUsage,
    native:{
      selection:()=>defaultSelection(ctx),
      async login({signal}) { signal.throwIfAborted() },
      async run({prompt,schema,signal,settings,beforeSend,purpose,nativeSelection}) {
        if(settings.model!=='dsh-native') throw new AiRunnerError('识别来源不符，未发送。')
        const root = await mkdtemp(join(tmpdir(),'studio-recognition-'))
        try {
          const checkSelection=!nativeSelection?undefined:agent=>{
            let actual
            try{actual=route(agent.model.current())}catch{}
            const current=defaultSelection(ctx)
            if(!actual||!current||Object.keys(current).some(k=>actual[k]!==nativeSelection[k]||current[k]!==nativeSelection[k]))
              throw Object.assign(new AiRunnerError('DSH 模型或推理强度已变化，未发送，请重新核对。'),{reason:'nativeModelChanged'})
          }
          const text = await send({root,signal,beforeSend,purpose,checkSelection,prompt:'只返回一个满足下列 JSON Schema 的 JSON 对象，不加代码围栏或解释。\n'+JSON.stringify(schema)+'\n'+prompt})
          let result
          try { result=JSON.parse(text) } catch { throw new AiRunnerError('DSH 回复不是完整 JSON，请检查会话。') }
          if(!matchesTeam(result,schema)) throw new AiRunnerError('DSH 回复与本阶段要求不符，未导入。')
          return result
        } catch(error) {
          if(signal.aborted||error.status===409||error instanceof AiRunnerError)throw error
          throw new AiRunnerError(error.message?.startsWith('DSH ')||error.message?.startsWith('当前 DSH')?error.message:'DSH 会话未完成，请检查宿主模型和会话状态。')
        } finally {
          await rmdir(root).catch(()=>{})
        }
      }
    }
  }
}

// An approved native session and an approved CLI request are disjoint.
// Neither branch gets a workspace, a Desktop thread or a file-write callback.
async function runCli(providers,{signal,settings,prompt,schema,images,profile,beforeSend},purpose){
  if(!profile||settings.model==='dsh-native')throw new AiRunnerError('请重新核对 Codex CLI 模型和配置。')
  checkProfile(profile)
  await providers.verify(settings)
  await providers.login({signal})
  signal.throwIfAborted()
  await beforeSend()
  checkProfile(profile)
  signal.throwIfAborted()
  return providers.run({signal,purpose,settings:{...settings,instruction:''},prompt,schema,images,profile,beforeSend})
}

export function implementationProvider(providers){
  const run=async args=>{
    const {executor,signal,settings,prompt,schema,beforeSend,nativeSelection}=args
    if(executor==='cli')return runCli(providers,args,'implementation')
    if(executor!=='dsh'||settings.model!=='dsh-native'||!providers.native?.run)
      throw new AiRunnerError('普通 DSH 会话不可用，未发送材料。')
    signal.throwIfAborted()
    await beforeSend()
    signal.throwIfAborted()
    return providers.native.run({signal,settings,prompt,schema,beforeSend,nativeSelection,purpose:'implementation'})
  }
  return Object.assign(run,{nativeDsh:true,cliProfile,nativeSelection:providers.native?.selection,check:providers.check})
}

export function feedbackProvider(providers){
  return Object.assign(args=>runCli(providers,args,'feedback'),{cliProfile,feedbackCli:true})
}
