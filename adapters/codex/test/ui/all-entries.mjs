import assert from 'node:assert/strict'
import {readFile,readdir,writeFile} from 'node:fs/promises'
import path from 'node:path'

// Snapshot every implementation and translation, not just the selected file.
async function originals(root){
  const files=(await readdir(root,{recursive:true})).filter(f=>/^(Scripts|Demo)[\\/].*\.(cs|json)$/.test(f))
  return Object.fromEntries(await Promise.all(files.map(async f=>[f,await readFile(path.join(root,f),'utf8')])))
}
export async function run({frame,page,nav,shot,fixture}){
  await page.setViewportSize({width:1536,height:950})
  const button=(name,scope=frame)=>scope.getByRole('button',{name,exact:true})
  const edit=label=>button('编辑'+label)
  async function full(selector){
    const editor=frame.locator(selector)
    await editor.waitFor({timeout:25000})
    await editor.locator('.ms2-presetGrid .ms2-presetMain .ms2-form').first().waitFor()
    await editor.locator('.ms2-presetGrid .ms2-presetSide').first().waitFor()
    assert.equal(await editor.getByRole('button',{name:/^(完整表单|分区编辑)$/}).count(),0)
    assert.equal(await frame.getByRole('dialog').count(),0,selector)
    assert.equal(await editor.locator('xpath=ancestor::div[contains(@class,"ms2-modalBackdrop")]').count(),0)
    return editor
  }
  async function field(editor,key,value){
    const input=editor.locator('[data-entry-field="'+key+'"]')
    await input.waitFor({timeout:25000})
    assert.equal(await input.inputValue(),value,key)
    return input
  }
  async function back(editor,label,name='← 返回库'){
    await button(name,editor).click()
    await edit(label).waitFor()
    assert.equal(await editor.count(),0)
  }
  const f=await fixture('code')
  const initial=await originals(f.root)
  const libraries=[
    ['powers','状态','星火','SparkPower'],['relics','遗物','晨光印记','Seal'],
    ['potions','药水','凝露','Dew'],['events','事件','岔路','PathEvent'],['enchantments','附魔','微光','Glow']
  ]
  for(const [tab,label,title,klass] of libraries){
    await nav(tab)
    await edit(label).click()
    const source=await full('.ct-sourceLibrary.ct-edit-'+tab)
    await source.locator('.ms2-presetMain .ms2-form').waitFor()
    await source.locator('.ms2-presetSide').waitFor()
    await field(source,'locale:zhs:DEMO-'+klass.replace(/([a-z])([A-Z])/g,'$1_$2').toUpperCase()+'.title',title)
    if(tab==='powers')await shot('01-library')
    await back(source,label)
    await button('以此新建').click()
    const copy=await full('.ct-editor.ct-edit-'+tab+':not(.ct-sourceLibrary)')
    await copy.locator('.ms2-presetMain .ms2-form').waitFor()
    assert.equal(await copy.getByLabel('名称',{exact:true}).inputValue(),title)
    assert.notEqual(await copy.getByLabel('类名',{exact:true}).inputValue(),klass)
    assert.match(await copy.innerText(),/独立预设草稿/)
    if(tab==='powers')await shot('02-library-copy')
    await button('放弃草稿',copy).click()
    await back(copy,label,'确认放弃')
  }
  await nav('character')
  await edit('角色').click()
  const hero=await full('.ct-rolePage[data-role-kind="character"][data-role-mode="source"]')
  const hp=await field(hero,'StartingHp','70')
  await field(hero,'StartingGold','99')
  await shot('03-hero')
  await hp.fill('75')
  await button('预览本条目修改',hero).click()
  await button('确认修改本条目',hero).waitFor()
  assert.deepEqual(await originals(f.root),initial)
  await button('确认修改本条目',hero).click()
  await button('撤销上次修改',hero).waitFor({timeout:25000})
  const file=path.join('Scripts','Hero.cs')
  assert.deepEqual(await originals(f.root),{...initial,[file]:initial[file].replace('StartingHp => 70','StartingHp => 75')})
  await button('撤销上次修改',hero).click()
  await button('确认撤销',hero).click()
  await hero.getByText('已撤销上次修改。',{exact:true}).waitFor()
  await field(hero,'StartingHp','70')
  assert.deepEqual(await originals(f.root),initial)
  await back(hero,'角色')
  await button('以此新建').click()
  const heroCopy=await full('.ct-rolePage[data-role-kind="character"][data-role-mode="copy"]')
  await heroCopy.locator('fieldset:enabled').waitFor()
  assert.equal(await heroCopy.getByLabel('最大生命',{exact:true}).inputValue(),'70')
  assert.notEqual(await heroCopy.getByLabel('类名',{exact:true}).inputValue(),'Hero')
  await back(heroCopy,'角色','放弃新建')
  await nav('tips')
  await edit('词条').click()
  const term=await full('.ct-rolePage[data-role-kind="keywords"][data-role-mode="source"]')
  await field(term,'locale:zhs:DEMO-MARK.title','标记')
  await shot('04-term')
  await back(term,'词条')
  await button('以此新建').click()
  const termCopy=await full('.ct-rolePage[data-role-kind="keywords"][data-role-mode="copy"]')
  assert.equal(await termCopy.getByLabel('名称',{exact:true}).inputValue(),'标记 副本')
  assert.notEqual(await termCopy.getByLabel('本地化键',{exact:true}).inputValue(),'DEMO-MARK')
  await back(termCopy,'词条','取消')
  assert.deepEqual(await originals(f.root),initial)
  const drafts=(await f.call('state')).drafts
  for(const [tab] of libraries)assert.equal(drafts[tab].length,0,tab)

  await nav('character')
  const create=frame.locator('.new-hero')
  await create.click()
  const fresh=await full('.ct-rolePage[data-role-kind="character"][data-role-mode="new"]')
  await fresh.getByLabel('类名',{exact:true}).fill('AbandonedHero')
  await button('取消',fresh).click()
  await create.waitFor()
  assert.deepEqual((await f.call('state')).drafts,drafts)
  await create.click()
  await fresh.getByLabel('类名',{exact:true}).fill('NewHero')
  await fresh.getByLabel('名称',{exact:true}).fill('新旅人')
  await shot('07-new-character')
  await button('保存角色预设',fresh).click()
  await fresh.waitFor({state:'detached'})
  const created=(await f.call('state')).drafts
  assert.equal(created.character.className,'NewHero')
  assert.deepEqual(created.cards.filter(c=>c.starterFor==='NewHero').map(c=>c.starterCount),[4,4])
  assert.deepEqual(await originals(f.root),initial)

  const d=await fixture('design')
  const read=async()=>(await d.call('project-record-read',{kind:'design',name:'workspace'})).value
  const value=await read(),main=value.docs.find(x=>x.id==='main')
  const excerpt='星辉机制：每回合触发四次。'
  main.content+='\n'+excerpt
  value.items.unshift({id:'echo',kind:'mechanism',name:'星辉机制',docId:main.id,line:main.content.split('\n').length,
    excerpt,files:['Scripts/Extra.cs']})
  const entities=[
    ['ancients','先古','ancient','Traveler','OptionWeight','2'],
    ['monsters','怪物','monster','Wolf','MinInitialHp','42'],
    ['orbs','充能球','orb','DawnOrb','PassiveVal','3'],
    ['code','机制','mechanism','Extra','parameter.EchoCount','4']
  ]
  for(const [,,kind,klass,key,n] of entities){
    const file=path.join(d.root,'Scripts',klass+'.cs')
    const code=kind==='mechanism'?'public class Extra { private const int EchoCount = 4; public int Count() => EchoCount; }':
      (await readFile(file,'utf8')).replace('{}','{ public override int '+key+' => '+n+'; }')
    await writeFile(file,code)
  }
  await d.call('scan')
  await d.call('project-design-save',{kind:'design',name:'workspace',value})
  const original=await read(),before=await originals(d.root)
  await page.reload()
  await page.waitForFunction(()=>window.studioReady)
  for(const [tab,label,kind,klass,key,n] of entities){
    const item=original.items.find(i=>i.kind===kind)
    const open=mode=>full('.entity-entry-page[data-entry-kind="'+kind+'"][data-entry-mode="'+mode+'"]')
    await nav(tab)
    if(tab==='code'){
      await frame.getByRole('treeitem',{name:'文件 Scripts/'+klass+'.cs',exact:true}).click()
      await button(item.name+' · 已关联').click()
    }
    await edit(label).click()
    await button('编辑原文件').click()
    const source=await open('source')
    await field(source,key,n)
    assert.ok((await source.innerText()).includes('Scripts/'+klass+'.cs'))
    if(tab==='monsters')await shot('05-entity')
    await back(source,label)
    await edit(label).click()
    await button('编辑设计').click()
    const design=await open('design')
    await field(design,'content',item.excerpt)
    await back(design,label)
    await button('以此新建').click()
    const copy=await open('copy')
    const title=item.name+' 副本'
    await field(copy,'title',title)
    const body=await field(copy,'content',item.excerpt)
    if(tab!=='code'){
      await back(copy,label,'放弃新建')
      continue
    }
    const changed=item.excerpt+'\n触发条件：仅在夜晚。'
    await body.fill(changed)
    await shot('06-design-copy')
    await button('保存为新设计文档',copy).click()
    await frame.locator('.dd-text').waitFor()
    assert.equal(await frame.locator('.dd-text').inputValue(),changed)
    const after=await read()
    const added=after.docs.find(x=>x.title===title)
    assert.equal(added.content,changed)
    assert.equal(added.status,'草稿')
    assert.ok(!added.files&&!added.file&&!added.designId)
    assert.deepEqual(after.docs.filter(x=>x.id!==added.id),original.docs)
    assert.deepEqual(after.items,original.items)
    await nav(tab)
    if(tab==='code'){
      await frame.getByRole('treeitem',{name:'文件 Scripts/'+klass+'.cs',exact:true}).click()
      await button(item.name+' · 已关联').click()
    }
    await edit(label).waitFor()
  }
  assert.deepEqual(await originals(d.root),before)
}
