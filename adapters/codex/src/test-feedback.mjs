import {randomUUID} from 'node:crypto'
import {hash,readWorkspace,stale,withWorkspaceLock} from './review-store.mjs'
import {rulesForItem} from './rule-evidence.mjs'
import {ruleDecisions} from './rule-decisions.mjs'
import {currentDesign} from './shell/design-model.mjs'
import {readExact} from './entry-transaction.mjs'
import {testRevision,inspectArtifacts,inspectExport} from './test-artifacts.mjs'
import {createDeployment} from './test-deployment.mjs'
import {testRuntime} from './test-runtime.mjs'
import {createFeedbackAI} from './feedback-ai.mjs'
import {debugCapabilities} from './debug-capabilities.mjs'
import {readProjectTargets} from './version-check.mjs'

export function issueStatus({fixedRev,playedRev,authorConfirmed}){
  return typeof fixedRev==='string'&&fixedRev.trim()&&fixedRev===playedRev&&authorConfirmed===true?'已关闭':'待复测'
}
const changed=()=>stale('工程、运行记录或反馈已变化，请重新读取再核对。')
const now=()=>new Date().toISOString()
function text(value,limit=4000,required=true){
  if(!required&&value===undefined)return ''
  if(typeof value!=='string'||!value.isWellFormed()||value.includes('\0')||value.length>limit||required&&!value.trim())
    throw Error('请核对反馈文本、长度和必填项。')
  return value
}
function attachments(items=[]){
  if(!Array.isArray(items)||items.length>4||Buffer.byteLength(JSON.stringify(items))>5*1024*1024)
    throw Error('附件总量超过限制。')
  return items.map(a=>{
    const name=text(a?.name,240)
    if(/[\\/:\r\n]/.test(name))throw Error('请仅提供附件文件名。')
    if(a.data==null)return {name,text:text(a.text,32000)}
    const m=/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(a.data)
    if(!m||a.text!=null)throw Error('截图格式无效。')
    const buf=Buffer.from(m[2],'base64')
    const valid=m[1]==='png'?buf.subarray(0,8).toString('hex')==='89504e470d0a1a0a':
      m[1]==='jpeg'?buf[0]===255&&buf[1]===216&&buf[2]===255:
      buf.toString('ascii',0,4)==='RIFF'&&buf.toString('ascii',8,12)==='WEBP'
    if(!valid||buf.length>2*1024*1024||buf.toString('base64')!==m[2])throw Error('截图类型或大小无效。')
    return {name,data:a.data}
  })
}
const same=(a,b)=>a.root===b.root&&a.modId===b.modId
const event=(status,revision,more={})=>({at:now(),status,revision,...more})
const stamp=(state,issue)=>hash([state.revision,issue.designId,state.entries.find(i=>i.id===issue.designId)?.stamp])
function transition(state,args){
  const {issues,revision,version,entries,files,run}=state
  const action=args.action.slice('entry-test-'.length)
  if(args.revision!==revision||args.issuesRevision!==state.issuesRevision)changed()
  if(action==='save'){
    const input=args.issue
    if(!input||typeof input!=='object')changed()
    const entry=entries.find(e=>e.id===input.designId)
    if(input.designId&&!entry||input.file&&!files.includes(input.file))changed()
    if(args.runId&&(!run||run.status!=='running'||run.runId!==args.runId||run.revision!==revision))changed()
    const issue={id:randomUUID(),version,revision,title:text(input.title,120),expected:text(input.expected),
      steps:text(input.steps),actual:text(input.actual),related:text(input.related,200,false),log:text(input.log,32000,false),
      attachments:attachments(input.attachments),file:input.file||null,runId:args.runId||null,
      designId:entry?.id??null,docId:entry?.docId??null,ruleIds:entry?.ruleIds??[],status:'待修复',
      history:[event('待修复',revision)]}
    issues.unshift(issue)
    return
  }
  const issue=issues.find(i=>i.id===args.id)
  if(!issue||args.confirm!==true)changed()
  const outOfDate=issue.fixedRev!==revision||issue.fixedStamp!==stamp(state,issue)
  if(action==='fixed'&&(issue.status==='待修复'||outOfDate&&['待复测','已关闭'].includes(issue.status))){
    if(issue.designId&&!entries.some(i=>i.id===issue.designId)||issue.file&&!files.includes(issue.file))changed()
    issue.fixedRev=revision
    issue.fixedStamp=stamp(state,issue)
    issue.playedRev=null
    issue.authorConfirmed=false
    issue.status='待复测'
    issue.history.push(event(issue.status,revision,{version}))
  }else if(action==='close'&&issue.status==='待复测'){
    if(!issue.fixedRev||issue.fixedRev!==revision||issue.fixedStamp!==stamp(state,issue))changed()
    const normal=text(args.normal),boundary=text(args.boundary)
    issue.playedRev=revision
    issue.authorConfirmed=true
    issue.status=issueStatus(issue)
    issue.history.push(event(issue.status,revision,{normal,boundary,version}))
  }else if(action==='reopen'&&issue.status==='已关闭'){
    issue.status='待修复'
    issue.authorConfirmed=false
    issue.playedRev=null
    issue.fixedRev=null
    issue.history.push(event(issue.status,revision,{reopened:true}))
  }else changed()
}

export function createTestWorkflow({local,verify,scanCurrent,reads,guardData,checkExcluded,dataRoot,runtime,serial,runner}){
  const store=local.testIssues
  const game=testRuntime({dataRoot,guardData,checkExcluded,runtime})
  const approvals=new Map()
  const locked=async(identity,work)=>{
    await verify(identity)
    return withWorkspaceLock(identity.root,async()=>{await verify(identity);return work()})
  }
  async function artifacts(identity){
    const current=await scanCurrent(identity.root,identity.modId)
    const compile=await local.compile.get(identity.root)
    let plan=await inspectArtifacts(current,compile)
    if(plan.passed&&!plan.artifactCurrent&&compile?.afterBuild?.pck){
      plan=await inspectExport(current,compile)
      if(!plan.artifactCurrent)plan.reason+=' 请核对 test-export/'+identity.modId+'/ 的独立导出包。'
    }
    if(plan.artifactCurrent){
      try{plan.launchKey=await game.key(plan.gameRoot)}
      catch{return {...plan,artifactCurrent:false,reason:'游戏安装或启动程序无法独立核实，请使用手动反馈。'}}
    }
    return plan
  }
  const deploy=createDeployment({store:local.testDeployments,verify,artifacts,launch:game.start,dataRoot})
  async function book(identity){
    const record=await store.get(identity.root,identity.modId)
    if(!record)return {issues:[],issuesRevision:hash([identity,[]])}
    if(!same(identity,record)||!Array.isArray(record.issues)||record.signature!==hash([identity,record.issues]))changed()
    return {issues:record.issues,issuesRevision:record.signature}
  }
  async function persist(identity,state){
    await verify(identity)
    if((await book(identity)).issuesRevision!==state.bookRevision||await testRevision(identity)!==state.revision)changed()
    const value={...identity,issues:state.issues,signature:hash([identity,state.issues])}
    await store.save(identity.root,value)
  }
  async function read(identity){
    const {root,modId}=identity
    const current=await scanCurrent(root,modId)
    const revision=await testRevision(identity)
    const version=String(current.project.modJson?.version||current.project.version||'未设版本')
    const {run}=await deploy.read(identity)
    const compile=await local.compile.get(root)
    const {issues,issuesRevision:bookRevision}=await book(identity)
    const workspace=await readWorkspace(root)
    const design=currentDesign(workspace)
    const ledger=await local.review.get(root)
    if(ledger?.journal)stale('请先恢复未完成的设计复核。')
    const decisions=workspace?(await ruleDecisions(local.ruleDecisions,root,modId,ledger??{},workspace,
      {action:'desktop-rules-read'})).records:[]
    const docs=new Map(design.docs.map(d=>[d.id,d]))
    const files=(await reads(root).fileList()).files.map(f=>f.path).filter(f=>/^Scripts\/.+\.(cs|gd)$/i.test(f))
    const entries=design.items.map(item=>{
      const rules=rulesForItem(docs.get(item.docId),item)
      const applied=rules.map(rule=>{
        const decision=decisions.find(d=>d.itemId===item.id&&d.ruleId===rule.id&&!d.stale)
        return {ruleId:rule.id,quote:rule.source.quote,
          ...(decision?{op:decision.op,note:decision.note,revision:decision.revision}:{unconfirmed:true})}
      })
      return {id:item.id,name:item.name,docId:item.docId,kind:item.kind,ruleIds:rules.map(r=>r.id),
        files:(item.files||[]).filter(f=>files.includes(f)),stamp:hash([item,rules,applied]),
        excerpt:[item.excerpt,...applied.map(r=>JSON.stringify(r))].join('\n')}
    })
    const issuesRevision=hash([bookRevision,entries.map(e=>e.stamp)])
    const debug=debugCapabilities(current.project,await readProjectTargets(root,current.project))
    const state={revision,version,run,debug,compile:compile?{passed:compile.passed,tail:compile.tail,errors:compile.errors}:null,
      issues,issuesRevision,bookRevision,entries,files}
    return state
  }
  function view(state){
    const {run,entries,bookRevision,...rest}=state
    const exposed=run&&{...run}
    if(exposed)delete exposed.log
    const issues=state.issues.map(issue=>{
      const outdated=!!issue.fixedRev&&(issue.fixedRev!==state.revision||issue.fixedStamp!==stamp(state,issue))
      const report=issue.report&&{...issue.report,stale:issue.report.stamp!==stamp(state,issue)}
      return {...issue,report,...(outdated?{status:issue.status==='已关闭'?'待复测':issue.status,staleFix:true}:{})}
    })
    return {...rest,issues,run:exposed,entries:entries.map(({stamp,excerpt,...entry})=>entry)}
  }
  // The ability to restore must not depend on parsing the edited project,
  // reading issue attachments or calculating a new playtest revision.
  async function panelState(identity,receipt){
    try{return {...view(await read(identity)),message:receipt?.message}}
    catch(error){
      const {run}=receipt??await deploy.read(identity)
      if(!run)throw error
      return view({run,entries:[],issues:[],files:[],revision:'',version:run.version,restricted:true,
        message:[receipt?.message,'暂时无法核对工程或问题记录。可先恢复测试文件，再检查工程并重新读取。'].filter(Boolean).join(' ')})
    }
  }
  async function load(identity,id,selection={}){
    const state=await read(identity),issue=state.issues.find(i=>i.id===id)
    if(!issue)changed()
    const entry=state.entries.find(e=>e.id===issue.designId)
    return {issue:{...issue,sourceStamp:stamp(state,issue)},revision:state.revision,ruleText:selection.includeRule?entry?.excerpt:undefined,
      source:selection.includeFile&&issue.file&&state.files.includes(issue.file)?await readExact(identity.root,issue.file):undefined}
  }
  async function saveReport(identity,id,report){
    const state=await read(identity),issue=state.issues.find(i=>i.id===id)
    if(!issue||report.revision!==state.revision)changed()
    issue.report={...report,stamp:stamp(state,issue)}
    issue.history.push(event('已分析',state.revision))
    await persist(identity,state)
  }
  async function repairContext(identity,ref,state=undefined){
    state??=await read(identity)
    const issue=state.issues.find(i=>i.id===ref.id)
    const entry=state.entries.find(e=>e.id===ref.designId)
    if(!entry||!issue||issue.designId!==ref.designId||
      issue.status==='已关闭'&&issue.fixedStamp===stamp(state,issue))changed()
    const token=hash([issue,state.revision,entry.stamp])
    if(ref.token&&ref.token!==token)changed()
    return {issue,state,token}
  }
  async function repaired(identity,ref,groupId){
    const state=await read(identity)
    const issue=state.issues.find(i=>i.id===ref.id)
    if(!issue||issue.designId!==ref.designId)changed()
    transition(state,{action:'entry-test-fixed',id:issue.id,revision:state.revision,issuesRevision:state.issuesRevision,confirm:true})
    issue.history.at(-1).groupId=groupId
    await persist(identity,state)
  }
  const ai=createFeedbackAI({runner,serial,locked,load,saveReport})
  async function dispatch(identity,args){
    const action=args.action.slice('entry-test-'.length)
    if(action==='preview'){
      const plan=await deploy.preview(identity)
      if(plan.token){
        approvals.clear()
        const exported=plan.files.some(f=>f.name.endsWith('.pck'))
        approvals.set(plan.token,{identity,exported})
        if(exported)plan.exportNotice='DLL 和清单已匹配。PCK 仅核对格式及哈希，请确认来自当前工程的独立导出。'
      }
      return plan
    }
    if(action==='deploy'||action==='restore'){
      if(action==='deploy'){
        const auth=approvals.get(args.token)
        if(!auth||!same(auth.identity,identity)||args.confirm!==true||auth.exported&&args.confirmExport!==true)changed()
        approvals.delete(args.token)
      }
      const result=await (action==='deploy'?deploy.apply(identity,args):deploy.restore(identity,args))
      return panelState(identity,result)
    }
    if(action==='read')return panelState(identity)
    const state=await read(identity)
    if(action==='log'){
      if(!state.run||state.run.runId!==args.runId||state.run.status!=='running'||state.run.revision!==state.revision)changed()
      return game.read(state.run)
    }
    if(action==='repair'){
      const {issue,token}=await repairContext(identity,args,state)
      const tips=issue.report?.stamp===stamp(state,issue)?issue.report.suggestions:[]
      const instruction=['修复 '+issue.title,'实际表现：'+issue.actual,'预期表现：'+issue.expected,
        '复现步骤：'+issue.steps,...tips.map(t=>'待核对建议：'+t)].join('\n')
      return {instruction,token,revision:state.revision}
    }
    transition(state,args)
    await persist(identity,state)
    return view(await read(identity))
  }
  return {repairContext,repaired,run(identity,args){
    if(args.action.startsWith('entry-test-ai-'))return ai.run(identity,args)
    return locked(identity,()=>dispatch(identity,args))
  },async reset(){approvals.clear();deploy.reset();await ai.reset()}}
}
