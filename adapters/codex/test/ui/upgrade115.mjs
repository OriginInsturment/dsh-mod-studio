import assert from 'node:assert/strict'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import path from 'node:path'
import {designDigest} from '../../src/shell/design-model.mjs'

export async function run({fixture,frame,page,nav,shot}){
 const demo=await fixture('code')
 const other=path.join(path.dirname(demo.root),'Other')
 await mkdir(other)
 await writeFile(path.join(other,'project.godot'),'config_version=5\n')
 await writeFile(path.join(other,'Other.csproj'),'<Project><PropertyGroup><RootNamespace>Other</RootNamespace></PropertyGroup></Project>')
 await writeFile(path.join(other,'Other.json'),JSON.stringify({id:'Other',name:'独立样例',dependencies:[{id:'STS2-RitsuLib'}]}))
 const button=name=>frame.getByRole('button',{name,exact:true})
 const active=label=>frame.locator('.ms2-navItem.is-active[aria-label="'+label+'"]').waitFor()
 async function action(name,match,trigger){
  const [response]=await Promise.all([page.waitForResponse(r=>{
   if(!r.url().endsWith('/tool'))return false
   const a=r.request().postDataJSON().arguments
   return a?.action===name&&match(a.payload)
  }),trigger()])
  const body=(await response.json()).structuredContent?.body
  assert.equal(body?.ok,true,name+': '+JSON.stringify(body?.error))
  return body
 }
 const visit=(root,tab)=>action('ui-state',p=>p.projectRoot===root&&p.tab===tab,()=>nav(tab))
 async function switchTo(root,lastTab,label){
  await button('工程 ▾').click()
  await button('切换工程').click()
  const name=path.basename(root)
  await button(name).click()
  await frame.getByRole('dialog').getByRole('navigation').getByRole('button',{name,exact:true}).waitFor()
  const result=await action('set-project',p=>p.root===root,()=>button('选择当前目录').click())
  assert.equal(result.root,root)
  assert.equal(result.lastTab,lastTab)
  await active(label)
 }

 // Use the same live panel and MCP process across both switches. Do not navigate
 // manually after reopening a project: the restored page must render by itself.
 await visit(demo.root,'code')
 await frame.locator('.dd-code .files').getByText('Hero.cs',{exact:true}).click()
 const reader=frame.locator('.dd-code .reader pre')
 await reader.locator('.tk-k').first().waitFor()
 await switchTo(other,undefined,'概览')
 await frame.locator('.cs-step').first().waitFor()
 await visit(other,'character')
 await frame.locator('.ms2-charEmpty').waitFor()
 await switchTo(demo.root,'code','代码结构')
 await reader.locator('.tk-k').first().waitFor()
 const heroPath=path.join(demo.root,'Scripts','Hero.cs')
 const source=await readFile(heroPath,'utf8')
 assert.equal(await reader.textContent(),source)
 const palette=()=>reader.evaluate(pre=>['.tk-k','.tk-t','.tk-n'].map(selector=>getComputedStyle(pre.querySelector(selector)).color))
 const dark=await palette()
 assert.equal(new Set(dark).size,3)
 await shot('restored-code-dark')
 await page.evaluate(()=>window.setStudioTheme('light'))
 await frame.locator('html[data-theme=light]').waitFor({state:'attached'})
 const light=await palette()
 assert.equal(new Set(light).size,3)
 assert.notDeepEqual(light,dark)
 await shot('restored-code-light')
 await switchTo(other,'character','角色')
 await frame.locator('.ms2-charEmpty').waitFor()
 await shot('restored-empty-character')
 await switchTo(demo.root,'code','代码结构')
 await reader.locator('.tk-k').first().waitFor()

 // Delete a renamed working preset while its saved copy still has the old
 // class name. Both copies share a UID; neither may return after a full reload.
 await visit(demo.root,'character')
 await button('以此新建').click()
 await action('save-drafts',p=>p.drafts.characters?.some(c=>c.className!=='Hero'),()=>button('保存新角色预设').click())
 const copy=(await demo.call('state')).drafts
 assert.equal(copy.character,null)
 assert.notEqual(copy.characters[0].className,'Hero')
 await frame.locator('.ct-switch').getByRole('button',{name:/副本/}).click()
 await action('save-drafts',p=>p.drafts.character?.uid===copy.characters[0].uid,()=>button('保存角色预设').click())
 await frame.locator('.ms2-charPreset').waitFor()
 const saved=(await demo.call('state')).drafts
 assert.equal(saved.characters.length,1)
 assert.ok(saved.character.uid)
 assert.equal(saved.characters[0].uid,saved.character.uid)
 await frame.locator('.ms2-charPreset').getByRole('textbox',{name:/类名/}).fill('RenamedHero')
 await button('删除此预设…').click()
 const confirm=frame.getByRole('alertdialog',{name:'删除角色预设'})
 await action('delete-character-preset',p=>p.uid===saved.character.uid&&p.className==='RenamedHero',
  ()=>confirm.getByRole('button',{name:'确认删除预设'}).click())
 await button('以此新建').waitFor()
 await page.reload()
 await page.waitForFunction(()=>window.studioReady)
 await active('角色')
 await button('以此新建').waitFor()
 assert.equal(await frame.locator('.ms2-charHero code').innerText(),'Hero')
 const refreshed=(await demo.call('state')).drafts
 assert.equal(refreshed.character,null)
 assert.deepEqual(refreshed.characters,[])
 assert.equal(await readFile(heroPath,'utf8'),source)
 await frame.locator('.cs-charLocale').first().waitFor()
 await shot('renamed-preset-deleted')

 await demo.call('save-concept',{kind:'logic',title:'晨光逻辑结构',text:[
  '# 晨光逻辑结构','## 表现层','- DawnPanel：显示当前状态。',
  '## 逻辑层','- DawnService：计算效果。','DawnPanel 调用 DawnService。'
 ].join('\n')})
 await nav('design')
 await button('概念参考').click()
 await frame.getByRole('tab',{name:/逻辑结构设计文档/}).click()
 const graph=frame.getByRole('img',{name:'逻辑结构图'})
 const node=graph.getByRole('button',{name:/^DawnPanel/})
 await node.hover()
 const box=await node.boundingBox()
 const position=()=>node.evaluate(el=>{
  const point=el.getBoundingClientRect(),view=el.closest('.dd-net-viewport').getBoundingClientRect()
  return Math.round(point.left-view.left)
 })
 const start=await position()
 await page.mouse.down()
 await page.mouse.move(box.x+box.width/2+64,box.y+box.height/2+24,{steps:8})
 await page.mouse.up()
 await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))))
 assert.ok((await position())-start>40,'拖动必须平移结构图')
 assert.equal(await frame.locator('.dd-net-side').count(),0,'拖动不应误选组件')
 await button('适应').click()
 assert.equal(await position(),start)
 await node.click()
 await frame.locator('.dd-net-side .dd-net-rel').getByText('DawnService',{exact:true}).waitFor()
 await shot('logic-after-drag')

 // A later batch for a different graph must not hide the previous graph.
 const design=(await demo.call('project-record-read',{kind:'design',name:'workspace'})).value
 const digest=await designDigest(design||{docs:[]})
 async function submit(id,graph){
   const args={action:'ai-result',projectRoot:demo.root,batch:{id,designDigest:digest,...graph}}
   const preview=await demo.client.callTool({name:'mod_studio',arguments:args})
   const token=preview.structuredContent.data.token
   assert.ok(token)
   const saved=await demo.client.callTool({name:'mod_studio_write',arguments:{...args,token,write:true}})
   assert.equal(saved.structuredContent.data.write,true)
 }
 const edges=[{from:'a',to:'b'}]
 await submit('flow',{dataflow:{nodes:[{id:'a',label:'回合开始'},{id:'b',label:'状态结算'}],edges}})
 await submit('layers',{hierarchy:{layers:[{id:'ui',label:'表现层'},{id:'core',label:'逻辑层'}],
   nodes:[{id:'a',label:'DawnPanel',layer:'ui'},{id:'b',label:'DawnService',layer:'core'}],edges}})
 await nav('code')
 await button('数据流网络').click()
 const network=frame.locator('.dd-network')
 await network.getByRole('button',{name:/^状态结算，/}).waitFor()
 await button('结构分层网络').click()
 await network.getByRole('button',{name:/^DawnService，/}).waitFor()
 await shot('hierarchy-cache')
}
