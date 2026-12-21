import {freshFixture} from './fixtures.mjs'
import {Client} from '@modelcontextprotocol/sdk/client/index.js'
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js'
import {mkdir} from 'node:fs/promises'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'
const names={overview:'概览',character:'角色',cards:'卡牌',powers:'状态',relics:'遗物',potions:'药水',events:'事件',enchantments:'附魔',ancients:'先古',monsters:'怪物',orbs:'充能球',tips:'词条',design:'设计文档',code:'代码结构',analysis:'AI 分析',verify:'验证',settings:'工程设置',git:'Git 仓库',release:'发布',source:'源码区',knowledge:'知识库'}
export async function runSuite({suite,frame,page,dist,use,artifacts,errors}){
 const isolatedCli=suite==='cli-recognition'||suite==='dual-recognition'||suite==='joint-studio'
 if(!isolatedCli&&!['resource','flow-class','flow-charge','flow-status','flow-write','mechanism-flow','vanilla-library','project-tree','media-navigation','external-media','dispatch-studio','library-layout','art-brief','media-tools','media-studio','media-library','mechanism-graph','t5','b3','refactor','large-source','debug-scenario','test-workflow','field-sync','batch-implementation','live-replay','team-recognition','automatic-recognition','mechanism-workflow','review-undo','card-revision','all-entries','quick-edit','card-library','entry-actions','ai-recognition','doc-results','plain-docs','mixed-notes','extraction-review','upgrade115','special-pools','pending-nav','desktop','shell','project','content','design','workflows','acceptance','baseline'].includes(suite))throw Error('Unsupported UI suite '+suite)
 const output=path.join(artifacts,'integrated-evidence',process.env.STUDIO_RUN_ID||'latest',suite)
 await mkdir(output,{recursive:true})
 let current
 async function fixture(name,model=false){
   // Never submit a model request from historical desktop-handoff suites.
   // Run these against a matching archived build or the isolated CLI fixture.
   if(['automatic-recognition','live-replay','team-recognition','review-undo'].includes(suite)){
     const {readFile}=await import('node:fs/promises')
     if((await readFile(path.join(dist,'plugin/server.mjs'),'utf8')).includes('--ephemeral'))
       throw Error('旧聊天交接场景需要 t16 测试包。当前后台版请运行 cli-recognition。')
   }
   const f=await freshFixture(name)
   const client=new Client({name:'isolated-studio',version:'1.0.0'})
   const server=isolatedCli?fileURLToPath(new URL('./cli-stdio.mjs',import.meta.url)):
     model||suite==='ai-recognition'?fileURLToPath(new URL('./model-stdio.mjs',import.meta.url)):path.join(dist,'plugin/server.mjs')
   let env
   if(suite==='entry-actions'&&model)env={STUDIO_ENTRY_REPLAY:'1'}
   if(isolatedCli)env={STUDIO_TEST_VENDOR:path.resolve(dist,'plugin/vendor/index.js'),STUDIO_DUAL_TEST:suite==='dual-recognition'?'1':'0'}
   if(suite==='automatic-recognition'){
     f.recognitionArea=path.join(path.dirname(f.root),'识别区')
     f.recognitionProjectId=crypto.randomUUID()
     await mkdir(f.recognitionArea)
     env={STUDIO_RECOGNITION_AREA:f.recognitionArea,STUDIO_RECOGNITION_PROJECT_ID:f.recognitionProjectId}
   }
   await client.connect(new StdioClientTransport({command:process.execPath,args:[...(suite==='art-brief'?['--import',new URL('./mock-art.mjs',import.meta.url).href]:[]),server,'--workspace',path.dirname(f.root),'--data',f.data],stderr:'pipe',env}))
   const call=async(action,payload={})=>{
     if(action==='project-design-save'&&payload.name==='workspace'&&!Object.hasOwn(payload,'revision')){
       const {revision}=await call('project-record-read',{kind:'design',name:'workspace'})
       payload={...payload,revision}
     }
     const r=await client.callTool({name:'creation_studio_action',arguments:{action,payload:{projectRoot:f.root,...payload}}})
     const b=r.structuredContent?.body
     if(!b?.ok)throw Error(action+' '+JSON.stringify(b?.error||r.content).slice(0,400))
     return b
   }
   try{
     const r=await client.callTool({name:'mod_studio_write',arguments:{action:'open',source:f.source,project:f.root}})
     assert.ok(!r.isError,JSON.stringify(r.content).slice(0,400))
     if(Object.keys(f.drafts).length)await call('save-drafts',{drafts:{...(await call('state')).drafts,...f.drafts}})
     const url=page.url()
     await page.goto('about:blank')
     await current?.close()
     current=client;use(client)
     await page.goto(url)
     await page.waitForFunction(()=>window.studioReady)
     await frame.locator('.ms2-nav').waitFor()
     return {...f,client,call}
   }catch(e){await client.close();throw e}
 }
 async function nav(tab){
   const button=frame.locator('.ms2-nav').getByRole('button',{name:names[tab]||tab,exact:true})
   await button.click()
   await frame.locator('.ms2-navItem.is-active').filter({hasText:names[tab]||tab}).waitFor({state:'attached'})
   await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))))
 }
 async function shot(id){
   if(!/^[\w\u4e00-\u9fff.-]+$/.test(id))throw Error('Invalid screenshot id '+id)
   await frame.locator('body').evaluate(async b=>{await b.ownerDocument.fonts.ready;await Promise.all([...b.querySelectorAll('img')].map(i=>{i.loading='eager';return i.decode().catch(()=>{})}))})
   const file=path.join(output,id+'.png')
   await page.screenshot({path:file,animations:'disabled'})
   return file
 }
 try{
   const {run}=await import('./'+suite+'.mjs')
   await run({frame,page,nav,shot,fixture,output})
   assert.deepEqual(errors,[])
   console.log('PASS '+suite+' '+output)
 }catch(error){await page.screenshot({path:path.join(output,'failure.png')}).catch(()=>{});throw error}
 finally{await current?.close()}
}
