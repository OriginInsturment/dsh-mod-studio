import assert from 'node:assert/strict'
import {readFile,writeFile} from 'node:fs/promises'
import path from 'node:path'

// All code and design below are invented. Use the packaged server for actual
// byte changes and a separate, test-only model transport for report playback.
export async function run({frame,page,nav,shot,fixture}){
  const src='public class Scout : CustomCardModel {\n  public Scout() : base(1, CardType.Attack, CardRarity.Common, TargetType.AnyEnemy) {}\n  protected override IEnumerable<DynamicVar> CanonicalVars => [new DamageVar(6, ValueProp.Move)];\n  protected override void OnUpgrade(){ DynamicVars.Damage.UpgradeValueBy(3); }\n  // Keep the handwritten effect 6 intact\n}'
  const file='Scripts/Scout.cs'
  const content='前哨：1 费，造成 6 点伤害，升级后 9 点。'
  const w={version:1,docs:[{id:'sample',title:'晨光手记',category:'设计',content}],
    items:[{id:'scout',name:'前哨',kind:'cards',className:'Scout',docId:'sample',file,files:[file],line:1,excerpt:content}]}
  const btn=name=>frame.getByRole('button',{name,exact:true})
  const actions=frame.locator('.ct-evidence .entry-actions')
  const panel=frame.locator('.entry-stack')
  const open=async model=>{
    const f=await fixture('code',model)
    await writeFile(path.join(f.root,file),src)
    await f.call('project-design-save',{kind:'design',name:'workspace',value:w})
    await f.call('scan')
    await page.reload()
    await page.waitForFunction(()=>window.studioReady)
    await nav('cards')
    await btn('编辑卡牌').waitFor()
    return f
  }
  await page.setViewportSize({width:1536,height:950})
  const f=await open(false)
  const read=()=>readFile(path.join(f.root,file),'utf8')
  assert.doesNotMatch(await frame.locator('.ct-evidence').innerText(),/仅文案/)
  const measure=()=>frame.locator('.ct-evidence .ct-cardPreview .ms2-gameCard').evaluate(el=>{
    const {width,height}=el.getBoundingClientRect()
    return {width,height}
  })
  const before=await measure()
  assert.ok(before.width<=200.5&&before.width>=195&&before.height>before.width,JSON.stringify(before))
  await btn('查看升级后').click()
  assert.deepEqual(await measure(),before)
  await btn('查看升级前').click()
  await actions.getByRole('button',{name:'打开',exact:true}).waitFor()
  await frame.locator('.ct-evidence .ms2-gameFrame').evaluate(img=>new Promise((resolve,reject)=>{
    const end=performance.now()+6000
    function ready(){
      if(img.complete&&img.naturalWidth>1)return resolve()
      if(performance.now()>end)return reject(Error('未加载右侧卡框'))
      requestAnimationFrame(ready)
    }
    ready()
  }))
  assert.ok(await actions.evaluate(n=>n.getBoundingClientRect().top<n.parentNode.querySelector('.dsec').getBoundingClientRect().top))
  await shot('01-details')
  await btn('编辑卡牌').click()
  const editor=frame.locator('.ct-sourceCard')
  const damage=editor.locator('[data-entry-field="Damage"]')
  await damage.waitFor({timeout:25000})
  await damage.fill('8')
  await shot('02-original')
  await btn('预览本卡修改').click()
  await btn('确认修改本卡').waitFor()
  assert.equal(await read(),src)
  assert.match(await editor.innerText(),/11/)
  await shot('03-diff')
  await btn('确认修改本卡').click()
  await btn('撤销上次修改').waitFor({timeout:18000})
  assert.equal(await read(),src.replace('DamageVar(6','DamageVar(8'))
  assert.equal((await f.call('state')).drafts.cards.length,0)
  await btn('撤销上次修改').click()
  await btn('确认撤销').click()
  await editor.getByText('已撤销上次修改。',{exact:true}).waitFor()
  assert.equal(await read(),src)
  await editor.getByRole('button',{name:'← 返回库',exact:true}).click()
  for(const [tab,label] of Object.entries({character:'角色',powers:'状态',relics:'遗物',potions:'药水',events:'事件',enchantments:'附魔',tips:'词条'})){
    await nav(tab)
    await btn('编辑'+label).first().waitFor()
    assert.ok(await frame.locator('.entry-actions').first().evaluate(e=>e.scrollWidth<=e.clientWidth+1))
    if(tab==='relics'||tab==='character')await shot('04-'+tab)
  }
  const d=await fixture('design')
  const {value}=await d.call('project-record-read',{kind:'design',name:'workspace'})
  const main=value.docs.find(d=>d.id==='main')
  main.content+='\n星辉机制：每回合触发一次。'
  value.items.unshift({id:'echo',name:'星辉机制',kind:'mechanism',docId:main.id,line:main.content.split('\n').length,excerpt:main.content.split('\n').at(-1),files:['Scripts/Extra.cs']})
  await d.call('project-design-save',{kind:'design',name:'workspace',value})
  for(const [tab,label] of Object.entries({ancients:'先古',monsters:'怪物',orbs:'充能球',code:'机制'})){
    await nav(tab)
    if(tab==='code'){
      await frame.getByRole('treeitem',{name:'文件 Scripts/Extra.cs',exact:true}).click()
      await btn('星辉机制 · 已关联').click()
    }
    await btn('编辑'+label).first().waitFor()
    await btn('以此新建').first().waitFor()
    await btn('AI 解析').first().waitFor()
    if(tab==='orbs'||tab==='code')await shot('05-'+tab)
  }
  const mock=await open(true)
  await page.evaluate(()=>{window.recognitionContexts=[]})
  await btn('AI 解析').click()
  await btn('确认分析').waitFor()
  await shot('06-materials')
  await btn('确认分析').click()
  await btn('设计对照').click()
  await panel.getByText('一致',{exact:true}).waitFor()
  assert.equal(await page.evaluate(()=>window.messages||0),0)
  assert.equal(await page.evaluate(()=>window.recognitionContexts.length),0)
  assert.equal(await readFile(path.join(mock.root,file),'utf8'),src)
  await shot('07-compare')
}
