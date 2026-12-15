// Isolated host for the packaged panel. Simulate login, model and usage locally.
import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {appendFile} from 'node:fs/promises'
import path from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {pathToFileURL} from 'node:url'
import {StdioServerTransport} from '@modelcontextprotocol/sdk/server/stdio.js'
import {AiRunnerError} from '../../src/ai-contract.mjs'
import {readConfig} from '../../src/config.mjs'
import {createDesktopTasks} from '../../src/desktop-tasks.mjs'
import {createHost} from '../../src/host.mjs'
import {createServer} from '../../src/server.mjs'
import {answer} from '../public-rule-fixture.mjs'

const config=await readConfig()
const desktopTasks=createDesktopTasks(config)
const vendor=pathToFileURL(process.env.STUDIO_TEST_VENDOR)
const [card,relic]=answer.documents[1].items
const rule=structuredClone(answer.documents[0].items[0])
// The public mechanism section begins on physical line 65 in the merged draft.
rule.end+=64
for(const row of [rule,...rule.fields,...rule.behaviors])row.line+=64

const exhausted=process.env.STUDIO_DUAL_TEST==='1'
const usage=empty=>({available:true,exhausted:empty,
  windows:[{minutes:10080,usedPercent:empty?100:67,resetsAt:Math.floor(Date.now()/1000)+3600}]})
const usageProvider=async()=>usage(exhausted)
let interrupted=false
let audits=0
const record=stage=>appendFile(path.join(config.data,'cli-stages.log'),stage+'\n')
async function run({prompt,schema,settings,signal}){
  if(exhausted){
    interrupted=true
    await record('exhausted')
    throw new AiRunnerError('CLI 额度已用尽。')
  }
  const {title,lines}=JSON.parse(prompt.split('\n').at(-1))
  assert.equal(title,'潮声与晨钟')
  assert.doesNotMatch(prompt,/不应发送|creation_studio_ai_task/)
  assert.match(prompt,/按原稿核对所有独立条目。/)
  assert.equal(settings.model,'gpt-6.2-astra')
  assert.equal(settings.effort,'high')
  const shape=schema.properties
  if(shape.terms){
    assert.equal(lines.length,68)
    await record('understand')
    return {terms:[],categories:[],dependencies:[]}
  }
  if(shape.items){
    if(lines[0][0]===1){
      await record('extract-1')
      return {items:[card]}
    }
    assert.equal(lines.at(-1)[0],68)
    await record('extract-2')
    // Hold until the suite has observed the live progress label.
    for(let i=0;!existsSync(path.join(config.data,'cli-continue'));i++){
      if(i>=600)throw Error('CLI fixture did not release the second batch')
      await delay(50,null,{signal})
    }
    return {items:[rule]}
  }
  assert.ok(shape.remove&&shape.replace&&shape.add)
  assert.equal(lines.length,68)
  const draft=JSON.parse(prompt.split('\n').find(line=>line.startsWith('待审草稿 ')).slice(5))
  assert.deepEqual(draft.map(row=>row.item.name),['潮声','双印共鸣'])
  await record('audit')
  if(++audits===1)throw new AiRunnerError('模拟增量审查中断。')
  // Only the audited result should contain the intentionally missed relic.
  return {remove:[],replace:[],add:[relic]}
}

// The previous CLI job ran out of quota after its preflight. By the time
// the dual-channel panel opens, both checks see the exhausted window.
const recognitionCli={run,login:async()=>{await record('login')},usage:async()=>usage(interrupted)}
const studio=await createHost({...config,desktopTasks,recognitionCli,chatRunner:desktopTasks.runner('recognition'),
  aiRunner:desktopTasks.runner('analysis'),implementationRunner:desktopTasks.runner('implementation')},()=>import(vendor))
const modelCatalog=async()=>[{id:'gpt-6.2-sol',efforts:['low','medium']},{id:'gpt-6.2-astra',efforts:['high','ultra']},
  {id:'gpt-5.4',label:'GPT-5.4 (CLI)',efforts:['medium','high']}]
await createServer({studio,desktopTasks,modelCatalog,usageProvider,html:''}).connect(new StdioServerTransport())
