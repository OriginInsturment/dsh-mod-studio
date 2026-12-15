import {mkdtemp,rmdir} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createDshRunner} from './session-runner.mjs'
import {checkCliLogin,runAi,AiRunnerError} from '../../codex/src/ai-runner.mjs'
import {checkCliChoice} from '../../codex/src/cli-models.mjs'
import {cliUsage} from '../../codex/src/cli-usage.mjs'
import {matchesTeam} from '../../codex/src/recognition-stages.mjs'
export {createHost,READ_ACTIONS,WRITE_ACTIONS} from '../../codex/src/host.mjs'
export {cliModels} from '../../codex/src/cli-models.mjs'
export {cliUsage}

export function recognitionProviders(ctx) {
  const send = createDshRunner(ctx)
  return {
    login:checkCliLogin, run:runAi, verify:settings=>checkCliChoice(settings), usage:cliUsage,
    native:{
      async login({signal}) { signal.throwIfAborted() },
      async run({prompt,schema,signal,settings}) {
        if(settings.model!=='dsh-native') throw new AiRunnerError('识别来源不符，未发送。')
        const root = await mkdtemp(join(tmpdir(),'studio-recognition-'))
        try {
          const text = await send({root,signal,prompt:'只返回一个满足下列 JSON Schema 的 JSON 对象，不加代码围栏或解释。\n'+JSON.stringify(schema)+'\n'+prompt})
          let result
          try { result=JSON.parse(text) } catch { throw new AiRunnerError('DSH 回复不是完整 JSON，请检查识别会话。') }
          if(!matchesTeam(result,schema)) throw new AiRunnerError('DSH 回复与本阶段要求不符，未导入。')
          return result
        } catch(error) {
          if(signal.aborted||error instanceof AiRunnerError)throw error
          throw new AiRunnerError(error.message?.startsWith('DSH ')||error.message?.startsWith('当前 DSH')?error.message:'DSH 会话未完成，请检查宿主模型和会话状态。')
        } finally {
          await rmdir(root).catch(()=>{})
        }
      }
    }
  }
}
