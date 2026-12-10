import {mkdir,writeFile} from 'node:fs/promises'
import path from 'node:path'
import assert from 'node:assert/strict'
export async function run({frame,page,fixture,nav,shot}){
 const project=await fixture('code')
 for(const [lang,values] of Object.entries({
   zhs:{'DEMO_CHARACTER_HERO.title':'晨光行者','DEMO_CHARACTER_HERO.description':'晨光中的旅人。'},
   en:{'DEMO_CHARACTER_HERO.title':'Hero','DEMO_CHARACTER_HERO.description':'  ','DEMO_CHARACTER_OTHER_HERO.description':'Not the selected character'}
 }))await writeFile(path.join(project.root,'Demo','localization',lang,'characters.json'),JSON.stringify(values))
 await writeFile(path.join(project.root,'Scripts','HeroCardPool.cs'),'public class HeroCardPool : CustomCardPoolModel {}')
 const design=path.join(project.root,'.modstudio','design')
 await mkdir(design,{recursive:true})
 const excerpt='晨光行者初始生命 70，初始金币 99。',mechanism='起始配置：起始手牌包含两张前哨。'
 await writeFile(path.join(design,'workspace.json'),JSON.stringify({version:1,docs:[{id:'intro',category:'设计',status:'定稿',title:'角色与核心机制',content:excerpt+'\n'+mechanism}],items:[
  {id:'hero',kind:'character',name:'晨光行者',files:['Scripts/Hero.cs'],docId:'intro',line:1,excerpt,mechanisms:['initial']},
  {id:'initial',kind:'mechanism',name:'起始配置',status:'人工实现',docId:'intro',line:2,excerpt:mechanism}
 ],flow:{nodes:[],edges:[]}}))
 await nav('character')
 assert.equal(await frame.locator('.cs-character summary').filter({hasText:'更多操作'}).count(),0)
 for(const name of ['基于该角色创建预设','展开详情','重新检测','从设计生成']){
  await frame.locator('.cs-character').getByRole('button',{name,exact:true}).waitFor({timeout:3000})
 }

 await frame.locator('.cs-charDetect').click()
 await frame.locator('.cs-charFile[data-file="Scripts/HeroCardPool.cs"]').waitFor({timeout:5000})
 await frame.locator('.cs-charLocale[data-lang=en]').filter({hasText:'✗'}).waitFor({timeout:5000})
 assert.equal((await frame.locator('.cs-charLocale[data-lang=zhs]').innerText()).split('✓').length,3)
 await frame.locator('.cs-charFile[data-file="Scripts/Hero.cs"]').waitFor()
 await frame.locator('.cs-charPool').first().waitFor()
 assert.equal(await frame.locator('.cs-charPool').count(),3)
 assert.deepEqual(await frame.locator('.ms2-charStat strong').allTextContents(),['70','99','2','1'])
 for(const name of ['起始牌','初始遗物']){
  await frame.getByRole('button',{name:'定位'+name,exact:true}).click()
  assert.ok(await frame.locator('.cs-character h3:focus').innerText().then(text=>text.includes(name)))
 }
 await frame.locator('.cs-character .dk').getByText('先基于该角色创建预设').first().waitFor()
 assert.equal(await frame.locator('.cs-character .ct-switch').count(),1)
 assert.equal(await frame.locator('.cs-character > .ms2-pageHead').count(),0)
 await frame.locator('.cs-charSource').getByText('来自 角色与核心机制').waitFor({timeout:4000})
 await frame.locator('.cs-charMechanism').filter({hasText:'起始配置'}).getByText('手写').waitFor({timeout:4000})
 await frame.locator('.cs-charSource').evaluate(e=>e.scrollIntoView({block:'center'}))
 await shot('character-code')
 for(const width of [440,1440]){
  await page.setViewportSize({width,height:width===440?620:1000})
  await frame.locator('.cs-charMore').evaluate(el=>el.scrollIntoView({block:'end'}))
  assert.ok(await frame.locator('.cs-charMore').evaluate(el=>el.scrollWidth<=el.clientWidth+1))
  await shot('character-actions-'+width)
 }
 await frame.locator('.cs-charFile[data-file="Scripts/HeroCardPool.cs"]').click()
 await frame.locator('.ms2-navItem.is-active[aria-label="代码结构"]').waitFor()
 await nav('character')
 await frame.locator('.cs-charPool').first().click()
 await frame.locator('.ms2-navItem.is-active[aria-label="卡牌"]').waitFor()
 await writeFile(path.join(project.root,'Scripts','OtherHero.cs'),'public class OtherHero : ModCharacterTemplate<OtherCardPool,OtherRelicPool,OtherPotionPool> { public override int StartingHp => 45; }')
 await nav('character')
 await frame.locator('.cs-charDetect').click()
 const other=frame.locator('.ct-switch').getByRole('button',{name:'OtherHero',exact:true})
 await other.click()
 await frame.locator('.cs-charPool').first().click()
 await nav('character')
 assert.equal(await other.getAttribute('aria-pressed'),'true')
 await frame.locator('.cs-charSource').getByText('未关联有效设计').waitFor({timeout:4000})
 assert.equal(await frame.locator('.cs-charMechanism').count(),0)
 await writeFile(path.join(design,'workspace.json'),JSON.stringify({version:1,docs:[{id:'d',category:'设计',content:'旧设计'}],items:[{kind:'character',id:'x',name:'OtherHero',docId:'d',files:'Scripts/OtherHero.cs',excerpt:'旧设计'}]}))
 await nav('overview')
 await nav('character')
 await frame.locator('.cs-charSource').getByText('设计读取失败').waitFor({timeout:4000})
 await frame.locator('.cs-charLocale[data-lang=en]').waitFor({timeout:4000})
 await fixture('empty');await nav('character')
 await frame.locator('.ms2-charEmpty').waitFor()
 await shot('character-empty')
}
