import assert from 'node:assert/strict'
import path from 'node:path'
import {writeFile} from 'node:fs/promises'
import {freshFixture} from './fixtures.mjs'
import {referenceCases,targets,references,measure,viewport} from './reference.mjs'
import {contents} from './matrix.mjs'
import {publish} from './evidence.mjs'

export async function run(ctx){
 const {frame,page,nav,shot,fixture,output}=ctx
 const root=path.dirname(output),cases=targets(referenceCases()),meta={}
 const light={}
 // The compiler may intentionally remain running. Only wait for presentation data.
 const reads=new Set(),actions=new Set(['startup-issue','recent-list','project-file-list','project-record-read','locale-coverage','pending-summary','project-file-read'])
 const track=req=>{
  if(!req.url().endsWith('/tool'))return
  const data=req.postDataJSON()
  if(data?.name==='creation_studio_image'||actions.has(data?.arguments?.action))reads.add(req)
 }
 const done=req=>reads.delete(req)
 // A new fixture closes its old transport. A detached panel can never contribute to a later capture.
 const detach=frame=>{
   if(frame===page.mainFrame()){reads.clear();return}
   for(const req of reads)if(req.frame()===frame)reads.delete(req)
 }
 // A reload can reuse a Frame while cancelling outstanding reads from its old document.
 page.on('framenavigated',detach)
 page.on('framedetached',detach)
 page.on('request',track).on('requestfinished',done).on('requestfailed',done)
 const record=async t=>{
  const {key}=t.row
  if(!['start','src','kb','code'].includes(key)){
   await frame.locator('main[data-proto="'+key+'"] > .wrap').waitFor()
  }
  if(key==='overview'&&t.row.state!=='empty')await frame.locator('#keep .st-pending').first().waitFor()
  const deadline=Date.now()+10000
  do{
   await frame.locator('body').evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true)))))
   assert(Date.now()<deadline,t.id+' 数据读取未完成 '+[...reads].map(req=>req.postDataJSON()?.arguments?.action||req.postDataJSON()?.name).join(','))
  }while(reads.size)
  const info=await measure(frame)
  assert(info.text,t.id)
  assert.equal(await page.evaluate(()=>devicePixelRatio),1)
  assert.deepEqual(page.viewportSize(),viewport(t.size))
  await frame.locator('html[data-theme=dark]').waitFor({state:'attached'})
  await shot(t.id)
  meta[t.id]={...info,viewport:page.viewportSize()}
  if(t.size!=='1440x1000'||light[t.row.tab])return
  const theme=async mode=>{
   await page.evaluate(value=>window.setStudioTheme(value),mode)
   await frame.locator('html[data-theme='+mode+']').waitFor({state:'attached'})
  }
  try{
   await theme('light')
   const measured=await measure(frame)
   assert(measured.text&&!measured.failed.length&&measured.overflow<=1,t.id+' 浅色异常')
   await shot(t.id+'-light')
   light[t.row.tab]={id:t.id,actual:'acceptance/'+t.id+'-light.png',geometry:measured}
  }finally{await theme('dark')}
 }
 const capture=async id=>{
  const prev=page.viewportSize()
  for(const t of cases.filter(t=>t.row.id===id&&!meta[t.id])){
   const v=viewport(t.size)
   await page.setViewportSize(v)
   await record(t)
  }
  await page.setViewportSize(prev)
 }
 const btn=name=>frame.getByRole('button',{name,exact:true})
 await frame.locator('[data-proto=start] .start .two .pick').first().waitFor()
 await capture('start-first')
 const issue=route=>route.request().postDataJSON()?.arguments?.action==='startup-issue'
  ?route.fulfill({json:{structuredContent:{status:200,body:{ok:true,issue:{message:'上次工程无法打开',root:'临时样例'}}}}}):route.fallback()
 await page.route('**/tool',issue)
 await page.reload()
 await frame.locator('.cs-startup').waitFor()
 await capture('start-invalid')
 await page.unroute('**/tool',issue)
 await page.reload()
 const {source}=await freshFixture('empty')
 await btn('选择源码目录').click()
 await btn('studio-data').waitFor()
 await frame.getByRole('textbox',{name:'目录路径',exact:true}).fill(source)
 const ready=page.waitForResponse(r=>r.url().endsWith('/tool')&&r.request().postDataJSON()?.arguments?.payload?.path===source)
 await btn('前往').click()
 await ready
 await btn('选择当前目录').click()
 await frame.locator('.cs-start').getByText('游戏源码区 · '+source,{exact:true}).waitFor()
 await btn('新建工程').click()
 await frame.getByRole('dialog').waitFor()
 await capture('start-new')
 await fixture('mixed')
 const lib=frame.locator('main[data-proto=overview] > .wrap .hero select'),dlg=frame.getByRole('dialog')
 const old=await lib.inputValue(),next=old==='base'?'ritsu':'base'
 await lib.selectOption(next)
 await dlg.getByText('取消',{exact:true}).click()
 assert.equal(await lib.inputValue(),old)
 await capture('overview-cancel')
 await lib.selectOption(next)
 await dlg.getByText('确认切换',{exact:true}).click()
 await dlg.waitFor({state:'hidden'})
 assert.equal(await lib.inputValue(),next)
 await capture('overview-confirm')
 await nav('character')
 await frame.locator('.pools2 > .pl2').first().waitFor()
 assert.deepEqual(await frame.locator('.chero .stt strong').allTextContents(),['70','99','2','1'])
 await btn('以此新建').click()
 await btn('保存新角色预设').waitFor()
 await frame.locator('.entry-stack input:not([readonly])').first().waitFor()
 await btn('放弃新建').click()
 await capture('character-mixed')
 await nav('overview')
 assert.equal(await lib.inputValue(),next)
 await capture('overview-return')
 await fixture('code')
 for(const tab of Object.keys(contents)){
  await nav(tab)
  await frame.locator('main > .wrap .libg .ct-tile.on').waitFor()
  await frame.locator('.libg .dp.ct-evidence').getByText('以此新建',{exact:true}).waitFor()
  if(tab==='cards')await frame.locator('.ms2-placeholder').filter({hasText:'缺少插画'}).first().waitFor()
  await capture(tab+'-library')
  await frame.locator('.ct-evidence').evaluate(e=>e.scrollIntoView({block:'nearest'}))
  await capture(tab+'-detail')
 }
 const design=await fixture('design')
 const {value}=await design.call('project-record-read',{kind:'design',name:'workspace'})
 const extras=[
  ['ancients','a2','ancient','驿站','第一幕遇到驿站。',{acts:[1]}],
  ['monsters','m2','monsterRule','复苏规则','复苏规则只适用于山猫，回复 3 点生命。',{appliesTo:['m4'],values:{回复:3}}],
  ['monsters','m4','monster','山猫','山猫普通生命 28，抓挠造成 5 点伤害。',{tiers:[{name:'普通',hp:28,damage:5}],moves:[{name:'抓挠'}]}],
  ['orbs','o2','orb','冰晶球','冰晶球回合结束时提供 2 点格挡。',{passive:{timing:'回合结束',effect:'格挡',value:2}}]
 ]
 const doc=value.docs.find(d=>d.id==='main')
 for(const [,id,kind,name,excerpt,details] of extras){
  doc.content+='\n'+excerpt
  value.items.push({id,kind,name,docId:doc.id,excerpt,line:doc.content.split('\n').length,details,files:[]})
 }
 await design.call('project-design-save',{kind:'design',name:'workspace',value})
 await page.reload()
 for(const [tab,id,,name] of [...extras,['ancients','a1','','行商'],['monsters','m3','','巡林狼'],['monsters','m1','','韧性规则'],['orbs','o1','','晨光球']]){
  await nav(tab)
  await frame.locator('#lst .it b').filter({hasText:new RegExp('^'+name+'$')}).click()
  const panel=frame.locator('.entity-detail')
  await panel.locator('.dh2 > b').filter({hasText:new RegExp('^'+name+'$')}).waitFor()
  const heading=tab==='ancients'?'出现条件':tab==='orbs'?'被动':id==='m1'||id==='m2'?'适用于':'行动循环'
  await panel.locator('.ds.entity-section h5').filter({hasText:new RegExp('^'+heading+'$')}).waitFor()
  assert.equal(await frame.locator('#lst .it.on[aria-pressed=true] b').innerText(),name)
  assert.ok((await panel.locator('.entity-source .quote').innerText()).includes(name))
  await capture(tab+'-'+id)
 }
 for(const [tab,id,selector] of [['tips','kw-keywords','.ct-term'],['design','doc-writing','.paper'],['code','code-files','.files']]){
  await nav(tab)
  await frame.locator(selector).first().waitFor()
  await capture(id)
 }
 for(const suite of ['project','baseline','content','design','workflows']){
  await page.evaluate(()=>window.setStudioTheme('dark'))
  console.log('采集专项',suite)
  const mod=await import('./'+suite+'.mjs')
  await mod.run({...ctx,shot:async source=>{
   for(const t of cases){
    if(t.row.suite!==suite||meta[t.id])continue
    if(suite==='baseline'||suite==='workflows'){
     if(source===t.row.source+(suite==='baseline'||t.size!=='1440x1000'?'-'+t.size:'')){
      await record(t)
     }
    }else if(t.row.source===source)await capture(t.row.id)
   }
  }})
  await page.setViewportSize(viewport('1440x1000'))
 }
 assert.deepEqual(cases.filter(t=>!meta[t.id]).map(t=>t.id),[],'实测截图不完整')
 page.off('framenavigated',detach)
 page.off('framedetached',detach)
 page.off('request',track).off('requestfinished',done).off('requestfailed',done)
 await writeFile(path.join(output,'geometry.json'),JSON.stringify(meta,null,2))
 const refs=await references(page.context().browser(),path.join(root,'reference'))
 await publish(root,cases,refs,meta,page.context().browser(),light)
}
